import { useEffect, useState } from 'react'
import { Banknote, CalendarClock, Check, CheckCircle2, MapPin, PackageCheck, Phone, ShieldAlert, Star, Wrench } from 'lucide-react'
import { errorMessage, formatDateTime, formatPrice, toCents } from '../../lib/format'
import { INSPECTIONS, ORDER_STATUS, PAYMENT_METHODS, optionLabel } from '../../lib/constants'
import { Alert, Badge, Button, Input, Modal, Select, Spinner, Textarea, useToast } from '../../components/ui'
import { addReview, confirmTerms, orderAction, orderContact, pickupLocations, proposeTerms } from './tradeApi'

const STEPS = ['Request', 'Accepted', 'Pickup agreed', 'Done']

/** The order next to a chat: price, answer, pickup, payment, testing and rating. */
export function DealPanel({ side, conversation: c, order: o, onChange }) {
  const toast = useToast()
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [asking, setAsking] = useState(null) // 'counter' | 'decline' | 'cancel' | 'complete'
  const [editing, setEditing] = useState(false)
  const buyer = side === 'buyer'
  const other = buyer ? 'seller' : 'buyer'

  if (!o) {
    return (
      <div className="deal stack">
        <h2>No order yet</h2>
        <p className="small muted">{buyer ? 'Ask your questions first. When you are ready, send a request with the quantity and your price.' : 'The buyer is only asking so far. You can accept or decline here once they send a request.'}</p>
        {buyer && c.listing?.status === 'active' && <Button variant="primary" block to={`/buyer/messages/${c.id}?item=${c.listing_id}`}>{c.listing.sale_type === 'auction' ? 'Open auction' : 'Request to buy'}</Button>}
      </div>
    )
  }

  async function run(name, fn, message) {
    setBusy(name); setError(null)
    try { await fn(); setAsking(null); setEditing(false); if (message) toast(message); await onChange() } catch (e) { setError(errorMessage(e)) } finally { setBusy(null) }
  }
  const act = (name, message, cents) => run(name, () => orderAction(o.id, name, cents), message)

  const terms = o.pickups.find((p) => ['proposed', 'confirmed'].includes(p.status)) ?? o.pickups.find((p) => p.status === 'completed')
  const unit = o.counter_unit_price_cents ?? o.offered_unit_price_cents ?? o.asking_unit_price_cents
  const stage = o.status === 'completed' ? 4 : o.status === 'accepted' ? (terms?.status === 'confirmed' ? 3 : 2) : 1
  const dead = o.status === 'declined' || o.status === 'cancelled'
  const myTurn = o.status === 'pending' && (o.counter_unit_price_cents ? buyer : !buyer)
  const mine = buyer ? o.buyer_company_id : o.seller_company_id
  const theirs = buyer ? o.seller_company_id : o.buyer_company_id

  return (
    <div className="deal stack">
      <div className="row-between"><h2>{o.is_auction ? 'Won auction' : 'Order'}</h2><Badge tone={ORDER_STATUS[o.status].tone}>{ORDER_STATUS[o.status].label}</Badge></div>
      {!dead && (
        <ol className="deal-steps" aria-label={`Step ${Math.min(stage, 4)} of 4`}>
          {STEPS.map((s, i) => <li key={s} className={i < stage ? 'is-done' : i === stage ? 'is-next' : ''}><span>{i < stage && <Check size={12} />}</span>{s}</li>)}
        </ol>
      )}

      <dl className="deal-price-box">
        {unit != null && <div><dt>{o.quantity} × {formatPrice(unit)}</dt><dd>{stage > 1 ? 'Agreed price' : o.counter_unit_price_cents ? 'Counter-offer' : o.offered_unit_price_cents ? 'Offer' : 'Asking price'}</dd></div>}
        {o.is_auction && o.quantity > 1 && <div><dt>{o.quantity} units</dt><dd>One lot</dd></div>}
        {(o.counter_unit_price_cents || o.offered_unit_price_cents) && <div className="muted"><dt>Listed at</dt><dd>{formatPrice(o.asking_unit_price_cents)}</dd></div>}
        <div className="deal-total"><dt>Total</dt><dd>{formatPrice(o.total_cents)}</dd></div>
      </dl>

      {error && <Alert tone="danger">{error}</Alert>}

      {o.status === 'pending' && (myTurn ? (
        <div className="stack-sm">
          <Button variant="primary" block loading={busy === 'accept'} disabled={!!busy} onClick={() => act('accept', 'Accepted. Now agree on the pickup.')}>Accept {formatPrice(o.total_cents)}</Button>
          <div className="deal-pair">
            {buyer ? <Button disabled={!!busy} onClick={() => setAsking('cancel')}>Say no</Button> : <>
              <Button disabled={!!busy} onClick={() => setAsking('counter')}>Counter-offer</Button>
              <Button variant="danger" disabled={!!busy} onClick={() => setAsking('decline')}>Decline</Button>
            </>}
          </div>
        </div>
      ) : (
        <>
          <p className="small muted">{buyer ? 'The seller can accept, decline or suggest another price. We notify you here.' : 'Your counter-offer was sent. The buyer decides now.'}</p>
          {buyer ? <Button size="sm" disabled={!!busy} onClick={() => setAsking('cancel')}>Withdraw request</Button> : <Button size="sm" disabled={!!busy} onClick={() => setAsking('counter')}>Change counter-offer</Button>}
        </>
      ))}
      {o.status === 'pending' && buyer && c.listing && c.listing.status !== 'active' && <Alert tone="warning">This listing isn't available right now, so the request may not go through.</Alert>}

      {['accepted', 'completed'].includes(o.status) && (
        <>
          {o.status === 'accepted' && (!terms || editing) ? (
            <TermsForm order={o} current={terms} busy={busy === 'terms'} onCancel={terms ? () => setEditing(false) : null}
              onSubmit={(t) => run('terms', () => proposeTerms(o.id, t), `Sent. The ${other} has to confirm it.`)} />
          ) : terms && (
            <section className="deal-terms">
              <h3>Pickup & payment</h3>
              <Terms t={terms} />
              {terms.status === 'confirmed' && <p className="row small deal-ok"><CheckCircle2 size={16} />You both agreed on this</p>}
              {terms.status === 'proposed' && (terms.proposed_by_side === side ? <p className="small muted">Waiting for the {other} to confirm.</p>
                : <Button variant="primary" block loading={busy === 'confirm'} disabled={!!busy} onClick={() => run('confirm', () => confirmTerms(terms.id), 'Pickup confirmed')}>Confirm</Button>)}
              {o.status === 'accepted' && <Button size="sm" disabled={!!busy} onClick={() => setEditing(true)}>Suggest a change</Button>}
            </section>
          )}
          <Contact orderId={o.id} label={other} />
        </>
      )}

      {o.status === 'accepted' && (
        <>
          {buyer && <p className="deal-hint"><ShieldAlert size={18} /><span>Don't pay before you have seen and tested the device.</span></p>}
          <div className="stack-sm">
            <Button block variant={terms?.status === 'confirmed' && !editing ? 'primary' : 'secondary'} icon={PackageCheck} disabled={!!busy} onClick={() => setAsking('complete')}>{buyer ? 'I got the device' : 'Handed over and paid'}</Button>
            <Button block variant="ghost" disabled={!!busy} onClick={() => setAsking('cancel')}>Cancel order</Button>
          </div>
        </>
      )}
      {o.status === 'completed' && <Rating order={o} mine={mine} other={other} busy={busy === 'review'} onSubmit={(stars, text) => run('review', () => addReview(o, mine, theirs, stars, text), 'Thank you for your rating')} />}
      {dead && buyer && c.listing?.status === 'active' && !o.is_auction && <Button block to={`/buyer/messages/${c.id}?item=${c.listing_id}`}>Send a new request</Button>}

      {asking === 'counter' && <CounterModal order={o} busy={busy === 'counter'} error={error} onClose={() => setAsking(null)} onSubmit={(cents) => act('counter', 'Counter-offer sent', cents)} />}
      {asking && asking !== 'counter' && <ConfirmModal action={asking} order={o} buyer={buyer} busy={busy === asking} error={error} onClose={() => setAsking(null)} onConfirm={() => act(asking)} />}
    </div>
  )
}

function Terms({ t }) {
  const l = t.location
  return (
    <ul className="terms">
      <li><CalendarClock size={18} /><span>{formatDateTime(t.scheduled_for)}</span></li>
      <li><MapPin size={18} /><span>{t.place ?? (l ? [l.label, l.street, l.city].filter(Boolean).join(', ') : 'Address was removed')}{l?.opening_hours && <small>{l.opening_hours}</small>}{l?.instructions && <small>{l.instructions}</small>}</span></li>
      <li><Banknote size={18} /><span>{optionLabel(PAYMENT_METHODS, t.payment_method)}</span></li>
      <li><Wrench size={18} /><span>{optionLabel(INSPECTIONS, t.inspection)}</span></li>
      {t.notes && <li className="terms-note">{t.notes}</li>}
    </ul>
  )
}

const localInput = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d }

function TermsForm({ order, current, busy, onSubmit, onCancel }) {
  const [places, setPlaces] = useState(null)
  const [f, setF] = useState(() => ({
    when: localInput(current && new Date(current.scheduled_for) > new Date() ? new Date(current.scheduled_for) : tomorrow()), place: current?.pickup_location_id ?? (current?.place ? 'other' : ''), other: current?.place ?? '',
    payment: current?.payment_method ?? 'cash', inspection: current?.inspection ?? 'at_pickup', notes: current?.notes ?? '',
  }))
  const [errors, setErrors] = useState({})
  const set = (k) => (e) => { setF((x) => ({ ...x, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })) }
  useEffect(() => {
    let alive = true
    pickupLocations(order.seller_company_id).catch(() => []).then((rows) => {
      if (!alive) return
      setPlaces(rows)
      setF((x) => (x.place ? x : { ...x, place: rows[0]?.id ?? 'other' }))
    })
    return () => { alive = false }
  }, [order.seller_company_id])
  if (!places) return <Spinner center />

  function submit(e) {
    e.preventDefault()
    const bad = {}
    const when = new Date(f.when)
    if (Number.isNaN(when.getTime()) || when <= new Date()) bad.when = 'Choose a time in the future.'
    if (f.place === 'other' && f.other.trim().length < 3) bad.other = 'Write where you want to meet.'
    setErrors(bad)
    if (Object.keys(bad).length) return
    onSubmit({ when: when.toISOString(), payment: f.payment, inspection: f.inspection, notes: f.notes.trim() || null,
      locationId: f.place === 'other' ? null : f.place, place: f.place === 'other' ? f.other.trim() : null })
  }
  return (
    <form className="deal-terms stack" onSubmit={submit} noValidate>
      <div><h3>{current ? 'Suggest a change' : 'Agree on pickup & payment'}</h3><p className="small muted">The other side confirms or suggests something else.</p></div>
      <Input label="When" type="datetime-local" value={f.when} min={localInput(new Date())} onChange={set('when')} error={errors.when} />
      <Select label="Where" value={f.place} onChange={set('place')} options={[...places.map((p) => ({ value: p.id, label: `${p.label}, ${p.city}` })), { value: 'other', label: 'Another place' }]}
        hint={places.find((p) => p.id === f.place)?.street} />
      {f.place === 'other' && <Input label="Meeting place" maxLength={200} value={f.other} onChange={set('other')} error={errors.other} placeholder="Fort Railway Station, main entrance" />}
      <Select label="Payment" value={f.payment} onChange={set('payment')} options={PAYMENT_METHODS} />
      <Select label="Testing" value={f.inspection} onChange={set('inspection')} options={INSPECTIONS} />
      <Textarea label="Note" rows={2} maxLength={1000} value={f.notes} onChange={set('notes')} placeholder="Please bring the charger." hint="Optional" />
      <Button type="submit" variant="primary" block loading={busy}>Send suggestion</Button>
      {onCancel && <Button variant="ghost" block disabled={busy} onClick={onCancel}>Keep it as it is</Button>}
    </form>
  )
}

function Contact({ orderId, label }) {
  const [who, setWho] = useState(null)
  useEffect(() => { orderContact(orderId).then(setWho, () => {}) }, [orderId])
  if (!who) return null
  return (
    <div className="deal-contact">
      <Phone size={18} />
      <span><strong>{who.name ?? `The ${label}`}</strong>{who.phone ? <a href={`tel:${who.phone.replace(/[^+\d]/g, '')}`}>{who.phone}</a> : <span className="small muted">No phone number. Write here in the chat.</span>}</span>
    </div>
  )
}

const CONFIRM = {
  decline: { title: 'Decline this request?', text: 'The buyer is told that you declined. They can send a new request.', yes: 'Decline', danger: true },
  complete: { title: 'Is everything done?', buyerText: 'Only confirm when you have the device and it works. This closes the order.', text: 'Only confirm when the buyer has the device and you have your money. This closes the order.', yes: 'Yes, close the order' },
  cancel: { title: 'Cancel this order?', text: 'The units go back on sale and the other side is told.', yes: 'Cancel order', danger: true },
  withdraw: { title: 'Withdraw your request?', text: 'The seller is told. You can send a new request later.', yes: 'Withdraw', danger: true },
}
function ConfirmModal({ action, order, buyer, busy, error, onClose, onConfirm }) {
  const c = CONFIRM[action === 'cancel' && order.status === 'pending' ? 'withdraw' : action]
  return (
    <Modal open title={c.title} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Back</Button><Button variant={c.danger ? 'danger' : 'primary'} loading={busy} onClick={onConfirm}>{c.yes}</Button></>}>
      <div className="stack">{error && <Alert tone="danger">{error}</Alert>}<p>{(buyer && c.buyerText) || c.text}</p></div>
    </Modal>
  )
}

