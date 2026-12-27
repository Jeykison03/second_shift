import { useEffect, useMemo, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { ArrowRight, Gavel, MessageCircle, SearchX, ShieldCheck, SlidersHorizontal, Wrench, X } from 'lucide-react'
import { errorMessage } from '../../lib/format'
import { CONDITION_GRADES, DISTRICTS, gradeLabel } from '../../lib/constants'
import { Alert, Button, Checkbox, EmptyState, Input, Modal, Select } from '../../components/ui'
import { PAGE_SIZE, SORTS, endingSoon, searchListings } from './buyerApi'
import { categoryIcon } from './categories'
import { ListingCard } from './ListingCard'

const FLAGS = { verified: 'Verified sellers', offers: 'Open to offers', warranty: 'With warranty', returns: 'Returns accepted' }

/** All filters live in the address bar, so Back works and a search can be shared. */
function useBrowse() {
  const [params, setParams] = useSearchParams()
  const get = (k) => params.get(k) ?? ''
  const digits = (k) => get(k).replace(/\D/g, '').slice(0, 9)
  const f = {
    q: get('q'), cat: get('cat'), sale: ['auction', 'fixed'].includes(get('sale')) ? get('sale') : '', min: digits('min'), max: digits('max'),
    grades: get('grade').split(',').filter((g) => CONDITION_GRADES.some((x) => x.value === g)),
    district: get('district'), sort: get('sort') || 'new',
    ...Object.fromEntries(Object.keys(FLAGS).map((k) => [k, get(k) === '1'])),
  }
  const set = (changes) => setParams((p) => {
    const next = new URLSearchParams(p)
    for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v === true ? '1' : v); else next.delete(k)
    return next
  })
  const refined = !!(f.min || f.max || f.grades.length || f.district || Object.keys(FLAGS).some((k) => f[k]))
  return { f, set, refined, isHome: !f.q && !f.cat && !f.sale && !refined && !params.get('sort') }
}

export default function BrowsePage() {
  const { categories } = useOutletContext()
  const { f, set, refined, isHome } = useBrowse()
  const key = JSON.stringify(f)
  const [limit, setLimit] = useState({ key, n: PAGE_SIZE })
  const n = limit.key === key ? limit.n : PAGE_SIZE
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [sheet, setSheet] = useState(false)

  useEffect(() => {
    if (!categories) return
    let alive = true
    setBusy(true); setError(null)
    searchListings(JSON.parse(key), categories, n)
      .then((r) => { if (alive) setResult(r) }, (e) => { if (alive) setError(errorMessage(e)) })
      .finally(() => { if (alive) setBusy(false) })
    return () => { alive = false }
  }, [key, n, categories, attempt])

  const category = categories?.find((c) => c.slug === f.cat)
  const title = f.q ? `Results for “${f.q}”` : category?.name ?? (f.sale === 'auction' ? 'Live auctions' : 'All devices')
  const chips = [
    category && f.q && [category.name, { cat: '' }],
    f.sale && f.cat && [f.sale === 'auction' ? 'Auctions' : 'Fixed price', { sale: '' }],
    (f.min || f.max) && [`Rs. ${f.min ? Number(f.min).toLocaleString('en') : '0'} – ${f.max ? Number(f.max).toLocaleString('en') : 'any'}`, { min: '', max: '' }],
    ...f.grades.map((g) => [gradeLabel(g), { grade: f.grades.filter((x) => x !== g).join(',') }]),
    f.district && [f.district, { district: '' }],
    ...Object.entries(FLAGS).filter(([k]) => f[k]).map(([k, label]) => [label, { [k]: '' }]),
  ].filter(Boolean)
  const clear = { min: '', max: '', grade: '', district: '', ...Object.fromEntries(Object.keys(FLAGS).map((k) => [k, ''])) }

  return (
    <>
      {isHome && <HomeTop categories={categories} />}
      <section className="browse" aria-label="Devices">
        <aside className="filters" aria-label="Filters">
          <div className="row-between"><h2 className="filters-title">Filters</h2>{refined && <button type="button" className="text-btn" onClick={() => set(clear)}>Clear all</button>}</div>
          <Filters f={f} set={set} />
        </aside>
        <div className="browse-main">
          <div className="browse-head">
            <div>
              {isHome ? <h2>Just listed</h2> : <h1>{title}</h1>}
              <p className="small muted" role="status">{result ? `${result.count} ${result.count === 1 ? 'device' : 'devices'}` : ' '}</p>
            </div>
            <div className="row browse-tools">
              <Button size="sm" icon={SlidersHorizontal} className="filters-btn" onClick={() => setSheet(true)}>Filters{chips.length > 0 && ` (${chips.length})`}</Button>
              <Select aria-label="Sort by" value={f.sort} options={SORTS} onChange={(e) => set({ sort: e.target.value === 'new' ? '' : e.target.value })} />
            </div>
          </div>
          {chips.length > 0 && (
            <div className="chips" style={{ marginBottom: 16 }}>
              {chips.map(([label, change]) => <button key={label} type="button" className="chip" aria-label={`Remove filter ${label}`} onClick={() => set(change)}>{label}<X size={14} /></button>)}
            </div>
          )}
          {error ? <Alert tone="danger" action={<Button size="sm" onClick={() => setAttempt((a) => a + 1)}>Try again</Button>}>{error}</Alert>
            : !result ? <Skeletons />
            : result.rows.length === 0 ? (
              <EmptyState icon={SearchX} title="No devices found" action={<Button to="/buyer">Show all devices</Button>}>
                {chips.length ? 'Try removing a filter or searching for something else.' : 'Try another word, for example only the brand.'}
              </EmptyState>
            ) : (
              <>
                <div className={`card-grid ${busy ? 'is-busy' : ''}`}>{result.rows.map((c) => <ListingCard key={c.id} card={c} />)}</div>
                {result.count > result.rows.length && (
                  <div className="load-more"><Button loading={busy} onClick={() => setLimit({ key, n: n + PAGE_SIZE })}>Show more</Button></div>
                )}
              </>
            )}
        </div>
      </section>
      <Modal open={sheet} title="Filters" onClose={() => setSheet(false)} footer={<>
        <Button variant="ghost" onClick={() => set(clear)}>Clear all</Button>
        <Button variant="primary" onClick={() => setSheet(false)}>{result ? `Show ${result.count} ${result.count === 1 ? 'device' : 'devices'}` : 'Show devices'}</Button>
      </>}><Filters f={f} set={set} /></Modal>
    </>
  )
}

