import { Navigate, Route, Routes } from 'react-router-dom'
import AdminLayout from './AdminLayout'
import OverviewPage from './OverviewPage'
import VerificationsPage from './VerificationsPage'
import ReportsPage from './ReportsPage'
import UsersPage from './UsersPage'
import CompaniesPage from './CompaniesPage'
import ListingsPage from './ListingsPage'
import ChatsPage from './ChatsPage'
import AnswersPage from './AnswersPage'
import ActivityPage from './ActivityPage'

export default function AdminRoutes() {
  return (
    <Routes>
      <Route element={<AdminLayout />}>
        <Route index element={<OverviewPage />} />
        <Route path="verifications" element={<VerificationsPage />} />
        <Route path="reports" element={<ReportsPage />} />
        <Route path="chats" element={<ChatsPage />} />
        <Route path="answers" element={<AnswersPage />} />
        <Route path="users" element={<UsersPage />} />
        <Route path="companies" element={<CompaniesPage />} />
        <Route path="listings" element={<ListingsPage />} />
        <Route path="activity" element={<ActivityPage />} />
        <Route path="*" element={<Navigate to="/admin" replace />} />
      </Route>
    </Routes>
  )
}
