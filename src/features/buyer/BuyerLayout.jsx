import '../../styles/market.css'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ChevronDown, Flag, Gavel, Heart, Home, LayoutGrid, LogOut, MessageCircle, Package, Search, Settings, Store, User, X,
} from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { initials } from '../../lib/format'
import { Button, Logo } from '../../components/ui'
import { ListingDetailsModal } from '../../components/listing/ListingDetailsModal'
import { CountDot, NotificationBell } from '../trade/NotificationBell'
import { TradeProvider, useTrade } from '../trade/useTrade'
import { listCategories } from './buyerApi'
import { categoryIcon } from './categories'
import { BuyPanel } from './BuyPanel'
import { LivePricesProvider } from './LivePrices'
import { SavedProvider, useItemLink } from './ListingCard'

export default function BuyerLayout() {
  return <TradeProvider side="buyer"><SavedProvider><LivePricesProvider><Shell /></LivePricesProvider></SavedProvider></TradeProvider>
}

function Shell() {
  const { user, accountType, companies } = useAuth()
  const { unread } = useTrade()
  const { pathname, search } = useLocation()
  const [params] = useSearchParams()
  const [categories, setCategories] = useState(null)
  const item = params.get('item')
  const link = useItemLink()
  const navigate = useNavigate()
  const signIn = { from: pathname + search }
  const seller = accountType === 'seller' && user

  useEffect(() => { listCategories().then(setCategories, () => setCategories([])) }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  const close = useCallback(() => navigate(link(null), { replace: true, preventScrollReset: true }), [pathname, search]) // eslint-disable-line

  return (
    <div className="shell market">
      <a className="skip-link" href="#content" onClick={(e) => { e.preventDefault(); document.getElementById('content')?.focus() }}>Skip to content</a>
      <header className="market-top">
        <div className="market-bar">
          <Logo to="/buyer" />
          <SearchBox />
          <div className="market-actions">
            {seller && <Button size="sm" icon={Store} to={companies.length ? '/seller' : '/seller/setup'} className="only-wide">Seller side</Button>}
            {user ? (
              <>
                <NavLink to="/buyer/saved" className="icon-link only-wide" aria-label="Saved"><Heart /></NavLink>
                <NavLink to="/buyer/messages" className="icon-link only-wide" aria-label={unread.length ? `Messages, ${unread.length} unread` : 'Messages'}><MessageCircle /><CountDot n={unread.length} /></NavLink>
                <NotificationBell />
                <AccountMenu seller={seller} />
              </>
            ) : (
              <>
                <Button size="sm" variant="ghost" to="/login" state={signIn}>Sign in</Button>
                <Button size="sm" variant="primary" to="/register">Sign up</Button>
              </>
            )}
          </div>
        </div>
        <CategoryBar categories={categories ?? []} />
      </header>

      <main className="market-main" id="content" tabIndex={-1}><Outlet context={{ categories }} /></main>

      <nav className="bottom-nav" aria-label="Buyer navigation">
        <NavLink to="/buyer" end className="bottom-link"><Home />Browse</NavLink>
        <NavLink to="/buyer/saved" className="bottom-link"><Heart />Saved</NavLink>
        <NavLink to="/buyer/messages" className="bottom-link"><span className="bottom-icon"><MessageCircle /><CountDot n={unread.length} /></span>Messages</NavLink>
        <NavLink to="/buyer/orders" className="bottom-link"><Package />Orders</NavLink>
        <NavLink to="/buyer/settings" className="bottom-link"><User />Account</NavLink>
      </nav>

      {item && <ListingDetailsModal key={item} listingId={item} onClose={close} aside={(data, reload) => <BuyPanel data={data} reload={reload} />} />}
    </div>
  )
}

function SearchBox() {
  const [params] = useSearchParams()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const current = pathname === '/buyer' ? params.get('q') ?? '' : ''
  const [text, setText] = useState(current)
  useEffect(() => setText(current), [current])

  function go(q) {
    // keep the chosen filters when searching from the results
    const next = new URLSearchParams(pathname === '/buyer' ? params : undefined)
    if (q) next.set('q', q); else next.delete('q')
    navigate({ pathname: '/buyer', search: next.toString() })
  }
  return (
    <form className="market-search" role="search" onSubmit={(e) => { e.preventDefault(); go(text.trim()) }}>
      <Search size={20} aria-hidden />
      <input type="search" enterKeyHint="search" aria-label="Search devices" placeholder="Search laptops, monitors, brands…" maxLength={100} value={text} onChange={(e) => setText(e.target.value)} />
      {text && <button type="button" className="market-clear" aria-label="Clear search" onClick={() => { setText(''); if (current) go('') }}><X size={18} /></button>}
      <button type="submit" className="market-go">Search</button>
    </form>
  )
}

function CategoryBar({ categories }) {
  const [params] = useSearchParams()
  const { pathname } = useLocation()
  const here = pathname === '/buyer'
  const cat = here ? params.get('cat') : null
  const auctions = here && !cat && params.get('sale') === 'auction'
  const all = here && !cat && !auctions
  const ref = useRef(null)
  useEffect(() => { ref.current?.querySelector('.is-active')?.scrollIntoView({ block: 'nearest', inline: 'center' }) }, [cat, categories])
  return (
    <nav className="cat-bar" aria-label="Categories" ref={ref}>
      <Link to="/buyer" className={all ? 'is-active' : ''}><LayoutGrid />All</Link>
      <Link to="/buyer?sale=auction&sort=ending" className={auctions ? 'is-active' : ''}><Gavel />Auctions</Link>
      {categories.map((c) => {
        const Icon = categoryIcon(c.icon)
        return <Link key={c.id} to={`/buyer?cat=${c.slug}`} className={cat === c.slug ? 'is-active' : ''}><Icon />{c.name}</Link>
      })}
    </nav>
  )
}

function AccountMenu({ seller }) {
  const { profile, user, company, companies, signOut } = useAuth()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  const navigate = useNavigate()
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (e.key === 'Escape' || (e.type === 'mousedown' && !ref.current?.contains(e.target))) setOpen(false) }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close) }
  }, [open])
  const name = profile?.full_name || user.email
  const go = (to) => () => { setOpen(false); navigate(to) }
  return (
    <div className="menu" ref={ref}>
      <button type="button" className="btn btn-ghost btn-sm account-btn" aria-expanded={open} aria-label="Your account" onClick={() => setOpen((o) => !o)}>
        <span className="avatar">{initials(name)}</span><ChevronDown size={16} />
      </button>
      {open && (
        <div className="menu-panel">
          <div className="menu-head">
            <div style={{ fontWeight: 650, color: 'var(--ink-900)' }}>{name}</div>
            <div className="xs muted">{company && !company.is_personal ? company.name : 'Private buyer'}</div>
          </div>
          <button className="menu-item" onClick={go('/buyer/orders')}><Package />Orders</button>
          <button className="menu-item" onClick={go('/buyer/messages')}><MessageCircle />Messages</button>
          <button className="menu-item" onClick={go('/buyer/saved')}><Heart />Saved</button>
          <button className="menu-item" onClick={go('/buyer/settings')}><Settings />Settings</button>
          <button className="menu-item" onClick={go('/buyer/reports')}><Flag />Report a problem</button>
          {seller && <button className="menu-item" onClick={go(companies.length ? '/seller' : '/seller/setup')}><Store />Seller side</button>}
          <button className="menu-item" onClick={signOut}><LogOut />Log out</button>
        </div>
      )}
    </div>
  )
}
