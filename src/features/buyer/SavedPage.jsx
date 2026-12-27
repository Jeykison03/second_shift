import { useEffect, useState } from 'react'
import { Heart } from 'lucide-react'
import { errorMessage } from '../../lib/format'
import { Alert, Button, EmptyState } from '../../components/ui'
import { PageHeader } from '../seller/PageHeader'
import { listCards } from './buyerApi'
import { Skeletons } from './BrowsePage'
import { ListingCard, useSaved } from './ListingCard'

export default function SavedPage() {
  const { ids, ready } = useSaved()
  const [cards, setCards] = useState(null)
  const [error, setError] = useState(null)
  const key = ids.join(',')
  useEffect(() => {
    if (!ready) return
    let alive = true
    listCards(key ? key.split(',') : []).then((rows) => { if (alive) { setCards(rows); setError(null) } }, (e) => { if (alive) setError(errorMessage(e)) })
    return () => { alive = false }
  }, [key, ready])
  const shown = ids.map((id) => cards?.find((c) => c.id === id)).filter(Boolean)
  return (
    <>
      <PageHeader title="Saved" description="Devices you want to keep an eye on." />
      {error ? <Alert tone="danger">{error}</Alert> : !cards ? <Skeletons n={4} />
        : shown.length ? <div className="card-grid wide">{shown.map((c) => <ListingCard key={c.id} card={c} />)}</div>
        : <EmptyState icon={Heart} title="Nothing saved yet" action={<Button variant="primary" to="/buyer">Browse devices</Button>}>Press the heart on a listing to find it again here.</EmptyState>}
    </>
  )
}
