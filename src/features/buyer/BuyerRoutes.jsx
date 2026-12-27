import { Navigate, Route, Routes } from 'react-router-dom'
import { RequireAuth } from '../auth/guards'
import MessagesPage from '../trade/MessagesPage'
import ReportsPage from '../seller/ReportsPage'
import BuyerLayout from './BuyerLayout'
import BrowsePage from './BrowsePage'
import OrdersPage from './OrdersPage'
import SavedPage from './SavedPage'
import SellerPage from './SellerPage'
import SettingsPage from './SettingsPage'

export default function BuyerRoutes() {
  return (
    <Routes>
      <Route element={<BuyerLayout />}>
        <Route index element={<BrowsePage />} />
        <Route path="sellers/:id" element={<SellerPage />} />
        <Route element={<RequireAuth />}>
          <Route path="saved" element={<SavedPage />} />
          <Route path="messages/:id?" element={<MessagesPage side="buyer" />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="reports" element={<ReportsPage side="buyer" />} />
        </Route>
        <Route path="*" element={<Navigate to="/buyer" replace />} />
      </Route>
    </Routes>
  )
}
