import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Heart } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { errorMessage } from '../../lib/format'
import { publicUrl } from '../../lib/storage'
import { BUCKETS } from '../../lib/constants'
import { ProductCard, useToast } from '../../components/ui'
import { listFavoriteIds, setFavorite } from './buyerApi'
import { useLiveCard } from './LivePrices'

const SavedCtx = createContext(null)
export const useSaved = () => useContext(SavedCtx)

export function SavedProvider({ children }) {
  const { user } = useAuth()
  const [ids, setIds] = useState([])
  const [ready, setReady] = useState(false)
  const toast = useToast()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const uid = user?.id

  useEffect(() => {
    setIds([])
    setReady(!uid)
    if (uid) listFavoriteIds().then(setIds, () => {}).finally(() => setReady(true))
  }, [uid])

  const toggle = useCallback(async (id) => {
    if (!uid) return navigate('/login', { state: { from: pathname + search } })
    const on = !ids.includes(id)
    const change = (add) => setIds((l) => (add ? [id, ...l.filter((x) => x !== id)] : l.filter((x) => x !== id)))
    change(on)
    try { await setFavorite(uid, id, on) } catch (e) { change(!on); toast(errorMessage(e), 'error') }
  }, [uid, ids, navigate, pathname, search, toast])

  const value = useMemo(() => ({ ids, ready, toggle }), [ids, ready, toggle])
  return <SavedCtx.Provider value={value}>{children}</SavedCtx.Provider>
}

export function SaveButton({ id, title, withLabel }) {
  const { ids, toggle } = useSaved()
  const on = ids.includes(id)
  return (
    <button type="button" className={`save-btn ${on ? 'is-on' : ''} ${withLabel ? 'has-label' : ''}`} aria-pressed={on} aria-label={`Save ${title}`} onClick={() => toggle(id)}>
      <Heart size={18} fill={on ? 'currentColor' : 'none'} />{withLabel && (on ? 'Saved' : 'Save')}
    </button>
  )
}

/** Link to the same page with the listing pop-up open, so Back closes it and the address can be shared. */
export function useItemLink() {
  const { pathname, search } = useLocation()
  return (id) => {
    const params = new URLSearchParams(search)
    if (id) params.set('item', id); else params.delete('item')
    return { pathname, search: params.toString() }
  }
}

export function ListingCard({ card }) {
  const c = useLiveCard(card)
  const link = useItemLink()
  const auction = c.sale_type === 'auction'
  const ended = auction && new Date(c.auction_ends_at) <= new Date()
  const tag = c.status === 'sold' ? 'Sold' : c.status === 'reserved' ? 'Reserved' : c.status !== 'active' ? 'Not available' : ended ? 'Ended' : null
  return (
    <ProductCard
      to={link(c.id)} title={c.title} imageUrl={publicUrl(BUCKETS.listingPhotos, c.cover_photo_path)} grade={c.condition_grade}
      priceCents={c.unit_price_cents} originalPriceCents={c.original_price_cents} negotiable={c.price_negotiable && !auction}
      quantity={c.quantity_available} minOrder={auction ? 1 : c.min_order_quantity} city={c.company_city ?? c.company_district}
      verified={c.seller_verified} companyName={c.company_name} rating={c.seller_rating} tag={tag}
      auction={auction ? { startCents: c.auction_start_cents, currentBidCents: c.current_bid_cents, bidCount: c.bid_count, endsAt: c.auction_ends_at } : undefined}
      overlay={<SaveButton id={c.id} title={c.title} />}
    />
  )
}
