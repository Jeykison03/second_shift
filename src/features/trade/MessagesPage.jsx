import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, ChevronDown, ImageIcon, MessageCircle, MessagesSquare, Send, ShieldCheck } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { errorMessage, formatDateTime, initials, timeAgo } from '../../lib/format'
import { publicUrl } from '../../lib/storage'
import { BUCKETS, ORDER_STATUS } from '../../lib/constants'
import { Alert, Badge, Button, EmptyState, Spinner } from '../../components/ui'
import { getOrder, listConversations, listMessages, markConversationRead, markNotificationsRead, sendMessage } from './tradeApi'
import { usePolling, useTrade } from './useTrade'
import { DealPanel } from './DealPanel'
import { RatingText, profilePath } from './Rating'

const FILTERS = [['all', 'All'], ['open', 'Open orders'], ['unread', 'Unread']]
const isOpen = (c) => ['pending', 'accepted'].includes(c.order?.status)

export function coverUrl(photos) {
  const cover = [...(photos ?? [])].sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || a.position - b.position)[0]
  return publicUrl(BUCKETS.listingPhotos, cover?.storage_path)
}

export const ratedBy = (order, side) => order.reviews?.find((r) => r.reviewer_company_id === order[`${side}_company_id`])

/** What has to happen next, from this side's point of view. mine: it is this side's turn. */
export function nextStep(order, side) {
  if (!order) return { text: 'Question', tone: 'neutral' }
  const other = side === 'buyer' ? 'seller' : 'buyer'
  const mine = (text) => ({ text, tone: 'brand', mine: true })
  if (order.status === 'pending') {
    const turn = order.counter_unit_price_cents ? 'buyer' : 'seller'
    if (turn !== side) return { text: `Waiting for the ${other}`, tone: 'warning' }
    return mine(side === 'buyer' ? 'Answer the counter-offer' : 'Answer the request')
  }
  if (order.status === 'accepted') {
    const terms = order.pickups?.find((p) => ['proposed', 'confirmed'].includes(p.status))
    if (!terms) return mine('Agree on pickup')
    if (terms.status === 'proposed') return terms.proposed_by_side === side ? { text: `Waiting for the ${other}`, tone: 'warning' } : mine('Confirm the pickup')
    return { text: `Pickup ${new Date(terms.scheduled_for).toLocaleDateString('en-LK', { day: 'numeric', month: 'short' })}`, tone: 'success' }
  }
  if (order.status === 'completed' && !ratedBy(order, side)) return mine(`Rate the ${other}`)
  return { text: ORDER_STATUS[order.status].label, tone: ORDER_STATUS[order.status].tone }
}

