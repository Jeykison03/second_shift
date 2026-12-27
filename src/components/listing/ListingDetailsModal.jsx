import { useCallback, useEffect, useState } from 'react'
import {
  BadgeCheck, ChevronLeft, ChevronRight, Flag, Gavel, ImageIcon, MapPin, Package, Pencil, ShieldCheck,
} from 'lucide-react'
import { supabase, unwrap } from '../../lib/supabase'
import { errorMessage, formatDateTime, formatPrice, savingsPercent, timeAgo, timeLeft } from '../../lib/format'
import { publicUrl } from '../../lib/storage'
import { BUCKETS, CONDITION_GRADES, USAGE_INTENSITY, WARRANTY_TYPES } from '../../lib/constants'
import { useAuth } from '../../context/AuthContext'
import { ReportModal } from '../report/ReportForm'
import { Alert, Button, GradeBadge, Modal, Spinner, StatusBadge } from '../ui'

const LIVE = ['status', 'unit_price_cents', 'quantity_available', 'current_bid_cents', 'bid_count', 'auction_start_cents', 'auction_ends_at']

/**
 * Full listing in a pop-up: photos, price or auction, specs, condition, usage, warranty, pickup.
 * Shared by the seller dashboard and the buyer side.
 *   <ListingDetailsModal listingId={id} onClose={…} editTo="/seller/listings/:id/edit" />
 * editTo: optional link for an Edit button (seller only).
 * actions: optional (listing) => buttons for the footer (admin only).
 * aside: optional (data, reload) => what buyers can do. Shown next to the photos.
 */
export function ListingDetailsModal({ listingId, onClose, editTo, actions, aside }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [reporting, setReporting] = useState(false)
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => { setVersion((v) => v + 1); window.dispatchEvent(new Event('listing-changed')) }, [])
  const { user, isAdmin, companies } = useAuth()

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const listing = unwrap(await supabase.from('listings')
          .select('*, category:categories(name, spec_schema), company:companies(id, name, city, region, verification_status, logo_path)')
          .eq('id', listingId).single())
        const [photos, tiers, pickup, bids] = await Promise.all([
          supabase.from('listing_photos').select('id, storage_path, is_cover, position, caption').eq('listing_id', listingId).order('position').then(unwrap),
          supabase.from('listing_price_tiers').select('min_quantity, unit_price_cents').eq('listing_id', listingId).order('min_quantity').then(unwrap),
          // pickup address and bids are only readable for the seller (RLS); buyers simply get nothing
          listing.pickup_location_id
            ? supabase.from('pickup_locations').select('label, street, city, district, postal_code').eq('id', listing.pickup_location_id).maybeSingle().then((r) => r.data)
            : null,
          listing.sale_type === 'auction'
            ? supabase.from('listing_bids').select('id, bidder_id, amount_cents, created_at').eq('listing_id', listingId).order('amount_cents', { ascending: false }).then((r) => r.data ?? [])
            : [],
        ])
        if (alive) setData({ listing, photos: [...photos].sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || a.position - b.position), tiers, pickup, bids })
      } catch (e) {
        if (alive) setError(errorMessage(e))
      }
    })()
    return () => { alive = false }
  }, [listingId, version])

  const l = data?.listing
  const now = l && LIVE.map((k) => l[k]).join()
  useEffect(() => { // a new bid or price while this is open
    if (!now) return
    const timer = setInterval(async () => {
      if (document.hidden) return
      const { data: row } = await supabase.from('listings').select(LIVE.join()).eq('id', listingId).maybeSingle()
      if (row && LIVE.map((k) => row[k]).join() !== now) reload()
    }, 5000)
    return () => clearInterval(timer)
  }, [listingId, now, reload])
  if (reporting) return <ReportModal target={{ kind: 'listing', id: l.id, name: l.title }} onClose={() => setReporting(false)} />
  const canReport = l && user && !isAdmin && !companies.some((c) => c.id === l.company_id)
  return (
    <Modal open wide size={aside ? 'market' : undefined} title={l?.title ?? 'Listing'} onClose={onClose}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Close</Button>
        {canReport && <Button variant="ghost" icon={Flag} onClick={() => setReporting(true)}>Report listing</Button>}
        {l && actions?.(l)}
        {editTo && <Button variant="primary" icon={Pencil} to={editTo}>Edit listing</Button>}
      </>}>
      {error ? <Alert tone="danger">{error}</Alert> : !data ? <Spinner center /> : <Details {...data} aside={aside?.(data, reload)} />}
    </Modal>
  )
}

