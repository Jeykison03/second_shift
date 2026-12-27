import { History } from 'lucide-react'
import { formatDateTime, timeAgo } from '../../lib/format'
import { PageHeader } from '../seller/PageHeader'
import { listActivity } from './adminApi'
import { ACTIONS } from './constants'
import { DataTable, useFilters, useLoad } from './parts'

export default function ActivityPage() {
  const state = useFilters('all')
  const query = useLoad(() => listActivity({ n: state.n }), [state.n])
  return (
    <>
      <PageHeader title="Activity log" description="Every admin decision, with who made it and why. Entries can't be edited." />
      <DataTable label="Activity log" state={state} query={query} columns={['What happened', 'Reason or note', 'When']}
        empty={{ icon: History, title: 'No activity yet', text: 'Approvals, removals and suspensions are recorded here.' }}
        renderRow={(a) => (
          <tr key={a.id}>
            <td data-label="What happened"><Sentence a={a} /></td>
            <td data-label="Note" className="muted">{a.note || '–'}</td>
            <td data-label="When" className="nowrap" title={formatDateTime(a.created_at)}>{timeAgo(a.created_at)}</td>
          </tr>
        )} />
    </>
  )
}

function Sentence({ a }) {
  return <span>{a.admin?.full_name ?? 'A former admin'} {ACTIONS[a.action]?.label ?? a.action} <strong>{a.target_label ?? 'a deleted entry'}</strong></span>
}

export function ActivityList({ rows }) {
  return (
    <ul className="activity">
      {rows.map((a) => (
        <li key={a.id}><span className={`activity-dot tone-${ACTIONS[a.action]?.tone}`} aria-hidden /><Sentence a={a} /><span className="xs muted nowrap">{timeAgo(a.created_at)}</span></li>
      ))}
    </ul>
  )
}