/** Chats about listings with the order next to them. Used on both sides. */
export default function MessagesPage({ side }) {
  const { id } = useParams()
  const { ids, unread } = useTrade()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [filter, setFilter] = useState('all')
  const load = useCallback(async () => {
    try { setRows(await listConversations(side, ids)); setError(null) } catch (e) { setError(errorMessage(e)) }
  }, [side, ids])
  usePolling(load, 20000)

  const shown = (rows ?? []).filter((c) => filter === 'all' || (filter === 'open' ? isOpen(c) : unread.includes(c.id)))
  const active = rows?.find((c) => c.id === id)

  return (
    <div className={`inbox ${id ? 'has-chat' : ''}`}>
      <section className="inbox-list" aria-label="Chats">
        <header>
          <h1>{side === 'seller' ? 'Orders & messages' : 'Messages'}</h1>
          <div className="chips">{FILTERS.map(([k, label]) => <button key={k} type="button" aria-pressed={filter === k} className={`chip ${filter === k ? 'is-active' : ''}`} onClick={() => setFilter(k)}>{label}</button>)}</div>
        </header>
        {error && <Alert tone="danger" action={<Button size="sm" onClick={load}>Try again</Button>}>{error}</Alert>}
        {!rows ? !error && <Spinner center /> : shown.length === 0 ? (
          <EmptyState icon={MessagesSquare} title={rows.length ? 'Nothing here' : 'No messages yet'} action={!rows.length && side === 'buyer' && <Button to="/buyer">Browse devices</Button>}>
            {rows.length ? 'No chats match this filter.' : side === 'buyer' ? 'Ask a seller a question or request a device, and the chat appears here.' : 'When a buyer asks a question or sends a request, you answer it here.'}
          </EmptyState>
        ) : (
          <ul>
            {shown.map((c) => {
              const other = side === 'buyer' ? c.seller : c.buyer
              const img = coverUrl(c.listing?.photos)
              const step = c.order && nextStep(c.order, side)
              const isNew = unread.includes(c.id) && c.id !== id
              return (
                <li key={c.id}>
                  <Link to={`/${side}/messages/${c.id}`} className={`inbox-row ${c.id === id ? 'is-active' : ''} ${isNew ? 'is-new' : ''}`} aria-current={c.id === id ? 'page' : undefined}>
                    <span className="listing-thumb">{img ? <img src={img} alt="" loading="lazy" /> : <ImageIcon size={20} />}</span>
                    <span className="inbox-text">
                      <span className="inbox-top"><strong>{other?.name ?? 'Deleted account'}</strong><time className="xs muted">{timeAgo(c.last_message_at)}</time></span>
                      {other && <span className="xs"><RatingText rating={other.rating} /></span>}
                      <span className="inbox-title">{c.listing?.title ?? c.listing_title}</span>
                      <span className="inbox-last">{c.last_message}</span>
                      {step && <Badge tone={step.tone}>{step.text}</Badge>}
                    </span>
                    {isNew && <span className="new-dot" aria-label="Unread" />}
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>
      {!id ? <section className="inbox-none"><EmptyState icon={MessageCircle} title="Choose a chat">Messages, prices and pickups are all in one place.</EmptyState></section>
        : active ? <Chat key={id} side={side} conversation={active} onChange={load} />
        : rows && <section className="inbox-none"><EmptyState icon={MessageCircle} title="Chat not found" action={<Button to={`/${side}/messages`}>All messages</Button>}>It may belong to another account.</EmptyState></section>}
    </div>
  )
}

function Chat({ side, conversation: c, onChange }) {
  const { user } = useAuth()
  const { refresh } = useTrade()
  const [messages, setMessages] = useState(null)
  const [order, setOrder] = useState(undefined)
  const [error, setError] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [details, setDetails] = useState(false) // phones: order below the title
  const log = useRef(null)
  const last = useRef(null)
  const other = side === 'buyer' ? c.seller : c.buyer

  const load = useCallback(async () => {
    try {
      const [rows, latest] = await Promise.all([listMessages(c.id), getOrder(c.id)])
      setMessages(rows); setOrder(latest); setError(null)
      const newest = rows.at(-1)?.id
      if (newest !== last.current) {
        last.current = newest
        await Promise.all([markConversationRead(c.id), markNotificationsRead({ link: `/${side}/messages/${c.id}` })])
        refresh()
      }
    } catch (e) { setError(errorMessage(e)) }
  }, [c.id, side, refresh])
  usePolling(load, 6000)
  const count = messages?.length
  useEffect(() => { if (log.current) log.current.scrollTop = log.current.scrollHeight }, [count])
  const changed = useCallback(async () => { await load(); onChange() }, [load, onChange])

  async function submit(e) {
    e.preventDefault()
    const body = text.trim()
    if (!body || busy) return
    setBusy(true)
    try { await sendMessage(c.id, body); setText(''); await changed() } catch (err) { setError(errorMessage(err)) } finally { setBusy(false) }
  }

  const theirSide = (m) => m.sender_id !== user.id
  const step = order && nextStep(order, side)
  const title = c.listing?.title ?? c.listing_title
  const quick = side === 'buyer'
    ? ['Is it still available?', 'How is the battery?', 'Can I test it at pickup?', 'When can I pick it up?']
    : ['Yes, it is still available.', 'You can test it at pickup.', 'When would you like to come?']

  return (
    <>
      <section className="chat" aria-label={`Chat with ${other?.name}`}>
        <header className="chat-head">
          <Link to={`/${side}/messages`} className="icon-link chat-back" aria-label="All messages"><ArrowLeft /></Link>
          <span className="avatar">{initials(other?.name)}</span>
          <div className="chat-who">
            <span className="chat-name">{other ? <Link to={profilePath(side, other.id)}>{other.name}</Link> : 'Deleted account'}{side === 'buyer' && c.seller?.verification_status === 'verified' && <ShieldCheck size={15} aria-label="Verified seller" />}{other && <RatingText rating={other.rating} />}</span>
            {c.listing_id ? <Link to={side === 'buyer' ? `/buyer/messages/${c.id}?item=${c.listing_id}` : `/seller?view=${c.listing_id}`} className="small">{title}</Link> : <span className="small muted">{title} (deleted)</span>}
          </div>
        </header>
        <button type="button" className={`deal-toggle ${step?.mine ? 'is-mine' : ''}`} aria-expanded={details} onClick={() => setDetails(!details)}>
          <span>{order ? step.text : 'Order details'}</span><ChevronDown size={18} />
        </button>
        <div className={`deal-inline ${details ? 'is-open' : ''}`}>{details && order !== undefined && <DealPanel side={side} conversation={c} order={order} onChange={changed} />}</div>
        <div className="chat-log" ref={log} role="log" aria-live="polite">
          {!messages ? !error && <Spinner center /> : messages.map((m, i) => {
            const day = new Date(m.created_at).toDateString()
            const newDay = i === 0 || new Date(messages[i - 1].created_at).toDateString() !== day
            return (
              <div key={m.id} className="chat-item">
                {newDay && <div className="chat-day">{day === new Date().toDateString() ? 'Today' : new Date(m.created_at).toLocaleDateString('en-LK', { weekday: 'short', day: 'numeric', month: 'short' })}</div>}
                {m.kind === 'event' ? <div className="chat-event" title={formatDateTime(m.created_at)}>{m.body}</div> : (
                  <div className={`bubble ${theirSide(m) ? '' : 'is-me'}`}>{m.body}<time dateTime={m.created_at}>{new Date(m.created_at).toLocaleTimeString('en-LK', { hour: 'numeric', minute: '2-digit' })}</time></div>
                )}
              </div>
            )
          })}
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        {messages && !messages.some((m) => m.kind === 'text' && !theirSide(m)) && (
          <div className="chips quick">{quick.map((q) => <button key={q} type="button" className="chip" onClick={() => setText(q)}>{q}</button>)}</div>
        )}
        <form className="chat-form" onSubmit={submit}>
          <textarea rows={1} aria-label="Message" placeholder="Write a message" maxLength={5000} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) submit(e) }} />
          <Button type="submit" variant="primary" icon={Send} aria-label="Send" loading={busy} disabled={!text.trim()} />
        </form>
      </section>
      <aside className="deal-side" aria-label="Order">{order === undefined ? !error && <Spinner center /> : <DealPanel side={side} conversation={c} order={order} onChange={changed} />}</aside>
    </>
  )
}
