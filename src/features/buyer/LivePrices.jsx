import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { livePrices } from './buyerApi'

const LiveCtx = createContext(null)
const EVERY = 5000

/** Keeps price, bids and status of all listing cards on the page up to date, without a page refresh. */
export function LivePricesProvider({ children }) {
  const shown = useRef(new Map()) // listing id -> number of cards on the page
  const [live, setLive] = useState({})

  const refresh = useCallback(async () => {
    const ids = [...shown.current.keys()]
    if (document.hidden || !ids.length) return
    try {
      const rows = await livePrices(ids)
      setLive((old) => (rows.some((r) => JSON.stringify(old[r.id]) !== JSON.stringify(r)) ? { ...old, ...Object.fromEntries(rows.map((r) => [r.id, r])) } : old))
    } catch { /* tried again in a few seconds */ }
  }, [])

  useEffect(() => {
    const timer = setInterval(refresh, EVERY)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('listing-changed', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('listing-changed', refresh)
    }
  }, [refresh])

  const watch = useCallback((id) => {
    const m = shown.current
    m.set(id, (m.get(id) ?? 0) + 1)
    return () => { if (m.get(id) > 1) m.set(id, m.get(id) - 1); else m.delete(id) }
  }, [])

  const value = useMemo(() => ({ live, watch }), [live, watch])
  return <LiveCtx.Provider value={value}>{children}</LiveCtx.Provider>
}

/** The card with its newest price, bids and status. */
export function useLiveCard(card) {
  const { live, watch } = useContext(LiveCtx)
  useEffect(() => watch(card.id), [watch, card.id])
  return live[card.id] ? { ...card, ...live[card.id] } : card
}
