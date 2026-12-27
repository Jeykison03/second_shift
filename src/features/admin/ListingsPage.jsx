import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Gavel, ImageIcon, Package, RotateCcw, Trash2, X } from 'lucide-react'
import { formatDateTime, formatPrice, timeAgo } from '../../lib/format'
import { publicUrl } from '../../lib/storage'
import { BUCKETS } from '../../lib/constants'
import { ListingDetailsModal } from '../../components/listing/ListingDetailsModal'
import { Button, StatusBadge } from '../../components/ui'
import { PageHeader } from '../seller/PageHeader'
import { listListings, removeListing, restoreListing } from './adminApi'
import { REMOVE_REASONS } from './constants'
import { DataTable, ReasonDialog, useAction, useFilters, useLoad } from './parts'

const FILTERS = [
  { key: 'all', label: 'All' }, { key: 'active', label: 'Active' }, { key: 'auction', label: 'Auctions' }, { key: 'reserved', label: 'Reserved' },
  { key: 'sold', label: 'Sold' }, { key: 'archived', label: 'Paused' }, { key: 'draft', label: 'Drafts' }, { key: 'removed', label: 'Removed' },
]

export default function ListingsPage() {
  const state = useFilters('all')
  const { reload: reloadStats } = useOutletContext()
  const query = useLoad(() => listListings({ search: state.search, filter: state.filter, company: state.company, n: state.n }), [state.search, state.filter, state.company, state.n])
  const [removing, setRemoving] = useState(null)
  const [run, busy] = useAction()
  const done = () => { state.set({ open: '' }); setRemoving(null); query.reload(); reloadStats() }

  async function remove(reason) {
    const ok = await run(() => removeListing(removing.id, reason), 'Listing removed')
    if (ok) done()
    return ok
  }
  async function restore(l) {
    if (await run(() => restoreListing(l.id), 'Listing restored as paused')) done()
  }

  return (
    <>
      <PageHeader title="Listings" description="Everything sellers have created, including drafts and removed listings."
        actions={state.company && <Button size="sm" icon={X} onClick={() => state.set({ company: '', page: '' })}>Show all companies</Button>} />
      <DataTable label="Listings" filters={FILTERS} state={state} query={query} searchPlaceholder="Listing title"
        columns={['Listing', 'Price', 'Units', 'Created', 'Status']}
        empty={{ icon: Package, title: 'No listings found', text: 'Try another search or filter.' }}
        renderRow={(l) => {
          const cover = [...(l.photos ?? [])].sort((a, b) => Number(b.is_cover) - Number(a.is_cover) || a.position - b.position)[0]
          const src = publicUrl(BUCKETS.listingPhotos, cover?.storage_path)
          return (
            <tr key={l.id}>
              <td data-label="Listing">
                <div className="person"><span className="company-logo" aria-hidden>{src ? <img src={src} alt="" loading="lazy" /> : <ImageIcon size={18} />}</span>
                  <div><button type="button" className="cell-link" onClick={() => state.set({ open: l.id })}>{l.title}</button><small>{l.company?.name}</small></div></div>
              </td>
              <td data-label="Price" className="nowrap">
                {l.sale_type === 'auction'
                  ? <><span className="row" style={{ gap: 4 }}><Gavel size={14} aria-label="Auction" />{formatPrice(l.current_bid_cents ?? l.auction_start_cents)}</span><small>{l.bid_count} bid{l.bid_count === 1 ? '' : 's'}</small></>
                  : formatPrice(l.unit_price_cents)}
              </td>
              <td data-label="Units">{l.quantity_available} of {l.quantity_total}</td>
              <td data-label="Created" className="nowrap" title={formatDateTime(l.created_at)}>{timeAgo(l.created_at)}</td>
              <td data-label="Status"><StatusBadge status={l.status} /></td>
            </tr>
          )
        }} />
      {state.open && !removing && (
        <ListingDetailsModal listingId={state.open} onClose={() => state.set({ open: '' })}
          actions={(l) => (l.status === 'removed'
            ? <Button variant="primary" icon={RotateCcw} loading={busy} onClick={() => restore(l)}>Restore listing</Button>
            : <Button variant="danger" icon={Trash2} onClick={() => setRemoving(l)}>Remove listing…</Button>)} />
      )}
      {removing && (
        <ReasonDialog title="Remove this listing?" icon={Trash2} confirmLabel="Remove listing" presets={REMOVE_REASONS}
          intro={<>“{removing.title}” disappears for buyers and the seller can't publish it again. You can restore it later.</>}
          onConfirm={remove} onClose={() => setRemoving(null)} />
      )}
    </>
  )
}
