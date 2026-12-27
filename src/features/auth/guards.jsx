import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { homePathFor, useAuth } from '../../context/AuthContext'
import { Spinner } from '../../components/ui'
import { SuspendedPage } from './SuspendedPage'

export function RequireAuth() {
  const { user, loading, suspension } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner center />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  if (suspension) return <SuspendedPage />
  return <Outlet />
}

/** Admin area. This only hides the pages: the database checks every admin read and action itself. */
export function RequireAdmin() {
  const auth = useAuth()
  if (auth.loading) return <Spinner center />
  if (!auth.isAdmin) return <Navigate to={homePathFor(auth)} replace />
  return <Outlet />
}

/** Buyer area: buyers and sellers. Admin accounts only have the admin side. */
export function RequireTrader() {
  const { isAdmin, loading } = useAuth()
  if (loading) return <Spinner center />
  if (isAdmin) return <Navigate to="/admin" replace />
  return <Outlet />
}

/** Seller area: only seller accounts (buyers are sent to the buyer side). Needs a company. */
export function RequireSeller() {
  const { accountType, companies, loading } = useAuth()
  if (loading) return <Spinner center />
  if (accountType !== 'seller') return <Navigate to="/buyer" replace />
  if (!companies.length) return <Navigate to="/seller/setup" replace />
  return <Outlet />
}

export function RedirectIfAuthed() {
  const auth = useAuth()
  if (auth.loading) return <Spinner center />
  if (auth.user) return <Navigate to={homePathFor(auth)} replace />
  return <Outlet />
}