function Filters({ f, set }) {
  const [price, setPrice] = useState({ min: f.min, max: f.max })
  useEffect(() => setPrice({ min: f.min, max: f.max }), [f.min, f.max])
  const digits = (e) => e.target.value.replace(/\D/g, '').slice(0, 9)
  const apply = (e) => { e?.preventDefault(); if (price.min !== f.min || price.max !== f.max) set(price) }
  return (
    <div className="filter-list">
      <fieldset>
        <legend>How to buy</legend>
        <div className="segmented">
          {[['', 'All'], ['fixed', 'Fixed price'], ['auction', 'Auction']].map(([v, label]) => (
            <button key={v} type="button" aria-pressed={f.sale === v} onClick={() => set({ sale: v })}>{label}</button>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Price in Rs.</legend>
        <form className="price-range" onSubmit={apply}>
          <Input aria-label="Lowest price" inputMode="numeric" placeholder="From" value={price.min} onChange={(e) => setPrice({ ...price, min: digits(e) })} onBlur={apply} />
          <Input aria-label="Highest price" inputMode="numeric" placeholder="To" value={price.max} onChange={(e) => setPrice({ ...price, max: digits(e) })} onBlur={apply} />
          <button type="submit" className="sr-only">Apply price</button>
        </form>
      </fieldset>
      <fieldset>
        <legend>Condition</legend>
        {CONDITION_GRADES.map((g) => (
          <Checkbox key={g.value} label={g.label} checked={f.grades.includes(g.value)}
            onChange={(e) => set({ grade: (e.target.checked ? [...f.grades, g.value] : f.grades.filter((x) => x !== g.value)).join(',') })} />
        ))}
      </fieldset>
      <fieldset>
        <legend>Seller</legend>
        {Object.entries(FLAGS).map(([k, label]) => <Checkbox key={k} label={label} checked={f[k]} onChange={(e) => set({ [k]: e.target.checked })} />)}
      </fieldset>
      <Select label="District" placeholder="All of Sri Lanka" value={f.district} options={[...DISTRICTS].sort()} onChange={(e) => set({ district: e.target.value })} />
    </div>
  )
}

function HomeTop({ categories }) {
  const [auctions, setAuctions] = useState([])
  useEffect(() => { endingSoon().then(setAuctions, () => {}) }, [])
  const top = useMemo(() => (categories ?? []).slice(0, 8), [categories])
  return (
    <>
      <section className="market-hero">
        <div>
          <h1>Office devices from companies, for less than new</h1>
          <p>Laptops, monitors and more from businesses across Sri Lanka. Every seller confirms that the data was wiped.</p>
          <div className="row">
            <Button variant="accent" size="lg" to="/buyer?cat=laptops">See laptops</Button>
            <Button size="lg" className="on-dark" icon={Gavel} to="/buyer?sale=auction&sort=ending">Live auctions</Button>
          </div>
        </div>
        <img src={`${import.meta.env.BASE_URL}images/thinkpad.jpg`} alt="" />
      </section>

      <ul className="how">
        <li><ShieldCheck /><span><strong>Verified sellers</strong>We check the documents of companies with the badge.</span></li>
        <li><MessageCircle /><span><strong>Agree directly</strong>Chat about the price, pickup and payment.</span></li>
        <li><Wrench /><span><strong>Test before you pay</strong>Meet the seller and try the device first.</span></li>
      </ul>

      <section className="home-section" aria-label="Categories">
        <h2>Shop by category</h2>
        <div className="cat-tiles">
          {top.map((c) => { const Icon = categoryIcon(c.icon); return <Link key={c.id} to={`/buyer?cat=${c.slug}`}><Icon />{c.name}</Link> })}
        </div>
      </section>

      {auctions.length > 0 && (
        <section className="home-section" aria-label="Auctions ending soon">
          <div className="row-between"><h2>Auctions ending soon</h2><Link to="/buyer?sale=auction&sort=ending" className="more-link">All auctions<ArrowRight size={16} /></Link></div>
          <div className="card-grid wide">{auctions.map((c) => <ListingCard key={c.id} card={c} />)}</div>
        </section>
      )}
    </>
  )
}

export function Skeletons({ n = 6 }) {
  return <div className="card-grid" aria-busy="true" aria-label="Loading">{Array.from({ length: n }, (_, i) => <div key={i} className="card skeleton"><div /><span /><span /></div>)}</div>
}
