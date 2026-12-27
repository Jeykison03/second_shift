import { Link } from 'react-router-dom'
import { Gavel, ImageIcon, MapPin, Package, ShieldCheck, Star } from 'lucide-react'
import { formatPrice, savingsPercent, timeLeft } from '../../lib/format'
import { GradeBadge } from './Feedback'

/**
 * Listing card used in the seller preview AND meant for the buyer browse page,
 * so both sides show products the same way.
 * auction (optional): { startCents, currentBidCents, bidCount, endsAt } for auction listings.
 * to: makes the whole card a link. overlay: extra button on the photo (save). tag: text on the photo (Sold).
 */
export function ProductCard({ title, imageUrl, grade, priceCents, originalPriceCents, quantity, minOrder, city, verified, companyName, auction, onClick, to, overlay, tag, rating, negotiable }) {
  const save = auction ? null : savingsPercent(priceCents, originalPriceCents)
  const bid = auction ? auction.currentBidCents ?? auction.startCents : null
  return (
    <article className={`card product-card ${to ? 'is-link' : ''}`} onClick={onClick} style={onClick ? { cursor: 'pointer' } : undefined}>
      <div className="product-card-media">
        {imageUrl ? <img src={imageUrl} alt="" loading="lazy" /> : <ImageIcon size={36} aria-hidden />}
        {grade && <GradeBadge grade={grade} />}
        {tag && <span className="product-card-tag">{tag}</span>}
        {overlay}
      </div>
      <div className="product-card-body">
        <div className="product-card-title">{to ? <Link to={to}>{title}</Link> : title || 'Untitled listing'}</div>
        {auction ? (
          <>
            <span className="xs muted row" style={{ gap: 4 }}>
              <Gavel size={12} /> {auction.bidCount ? `Current bid · ${auction.bidCount} bid${auction.bidCount === 1 ? '' : 's'}` : 'Starting bid'}
            </span>
            <div className="row" style={{ gap: 8 }}>
              <span className="price">{formatPrice(bid)}</span>
              {auction.endsAt && <span className="save-tag">{timeLeft(auction.endsAt)}</span>}
            </div>
          </>
        ) : (
          <>
            <div className="row" style={{ gap: 8 }}>
              <span className="price">{formatPrice(priceCents)}</span>
              {save && <span className="save-tag">−{save}%</span>}
              {negotiable && <span className="xs muted">Open to offers</span>}
            </div>
            {originalPriceCents > priceCents && <span className="xs muted">New: <s>{formatPrice(originalPriceCents)}</s> · per unit</span>}
          </>
        )}
        <div className="listing-meta" style={{ marginTop: 0 }}>
          {quantity > 0 && <span className="row" style={{ gap: 4 }}><Package size={14} /> {quantity} available{minOrder > 1 ? ` · min ${minOrder}` : ''}</span>}
          {city && <span className="row" style={{ gap: 4 }}><MapPin size={14} /> {city}</span>}
        </div>
        {companyName && (
          <div className="row xs" style={{ gap: 6, color: verified ? 'var(--success)' : 'var(--ink-500)', fontWeight: 600 }}>
            {verified && <ShieldCheck size={14} />} {companyName}
            {rating === null && <span style={{ color: 'var(--ink-500)', fontWeight: 400 }}>No ratings yet</span>}
            {rating && <span className="row" style={{ gap: 3, color: 'var(--ink-700)' }}><Star size={13} fill="currentColor" />{Number(rating).toFixed(1)}</span>}
          </div>
        )}
      </div>
    </article>
  )
}
