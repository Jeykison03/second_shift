import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Search } from 'lucide-react'
import { errorMessage } from '../../lib/format'
import { Alert, Button, Card, EmptyState, Input, Modal, Spinner, Textarea, useToast } from '../../components/ui'
import { PAGE_SIZE } from './adminApi'

/** Load data and ignore answers that arrive after the filter already changed. */
export function useLoad(fn, deps) {
  const [state, setState] = useState({ data: null, error: null })
  const latest = useRef(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const load = useCallback(async () => {
    const run = ++latest.current
    try {
      const data = await fn()
      if (run === latest.current) setState({ data, error: null })
    } catch (e) {
      if (run === latest.current) setState((s) => ({ ...s, error: errorMessage(e) }))
    }
  }, deps)
  useEffect(() => { load(); return () => { latest.current++ } }, [load])
  return { ...state, reload: load }
}

/** Filter, search and page number live in the URL, so back and links from the overview work. */
export function useFilters(defaultFilter) {
  const [params, setParams] = useSearchParams()
  const set = useCallback((patch) => setParams((prev) => {
    const next = new URLSearchParams(prev)
    if ('filter' in patch || 'q' in patch) next.delete('page')
    for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k) }
    return next
  }, { replace: true }), [setParams])
  return {
    filter: params.get('filter') ?? defaultFilter,
    search: params.get('q') ?? '',
    n: Math.max(0, (Number.parseInt(params.get('page'), 10) || 1) - 1),
    company: params.get('company') ?? '',
    open: params.get('open') ?? '',
    set,
  }
}

function SearchBox({ value, onChange, placeholder }) {
  const [text, setText] = useState(value)
  useEffect(() => {
    if (text === value) return
    const t = setTimeout(() => onChange(text), 300)
    return () => clearTimeout(t)
  }, [text, value, onChange])
  return <Input type="search" aria-label={placeholder} placeholder={placeholder} prefix={<Search size={16} />} value={text} onChange={(e) => setText(e.target.value)} />
}

/** Card with filter chips, search, table and paging. columns: ['Name', …]; children: <tr> rows. */
export function DataTable({ label, filters, state, searchPlaceholder, query, columns, empty, renderRow }) {
  const { data, error } = query
  const { set } = state
  const onSearch = useCallback((q) => set({ q }), [set])
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE))
  return (
    <Card bodyClassName="flush" style={{ overflow: 'hidden' }}>
      {(filters || searchPlaceholder) && (
        <div className="table-tools">
          <div className="chips" role="group" aria-label="Filter">
            {filters?.map((f) => (
              <button key={f.key} type="button" aria-pressed={state.filter === f.key} className={`chip ${state.filter === f.key ? 'is-active' : ''}`} onClick={() => set({ filter: f.key })}>
                {f.label}
              </button>
            ))}
          </div>
          {searchPlaceholder && <div className="table-search"><SearchBox value={state.search} onChange={onSearch} placeholder={searchPlaceholder} /></div>}
        </div>
      )}
      {error && <div style={{ padding: 16 }}><Alert tone="danger" title="Could not load this list" action={<Button size="sm" onClick={query.reload}>Try again</Button>}>{error}</Alert></div>}
      {!data ? !error && <Spinner center /> : data.rows.length === 0 ? <EmptyState icon={empty.icon} title={empty.title}>{empty.text}</EmptyState> : (
        <table className="data-table" aria-label={label}>
          <thead><tr>{columns.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>{data.rows.map(renderRow)}</tbody>
        </table>
      )}
      {data?.total > PAGE_SIZE && (
        <div className="table-pager">
          <span className="small muted">{state.n * PAGE_SIZE + 1}–{Math.min(data.total, (state.n + 1) * PAGE_SIZE)} of {data.total}</span>
          <div className="row" style={{ gap: 8 }}>
            <Button size="sm" icon={ChevronLeft} aria-label="Previous page" disabled={state.n === 0} onClick={() => set({ page: String(state.n) })} />
            <Button size="sm" icon={ChevronRight} aria-label="Next page" disabled={state.n + 1 >= pages} onClick={() => set({ page: String(state.n + 2) })} />
          </div>
        </div>
      )}
    </Card>
  )
}

/** Runs an action, shows a toast, and reports whether it worked. */
export function useAction() {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const run = async (fn, success) => {
    setBusy(true)
    try { await fn(); toast(success); return true } catch (e) { toast(errorMessage(e), 'error'); return false } finally { setBusy(false) }
  }
  return [run, busy]
}

/** Asks for a reason before a serious action. The other person sees this text. */
export function ReasonDialog({ title, intro, presets = [], confirmLabel, icon, onConfirm, onClose }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  async function confirm() {
    setBusy(true)
    if (!(await onConfirm(reason.trim()))) setBusy(false)
  }
  return (
    <Modal open title={title} onClose={onClose}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="danger" icon={icon} loading={busy} disabled={reason.trim().length < 3} onClick={confirm}>{confirmLabel}</Button>
      </>}>
      <div className="stack">
        <p>{intro}</p>
        <ReasonField presets={presets} value={reason} onChange={setReason} />
      </div>
    </Modal>
  )
}

export function ReasonField({ presets, value, onChange, label = 'Reason', hint = 'They will see this text.' }) {
  return (
    <div className="stack-sm">
      <Textarea label={label} rows={3} maxLength={500} hint={hint} value={value} onChange={(e) => onChange(e.target.value)} />
      <div className="reason-presets">
        {presets.map((p) => <button key={p} type="button" className={value === p ? 'is-active' : ''} onClick={() => onChange(p)}>{p}</button>)}
      </div>
    </div>
  )
}

export function Facts({ rows }) {
  const shown = rows.filter(Boolean)
  return (
    <dl className="kv">
      {shown.map(([k, v]) => [<dt key={`${k}-t`}>{k}</dt>, <dd key={`${k}-d`}>{v || <span className="muted">Not given</span>}</dd>])}
    </dl>
  )
}

/** Links typed by users: only open real web addresses. */
export function WebLink({ url }) {
  if (!url) return null
  const href = /^https?:\/\//i.test(url) ? url : `https://${url}`
  return <a href={href} target="_blank" rel="noopener noreferrer nofollow">{url}</a>
}
