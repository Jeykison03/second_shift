import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { ArrowRight, Gavel, ImageIcon, Package } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { errorMessage, formatPrice, timeAgo, timeLeft } from '../../lib/format'
import { Alert, Badge, Button, EmptyState, Spinner } from '../../components/ui'
import { coverUrl, nextStep } from '../trade/MessagesPage'
import { listConversations, settleAuctions } from '../trade/tradeApi'
import { useTrade } from '../trade/useTrade'
import { PageHeader } from '../seller/PageHeader'
import { listMyBids } from './buyerApi'
import { useItemLink } from './ListingCard'

export default function OrdersPage() {
  const { user } = useAuth()
  const { ids } = useTrade()
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'bids' ? 'bids' : 'orders'
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const load = useCallback(async () => {
    try {
      await settleAuctions().catch(() => {})
      const [chats, bids] = await Promise.all([listConversations('buyer', ids), listMyBids(user.id)])
      setData({ orders: chats.filter((c) => c.order), bids }); setError(null)
    } catch (e) { setError(errorMessage(e)) }
  }, [ids, user.id])
  useEffect(() => { load() }, [load])

  return (
    <>
      <PageHeader title="Orders & bids" description="Everything you asked to buy or bid on." />
      <div className="chips" style={{ marginBottom: 16 }}>
        {[['orders', 'Orders', data?.orders.length], ['bids', 'Bids', data?.bids.length]].map(([k, label, n]) => (
          <button key={k} type="button" aria-pressed={tab === k} className={`chip ${tab === k ? 'is-active' : ''}`} onClick={() => setParams(k === 'bids' ? { tab: 'bids' } : {}, { replace: true })}>{label}{n > 0 && <span className="chip-count">{n}</span>}</button>
        ))}
      </div>
      {error ? <Alert tone="danger" action={<Button size="sm" onClick={load}>Try again</Button>}>{error}</Alert>
        : !data ? <Spinner center /> : tab === 'orders' ? <Orders rows={data.orders} /> : <Bids rows={data.bids} orders={data.orders} />}
    </>
  )
}

function Orders({ rows }) {
  if (!rows.length) return <EmptyState icon={Package} title="No orders yet" action={<Button variant="primary" to="/buyer">Browse devices</Button>}>Request a device and follow it here until you pick it up.</EmptyState>
  return (
    <ul className="order-list card">
      {rows.map((c) => {
        const step = nextStep(c.order, 'buyer')
        return (
          <li key={c.id}>
            <Link to={`/buyer/messages/${c.id}`}>
              <Thumb photos={c.listing?.photos} />
              <span className="order-text">
                <strong>{c.listing?.title ?? c.listing_title}</strong>
                <span className="small muted">{c.seller?.name} · {c.order.quantity} {c.order.quantity === 1 ? 'unit' : 'units'} · {timeAgo(c.order.created_at)}</span>
                <Badge tone={step.tone}>{step.text}</Badge>
              </span>
              <span className="order-price">{formatPrice(c.order.total_cents)}</span>
              <ArrowRight size={18} className="order-arrow" />
            </Link>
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
        const order = orders.find((c) => c.listing_id === l.id && c.order.is_auction)
        const state = !ended ? (top ? ['success', 'Highest bid'] : ['danger', 'Outbid']) : top ? ['success', 'Won'] : ['neutral', 'Not won']
        return (
          <li key={l.id}>
            <Link to={order ? `/buyer/messages/${order.id}` : link(l.id)}>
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
