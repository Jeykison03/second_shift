import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Ban, RotateCcw, Users } from 'lucide-react'
import { formatDateTime, initials, timeAgo } from '../../lib/format'
import { Alert, Badge, Button, Modal, VerifiedBadge } from '../../components/ui'
import { PageHeader } from '../seller/PageHeader'
import { listUsers, reactivateUser, suspendUser } from './adminApi'
import { SUSPEND_REASONS } from './constants'
import { DataTable, Facts, ReasonDialog, useAction, useFilters, useLoad } from './parts'

const FILTERS = [
  { key: 'all', label: 'All' }, { key: 'seller', label: 'Sellers' }, { key: 'buyer', label: 'Buyers' },
  { key: 'suspended', label: 'Suspended' }, { key: 'admin', label: 'Admins' },
]

export default function UsersPage() {
  const state = useFilters('all')
  const { reload: reloadStats } = useOutletContext()
  const query = useLoad(() => listUsers({ search: state.search, filter: state.filter, n: state.n }), [state.search, state.filter, state.n])
  const [suspending, setSuspending] = useState(false)
  const [run, busy] = useAction()
  const u = query.data?.rows.find((x) => x.id === state.open)
  const close = () => { state.set({ open: '' }); setSuspending(false) }
  const refresh = () => { query.reload(); reloadStats() }

  async function suspend(reason) {
    const ok = await run(() => suspendUser(u.id, reason), `${u.full_name || u.email} is suspended`)
    if (ok) { close(); refresh() }
    return ok
  }
  async function reactivate() {
    if (await run(() => reactivateUser(u.id), `${u.full_name || u.email} can use SecondShift again`)) { close(); refresh() }
  }

  return (
    <>
      <PageHeader title="Users" description="Everyone with a SecondShift account." />
      <DataTable label="Users" filters={FILTERS} state={state} query={query} searchPlaceholder="Name, email or company"
        columns={['Name', 'Company', 'Account', 'Joined', 'Last login']}
        empty={{ icon: Users, title: 'No users found', text: 'Try another search or filter.' }}
        renderRow={(x) => (
          <tr key={x.id}>
            <td data-label="Name">
              <div className="person"><span className="avatar" aria-hidden>{initials(x.full_name || x.email)}</span>
                <div><button type="button" className="cell-link" onClick={() => state.set({ open: x.id })}>{x.full_name || x.email}</button><small>{x.email}</small></div></div>
            </td>
            <td data-label="Company">{x.companies.map((c) => c.name).join(', ') || <span className="muted">{x.is_admin ? 'SecondShift' : 'Private person'}</span>}</td>
            <td data-label="Account"><AccountBadges u={x} /></td>
            <td data-label="Joined" className="nowrap" title={formatDateTime(x.created_at)}>{timeAgo(x.created_at)}</td>
            <td data-label="Last login" className="nowrap">{x.last_sign_in_at ? timeAgo(x.last_sign_in_at) : 'Never'}</td>
          </tr>
        )} />

      {u && !suspending && (
        <Modal open title={u.full_name || u.email} onClose={close}
          footer={u.is_admin ? null : u.suspended_at
            ? <Button variant="primary" icon={RotateCcw} loading={busy} onClick={reactivate}>Reactivate user</Button>
            : <Button variant="danger" icon={Ban} onClick={() => setSuspending(true)}>Suspend user…</Button>}>
          <div className="stack-lg">
            {u.suspended_at && <Alert tone="danger" title={`Suspended ${timeAgo(u.suspended_at)}`}>{u.suspended_reason}</Alert>}
            <div className="row" style={{ gap: 8 }}><AccountBadges u={u} /></div>
            <Facts rows={[
              ['Email', u.email], ['Email confirmed', u.email_confirmed ? 'Yes' : 'No'], ['Phone', u.phone],
              ['Joined', formatDateTime(u.created_at)], ['Last login', u.last_sign_in_at ? formatDateTime(u.last_sign_in_at) : 'Never'],
            ]} />
            {u.companies.length > 0 && (
              <section className="stack-sm">
                <h4>Companies</h4>
                {u.companies.map((c) => (
                  <div key={c.id} className="report-target">
                    <div><strong>{c.name}</strong><div className="small muted" style={{ textTransform: 'capitalize' }}>{c.role}</div></div>
                    <div className="row" style={{ gap: 8 }}><VerifiedBadge status={c.verification_status} /><Button size="sm" to={`/admin/companies?open=${c.id}`}>View</Button></div>
                  </div>
                ))}
              </section>
            )}
            {u.is_admin && <p className="small muted">Admins can't be suspended here.</p>}
          </div>
        </Modal>
      )}
      {u && suspending && (
        <ReasonDialog title={`Suspend ${u.full_name || u.email}?`} icon={Ban} confirmLabel="Suspend user" presets={SUSPEND_REASONS}
          intro="They can still log in and read the reason, but can't sell, buy, bid or send messages. Active listings of companies they own are paused."
          onConfirm={suspend} onClose={() => setSuspending(false)} />
      )}
    </>
  )
}

function AccountBadges({ u }) {
  return (
    <span className="row" style={{ gap: 6 }}>
      {u.is_admin ? <Badge tone="brand">Admin</Badge> : <Badge>{u.account_type === 'seller' ? 'Seller' : 'Buyer'}</Badge>}
      {u.suspended_at && <Badge tone="danger">Suspended</Badge>}
      {!u.email_confirmed && <Badge tone="warning">Email not confirmed</Badge>}
    </span>
  )
}
