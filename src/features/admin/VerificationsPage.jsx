import { useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { BadgeCheck, CircleCheck, ExternalLink, FileText, XCircle } from 'lucide-react'
import { errorMessage, formatDateTime, timeAgo } from '../../lib/format'
import { signedUrl } from '../../lib/storage'
import { BUCKETS, COMPANY_TYPES, VERIFICATION_DOC_TYPES } from '../../lib/constants'
import { Alert, Button, Modal, Spinner, VerifiedBadge } from '../../components/ui'
import { PageHeader } from '../seller/PageHeader'
import { listVerifications, reviewVerification } from './adminApi'
import { REJECT_REASONS } from './constants'
import { DataTable, Facts, ReasonField, WebLink, useAction, useFilters, useLoad } from './parts'

const FILTERS = [
  { key: 'pending', label: 'Waiting' }, { key: 'verified', label: 'Approved' },
  { key: 'rejected', label: 'Rejected' }, { key: 'all', label: 'All' },
]
const docLabel = (v) => VERIFICATION_DOC_TYPES.find((d) => d.value === v)?.label ?? 'Document'

export default function VerificationsPage() {
  const state = useFilters('pending')
  const { reload: reloadStats } = useOutletContext()
  const query = useLoad(() => listVerifications({ status: state.filter, n: state.n }), [state.filter, state.n])
  const selected = query.data?.rows.find((v) => v.id === state.open)
  const close = () => state.set({ open: '' })

  return (
    <>
      <PageHeader title="Verifications" description="Compare the company details with the uploaded document, then approve or reject." />
      <DataTable label="Verification requests" filters={FILTERS} state={state} query={query}
        columns={['Company', 'Registration', 'Document', 'Submitted', 'Status']}
        empty={{ icon: CircleCheck, title: state.filter === 'pending' ? 'No requests waiting' : 'Nothing here', text: 'Requests appear here when a seller submits their documents.' }}
        renderRow={(v) => (
          <tr key={v.id}>
            <td data-label="Company"><button type="button" className="cell-link" onClick={() => state.set({ open: v.id })}>{v.company?.name}</button><small>{v.company?.city}</small></td>
            <td data-label="Registration">{v.registration_number}</td>
            <td data-label="Document">{docLabel(v.document_type)}</td>
            <td data-label="Submitted" className="nowrap" title={formatDateTime(v.created_at)}>{timeAgo(v.created_at)}</td>
            <td data-label="Status"><VerifiedBadge status={v.status} /></td>
          </tr>
        )} />
      {selected && <ReviewDialog key={selected.id} v={selected} onClose={close} onDone={() => { close(); query.reload(); reloadStats() }} />}
    </>
  )
}

function ReviewDialog({ v, onClose, onDone }) {
  const c = v.company ?? {}
  const [rejecting, setRejecting] = useState(false)
  const [note, setNote] = useState('')
  const [run, busy] = useAction()
  const pending = v.status === 'pending'

  async function decide(approve) {
    if (await run(() => reviewVerification(v.id, approve, approve ? '' : note), approve ? `${c.name} is now verified` : 'Rejected. The company sees your reason.')) onDone()
  }

  return (
    <Modal open size="xl" title={c.name ?? 'Verification'} onClose={onClose}
      footer={pending && (rejecting ? <>
        <Button variant="ghost" onClick={() => setRejecting(false)}>Back</Button>
        <Button variant="danger" icon={XCircle} loading={busy} disabled={note.trim().length < 3} onClick={() => decide(false)}>Reject verification</Button>
      </> : <>
        <Button variant="danger" icon={XCircle} disabled={busy} onClick={() => setRejecting(true)}>Reject…</Button>
        <Button variant="primary" icon={BadgeCheck} loading={busy} onClick={() => decide(true)}>Approve company</Button>
      </>)}>
      <div className="review">
        <div className="stack-lg">
          {rejecting && <ReasonField label="Why are you rejecting it?" hint="The company sees this text and can submit again." presets={REJECT_REASONS} value={note} onChange={setNote} />}
          {!pending && (
            <Alert tone={v.status === 'verified' ? 'success' : 'danger'} title={v.status === 'verified' ? 'Approved' : 'Rejected'}>
              {v.reviewed_at && formatDateTime(v.reviewed_at)}{v.reviewer_notes && <div>{v.reviewer_notes}</div>}
            </Alert>
          )}
          <section className="stack-sm">
            <h4>Check against the document</h4>
            <Facts rows={[
              ['Company name', c.name], ['Legal name', c.legal_name], ['BR number', v.registration_number],
              ['TIN', v.tax_id], ['VAT number', v.vat_id],
              ['Address', [c.street, c.postal_code, c.city, c.region].filter(Boolean).join(', ')],
            ]} />
          </section>
          <section className="stack-sm">
            <h4>Company</h4>
            <Facts rows={[
              ['Type', COMPANY_TYPES.find((t) => t.value === c.company_type)?.label], ['Industry', c.industry], ['Size', c.company_size && `${c.company_size} people`],
              ['Contact', [c.contact_person, c.contact_position].filter(Boolean).join(', ')],
              ['Email', c.contact_email], ['Phone', c.contact_phone], ['Website', c.website && <WebLink key="w" url={c.website} />],
              ['Submitted by', v.submitter?.full_name], ['Submitted', formatDateTime(v.created_at)],
            ]} />
          </section>
        </div>
        <DocumentPreview path={v.document_path} label={docLabel(v.document_type)} />
      </div>
    </Modal>
  )
}

/** Private file: opened with a link that expires after 10 minutes. */
function DocumentPreview({ path, label }) {
  const [url, setUrl] = useState(null)
  const [error, setError] = useState(null)
  useEffect(() => {
    if (!path) return
    let alive = true
    signedUrl(BUCKETS.verificationDocs, path, 600).then((u) => alive && setUrl(u)).catch((e) => alive && setError(errorMessage(e)))
    return () => { alive = false }
  }, [path])
  const pdf = /\.pdf$/i.test(path ?? '')
  return (
    <section className="stack-sm">
      <div className="row-between">
        <h4>{label}</h4>
        {url && <a className="small row" style={{ gap: 4 }} href={url} target="_blank" rel="noopener noreferrer">Open in new tab<ExternalLink size={14} /></a>}
      </div>
      <div className="doc-preview">
        {!path ? <span className="muted row"><FileText size={20} />No document uploaded</span>
          : error ? <Alert tone="danger" title="Could not open the document">{error}</Alert>
            : !url ? <Spinner />
              : pdf ? <iframe src={url} title={label} /> : <img src={url} alt={label} />}
      </div>
    </section>
  )
}
