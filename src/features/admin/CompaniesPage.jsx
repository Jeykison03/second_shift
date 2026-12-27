import { useState } from 'react'
import { Building2, ShieldOff } from 'lucide-react'
import { formatDateTime, timeAgo } from '../../lib/format'
import { publicUrl } from '../../lib/storage'
import { BUCKETS, COMPANY_TYPES } from '../../lib/constants'
import { Alert, Button, Modal, Spinner, VerifiedBadge } from '../../components/ui'
import { PageHeader } from '../seller/PageHeader'
import { getCompany, listCompanies, revokeVerification } from './adminApi'
import { DataTable, Facts, ReasonDialog, WebLink, useAction, useFilters, useLoad } from './parts'

const FILTERS = [
  { key: 'all', label: 'All' }, { key: 'verified', label: 'Verified' }, { key: 'pending', label: 'In review' },
  { key: 'unverified', label: 'Not verified' }, { key: 'rejected', label: 'Rejected' },
]
const place = (c) => [c.city, c.region].filter(Boolean).join(', ')

export default function CompaniesPage() {
  const state = useFilters('all')
  const query = useLoad(() => listCompanies({ search: state.search, filter: state.filter, n: state.n }), [state.search, state.filter, state.n])
  return (
    <>
      <PageHeader title="Companies" description="Company profiles, their team and verification status." />
      <DataTable label="Companies" filters={FILTERS} state={state} query={query} searchPlaceholder="Company name"
        columns={['Company', 'Location', 'Listings', 'Joined', 'Verification']}
        empty={{ icon: Building2, title: 'No companies found', text: 'Try another search or filter.' }}
        renderRow={(c) => (
          <tr key={c.id}>
            <td data-label="Company">
              <div className="person"><Logo c={c} />
                <div><button type="button" className="cell-link" onClick={() => state.set({ open: c.id })}>{c.name}</button><small>{c.contact_email}</small></div></div>
            </td>
            <td data-label="Location">{place(c) || <span className="muted">Not given</span>}</td>
            <td data-label="Listings">{c.listings?.[0]?.count ?? 0}</td>
            <td data-label="Joined" className="nowrap" title={formatDateTime(c.created_at)}>{timeAgo(c.created_at)}</td>
            <td data-label="Verification"><VerifiedBadge status={c.verification_status} /></td>
          </tr>
        )} />
      {state.open && <CompanyDialog key={state.open} id={state.open} onClose={() => state.set({ open: '' })} onChanged={query.reload} />}
    </>
  )
}

function Logo({ c }) {
  const src = publicUrl(BUCKETS.companyLogos, c.logo_path)
  return <span className="company-logo" aria-hidden>{src ? <img src={src} alt="" /> : <Building2 size={18} />}</span>
}

function CompanyDialog({ id, onClose, onChanged }) {
  const { data, error } = useLoad(() => getCompany(id), [id])
  const [revoking, setRevoking] = useState(false)
  const [run] = useAction()
  const c = data?.company
  const count = c?.listings?.[0]?.count ?? 0
  const pending = data?.verifications.find((v) => v.status === 'pending')

  async function revoke(reason) {
    const ok = await run(() => revokeVerification(id, reason), `${c.name} is no longer verified`)
    if (ok) { onChanged(); onClose() }
    return ok
  }

  if (revoking) {
    return <ReasonDialog title={`Take the verified badge from ${c.name}?`} icon={ShieldOff} confirmLabel="Remove badge"
      intro="The badge disappears from all their listings. They can submit new documents."
      onConfirm={revoke} onClose={() => setRevoking(false)} />
  }
  return (
    <Modal open wide title={c?.name ?? 'Company'} onClose={onClose}
      footer={c && <>
        {c.verification_status === 'verified' && <Button variant="danger" icon={ShieldOff} onClick={() => setRevoking(true)}>Remove badge…</Button>}
        {count > 0 && <Button to={`/admin/listings?company=${c.id}`}>See {count} listing{count === 1 ? '' : 's'}</Button>}
        {pending && <Button variant="primary" to={`/admin/verifications?open=${pending.id}`}>Review documents</Button>}
      </>}>
      {error ? <Alert tone="danger" title="Could not load this company">{error}</Alert> : !c ? <Spinner center /> : (
        <div className="stack-lg">
          <div><VerifiedBadge status={c.verification_status} /></div>
          {c.description && <p style={{ overflowWrap: 'anywhere' }}>{c.description}</p>}
          <Facts rows={[
            ['Legal name', c.legal_name], ['Type', COMPANY_TYPES.find((t) => t.value === c.company_type)?.label], ['Industry', c.industry],
            ['Address', [c.street, c.postal_code, place(c)].filter(Boolean).join(', ')],
            ['Contact', [c.contact_person, c.contact_position].filter(Boolean).join(', ')],
            ['Email', c.contact_email], ['Phone', c.contact_phone], ['Website', c.website && <WebLink key="w" url={c.website} />], ['Joined', formatDateTime(c.created_at)],
          ]} />
          <section className="stack-sm">
            <h4>Team</h4>
            {data.members.map((m) => (
              <div key={m.user_id} className="report-target">
                <div><strong>{m.person?.full_name ?? 'Unknown'}</strong><div className="small muted" style={{ textTransform: 'capitalize' }}>{m.role}</div></div>
                {m.person?.full_name && <Button size="sm" to={`/admin/users?q=${encodeURIComponent(m.person.full_name)}`}>Find user</Button>}
              </div>
            ))}
          </section>
        </div>
      )}
    </Modal>
  )
}