function Details({ listing: l, photos, tiers, pickup, bids, aside }) {
  const auction = l.sale_type === 'auction'
  const grade = CONDITION_GRADES.find((g) => g.value === l.condition_grade)
  const specs = (l.category?.spec_schema ?? [])
    .filter((f) => l.specs?.[f.key] !== undefined && l.specs[f.key] !== '' && l.specs[f.key] !== null)
    .map((f) => [f.label, specValue(l.specs[f.key], f)])

  const usage = [
    l.purchased_on && ['Purchased', new Date(l.purchased_on).toLocaleDateString('en-LK', { month: 'long', year: 'numeric' })],
    l.usage_months != null && ['Time in use', `${l.usage_months} months`],
    l.usage_intensity && ['Usage', USAGE_INTENSITY.find((u) => u.value === l.usage_intensity)?.label],
    l.battery_health_pct != null && ['Battery health', `${l.battery_health_pct}%`],
    l.accessories_included?.length > 0 && ['Accessories', l.accessories_included.join(', ')],
    ['Original packaging', l.original_packaging ? 'Yes' : 'No'],
  ].filter(Boolean)

  const warranty = WARRANTY_TYPES.find((w) => w.value === l.warranty_type)
  const terms = [
    ['Warranty', l.warranty_type === 'none' ? 'No warranty' : `${warranty?.label}${l.warranty_until ? ` until ${new Date(l.warranty_until).toLocaleDateString('en-LK')}` : ''}`],
    l.warranty_notes && ['Warranty notes', l.warranty_notes],
    ['Returns', l.returns_accepted ? `Within ${l.return_window_days} days` : 'Not accepted'],
    l.return_conditions && ['Return conditions', l.return_conditions],
    l.data_wipe_method && ['Data removal', l.data_wipe_method],
  ].filter(Boolean)

  const summary = (
    <>
      <div className="row" style={{ gap: 8 }}>
        {(!aside || l.status !== 'active') && <StatusBadge status={l.status} />}
        <GradeBadge grade={l.condition_grade} />
        {l.category?.name && <span className="badge">{l.category.name}</span>}
        {auction && <span className="badge"><Gavel size={12} /> Auction</span>}
      </div>

      {auction ? <AuctionBox l={l} /> : <PriceBox l={l} tiers={tiers} />}
    </>
  )

  return (
    <div className={aside ? 'listing-view' : 'stack-lg'}>
      {l.status === 'removed' && (
        <Alert tone="danger" title="Removed by SecondShift">{l.removed_reason || 'This listing broke our rules.'}</Alert>
      )}
      <Gallery photos={photos} />
      {aside ? <div className="listing-aside stack">{summary}{aside}</div> : summary}

      <div className="row small muted" style={{ gap: 16 }}>
        <span className="row" style={{ gap: 4 }}><Package size={14} />
          {l.quantity_total > 1 ? `${l.quantity_available} of ${l.quantity_total} units available${auction ? ' · sold as one lot' : l.min_order_quantity > 1 ? ` · min order ${l.min_order_quantity}` : ''}` : l.quantity_available ? '1 item' : 'Sold out'}
        </span>
        {l.company?.city && <span className="row" style={{ gap: 4 }}><MapPin size={14} />{l.company.city}</span>}
        {l.company?.name && (
          <span className="row" style={{ gap: 4, color: l.company.verification_status === 'verified' ? 'var(--success)' : undefined }}>
            {l.company.verification_status === 'verified' && <BadgeCheck size={14} />}{l.company.name}
          </span>
        )}
      </div>

      {l.description && <Section title="Description"><p style={{ whiteSpace: 'pre-line' }}>{l.description}</p></Section>}

      {(specs.length > 0 || l.brand || l.model || l.release_year) && (
        <Section title="Specifications">
          <DetailList rows={[
            l.brand && ['Brand', l.brand],
            l.model && ['Model', l.model],
            l.release_year && ['Release year', l.release_year],
            ...specs,
          ].filter(Boolean)} />
        </Section>
      )}

      <Section title="Condition">
        <p><strong>{grade?.label}</strong>{grade?.desc && <span className="muted"> — {grade.desc}</span>}</p>
        <DetailList rows={[
          l.condition_notes && ['Notes', l.condition_notes],
          l.cosmetic_defects && ['Cosmetic defects', l.cosmetic_defects],
          l.functional_defects && ['Functional defects', l.functional_defects],
        ].filter(Boolean)} />
      </Section>

      <Section title="Usage history"><DetailList rows={usage} /></Section>
      <Section title="Warranty & returns"><DetailList rows={terms} /></Section>

      {(pickup || l.pickup_notes) && (
        <Section title="Pickup">
          <DetailList rows={[
            pickup && ['Location', [pickup.label, pickup.street, pickup.city, pickup.district && `${pickup.district} District`, pickup.postal_code].filter(Boolean).join(', ')],
            l.pickup_notes && ['Notes', l.pickup_notes],
          ].filter(Boolean)} />
        </Section>
      )}

      {l.data_wiped_confirmed && l.ownership_confirmed && (
        <p className="row small" style={{ gap: 6, color: 'var(--success)' }}><ShieldCheck size={16} />Seller confirmed data removal and ownership</p>
      )}

      {auction && bids.length > 0 && <BidList bids={bids} />}
    </div>
  )
}

