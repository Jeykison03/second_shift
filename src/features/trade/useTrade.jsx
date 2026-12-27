import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { listNotifications, settleAuctions, unreadConversations } from './tradeApi'

const TradeCtx = createContext(null)

/** Runs now, every `ms` while the tab is visible, and when the user comes back to the tab. */
export function usePolling(fn, ms, enabled = true) {
  useEffect(() => {
    if (!enabled) return
    const tick = () => { if (!document.hidden) fn() }
    fn()
    const timer = setInterval(tick, ms)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick) }
  }, [fn, ms, enabled])
}

/** Unread chats and notifications for the bar at the top. Also turns ended auctions into orders. */
export function TradeProvider({ side, children }) {
  const { user, companies } = useAuth()
  const [unread, setUnread] = useState([])
  const [notifications, setNotifications] = useState([])
  const uid = user?.id
  const key = companies.map((c) => c.id).join(',')
  const ids = useMemo(() => (key ? key.split(',') : []), [key])

  const refresh = useCallback(async () => {
    // a failed check in the background is simply repeated later
    await Promise.all([
      unreadConversations(side, ids, uid).then(setUnread, () => {}),
      listNotifications().then(setNotifications, () => {}),
    ])
  }, [side, ids, uid])
  usePolling(refresh, 30000, !!uid)
  useEffect(() => { if (uid) settleAuctions().then((n) => { if (n) refresh() }, () => {}) }, [uid, refresh])

  const value = useMemo(() => ({ side, ids, unread, notifications, refresh }), [side, ids, unread, notifications, refresh])
  return <TradeCtx.Provider value={value}>{children}</TradeCtx.Provider>
}
export const useTrade = () => useContext(TradeCtx)
