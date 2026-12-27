import { Ban } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { Button, EmptyState, Logo } from '../../components/ui'

/** Shown instead of the app when an admin suspended this account. */
export function SuspendedPage() {
  const { suspension, signOut } = useAuth()
  return (
    <div style={{ minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>
      <nav className="landing-nav" style={{ width: '100%' }}><Logo /></nav>
      <div style={{ flex: 1, display: 'grid', placeItems: 'center' }}>
        <EmptyState icon={Ban} title="Your account is suspended" action={<Button onClick={signOut}>Log out</Button>}>
          You can't sell, buy or send messages right now. Reason: {suspension.reason}
        </EmptyState>
      </div>
    </div>
  )
}
