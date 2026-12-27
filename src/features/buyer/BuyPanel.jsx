import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Gavel, HandCoins, MessageCircle, Minus, Pencil, Plus, Send, Share2, ShoppingBag, Star } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { errorMessage, formatPrice, fromCents, initials, toCents } from '../../lib/format'
import { publicUrl } from '../../lib/storage'
import { BUCKETS } from '../../lib/constants'
import { useAuth } from '../../context/AuthContext'
import { Alert, Button, Input, Switch, Textarea, VerifiedBadge, useToast } from '../../components/ui'
import { contactSeller, conversationFor, countView, placeBid, requestToBuy } from './buyerApi'
import { SaveButton } from './ListingCard'

/** Right column of the listing pop-up: request, offer, bid or ask, plus who sells it. */
export function BuyPanel({ data, reload }) {
  const { listing: l } = data
  const { user, companies } = useAuth()
  const { pathname, search } = useLocation()
  const [chat, setChat] = useState(null)
  const own = companies.some((c) => c.id === l.company_id)
  const auction = l.sale_type === 'auction'
  const ended = auction && new Date(l.auction_ends_at) <= new Date()
  const available = l.status === 'active' && !ended

  useEffect(() => { if (!own) countView(l.id) }, [l.id, own])
  useEffect(() => { if (user && !own) conversationFor(l.id).then(setChat, () => {}) }, [user?.id, l.id, own]) // eslint-disable-line
  const openOrder = chat?.orders.some((o) => ['pending', 'accepted'].includes(o.status))

  let action
  if (own) action = <Alert tone="info" title="This is your listing" action={<Button size="sm" icon={Pencil} to={`/seller/listings/${l.id}/edit`}>Edit</Button>}>Buyers see it like this.</Alert>
  else if (openOrder) action = <Alert tone="success" title="You have an open request" action={<Button size="sm" to={`/buyer/messages/${chat.id}`}>Open</Button>}>Continue in your chat with the seller.</Alert>
  else if (!available) action = <Alert tone="warning">{ended ? 'This auction has ended.' : 'This listing is no longer available.'}</Alert>
  else if (!user) {
    action = (
      <div className="stack-sm">
        <Button variant="primary" size="lg" block to="/login" state={{ from: pathname + search }}>{auction ? 'Sign in to bid' : 'Sign in to buy'}</Button>
        <p className="small muted" style={{ textAlign: 'center' }}>New here? <Link to="/register">Sign up for free</Link></p>
      </div>
    )
  } else action = auction ? <BidForm data={data} reload={reload} /> : <RequestForm data={data} />

  return (
    <>
      {action}
      {user && !own && !openOrder && (available || chat) && <AskSeller listing={l} chat={chat} />}
      <div className="row buy-extras"><SaveButton id={l.id} title={l.title} withLabel /><ShareButton title={l.title} /></div>
      <SellerCard company={l.company} />
    </>
  )
}

function RequestForm({ data: { listing: l, tiers } }) {
  const { company, refresh } = useAuth()
  const navigate = useNavigate()
  const min = Math.min(l.min_order_quantity, l.quantity_available)
  const [qty, setQty] = useState(String(min))
  const [offering, setOffering] = useState(false)
  const [offer, setOffer] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const quantity = Number.parseInt(qty, 10) || 0
  const badQty = quantity < min || quantity > l.quantity_available ? `Choose ${min === l.quantity_available ? min : `${min} to ${l.quantity_available}`}` : null
  const unit = [...tiers].reverse().find((t) => t.min_quantity <= quantity)?.unit_price_cents ?? l.unit_price_cents
  const offerCents = offering ? toCents(offer) : null
  const badOffer = offering && offer && (!offerCents || offerCents <= 0) ? 'Enter a valid price' : null
  const step = (d) => setQty(String(Math.max(min, Math.min(l.quantity_available, quantity + d))))

  async function submit(e) {
    e.preventDefault()
    if (badQty || badOffer) return
    if (offering && !offerCents) return setError('Enter your price per unit.')
    setBusy(true); setError(null)
    try {
      const id = await requestToBuy({ listingId: l.id, quantity, offerCents, message: message.trim(), companyId: company?.id })
      if (!company) await refresh() // a private buyer's first request creates their buyer record
      navigate(`/buyer/messages/${id}`)
    } catch (err) { setError(errorMessage(err)); setBusy(false) }
  }

  return (
    <form className="stack buy-form" onSubmit={submit} noValidate>
      {l.quantity_available > 1 && (
        <div className="field">
          <label className="field-label" htmlFor="buy-qty">Quantity</label>
          <div className="row" style={{ gap: 12 }}>
            <div className="stepper-input">
              <button type="button" aria-label="Fewer" disabled={quantity <= min} onClick={() => step(-1)}><Minus size={18} /></button>
              <input id="buy-qty" inputMode="numeric" value={qty} aria-invalid={!!badQty} onChange={(e) => setQty(e.target.value.replace(/\D/g, '').slice(0, 6))} />
              <button type="button" aria-label="More" disabled={quantity >= l.quantity_available} onClick={() => step(1)}><Plus size={18} /></button>
            </div>
            <span className={badQty ? 'field-error' : 'small muted'}>{badQty ?? `${l.quantity_available} available`}</span>
          </div>
        </div>
      )}
      {l.price_negotiable && <Switch label="Offer another price" checked={offering} onChange={setOffering} />}
      {offering && <Input label="Your price per unit" prefix="Rs." inputMode="decimal" autoFocus value={offer} error={badOffer} onChange={(e) => setOffer(e.target.value)} hint={`The seller asks ${formatPrice(unit)}`} />}
      <Textarea label="Message to the seller" rows={2} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} placeholder="When could you pick it up?" hint="Optional" />
      {!badQty && <div className="row-between buy-total"><span>Total</span><strong>{formatPrice((offerCents ?? unit) * quantity)}</strong></div>}
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" variant="primary" size="lg" block loading={busy} disabled={!!badQty} icon={offering ? HandCoins : ShoppingBag}>{offering ? 'Send offer' : 'Request to buy'}</Button>
      <p className="xs muted">You don't pay here. If the seller accepts, you agree on pickup and payment in the chat.</p>
    </form>
  )
}