function CounterModal({ order, busy, error, onClose, onSubmit }) {
  const [price, setPrice] = useState('')
  const cents = toCents(price)
  const submit = (e) => { e.preventDefault(); if (cents > 0) onSubmit(cents) }
  return (
    <Modal open title="Counter-offer" onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Back</Button><Button variant="primary" loading={busy} disabled={!(cents > 0)} onClick={submit}>Send</Button></>}>
      <form className="stack" onSubmit={submit}>
        {error && <Alert tone="danger">{error}</Alert>}
        <Input label="Your price per unit" prefix="Rs." inputMode="decimal" autoFocus value={price} onChange={(e) => setPrice(e.target.value)}
          hint={`Buyer: ${formatPrice(order.offered_unit_price_cents ?? order.asking_unit_price_cents)} · Listed: ${formatPrice(order.asking_unit_price_cents)}`} />
        {cents > 0 && <p>Total for {order.quantity}: <strong>{formatPrice(cents * order.quantity)}</strong></p>}
      </form>
    </Modal>
  )
}

function Rating({ order, mine, other, busy, onSubmit }) {
  const [stars, setStars] = useState(0)
  const [text, setText] = useState('')
  const given = order.reviews.find((r) => r.reviewer_company_id === mine)
  const got = order.reviews.find((r) => r.reviewer_company_id !== mine)
  return (
    <section className="deal-terms stack">
      {given ? <div><h3>Your rating</h3><Stars value={given.rating} />{given.comment && <p className="small">{given.comment}</p>}</div> : (
        <form className="stack-sm" onSubmit={(e) => { e.preventDefault(); if (stars) onSubmit(stars, text) }}>
          <h3>How was the {other}?</h3>
          <div className="star-input" role="radiogroup" aria-label="Stars">
            {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={stars === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} className={n <= stars ? 'is-on' : ''} onClick={() => setStars(n)}><Star fill={n <= stars ? 'currentColor' : 'none'} /></button>)}
          </div>
          <Textarea label="Comment" rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} hint="Optional. Everyone can read it." />
          <Button type="submit" variant="primary" loading={busy} disabled={!stars}>Send rating</Button>
        </form>
      )}
      {got && <div><h3>The {other} rated you</h3><Stars value={got.rating} />{got.comment && <p className="small">{got.comment}</p>}</div>}
    </section>
  )
}

export function Stars({ value }) {
  return <span className="stars" role="img" aria-label={`${value} of 5 stars`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} size={16} fill={n <= Math.round(value) ? 'currentColor' : 'none'} />)}</span>
}
