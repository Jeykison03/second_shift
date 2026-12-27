import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Spinner } from './components/ui'
import { RequireAdmin, RequireTrader, RequireAuth, RequireSeller, RedirectIfAuthed, StartPage } from './features/auth/guards'
import NotFoundPage from './pages/NotFoundPage'
import LoginPage from './features/auth/LoginPage'
import RegisterPage from './features/auth/RegisterPage'
import ForgotPasswordPage from './features/auth/ForgotPasswordPage'
import SellerLayout from './features/seller/SellerLayout'
import CompanySetupPage from './features/seller/CompanySetupPage'
import DashboardPage from './features/seller/DashboardPage'
import ListingEditorPage from './features/seller/listing/ListingEditorPage'
import CompanyProfilePage from './features/seller/CompanyProfilePage'
import VerificationPage from './features/seller/VerificationPage'
import PickupLocationsPage from './features/seller/PickupLocationsPage'
import SellerPage from './features/buyer/SellerPage'
import SellerReportsPage from './features/seller/ReportsPage'
import { HelpChat } from './features/help/HelpChat'
import MessagesPage from './features/trade/MessagesPage'

// Loaded only when an admin opens the admin side, so sellers and buyers never download it.
const AdminRoutes = lazy(() => import('./features/admin/AdminRoutes'))
const BuyerRoutes = lazy(() => import('./features/buyer/BuyerRoutes'))

export default function App() {
  return (
    <>
      <Routes>
        {/* Visitors start on the buyer side, signed-in users on their own side */}
        <Route path="/" element={<StartPage />} />

        {/* Shared auth (same for buyers and sellers) */}
        <Route element={<RedirectIfAuthed />}>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
        </Route>
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />

        {/* ---------- Buyer side (Person B): visitors may browse, the rest needs an account ---------- */}
        <Route element={<RequireTrader />}>
          <Route path="/buyer/*" element={<Suspense fallback={<Spinner center />}><BuyerRoutes /></Suspense>} />
        </Route>

        <Route element={<RequireAuth />}>
          <Route path="/onboarding" element={<Navigate to="/" replace />} />

          {/* ---------- Admin side ---------- */}
          <Route element={<RequireAdmin />}>
            <Route path="/admin/*" element={<Suspense fallback={<Spinner center />}><AdminRoutes /></Suspense>} />
          </Route>

          {/* Sellers and buyers only: an admin account has no seller or buyer side */}
          <Route element={<RequireTrader />}>
            {/* ---------- Seller side (Person A) ---------- */}
            <Route path="/seller/setup" element={<CompanySetupPage />} />
            <Route element={<RequireSeller />}>
              <Route path="/seller" element={<SellerLayout />}>
                <Route index element={<DashboardPage />} />
                <Route path="listings" element={<Navigate to="/seller" replace />} />
                <Route path="listings/new" element={<ListingEditorPage />} />
                <Route path="listings/:id/edit" element={<ListingEditorPage />} />
                <Route path="company" element={<CompanyProfilePage />} />
                <Route path="verification" element={<VerificationPage />} />
                <Route path="pickup-locations" element={<PickupLocationsPage />} />
                <Route path="messages/:id?" element={<MessagesPage side="seller" />} />
                <Route path="buyers/:id" element={<SellerPage side="seller" />} />
                <Route path="reports" element={<SellerReportsPage side="seller" />} />
                <Route path="account" element={<Navigate to="/seller/company" replace />} />
              </Route>
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      <HelpChat />
    </>
  )
}
