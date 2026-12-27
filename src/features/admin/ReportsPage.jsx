import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Check, CircleCheck, Eye, Trash2 } from 'lucide-react'
import { formatDateTime, timeAgo } from '../../lib/format'
import { ListingDetailsModal } from '../../components/listing/ListingDetailsModal'
import { Alert, Badge, Button, Modal, StatusBadge, Textarea } from '../../components/ui'
import { PageHeader } from '../seller/PageHeader'
import { countOtherReports, listReports, removeListing, updateReport } from './adminApi'
import { REPORT_REASONS } from '../../lib/constants'
import { REMOVE_REASONS, REPORT_STATUS } from './constants'
import { DataTable, Facts, ReasonDialog, useAction, useFilters, useLoad } from './parts'

const FILTERS = [
  { key: 'open', label: 'To do' }, { key: 'resolved', label: 'Resolved' },
  { key: 'dismissed', label: 'Dismissed' }, { key: 'all', label: 'All' },
]
const targetName = (r) => r.listing?.title ?? r.company?.name ?? r.about ?? 'The website'

export default function ReportsPage() {
  const state = useFilters('open')
  const { reload: reloadStats } = useOutletContext()
  const query = useLoad(() => listReports({ status: state.filter, n: state.n }), [state.filter, state.n])
  const [view, setView] = useState('report') // 'report' | 'listing' | 'remove': one dialog at a time
  const [run] = useAction()
  const selected = query.data?.rows.find((r) => r.id === state.open)
  const close = () => { state.set({ open: '' }); setView('report') }
  const refresh = () => { query.reload(); reloadStats() }

  async function removeAndResolve(reason) {
    const ok = await run(async () => {
      await removeListing(selected.listing.id, reason)
      await updateReport(selected.id, 'resolved', 'We removed the listing.')
    }, 'Listing removed and report resolved')
    refresh()
    if (ok) close()
    return ok
  }

  return (
    <>
      <PageHeader title="Reports" description="Buyers, companies, listings and website problems that users reported." />
      <DataTable label="Reports" filters={FILTERS} state={state} query={query}
        columns={['Reported', 'Reason', 'Reported by', 'Received', 'Status']}
        empty={{ icon: CircleCheck, title: state.filter === 'open' ? 'No open reports' : 'Nothing here', text: 'Reports from users appear here.' }}
        renderRow={(r) => (
          <tr key={r.id}>
            <td data-label="Reported"><button type="button" className="cell-link" onClick={() => state.set({ open: r.id })}>{targetName(r)}</button><small>{r.listing ? `Listing by ${r.listing.company?.name}` : r.company ? 'Company' : r.about ? 'Name typed by the user' : 'Technical problem'}</small></td>
            <td data-label="Reason">{REPORT_REASONS[r.reason]}</td>
            <td data-label="Reported by">{r.reporter?.full_name ?? 'Deleted user'}</td>
            <td data-label="Received" className="nowrap" title={formatDateTime(r.created_at)}>{timeAgo(r.created_at)}</td>
            <td data-label="Status"><Badge tone={REPORT_STATUS[r.status].tone}>{REPORT_STATUS[r.status].label}</Badge></td>
          </tr>
        )} />
      {selected && view === 'report' && <ReportDialog key={selected.id} r={selected} onClose={close} onView={setView} onChanged={refresh} />}
      {selected?.listing && view === 'listing' && <ListingDetailsModal listingId={selected.listing.id} onClose={() => setView('report')} />}
      {selected?.listing && view === 'remove' && (
        <ReasonDialog title="Remove this listing?" icon={Trash2} confirmLabel="Remove and resolve" presets={REMOVE_REASONS}
          intro={<>“{selected.listing.title}” disappears for buyers and the seller can't publish it again. You can restore it later.</>}
          onConfirm={removeAndResolve} onClose={() => setView('report')} />
      )}
    </>
  )
}

function ReportDialog({ r, onClose, onView, onChanged }) {
  const [note, setNote] = useState(r.admin_notes ?? '')
  const [run, busy] = useAction()
  const others = useLoad(() => countOtherReports(r), [r.id])
  const done = r.status === 'resolved' || r.status === 'dismissed'
  const company = r.listing?.company ?? r.company

  async function setStatus(status, message) {
    if (!(await run(() => updateReport(r.id, status, note), message))) return
    onChanged()
    if (status !== 'reviewing') onClose()
  }

  return (
    <Modal open wide title={REPORT_REASONS[r.reason]} onClose={onClose}
      footer={done
        ? <Button loading={busy} onClick={() => setStatus('reviewing', 'Report reopened')}>Reopen report</Button>
        : <>
          {r.status === 'open' && <Button variant="ghost" disabled={busy} onClick={() => setStatus('reviewing', 'Marked as in review')}>Mark as in review</Button>}
          <Button disabled={busy} onClick={() => setStatus('dismissed', 'Report dismissed')}>Dismiss</Button>
          <Button variant="primary" icon={Check} disabled={busy} onClick={() => setStatus('resolved', 'Report resolved')}>Resolve</Button>
        </>}>
      <div className="stack-lg">
        {others.data > 0 && <Alert tone="warning">There {others.data === 1 ? 'is 1 other report' : `are ${others.data} other reports`} about the same {r.listing_id ? 'listing' : 'company'}.</Alert>}
        <div className="report-target">
          <div style={{ minWidth: 0 }}>
            <strong>{targetName(r)}</strong>
            <div className="row small muted" style={{ gap: 8 }}>{r.listing && <StatusBadge status={r.listing.status} />}{company?.name}</div>
          </div>
          <div className="row" style={{ gap: 8 }}>
            {r.listing && <Button size="sm" icon={Eye} onClick={() => onView('listing')}>View listing</Button>}
            {company && <Button size="sm" to={`/admin/companies?open=${company.id}`}>View company</Button>}
            {r.listing && r.listing.status !== 'removed' && !done && <Button size="sm" variant="danger" icon={Trash2} onClick={() => onView('remove')}>Remove listing…</Button>}
          </div>
        </div>
        <section className="stack-sm">
          <h4>What the user wrote</h4>
          <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{r.details || <span className="muted">No extra details.</span>}</p>
        </section>
        <Facts rows={[['Reported by', r.reporter?.full_name], ['Received', formatDateTime(r.created_at)], r.resolved_at && ['Closed', formatDateTime(r.resolved_at)]]} />
        <Textarea label="Your answer" rows={3} maxLength={1000} hint="Optional. The person who reported can read it." value={note} onChange={(e) => setNote(e.target.value)} disabled={done} />
      </div>
    </Modal>
  )
}
