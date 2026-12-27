/**
 * Finds the ready-made answer that fits a question. No AI: it compares the words of the question
 * with the keywords and the title of each answer, and forgives small typing mistakes.
 */
const FILLER = new Set(('a an and any are as at be been but can could did do does for from get got had has have hello help hey hi how i if in is it '
  + 'its me my need of on or our please so tell that the their them there they this to want was we were what when where which who why will with would you your').split(' '))

const normalize = (text) => text.toLowerCase().replace(/['’]/g, '').match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
const stem = (w) => (w.length > 4 ? w.replace(/(ings?|ed|es|s)$/, '') : w)
const words = (text) => normalize(text).filter((w) => !FILLER.has(w)).map(stem)

/** Same word, or one letter wrong, missing, added or swapped in a longer word. */
function similar(a, b) {
  if (a === b) return true
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const restA = a.slice(i), restB = b.slice(i)
  return restA.slice(1) === restB.slice(1) || restA.slice(1) === restB || restA === restB.slice(1)
    || (restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2))
}

function score(asked, entry) {
  const has = (w) => asked.some((x) => similar(x, w))
  const hits = new Set()
  let points = 0
  for (const keyword of entry.keywords) {
    const parts = words(keyword)
    if (!parts.length || !parts.every(has)) continue
    const id = [...parts].sort().join(' ')
    if (hits.has(id)) continue // "sell" and "selling" count once
    hits.add(id)
    points += parts.length * 2 + (parts.length > 1 ? 1 : 0) // a matching phrase says more than single words
  }
  const title = new Set(words(entry.question))
  let common = 0
  title.forEach((w) => { if (has(w)) common++ })
  return points + common
}

/** @returns {{ best: object|null, others: object[] }} others: answers that nearly fit */
export function matchAnswer(question, entries) {
  const asked = words(question)
  const ranked = entries.map((entry) => ({ entry, points: score(asked, entry) }))
    .filter((x) => x.points > 0).sort((a, b) => b.points - a.points || a.entry.position - b.entry.position)
  const best = ranked[0]?.points >= 2 ? ranked[0] : null
  const others = ranked.filter((x) => x !== best && x.points >= (best ? best.points * 0.5 : 1)).slice(0, best ? 2 : 3)
  return { best: best?.entry ?? null, others: others.map((x) => x.entry) }
}

/** "hi", "good morning", "thanks": small talk without a question. */
export function smallTalk(text) {
  const all = normalize(text)
  if (!all.length || all.length > 4) return null
  if (all.some((w) => /^(thanks|thank|thx|great|ok|okay)$/.test(w)) && !words(text).some((w) => !/^(thank|thx|great|ok|okay|much|very)/.test(w))) return 'thanks'
  if (/^(hi|hello|hey|vanakkam|ayubowan|good)$/.test(all[0]) && !words(text).some((w) => !/^(good|morn|morning|even|evening|afternoon|vanakkam|ayubowan|team|there)$/.test(w))) return 'hello'
  return null
}

/** The user asks for a person instead of an answer. */
export const wantsHuman = (text) => /\b(human|agent|real person|someone|support|customer care|admin|contact you|talk to|speak to)\b/i.test(text)
