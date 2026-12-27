import { useEffect, useState } from 'react'
import { Building2, Flag, Globe, Package, X } from 'lucide-react'
import { supabase, unwrap } from '../../lib/supabase'
import { errorMessage } from '../../lib/format'
import { REPORT_REASONS } from '../../lib/constants'
import { useAuth } from '../../context/AuthContext'
import { Alert, Button, ChoiceGroup, Input, Modal, Select, Textarea, useToast } from '../ui'

const KINDS = {
  company: { reasons: ['no_show', 'fraud', 'abusive', 'spam', 'other'], placeholder: 'Start typing the name' },
  listing: { reasons: ['misleading', 'fraud', 'stolen_goods', 'data_not_wiped', 'inappropriate', 'spam', 'other'], label: 'Title of the listing', placeholder: 'Start typing the title' },
  website: { reasons: ['bug'] },
}

/**
 * Report a buyer or company, a listing or a website problem to the admins.
 * target: { kind: 'listing' | 'company', id, name } when it is already clear what is reported.
 * side: who is reporting, so the texts name the other one.
 */
export function ReportForm({ target, side = 'seller', onDone, onCancel }) {
  const toast = useToast()
  const [kind, setKind] = useState(target?.kind ?? 'company')
  const [picked, setPicked] = useState(target ?? null)
  const [about, setAbout] = useState('')
  const [reason, setReason] = useState('')
  const [details, setDetails] = useState('')
  const [errors, setErrors] = useState({})
  const [failed, setFailed] = useState(null)
  const [busy, setBusy] = useState(false)
  const website = kind === 'website'
  const other = side === 'buyer' ? 'seller' : 'buyer'
  const fixed = (field) => setErrors((e) => ({ ...e, [field]: undefined }))

  async function submit(e) {
    e.preventDefault()
    const found = {}
    if (!website && !picked && about.trim().length < 2) found.about = 'Tell us who or what you want to report.'
    if (!website && !reason) found.reason = 'Choose a reason.'
    if (details.trim().length < 10) found.details = 'Describe what happened in at least 10 characters.'
    setErrors(found)
    if (Object.keys(found).length) return
    setBusy(true); setFailed(null)
    try {
      unwrap(await supabase.from('reports').insert({
        listing_id: kind === 'listing' ? picked?.id ?? null : null,
        company_id: kind === 'company' ? picked?.id ?? null : null,
        about: website || picked ? null : about.trim(),
        reason: website ? 'bug' : reason,
        details: details.trim(),
      }))
      toast('Report sent. Our team will check it.')
      onDone?.()
    } catch (err) {
      setFailed(errorMessage(err)); setBusy(false)
    }
  }

  return (
    <form className="stack" onSubmit={submit} noValidate>
      {failed && <Alert tone="danger">{failed}</Alert>}
      {!target && (
        <ChoiceGroup label="What is it about?" value={kind} columns="180px"
          onChange={(k) => { setKind(k); setPicked(null); setAbout(''); setReason(''); setErrors({}) }}
          options={[
            { value: 'company', icon: Building2, label: side === 'buyer' ? 'A seller' : 'A buyer or company', desc: side === 'buyer' ? 'For example, a seller who never showed up.' : 'For example, a buyer who never paid.' },
            { value: 'listing', icon: Package, label: 'A listing', desc: 'For example, a fake or wrong offer.' },
            { value: 'website', icon: Globe, label: 'The website', desc: 'Something does not work.' },
          ]} />
      )}
      {!website && (picked
        ? (
          <div className="field">
            <span className="field-label">Reported {kind}</span>
            <div className="picked">
              <strong>{picked.name}</strong>
              {!target && <Button size="sm" variant="ghost" icon={X} aria-label="Choose something else" onClick={() => setPicked(null)} />}
            </div>
          </div>
        )
        : <TargetSearch key={kind} kind={kind} label={KINDS[kind].label ?? `${other === 'buyer' ? 'Buyer or company' : 'Seller'} name`} value={about} onChange={(v) => { setAbout(v); fixed('about') }} onPick={(x) => { setPicked(x); fixed('about') }} error={errors.about} />)}
      {!website && (
        <Select label="Reason" required placeholder="Choose a reason" value={reason} error={errors.reason} onChange={(e) => { setReason(e.target.value); fixed('reason') }}
          options={KINDS[kind].reasons.map((r) => ({ value: r, label: REPORT_REASONS[r] }))} />
      )}
      <Textarea label="What happened?" required rows={4} maxLength={2000} value={details} error={errors.details} onChange={(e) => { setDetails(e.target.value); fixed('details') }}
        hint={website ? 'Which page was it, and what did you expect?' : 'Dates, amounts and names help us.'} />
      <div className="row" style={{ justifyContent: 'flex-end', gap: 8 }}>
        {onCancel && <Button variant="ghost" onClick={onCancel}>Cancel</Button>}
        <Button type="submit" variant="primary" icon={Flag} loading={busy}>Send report</Button>
      </div>
    </form>
  )
}

/** Suggests existing companies or listings. If nothing fits, the typed text is sent instead. */
function TargetSearch({ kind, label, value, onChange, onPick, error }) {
  const { companies } = useAuth()
  const [results, setResults] = useState([])
  const own = companies.map((c) => c.id).join(',')

  useEffect(() => {
    const q = value.trim()
    if (q.length < 2) { setResults([]); return }
    let alive = true
    const timer = setTimeout(async () => {
      const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`
      let query = kind === 'company'
        ? supabase.from('companies').select('id, name, city').ilike('name', like)
        : supabase.from('listings').select('id, title, company:companies(name)').eq('status', 'active').ilike('title', like)
      if (own) query = query.not(kind === 'company' ? 'id' : 'company_id', 'in', `(${own})`)
      const { data } = await query.limit(5)
      if (alive) setResults((data ?? []).map((x) => ({ kind, id: x.id, name: x.name ?? x.title, note: x.city ?? x.company?.name })))
    }, 250)
    return () => { alive = false; clearTimeout(timer) }
  }, [value, kind, own])

  return (
    <div className="stack-sm">
      <Input label={label} required autoComplete="off" maxLength={200} placeholder={KINDS[kind].placeholder} value={value} error={error}
        hint="Choose it from the list. If it isn't there, just type the name." onChange={(e) => onChange(e.target.value)} />
      {results.length > 0 && (
        <ul className="suggestions" aria-label="Matches">
          {results.map((r) => <li key={r.id}><button type="button" onClick={() => onPick(r)}><strong>{r.name}</strong>{r.note && <span className="muted"> · {r.note}</span>}</button></li>)}
        </ul>
      )}
    </div>
  )
}

export function ReportModal({ target, side, onClose }) {
  return (
    <Modal open wide title={target ? `Report this ${target.kind}` : 'Report a problem'} onClose={onClose}>
      <ReportForm target={target} side={side} onDone={onClose} onCancel={onClose} />
    </Modal>
  )
}
