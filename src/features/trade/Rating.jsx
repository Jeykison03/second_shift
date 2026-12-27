import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Star } from 'lucide-react'
import { errorMessage, initials } from '../../lib/format'
import { publicUrl } from '../../lib/storage'
import { BUCKETS } from '../../lib/constants'
import { Alert, Button, Modal, Textarea, VerifiedBadge, useToast } from '../../components/ui'
import { addReview } from './tradeApi'

export function Stars({ value }) {
  return <span className="stars" role="img" aria-label={`${value} of 5 stars`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} size={16} fill={n <= Math.round(value) ? 'currentColor' : 'none'} />)}</span>
}

/** "★ 4.5 (3)" or "No ratings yet". rating: { avg_rating, review_count } */
export function RatingText({ rating }) {
  if (!rating) return <span className="rating-text muted">No ratings yet</span>
  return <span className="rating-text" aria-label={`Rated ${Number(rating.avg_rating).toFixed(1)} of 5, ${rating.review_count} ratings`}><Star size={14} fill="currentColor" aria-hidden /><strong>{Number(rating.avg_rating).toFixed(1)}</strong> ({rating.review_count})</span>
}

/** Public profile of the other side. side: who is looking. */
export const profilePath = (side, companyId) => (side === 'buyer' ? `/buyer/sellers/${companyId}` : `/seller/buyers/${companyId}`)

/** Name, rating and city of the other side, linked to the profile. */
export function PartyCard({ side, company: c }) {
  const logo = publicUrl(BUCKETS.companyLogos, c.logo_path)
  return (
    <Link to={profilePath(side, c.id)} className="seller-card">
      <span className="avatar">{logo ? <img src={logo} alt="" /> : initials(c.name)}</span>
      <span className="seller-card-text">
        <strong>{c.name}</strong>
        <span className="row small muted" style={{ gap: 6 }}><RatingText rating={c.rating} />{c.city && <span>· {c.city}</span>}</span>
        {side === 'buyer' ? <VerifiedBadge status={c.verification_status} showUnverified={false} /> : <span className="xs muted">{c.is_personal ? 'Private buyer' : 'Company'}</span>}
      </span>
      <ArrowRight size={18} aria-label="View profile" />
    </Link>
  )
}

export function RatingForm({ label, busy, onSubmit }) {
  const [stars, setStars] = useState(0)
  const [text, setText] = useState('')
  return (
    <form className="stack-sm" onSubmit={(e) => { e.preventDefault(); if (stars) onSubmit(stars, text) }}>
      <h3>{label}</h3>
      <div className="star-input" role="radiogroup" aria-label="Stars">
        {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} className={n <= stars ? 'is-on' : ''} onClick={() => setStars(n)}><Star fill={n <= stars ? 'currentColor' : 'none'} /></button>)}
      </div>
      <Textarea label="Comment" rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} hint="Optional. Everyone can read it." />
      <Button type="submit" variant="primary" loading={busy} disabled={!stars}>Send rating</Button>
    </form>
  )
}

/** Rate the other side of a completed order from a list. mine / theirs: company ids. */
export function RateModal({ order, mine, theirs, name, onClose, onDone }) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  async function submit(stars, text) {
    setBusy(true); setError(null)
    try { await addReview(order, mine, theirs, stars, text); toast('Thank you for your rating'); onDone() } catch (e) { setError(errorMessage(e)); setBusy(false) }
  }
  return (
    <Modal open title={`Rate ${name}`} onClose={onClose}>
      {error && <Alert tone="danger">{error}</Alert>}
      <RatingForm label="How was it?" busy={busy} onSubmit={submit} />
    </Modal>
  )
}
