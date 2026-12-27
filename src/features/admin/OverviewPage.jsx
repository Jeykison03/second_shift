import { Link, useOutletContext } from 'react-router-dom'
import { ChevronRight, CircleCheck, Flag, MessageCircle, ShieldCheck } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { timeAgo } from '../../lib/format'
import { Alert, Button, Card, EmptyState, Spinner } from '../../components/ui'
import { PageHeader } from '../seller/PageHeader'
import { listActivity, listChats, listReports, listVerifications } from './adminApi'
import { ActivityList } from './ActivityPage'
import { REPORT_REASONS } from '../../lib/constants'
import { useLoad } from './parts'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export default function OverviewPage() {
  const { profile } = useAuth()
  const { data: stats, error: statsError, reload } = useOutletContext()
  const queue = useLoad(async () => {
    const [v, r, c] = await Promise.all([listVerifications({ status: 'pending' }), listReports({ status: 'open' }), listChats({ status: 'waiting' })])
    const items = [
      ...v.rows.map((x) => ({ id: x.id, at: x.created_at, icon: ShieldCheck, title: x.company?.name, text: 'Wants to become a verified seller', to: `/admin/verifications?open=${x.id}` })),
      ...r.rows.map((x) => ({ id: x.id, at: x.created_at, icon: Flag, danger: true, title: x.listing?.title ?? x.company?.name ?? x.about ?? 'The website', text: `Reported: ${REPORT_REASONS[x.reason]}`, to: `/admin/reports?open=${x.id}` })),
      ...c.rows.map((x) => ({ id: x.user_id, at: x.last_message_at, icon: MessageCircle, title: x.person?.full_name || 'No name', text: `Asks: ${x.last_message}`, to: `/admin/chats?open=${x.user_id}` })),
    ].sort((a, b) => new Date(a.at) - new Date(b.at))
    return { items: items.slice(0, 8), total: v.total + r.total + c.total }
  }, [])
  const activity = useLoad(() => listActivity({ size: 6 }), [])
  const first = profile?.full_name?.split(' ')[0]
  const waiting = queue.data?.total

  return (
    <>
      <PageHeader title={first ? `Hello, ${first}` : 'Overview'}
        description={waiting === undefined ? 'What needs a decision, and how the marketplace is doing.' : waiting === 0 ? 'Nothing is waiting for you.' : `${waiting} ${waiting === 1 ? 'item needs' : 'items need'} your attention.`} />
      {(statsError || queue.error) && (
        <div style={{ marginBottom: 20 }}>
          <Alert tone="danger" title="Could not load the overview" action={<Button size="sm" onClick={() => { reload(); queue.reload(); activity.reload() }}>Try again</Button>}>{statsError || queue.error}</Alert>
        </div>
      )}
      <div className="admin-overview">
        <Card title="Waiting for you" description="Oldest first" bodyClassName="flush" style={{ overflow: 'hidden' }}>
          {!queue.data ? !queue.error && <Spinner center /> : queue.data.items.length === 0 ? (
            <EmptyState icon={CircleCheck} title="All caught up">New verification requests, reports and chats appear here.</EmptyState>
          ) : (
            <ul className="queue">
              {queue.data.items.map(({ id, at, icon: Icon, danger, title, text, to }) => (
                <li key={id}><Link to={to}>
                  <span className={`queue-icon ${danger ? 'is-danger' : ''}`}><Icon aria-hidden /></span>
                  <span className="queue-text"><strong>{title}</strong><span>{text}</span></span>
                  <span className="xs muted nowrap">{timeAgo(at)}</span><ChevronRight size={18} aria-hidden />
                </Link></li>
              ))}
            </ul>
          )}
        </Card>

        <Card title="Marketplace">
          {!stats ? !statsError && <Spinner center /> : (
            <div className="figures">
              <Figure to="/admin/users" value={stats.users} label="users" note={`${plural(stats.sellers, 'seller')}, ${plural(stats.buyers, 'buyer')}`} />
              <Figure to="/admin/users" value={stats.new_users} label="joined this week" />
              <Figure to="/admin/companies?filter=verified" value={stats.verified_companies} label="verified companies" note={`of ${stats.companies}`} />
              <Figure to="/admin/listings?filter=active" value={stats.active_listings} label="active listings" note={`${plural(stats.active_auctions, 'running auction')}`} />
              <Figure to="/admin/listings?filter=removed" value={stats.removed_listings} label="removed listings" />
              <Figure to="/admin/users?filter=suspended" value={stats.suspended} label="suspended users" />
            </div>
          )}
        </Card>
      </div>
      <Card title="Latest admin activity" action={<Button size="sm" variant="ghost" to="/admin/activity">See all</Button>} style={{ marginTop: 24 }}>
        {!activity.data ? !activity.error && <Spinner center /> : activity.data.rows.length ? <ActivityList rows={activity.data.rows} />
          : <p className="muted small">Approvals, removals and suspensions are recorded here.</p>}
      </Card>
    </>
  )
}

function Figure({ value, label, note, to }) {
  return (
    <Link to={to} className="figure">
      <strong>{value}</strong><span>{label}{note && <small>{note}</small>}</span>
    </Link>
  )
}
