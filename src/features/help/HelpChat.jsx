import '../../styles/help.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Headset, MessageCircle, Send, X } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { errorMessage, formatDateTime, timeAgo } from '../../lib/format'
import { Alert, Button, Spinner } from '../../components/ui'
import { getThread, hasUnread, listAnswers, listMessages, markRead, sendMessage } from './helpApi'
import { matchAnswer, smallTalk, wantsHuman } from './matchAnswer'

const OPEN_EVENT = 'secondshift:help'
export const openHelpChat = () => window.dispatchEvent(new Event(OPEN_EVENT))

/** Help bubble on every page except the admin side. */
export function HelpChat() {
  const { user, isAdmin, loading } = useAuth()
  if (loading || isAdmin) return null
  return <Widget key={user?.id ?? 'guest'} user={user} />
}

function Widget({ user }) {
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState('bot') // 'bot' = ready-made answers, 'team' = messages with an admin
  const [draft, setDraft] = useState('')
  const [unread, setUnread] = useState(false)
  const [log, setLog] = useState([])
  const bubble = useRef(null)

  useEffect(() => {
    const show = () => setOpen(true)
    window.addEventListener(OPEN_EVENT, show)
    return () => window.removeEventListener(OPEN_EVENT, show)
  }, [])

  // Look for a reply from the team once a minute while the conversation isn't on screen.
  const watching = !!user && !(open && mode === 'team')
  useEffect(() => {
    if (!watching) return
    const check = () => { if (!document.hidden) getThread(user.id).then((t) => setUnread(hasUnread(t)), () => {}) }
    check()
    const timer = setInterval(check, 60000)
    return () => clearInterval(timer)
  }, [watching, user?.id])

  const close = () => { setOpen(false); bubble.current?.focus() }
  const toTeam = (text = '') => { setDraft(text); setMode('team') }
  const onRead = useCallback(() => setUnread(false), [])
  const quiet = pathname.startsWith('/seller/listings/') || pathname.includes('/messages')
  // buyers and sellers get their own answers; on the public pages everyone gets all
  const side = /^\/(seller|buyer)/.exec(pathname)?.[1] ?? null

  return (
    <div className={`help ${side ? 'has-bottom-nav' : ''} ${quiet && !open ? 'is-quiet' : ''}`}>
      {open && (
        <section className="help-panel" role="dialog" aria-label="Help" onKeyDown={(e) => e.key === 'Escape' && close()}>
          <header className="help-head">
            {mode === 'team' && <button type="button" onClick={() => setMode('bot')} aria-label="Back to quick answers"><ArrowLeft /></button>}
            <div><strong>{mode === 'team' ? 'Our team' : 'SecondShift help'}</strong><span>{mode === 'team' ? 'A person reads and answers' : 'Quick answers, any time'}</span></div>
            <button type="button" onClick={close} aria-label="Close help"><X /></button>
          </header>
          {mode === 'team'
            ? <TeamChat user={user} draft={draft} setDraft={setDraft} onRead={onRead} />
            : <Bot side={side} log={log} setLog={setLog} unread={unread} onTeam={toTeam} onLeave={() => setOpen(false)} />}
        </section>
      )}
      <button ref={bubble} type="button" className="help-bubble" aria-expanded={open} aria-label={open ? 'Close help' : unread ? 'Open help, new reply' : 'Open help'}
        onClick={() => { if (!open && unread) setMode('team'); setOpen(!open) }}>
        {open ? <X /> : <MessageCircle />}{unread && !open && <span className="help-dot" />}
      </button>
    </div>
  )
}

