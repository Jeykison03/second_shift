import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, CheckCircle2, Gavel, ImageIcon, Package, Star } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { errorMessage, formatPrice, timeAgo, timeLeft } from '../../lib/format'
import { Alert, Badge, Button, EmptyState, Spinner } from '../../components/ui'
import { coverUrl, nextStep, ratedBy } from '../trade/MessagesPage'
import { RateModal, RatingText, Stars } from '../trade/Rating'
import { listConversations, settleAuctions } from '../trade/tradeApi'
import { useTrade } from '../trade/useTrade'
import { PageHeader } from '../seller/PageHeader'
import { listMyBids } from './buyerApi'
import { useItemLink } from './ListingCard'

const TABS = [['orders', 'Orders'], ['bids', 'Bids'], ['completed', 'Completed']]

export default function OrdersPage() {
  const { user } = useAuth()
  const { ids } = useTrade()
  const [params, setParams] = useSearchParams()
  const tab = TABS.some(([k]) => k === params.get('tab')) ? params.get('tab') : 'orders'
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(async () => {
    try {
      await settleAuctions().catch(() => {})
      const [chats, bids] = await Promise.all([listConversations('buyer', ids), listMyBids(user.id)])
      // a chat can hold several orders, one after the other
      const all = chats.flatMap((chat) => chat.orders.map((order) => ({ chat, order })))
        .sort((a, b) => new Date(b.order.created_at) - new Date(a.order.created_at))
      const is = (...s) => all.filter(({ order }) => s.includes(order.status))
      setData({ all, orders: is('pending', 'accepted'), bids, completed: is('completed'), ended: is('declined', 'cancelled') }); setError(null)
    } catch (e) { setError(errorMessage(e)) }
  }, [ids, user.id])
  useEffect(() => { load() }, [load])

  return (
    <>
      <PageHeader title="Orders" description="Orders in progress, your bids and completed orders." />
      <div className="chips" style={{ marginBottom: 16 }}>
        {TABS.map(([k, label]) => (
          <button key={k} type="button" aria-pressed={tab === k} className={`chip ${tab === k ? 'is-active' : ''}`} onClick={() => setParams(k === 'orders' ? {} : { tab: k }, { replace: true })}>{label}{data?.[k].length > 0 && <span className="chip-count">{data[k].length}</span>}</button>
        ))}
      </div>
      {error ? <Alert tone="danger" action={<Button size="sm" onClick={load}>Try again</Button>}>{error}</Alert>
        : !data ? <Spinner center />
        : tab === 'bids' ? <Bids rows={data.bids} orders={data.all} />
        : tab === 'completed' ? <Completed data={data} reload={load} />
        : data.orders.length ? <OrderList rows={data.orders} />
        : <EmptyState icon={Package} title="No orders in progress" action={<Button variant="primary" to="/buyer">Browse devices</Button>}>Request a device and follow it here until you pick it up.</EmptyState>}
    </>
  )
}

function Completed({ data, reload }) {
  const [rating, setRating] = useState(null)
  if (!data.completed.length && !data.ended.length) return <EmptyState icon={CheckCircle2} title="No completed orders yet">When you have picked up a device and closed the order, it moves here and you can rate the seller.</EmptyState>
  return (
    <div className="stack-lg">
      {data.completed.length > 0 && <OrderList rows={data.completed} onRate={setRating} />}
      {data.ended.length > 0 && <section className="stack"><h2>Cancelled or declined</h2><OrderList rows={data.ended} /></section>}
      {rating && <RateModal order={rating.order} mine={rating.order.buyer_company_id} theirs={rating.order.seller_company_id} name={rating.chat.seller?.name ?? 'the seller'}
        onClose={() => setRating(null)} onDone={() => { setRating(null); reload() }} />}
    </div>
  )
}

function OrderList({ rows, onRate }) {
  return (
    <ul className="order-list card">
      {rows.map(({ chat: c, order: o }) => {
        const mine = ratedBy(o, 'buyer')
        const step = onRate ? { text: 'Completed', tone: 'success' } : nextStep(o, 'buyer')
        return (
          <li key={o.id}>
            <Link to={`/buyer/messages/${c.id}`}>
              <Thumb photos={c.listing?.photos} />
              <span className="order-text">
                <strong>{c.listing?.title ?? c.listing_title}</strong>
                <span className="small muted">{o.quantity} {o.quantity === 1 ? 'unit' : 'units'} · {timeAgo(o.completed_at ?? o.created_at)}</span>
                <Badge tone={step.tone}>{step.text}</Badge>
              </span>
              <span className="order-price">{formatPrice(o.total_cents)}</span>
              <ArrowRight size={18} className="order-arrow" />
            </Link>
            <div className="order-foot">
              {c.seller && <Link to={`/buyer/sellers/${c.seller.id}`}>{c.seller.name}</Link>}
              {c.seller && <RatingText rating={c.seller.rating} />}
              {onRate && (mine ? <span className="order-rated">Your rating <Stars value={mine.rating} /></span> : <Button size="sm" icon={Star} onClick={() => onRate({ chat: c, order: o })}>Rate seller</Button>)}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

function Bids({ rows, orders }) {
  const link = useItemLink()
  if (!rows.length) return <EmptyState icon={Gavel} title="No bids yet" action={<Button variant="primary" to="/buyer?sale=auction&sort=ending">See live auctions</Button>}>Your auctions and who is leading appear here.</EmptyState>
  return (
    <ul className="order-list card">
      {rows.map(({ listing: l, amount_cents: mine }) => {
        const top = mine === l.current_bid_cents
        const ended = new Date(l.auction_ends_at) <= new Date() || l.status !== 'active'
        const order = orders.find((x) => x.chat.listing_id === l.id && x.order.is_auction)
        const state = !ended ? (top ? ['success', 'Highest bid'] : ['danger', 'Outbid']) : top ? ['success', 'Won'] : ['neutral', 'Not won']
        return (
          <li key={l.id}>
            <Link to={order ? `/buyer/messages/${order.chat.id}` : link(l.id)}>
              <Thumb photos={l.photos} />
              <span className="order-text">
                <strong>{l.title}</strong>
                <span className="small muted">Your bid {formatPrice(mine)} · {ended ? 'Ended' : timeLeft(l.auction_ends_at)}</span>
                <Badge tone={state[0]}>{state[1]}</Badge>
              </span>
              <span className="order-price">{formatPrice(l.current_bid_cents)}</span>
              <ArrowRight size={18} className="order-arrow" />
            </Link>
          </li>
        )
      })}
    </ul>
  )
}

function Thumb({ photos }) {
  const img = coverUrl(photos)
  return <span className="listing-thumb">{img ? <img src={img} alt="" loading="lazy" /> : <ImageIcon size={22} />}</span>
}
