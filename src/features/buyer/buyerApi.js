import { supabase, unwrap } from '../../lib/supabase'

export const PAGE_SIZE = 24
export const SORTS = [
  { value: 'new', label: 'Newest first' },
  { value: 'price', label: 'Lowest price' },
  { value: '-price', label: 'Highest price' },
  { value: 'ending', label: 'Auctions ending soon' },
]

export const listCategories = async () => unwrap(await supabase.from('categories').select('id, slug, name, icon').order('sort_order'))

/** Listings a buyer can still get: published, and for auctions not ended yet. */
const open = () => supabase.from('listing_cards').select('*', { count: 'exact' })
  .eq('status', 'active').or(`sale_type.eq.fixed,auction_ends_at.gt.${new Date().toISOString()}`)

const singular = (w) => (w.length > 4 ? w.replace(/(es|s)$/, '') : w)

/** f: the filters from the address bar, see useBrowse(). */
export async function searchListings(f, categories, limit = PAGE_SIZE) {
  let q = open()
  // Every word has to match the title, brand, model or description (also its beginning), the category or the seller.
  for (const word of (f.q.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).slice(0, 8)) {
    const cats = word.length > 2 ? categories.filter((c) => c.name.toLowerCase().split(/\W+/).some((n) => n.startsWith(singular(word)))) : []
    q = q.or([`search.fts(simple)."${word}:*"`, word.length > 2 && `company_name.ilike."*${word}*"`, cats.length && `category_id.in.(${cats.map((c) => c.id)})`].filter(Boolean).join(','))
  }
  if (f.cat) q = q.eq('category_slug', f.cat)
  if (f.sale) q = q.eq('sale_type', f.sale)
  if (f.min) q = q.gte('price_cents', Number(f.min) * 100)
  if (f.max) q = q.lte('price_cents', Number(f.max) * 100)
  if (f.grades.length) q = q.in('condition_grade', f.grades)
  if (f.district) q = q.eq('company_district', f.district)
  if (f.verified) q = q.eq('seller_verified', true)
  if (f.warranty) q = q.neq('warranty_type', 'none')
  if (f.returns) q = q.eq('returns_accepted', true)
  if (f.offers) q = q.eq('price_negotiable', true)
  if (f.sort === 'price' || f.sort === '-price') q = q.order('price_cents', { ascending: f.sort === 'price' })
  if (f.sort === 'ending') q = q.order('auction_ends_at', { ascending: true, nullsFirst: false })
  const { data, count, error } = await q.order('published_at', { ascending: false }).order('id').range(0, limit - 1)
  if (error) throw error
  return { rows: data, count }
}

export const endingSoon = async () => unwrap(await open().eq('sale_type', 'auction').order('auction_ends_at').limit(4))

export const listFavoriteIds = async () => unwrap(await supabase.from('favorites').select('listing_id').order('created_at', { ascending: false })).map((r) => r.listing_id)
export const setFavorite = async (userId, id, on) => unwrap(on
  ? await supabase.from('favorites').upsert({ user_id: userId, listing_id: id }, { onConflict: 'user_id,listing_id', ignoreDuplicates: true })
  : await supabase.from('favorites').delete().eq('user_id', userId).eq('listing_id', id))
export const livePrices = async (ids) => unwrap(await supabase.from('listing_cards')
  .select('id, status, unit_price_cents, original_price_cents, price_negotiable, quantity_available, current_bid_cents, bid_count, auction_start_cents, auction_ends_at').in('id', ids))
export const listCards = async (ids) => (ids.length ? unwrap(await supabase.from('listing_cards').select('*').in('id', ids)) : [])

export const countView = (id) => supabase.rpc('increment_listing_view', { p_listing_id: id }).then(() => {})

/** The user's own chat and order about a listing, if there is one. */
export const conversationFor = async (listingId) => unwrap(await supabase.from('conversations')
  .select('id, orders:purchase_requests(status, created_at)').eq('listing_id', listingId).limit(1).maybeSingle())
export const contactSeller = async (listingId, body, companyId) => unwrap(await supabase.rpc('contact_seller', { p_listing_id: listingId, p_body: body, p_company_id: companyId ?? null }))
export const requestToBuy = async (r) => unwrap(await supabase.rpc('request_to_buy', {
  p_listing_id: r.listingId, p_quantity: r.quantity, p_offer_cents: r.offerCents ?? null, p_message: r.message || null, p_company_id: r.companyId ?? null,
}))
export const placeBid = async (listingId, cents) => unwrap(await supabase.from('listing_bids').insert({ listing_id: listingId, amount_cents: cents }))

/** My bids, one row per auction with my highest bid. */
export async function listMyBids(userId) {
  const rows = unwrap(await supabase.from('listing_bids')
    .select('amount_cents, created_at, listing:listings(id, title, status, current_bid_cents, bid_count, auction_ends_at, photos:listing_photos(storage_path, is_cover, position))')
    .eq('bidder_id', userId).order('amount_cents', { ascending: false }).limit(300))
  const best = new Map()
  for (const r of rows) if (r.listing && !best.has(r.listing.id)) best.set(r.listing.id, r)
  return [...best.values()].sort((a, b) => new Date(b.listing.auction_ends_at) - new Date(a.listing.auction_ends_at))
}

/** Public profile of a seller, or of a buyer (private buyers are only visible to sellers they write to). */
export async function getProfile(id, selling) {
  let company = supabase.from('companies').select('id, name, is_personal, description, industry, company_size, website, city, region, logo_path, verification_status, created_at').eq('id', id)
  if (selling) company = company.eq('is_seller', true)
  const [row, rating, reviews, listings] = await Promise.all([
    company.maybeSingle().then(unwrap),
    supabase.from('company_ratings').select('avg_rating, review_count').eq('company_id', id).maybeSingle().then(unwrap),
    supabase.from('reviews').select('id, rating, comment, created_at, reviewer:companies!reviews_reviewer_company_id_fkey(name)').eq('reviewed_company_id', id).order('created_at', { ascending: false }).limit(20).then(unwrap),
    selling ? open().eq('company_id', id).order('published_at', { ascending: false }).limit(60).then(unwrap) : [],
  ])
  return { company: row, rating, reviews, listings }
}