function Gallery({ photos }) {
  const [i, setI] = useState(0)
  if (!photos.length) {
    return <div className="gallery-main"><span className="muted row" style={{ gap: 8 }}><ImageIcon size={28} />No photos yet</span></div>
  }
  const go = (d) => setI((x) => (x + d + photos.length) % photos.length)
  return (
    <div className="stack-sm">
      <div className="gallery-main">
        <img src={publicUrl(BUCKETS.listingPhotos, photos[i].storage_path)} alt={`Photo ${i + 1} of ${photos.length}`} />
        {photos.length > 1 && (
          <>
            <button type="button" className="btn btn-secondary btn-icon btn-sm gallery-nav" style={{ left: 8 }} onClick={() => go(-1)} aria-label="Previous photo"><ChevronLeft /></button>
            <button type="button" className="btn btn-secondary btn-icon btn-sm gallery-nav" style={{ right: 8 }} onClick={() => go(1)} aria-label="Next photo"><ChevronRight /></button>
            <span className="gallery-count">{i + 1} / {photos.length}</span>
          </>
        )}
      </div>
      {photos[i].caption && <p className="xs muted">{photos[i].caption}</p>}
      {photos.length > 1 && (
        <div className="gallery-thumbs">
          {photos.map((p, j) => (
            <button key={p.id} type="button" className={j === i ? 'is-active' : ''} onClick={() => setI(j)} aria-label={`Show photo ${j + 1}`}>
              <img src={publicUrl(BUCKETS.listingPhotos, p.storage_path)} alt="" loading="lazy" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

function PriceBox({ l, tiers }) {
  const save = savingsPercent(l.unit_price_cents, l.original_price_cents)
  return (
    <div className="detail-price">
      <div className="row" style={{ gap: 10, alignItems: 'baseline' }}>
        <span className="price" style={{ fontSize: 28 }}>{formatPrice(l.unit_price_cents)}</span>
        {l.quantity_total > 1 && <span className="muted">per unit</span>}
        {save && <span className="save-tag">−{save}%</span>}
      </div>
      <div className="small muted">
        {l.original_price_cents > l.unit_price_cents && <>New: <s>{formatPrice(l.original_price_cents)}</s> · </>}
        {l.price_includes_vat ? 'Incl. VAT' : 'Excl. VAT'}{l.price_negotiable && ' · Open to offers'}
      </div>
      {tiers.length > 0 && (
        <div className="small" style={{ marginTop: 8 }}>
          Volume prices: {tiers.map((t) => `${t.min_quantity}+ units ${formatPrice(t.unit_price_cents)}`).join(' · ')}
        </div>
      )}
    </div>
  )
}

function AuctionBox({ l }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30000)
    return () => clearInterval(t)
  }, [])
  const ended = l.auction_ends_at && new Date(l.auction_ends_at) <= new Date()
  const hasBids = l.bid_count > 0
  return (
    <div className="detail-price">
      <span className="small muted row" style={{ gap: 4 }}><Gavel size={14} />
        {ended ? (hasBids ? 'Winning bid' : 'Auction ended without bids') : hasBids ? `Current bid · ${l.bid_count} bid${l.bid_count === 1 ? '' : 's'}` : 'Starting bid'}
      </span>
      <div className="row" style={{ gap: 10, alignItems: 'baseline' }}>
        <span className="price" style={{ fontSize: 28 }}>{formatPrice(hasBids ? l.current_bid_cents : l.auction_start_cents)}</span>
        {l.quantity_total > 1 && <span className="muted">for all {l.quantity_total} units</span>}
        {l.auction_ends_at && <span className="save-tag">{timeLeft(l.auction_ends_at)}</span>}
      </div>
      <div className="small muted">
        {hasBids && <>Started at {formatPrice(l.auction_start_cents)} · </>}
        Minimum raise {formatPrice(l.auction_min_increment_cents)}
        {l.auction_ends_at && <> · {ended ? 'Ended' : 'Ends'} {formatDateTime(l.auction_ends_at)}</>}
      </div>
      <div className="small muted">
        {l.original_price_cents && <>New: <s>{formatPrice(l.original_price_cents)}</s> · </>}
        {l.price_includes_vat ? 'Incl. VAT' : 'Excl. VAT'}
      </div>
    </div>
  )
}

function BidList({ bids }) {
  // number bidders in the order they first bid, so the seller sees who is who without personal data
  const order = [...bids].sort((a, b) => new Date(a.created_at) - new Date(b.created_at))
  const num = new Map()
  order.forEach((b) => { if (!num.has(b.bidder_id)) num.set(b.bidder_id, num.size + 1) })
  return (
    <Section title={`Bids (${bids.length})`}>
      <div className="detail-list">
        {bids.map((b, i) => (
          <div key={b.id} className="detail-row">
            <span>Bidder {num.get(b.bidder_id)}{i === 0 && <strong style={{ color: 'var(--success)' }}> · highest</strong>}</span>
            <span><strong>{formatPrice(b.amount_cents)}</strong> <span className="muted xs">{timeAgo(b.created_at)}</span></span>
          </div>
        ))}
      </div>
    </Section>
  )
}

function Section({ title, children }) {
  return (
    <section className="stack-sm">
      <span className="section-title">{title}</span>
      {children}
    </section>
  )
}

function DetailList({ rows }) {
  if (!rows.length) return null
  return (
    <div className="detail-list">
      {rows.map(([k, v]) => (
        <div key={k} className="detail-row"><span className="muted">{k}</span><span>{v}</span></div>
      ))}
    </div>
  )
}

function specValue(v, field) {
  if (field.type === 'boolean') return v ? 'Yes' : 'No'
  if (Array.isArray(v)) return v.join(', ')
  return field.unit ? `${v} ${field.unit}` : String(v)
}