function Bot({ side, log, setLog, unread, onTeam, onLeave }) {
  const navigate = useNavigate()
  const [all, setAnswers] = useState(null)
  const answers = useMemo(() => all?.filter((a) => !side || a.audience === 'all' || a.audience === side) ?? null, [all, side])
  const suggested = useMemo(() => {
    if (!answers || side) return answers?.slice(0, 4)
    const buying = answers.filter((a) => a.audience === 'buyer').slice(0, 2)
    return [...buying, ...answers.filter((a) => a.audience !== 'buyer').slice(0, 2)]
  }, [answers, side])
  const [failed, setFailed] = useState(false)
  const [text, setText] = useState('')
  const load = useCallback(() => { setFailed(false); listAnswers().then(setAnswers, () => setFailed(true)) }, [])
  useEffect(load, [load])

  const add = (...items) => setLog((l) => [...l, ...items.map((x) => ({ id: crypto.randomUUID(), ...x }))])
  const answer = (a, question, others = []) => ({ bot: true, text: a.answer, link: a.link, others, question, ask: true })

  function reply(question) {
    const talk = smallTalk(question)
    if (talk === 'hello') return { bot: true, text: 'Hello! What would you like to know?' }
    if (talk === 'thanks') return { bot: true, text: "You're welcome!" }
    const { best, others } = matchAnswer(question, answers)
    if (best) return answer(best, question, others)
    if (wantsHuman(question)) return { bot: true, text: 'Sure. Write to our team and a person will answer you.', team: true, question: '' }
    return {
      bot: true, question, team: true, others,
      text: others.length ? "I'm not sure I understood. Do you mean one of these? You can also ask our team." : "I don't have an answer to that. Try other words, or ask our team.",
    }
  }

  function submit(e) {
    e.preventDefault()
    const question = text.trim()
    if (!question || !answers) return
    add({ text: question }, reply(question))
    setText('')
  }
  const pick = (a) => add({ text: a.question }, answer(a, a.question))
  const rate = (item, good) => {
    setLog((l) => l.map((x) => (x.id === item.id ? { ...x, ask: false } : x)))
    add(good ? { bot: true, text: 'Great, glad that helped.' } : { bot: true, text: "Sorry about that. Our team can help you with this.", team: true, question: item.question })
  }

  return (
    <>
      <Scroll deps={log}>
        {unread && <button type="button" className="help-notice" onClick={() => onTeam()}>Our team replied to you <ArrowRight size={16} /></button>}
        <div className="msg is-bot">Hi! Ask me something about SecondShift, or choose a question:</div>
        {failed ? <Alert tone="danger" action={<Button size="sm" onClick={load}>Try again</Button>}>The answers could not be loaded.</Alert>
          : !answers ? <Spinner /> : <Options items={suggested} onPick={pick} />}
        {log.map((m) => (
          <div key={m.id} className="msg-group">
            <div className={`msg ${m.bot ? 'is-bot' : 'is-me'}`}>{m.text}</div>
            {m.link && <button type="button" className="help-link" onClick={() => { onLeave(); navigate(m.link) }}>Open this page <ArrowRight size={16} /></button>}
            {m.others?.length > 0 && <Options items={m.others} onPick={pick} />}
            {m.ask && (
              <div className="help-rate"><span>Did this help?</span>
                <button type="button" onClick={() => rate(m, true)}>Yes</button><button type="button" onClick={() => rate(m, false)}>No</button></div>
            )}
            {m.team && <Button size="sm" icon={Headset} onClick={() => onTeam(m.question)}>Ask our team</Button>}
          </div>
        ))}
      </Scroll>
      <Composer value={text} onChange={setText} onSubmit={submit} placeholder="Type your question" disabled={!answers} maxLength={300} />
      <button type="button" className="help-foot" onClick={() => onTeam()}><Headset size={16} />Write to our team</button>
    </>
  )
}

const Options = ({ items, onPick }) => (
  <div className="help-options">{items.map((a) => <button key={a.id} type="button" onClick={() => onPick(a)}>{a.question}</button>)}</div>
)

function TeamChat({ user, draft, setDraft, onRead }) {
  const [messages, setMessages] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const uid = user?.id

  const load = useCallback(async () => {
    try {
      const [rows, thread] = await Promise.all([listMessages(uid), getThread(uid)])
      setMessages((old) => (old?.length === rows.length && old.at(-1)?.id === rows.at(-1)?.id ? old : rows))
      if (hasUnread(thread)) await markRead()
      onRead()
      setError(null)
    } catch (e) { setError(errorMessage(e)) }
  }, [uid, onRead])
  useEffect(() => {
    if (!uid) return
    load()
    const timer = setInterval(() => { if (!document.hidden) load() }, 8000)
    return () => clearInterval(timer)
  }, [uid, load])

  if (!user) {
    return (
      <div className="help-signin">
        <Headset size={28} aria-hidden />
        <p>Sign in to write to our team, so we know who to answer.</p>
        <Button variant="primary" to="/login">Sign in</Button>
        <Button variant="ghost" to="/register">Sign up</Button>
      </div>
    )
  }

  async function submit(e) {
    e.preventDefault()
    const body = draft.trim()
    if (!body || busy) return
    setBusy(true)
    try { await sendMessage(body); setDraft(''); await load() } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }

  return (
    <>
      <Scroll deps={messages}>
        <div className="msg is-bot">Tell us what you need. We answer here in this chat, so come back later if you don't want to wait.</div>
        {!messages ? !error && <Spinner /> : <Messages rows={messages} mine={(m) => !m.from_admin} />}
        {error && <Alert tone="danger">{error}</Alert>}
      </Scroll>
      <Composer value={draft} onChange={setDraft} onSubmit={submit} placeholder="Write to our team" busy={busy} maxLength={2000} />
    </>
  )
}

/** Message bubbles, also used on the admin side. mine: which ones go on the right. */
export function Messages({ rows, mine }) {
  return rows.map((m) => (
    <div key={m.id} className={`msg-group ${mine(m) ? 'is-mine' : ''}`}>
      <div className={`msg ${mine(m) ? 'is-me' : 'is-bot'}`}>{m.body}</div>
      <time className="xs muted" dateTime={m.created_at} title={formatDateTime(m.created_at)}>{timeAgo(m.created_at)}</time>
    </div>
  ))
}

/** Scrolls to the newest message when something is added. */
export function Scroll({ deps, children, className = 'help-body' }) {
  const ref = useRef(null)
  useEffect(() => { if (ref.current) ref.current.scrollTop = ref.current.scrollHeight }, [deps])
  return <div ref={ref} className={className} role="log" aria-live="polite">{children}</div>
}

export function Composer({ value, onChange, onSubmit, placeholder, busy, disabled, maxLength }) {
  const input = useRef(null)
  useEffect(() => { input.current?.focus() }, [])
  return (
    <form className="help-composer" onSubmit={onSubmit}>
      <textarea ref={input} rows={1} aria-label={placeholder} placeholder={placeholder} maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) onSubmit(e) }} />
      <Button type="submit" variant="primary" icon={Send} aria-label="Send" loading={busy} disabled={disabled || !value.trim()} />
    </form>
  )
}
