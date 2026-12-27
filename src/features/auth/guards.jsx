import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { homePathFor, useAuth } from '../../context/AuthContext'
import { Spinner } from '../../components/ui'
import { SuspendedPage } from './SuspendedPage'

export function RequireAuth() {
  const { user, loading, suspension } = useAuth()
  const location = useLocation()
  if (loading) return <Spinner center />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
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

/** Everyone except admins, who only have the admin side. Visitors may browse; RequireAuth guards the rest. */
export function RequireTrader() {
  const { isAdmin, loading, suspension } = useAuth()
  if (loading) return <Spinner center />
  if (suspension) return <SuspendedPage />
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

/** The address without a page: buyer side for visitors, otherwise the user's own side. */
export function StartPage() {
  const auth = useAuth()
  if (auth.loading) return <Spinner center />
  return <Navigate to={auth.user ? homePathFor(auth) : '/buyer'} replace />
}

/** Buyers go back to the listing they came from. Sellers and admins always land on their own side. */
export function RedirectIfAuthed() {
  const auth = useAuth()
  const { state } = useLocation()
  if (auth.loading) return <Spinner center />
  if (auth.user) {
    const back = !auth.isAdmin && auth.accountType !== 'seller' && state?.from?.startsWith('/buyer') ? state.from : null
    return <Navigate to={back ?? homePathFor(auth)} replace />
  }
  return <Outlet />
}
