import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Building2, CalendarDays, Flag, Globe, MapPin, Package, Store } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { errorMessage, initials, timeAgo } from '../../lib/format'
import { publicUrl } from '../../lib/storage'
import { BUCKETS } from '../../lib/constants'
import { Alert, Badge, Button, Card, EmptyState, Spinner, VerifiedBadge } from '../../components/ui'
import { ReportModal } from '../../components/report/ReportForm'
import { Stars } from '../trade/Rating'
import { getProfile } from './buyerApi'
import { ListingCard } from './ListingCard'

/** Profile with ratings. side: who is looking, so buyers see a seller with listings and sellers see a buyer. */
export default function SellerPage({ side = 'buyer' }) {
  const selling = side === 'buyer'
  const { id } = useParams()
  const { user, companies } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [reporting, setReporting] = useState(false)
  useEffect(() => { setData(null); setError(null); getProfile(id, selling).then(setData, (e) => setError(errorMessage(e))) }, [id, selling])

  if (error) return <Alert tone="danger">{error}</Alert>
  if (!data) return <Spinner center />
  const { company: c, rating, reviews, listings } = data
  if (!c) return <EmptyState icon={Store} title={selling ? 'Seller not found' : 'Buyer not found'} action={<Button to={selling ? '/buyer' : '/seller/messages'}>{selling ? 'Browse devices' : 'Orders & messages'}</Button>} />
  const logo = publicUrl(BUCKETS.companyLogos, c.logo_path)
  const site = c.website && (/^https?:\/\//i.test(c.website) ? c.website : `https://${c.website}`)

  return (
    <div className="stack-lg">
      <section className="seller-head">
        <span className="avatar">{logo ? <img src={logo} alt="" /> : initials(c.name)}</span>
        <div className="stack-sm">
          <h1>{c.name}</h1>
          <div className="row" style={{ gap: 12 }}>
            {!selling && <Badge tone="neutral">{c.is_personal ? 'Private buyer' : 'Buyer'}</Badge>}
            <VerifiedBadge status={c.verification_status} showUnverified={false} />
            {rating ? <span className="row small" style={{ gap: 6 }}><Stars value={rating.avg_rating} /><strong>{Number(rating.avg_rating).toFixed(1)}</strong><span className="muted">{rating.review_count} {rating.review_count === 1 ? 'rating' : 'ratings'}</span></span> : <span className="small muted">No ratings yet</span>}
          </div>
          <div className="row small muted" style={{ gap: 16 }}>
            {(c.city || c.region) && <Fact icon={MapPin}>{[...new Set([c.city, c.region].filter(Boolean))].join(', ')}</Fact>}
            {c.industry && <Fact icon={Building2}>{c.industry}</Fact>}
            <Fact icon={CalendarDays}>Since {new Date(c.created_at).toLocaleDateString('en-LK', { month: 'long', year: 'numeric' })}</Fact>
            {site && <Fact icon={Globe}><a href={site} target="_blank" rel="noopener noreferrer nofollow">{c.website.replace(/^https?:\/\//i, '')}</a></Fact>}
          </div>
          {c.description && <p style={{ whiteSpace: 'pre-line', maxWidth: 680 }}>{c.description}</p>}
        </div>
        {user && !companies.some((x) => x.id === c.id) && <Button size="sm" variant="ghost" icon={Flag} onClick={() => setReporting(true)}>Report</Button>}
      </section>

      {selling && <section className="stack">
        <h2>For sale ({listings.length})</h2>
        {listings.length ? <div className="card-grid wide">{listings.map((l) => <ListingCard key={l.id} card={l} />)}</div>
          : <EmptyState icon={Package} title="Nothing for sale right now">Look again later.</EmptyState>}
      </section>}

      <Card title="Ratings">
        {!reviews.length ? <p className="muted">Nobody has rated {c.name} yet. Ratings are possible after a completed order.</p> : (
          <ul className="report-list">
            {reviews.map((r) => (
              <li key={r.id}>
                <div className="row-between"><strong>{r.reviewer?.name ?? 'Private buyer'}</strong><span className="small muted">{timeAgo(r.created_at)}</span></div>
                <Stars value={r.rating} />
                {r.comment && <p className="small report-text">{r.comment}</p>}
              </li>
            ))}
          </ul>
        )}
      </Card>
      {reporting && <ReportModal side={side} target={{ kind: 'company', id: c.id, name: c.name }} onClose={() => setReporting(false)} />}
    </div>
  )
}
const Fact = ({ icon: Icon, children }) => <span className="row" style={{ gap: 5 }}><Icon size={15} />{children}</span>
