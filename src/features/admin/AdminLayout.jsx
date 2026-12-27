import '../../styles/admin.css'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Building2, ChevronDown, Flag, History, LayoutDashboard, LogOut, MessageCircle, MessageCircleQuestion, Package, ShieldCheck, Users } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { initials } from '../../lib/format'
import { Badge, Logo } from '../../components/ui'
import { getStats } from './adminApi'
import { useLoad } from './parts'

const NAV = [
  { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true, mobile: true },
  { to: '/admin/verifications', label: 'Verifications', short: 'Verify', icon: ShieldCheck, count: 'pending_verifications', mobile: true },
  { to: '/admin/reports', label: 'Reports', icon: Flag, count: 'open_reports', mobile: true },
  { to: '/admin/chats', label: 'Chats', icon: MessageCircle, count: 'waiting_chats', mobile: true },
  { to: '/admin/users', label: 'Users', icon: Users, mobile: true },
  { to: '/admin/companies', label: 'Companies', icon: Building2 },
  { to: '/admin/listings', label: 'Listings', icon: Package },
  { to: '/admin/answers', label: 'Chat answers', icon: MessageCircleQuestion },
  { to: '/admin/activity', label: 'Activity log', icon: History },
]

export default function AdminLayout() {
  const { pathname } = useLocation()
  const stats = useLoad(getStats, [])
  const { reload } = stats
  useEffect(() => { window.scrollTo(0, 0) }, [pathname])
  // keep the counts in the menu fresh, so new chats and reports show up
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) reload() }, 60000)
    return () => clearInterval(timer)
  }, [reload])

  return (
    <div className="shell shell-admin">
      <header className="topbar">
        <div className="row" style={{ gap: 12 }}><Logo to="/admin" /><Badge tone="brand">Admin</Badge></div>
        <AdminMenu />
      </header>
      <div className="shell-body">
        <nav className="sidebar" aria-label="Admin navigation">
          {NAV.map(({ to, label, icon: Icon, end, count }) => (
            <NavLink key={to} to={to} end={end} className="nav-link">
              <Icon aria-hidden />{label}
              {stats.data?.[count] > 0 && <span className="nav-count" aria-label={`${stats.data[count]} waiting`}>{stats.data[count]}</span>}
            </NavLink>
          ))}
        </nav>
        <main className="content"><div className="content-inner"><Outlet context={stats} /></div></main>
      </div>
      <nav className="bottom-nav" aria-label="Admin navigation">
        {NAV.filter((x) => x.mobile).map(({ to, label, short, icon: Icon, end, count }) => (
          <NavLink key={to} to={to} end={end} className="bottom-link">
            <span style={{ position: 'relative' }}><Icon />{stats.data?.[count] > 0 && <span className="bottom-dot" />}</span>{short ?? label}
          </NavLink>
        ))}
      </nav>
    </div>
  )
}

function AdminMenu() {
  const { profile, user, signOut } = useAuth()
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
  const name = profile?.full_name || user?.email
  const go = (to) => { setOpen(false); navigate(to) }
  return (
    <div className="menu" ref={ref}>
      <button className="btn btn-ghost btn-sm" style={{ paddingLeft: 4, gap: 6 }} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu" aria-label="Account menu">
        <span className="avatar">{initials(name)}</span><ChevronDown size={16} />
      </button>
      {open && (
        <div className="menu-panel" role="menu">
          <div className="menu-head">
            <div style={{ fontWeight: 650, color: 'var(--ink-900)' }}>{name}</div>
            <div className="xs muted">Platform admin</div>
          </div>
          <button className="menu-item only-mobile" role="menuitem" onClick={() => go('/admin/companies')}><Building2 />Companies</button>
          <button className="menu-item only-mobile" role="menuitem" onClick={() => go('/admin/listings')}><Package />Listings</button>
          <button className="menu-item only-mobile" role="menuitem" onClick={() => go('/admin/answers')}><MessageCircleQuestion />Chat answers</button>
          <button className="menu-item only-mobile" role="menuitem" onClick={() => go('/admin/activity')}><History />Activity log</button>
          <button className="menu-item" role="menuitem" onClick={signOut}><LogOut />Log out</button>
        </div>
      )}
    </div>
  )
}