function BidForm({ data: { listing: l, bids }, reload }) {
  const { user } = useAuth()
  const toast = useToast()
  const least = l.bid_count ? l.current_bid_cents + l.auction_min_increment_cents : l.auction_start_cents
  const [amount, setAmount] = useState(fromCents(least))
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const mine = Math.max(0, ...bids.filter((b) => b.bidder_id === user.id).map((b) => b.amount_cents))
  const leading = mine > 0 && mine === l.current_bid_cents
  const cents = toCents(amount)

  useEffect(() => { setAmount(fromCents(least)); setConfirming(false) }, [least])
  useEffect(() => { // someone else may bid while this is open
    const timer = setInterval(async () => {
      if (document.hidden) return
      const { data } = await supabase.from('listings').select('current_bid_cents, status').eq('id', l.id).maybeSingle()
      if (data && (data.current_bid_cents !== l.current_bid_cents || data.status !== l.status)) reload()
    }, 15000)
    return () => clearInterval(timer)
  }, [l.id, l.current_bid_cents, l.status, reload])

  async function submit(e) {
    e.preventDefault()
    if (!cents || cents < least) return setError(`Bid at least ${formatPrice(least)}.`)
    setError(null)
    if (!confirming) return setConfirming(true)
    setBusy(true)
    try { await placeBid(l.id, cents); toast('Your bid is in. You have the highest bid.'); reload() } catch (err) { setError(errorMessage(err)); reload() } finally { setBusy(false); setConfirming(false) }
  }

  return (
    <form className="stack buy-form" onSubmit={submit} noValidate>
      {leading ? <Alert tone="success">You have the highest bid.</Alert> : mine > 0 && <Alert tone="warning">You were outbid. Your last bid was {formatPrice(mine)}.</Alert>}
      {confirming ? (
        <>
          <p><strong>Bid {formatPrice(cents)}?</strong> <span className="muted">Bids are binding and can't be taken back.</span></p>
          <Button type="submit" variant="primary" size="lg" block icon={Gavel} loading={busy}>Yes, place bid</Button>
          <Button variant="ghost" block disabled={busy} onClick={() => setConfirming(false)}>Change amount</Button>
        </>
      ) : (
        <>
          <Input label="Your bid" prefix="Rs." inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setError(null) }} error={error} hint={`At least ${formatPrice(least)}`} />
          <div className="chips">
            {[1, 2, 5].map((k) => { const v = least + k * l.auction_min_increment_cents; return <button key={k} type="button" className="chip" onClick={() => { setAmount(fromCents(v)); setError(null) }}>{formatPrice(v)}</button> })}
          </div>
          <Button type="submit" variant="primary" size="lg" block icon={Gavel}>{leading ? 'Raise my bid' : 'Place bid'}</Button>
        </>
      )}
    </form>
  )
}

function AskSeller({ listing, chat }) {
  const { company, refresh } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  if (chat) return <Button block icon={MessageCircle} to={`/buyer/messages/${chat.id}`}>Open chat with seller</Button>
  if (!open) return <Button block icon={MessageCircle} onClick={() => setOpen(true)}>Ask a question</Button>
  async function submit(e) {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true); setError(null)
    try {
      const id = await contactSeller(listing.id, text.trim(), company?.id)
      if (!company) await refresh()
      navigate(`/buyer/messages/${id}`)
    } catch (err) { setError(errorMessage(err)); setBusy(false) }
  }
  return (
    <form className="stack-sm" onSubmit={submit}>
      <Textarea label="Your question" rows={3} autoFocus maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} placeholder="How long does the battery last?" error={error} />
      <Button type="submit" block icon={Send} loading={busy} disabled={!text.trim()}>Send</Button>
    </form>
  )
}

function ShareButton({ title }) {
  const toast = useToast()
  async function share() {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ title, url: location.href })
      else { await navigator.clipboard.writeText(location.href); toast('Link copied') }
    } catch (e) { if (e.name !== 'AbortError') toast('The link could not be copied', 'error') }
  }
  return <button type="button" className="save-btn has-label" onClick={share}><Share2 size={18} />Share</button>
}

function SellerCard({ company: c }) {
  const [rating, setRating] = useState(null)
  useEffect(() => { supabase.from('company_ratings').select('avg_rating, review_count').eq('company_id', c.id).maybeSingle().then(({ data }) => setRating(data)) }, [c.id])
  const logo = publicUrl(BUCKETS.companyLogos, c.logo_path)
  return (
    <Link to={`/buyer/sellers/${c.id}`} className="seller-card">
      <span className="avatar">{logo ? <img src={logo} alt="" /> : initials(c.name)}</span>
      <span className="seller-card-text">
        <strong>{c.name}</strong>
        <span className="row small muted" style={{ gap: 6 }}>
          {rating ? <span className="row" style={{ gap: 3 }}><Star size={14} fill="currentColor" />{Number(rating.avg_rating).toFixed(1)} ({rating.review_count})</span> : 'No ratings yet'}
          {c.city && <span>· {c.city}</span>}
        </span>
        <VerifiedBadge status={c.verification_status} showUnverified={false} />
      </span>
      <ArrowRight size={18} />
    </Link>
  )
}
