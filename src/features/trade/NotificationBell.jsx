import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Bell, CheckCheck, Flag, Gavel, MessageCircle, PackageCheck, ShieldCheck, Star } from 'lucide-react'
import { timeAgo } from '../../lib/format'
import { markNotificationsRead } from './tradeApi'
import { useTrade } from './useTrade'

const ICONS = { new_message: MessageCircle, order_update: PackageCheck, outbid: Gavel, new_bid: Gavel, new_review: Star }
const iconFor = (type) => ICONS[type] ?? (type.startsWith('report') ? Flag : type.startsWith('verification') ? ShieldCheck : Bell)

function linkFor(n, side) {
  if (n.type.startsWith('verification')) return '/seller/verification'
  if (n.type.startsWith('report')) return `/${side}/reports`
  return n.link?.startsWith('/buyer') || n.link?.startsWith('/seller') ? n.link : null
}

export function NotificationBell() {
  const { side, notifications, refresh } = useTrade()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const navigate = useNavigate()
  const unread = notifications.filter((n) => !n.read_at).length

  useEffect(() => {
    if (!open) return
    const close = (e) => { if (e.key === 'Escape' || (e.type === 'mousedown' && !ref.current?.contains(e.target))) setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
  }, [open])

  async function openOne(n) {
    setOpen(false)
    const link = linkFor(n, side)
    if (link) navigate(link)
    if (!n.read_at) { await markNotificationsRead({ id: n.id }).catch(() => {}); refresh() }
  }

  return (
    <div className="menu" ref={ref}>
      <button type="button" className="icon-link" aria-expanded={open} aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} onClick={() => setOpen((o) => !o)}>
        <Bell /><CountDot n={unread} />
      </button>
      {open && (
        <div className="menu-panel notif-panel">
          <div className="row-between notif-head">
            <strong>Notifications</strong>
            {unread > 0 && <button type="button" className="text-btn" onClick={async () => { await markNotificationsRead({}).catch(() => {}); refresh() }}><CheckCheck size={16} />Mark all read</button>}
          </div>
          {notifications.length === 0 ? <p className="small muted notif-empty">Nothing yet. We tell you here about messages, orders and bids.</p> : (
            <ul>
              {notifications.map((n) => {
                const Icon = iconFor(n.type)
                return (
                  <li key={n.id}>
                    <button type="button" className={n.read_at ? '' : 'is-new'} onClick={() => openOne(n)}>
                      <span className="notif-icon"><Icon size={18} /></span>
                      <span><strong>{n.title}</strong>{n.body && <span className="clamp-2">{n.body}</span>}<span className="xs muted">{timeAgo(n.created_at)}</span></span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}

export function CountDot({ n }) {
  return n > 0 ? <span className="count-dot" aria-hidden>{n > 9 ? '9+' : n}</span> : null
}
