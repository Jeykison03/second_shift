import { useCallback, useEffect, useState } from 'react'
import { Flag, MessageCircle } from 'lucide-react'
import { supabase, unwrap } from '../../lib/supabase'
import { errorMessage, formatDateTime, timeAgo } from '../../lib/format'
import { REPORT_REASONS } from '../../lib/constants'
import { useAuth } from '../../context/AuthContext'
import { Alert, Badge, Button, Card, EmptyState, Spinner } from '../../components/ui'
import { ReportModal } from '../../components/report/ReportForm'
import { openHelpChat } from '../help/HelpChat'
import { PageHeader } from './PageHeader'

const STATUS = {
  open: { label: 'Sent', tone: 'info' },
  reviewing: { label: 'In review', tone: 'warning' },
  resolved: { label: 'Resolved', tone: 'success' },
  dismissed: { label: 'Closed, no action', tone: 'neutral' },
}

export default function ReportsPage({ side = 'seller' }) {
  const { user } = useAuth()
  const [reports, setReports] = useState(null)
  const [error, setError] = useState(null)
  const [adding, setAdding] = useState(false)

  const load = useCallback(async () => {
    try {
      setReports(unwrap(await supabase.from('reports')
        .select('id, reason, details, about, status, admin_notes, created_at, listing:listings(title), company:companies(name)')
        .eq('reporter_id', user.id).order('created_at', { ascending: false }).limit(100)))
      setError(null)
    } catch (e) { setError(errorMessage(e)) }
  }, [user.id])
  useEffect(() => { load() }, [load])

  return (
    <>
      <PageHeader title="Report a problem" description={`Tell us about a ${side === 'buyer' ? 'seller' : 'buyer'}, a listing or something on the website that isn't right.`}
        actions={<Button variant="primary" icon={Flag} onClick={() => setAdding(true)}>New report</Button>} />
      <div className="stack-lg">
        <Card title="Your reports" description="Only you and our team can see them.">
          {error ? <Alert tone="danger" action={<Button size="sm" onClick={load}>Try again</Button>}>{error}</Alert>
            : !reports ? <Spinner center />
            : reports.length === 0 ? <EmptyState icon={Flag} title="No reports yet">Your reports and our answers appear here.</EmptyState>
            : (
              <ul className="report-list">
                {reports.map((r) => (
                  <li key={r.id}>
                    <div className="row-between">
                      <strong>{r.listing?.title ?? r.company?.name ?? r.about ?? 'The website'}</strong>
                      <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                    </div>
                    <span className="small muted" title={formatDateTime(r.created_at)}>{REPORT_REASONS[r.reason]} · {timeAgo(r.created_at)}</span>
                    {r.details && <p className="small report-text">{r.details}</p>}
                    {r.admin_notes && <div className="report-answer"><strong className="small">Our answer</strong><p className="small report-text">{r.admin_notes}</p></div>}
                  </li>
                ))}
              </ul>
            )}
        </Card>
        <div className="row-between help-hint">
          <span className="small">Only have a question? The help chat answers the most common ones right away.</span>
          <Button size="sm" icon={MessageCircle} onClick={openHelpChat}>Open help chat</Button>
        </div>
      </div>
      {adding && <ReportModal side={side} onClose={() => { setAdding(false); load() }} />}
    </>
  )
}
