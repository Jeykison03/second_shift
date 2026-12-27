import { supabase, unwrap } from '../../lib/supabase'

/** Shared by both sides. side: 'buyer' | 'seller'. ids: the companies the user belongs to. */
const sideColumn = (side) => (side === 'buyer' ? 'buyer_company_id' : 'seller_company_id')
const PHOTOS = 'photos:listing_photos(storage_path, is_cover, position)'

/** Company id -> { avg_rating, review_count } */
export async function listRatings(companyIds) {
  const unique = [...new Set(companyIds.filter(Boolean))]
  if (!unique.length) return new Map()
  const rows = unwrap(await supabase.from('company_ratings').select('company_id, avg_rating, review_count').in('company_id', unique))
  return new Map(rows.map((r) => [r.company_id, r]))
}

export async function listConversations(side, ids) {
  if (!ids.length) return []
  const rows = unwrap(await supabase.from('conversations')
    .select(`id, listing_id, listing_title, last_message, last_message_at,
      buyer:companies!conversations_buyer_company_id_fkey(id, name, is_personal, logo_path, city),
      seller:companies!conversations_seller_company_id_fkey(id, name, logo_path, verification_status, city),
      listing:listings(id, title, status, sale_type, price_negotiable, ${PHOTOS}),
      orders:purchase_requests(id, status, quantity, total_cents, counter_unit_price_cents, is_auction, created_at, completed_at, buyer_company_id, seller_company_id,
        pickups(id, status, scheduled_for, proposed_by_side), reviews(reviewer_company_id, rating))`)
    .in(sideColumn(side), ids).order('last_message_at', { ascending: false, nullsFirst: false }).limit(200))
  const other = side === 'buyer' ? 'seller' : 'buyer'
  const ratings = await listRatings(rows.map((c) => c[other]?.id))
  return rows.map((c) => ({ ...c, order: newest(c.orders), [other]: c[other] && { ...c[other], rating: ratings.get(c[other].id) ?? null } }))
}
const newest = (rows) => [...(rows ?? [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))[0] ?? null

/** Newest 300, shown oldest first. */
export async function listMessages(conversationId) {
  const rows = unwrap(await supabase.from('messages').select('id, sender_id, kind, body, created_at')
    .eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(300))
  return rows.reverse()
}
export const sendMessage = async (conversationId, body) => unwrap(await supabase.from('messages').insert({ conversation_id: conversationId, body }))
export const markConversationRead = async (id) => unwrap(await supabase.rpc('mark_conversation_read', { p_conversation_id: id }))

/** Conversation ids with unread messages from the other side. */
export async function unreadConversations(side, ids, userId) {
  if (!ids.length) return []
  const rows = unwrap(await supabase.from('messages').select(`conversation_id, conversation:conversations!inner(${sideColumn(side)})`)
    .in(`conversation.${sideColumn(side)}`, ids).is('read_at', null).neq('sender_id', userId).limit(500))
  return [...new Set(rows.map((r) => r.conversation_id))]
}

export async function getOrder(conversationId) {
  const rows = unwrap(await supabase.from('purchase_requests')
    .select('*, pickups(*, location:pickup_locations(label, street, city, district, opening_hours, instructions)), reviews(id, reviewer_company_id, rating, comment)')
    .eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(1))
  return rows[0] ?? null
}
export const orderAction = async (id, action, unitCents = null) => unwrap(await supabase.rpc('order_action', { p_id: id, p_action: action, p_unit_cents: unitCents }))
export const orderContact = async (id) => unwrap(await supabase.rpc('order_contact', { p_id: id }))[0] ?? null
export const confirmTerms = async (id) => unwrap(await supabase.rpc('confirm_terms', { p_id: id }))
export const proposeTerms = async (orderId, t) => unwrap(await supabase.rpc('propose_terms', {
  p_id: orderId, p_when: t.when, p_payment: t.payment, p_inspection: t.inspection, p_location_id: t.locationId, p_place: t.place, p_notes: t.notes,
}))
export const pickupLocations = async (companyId) => unwrap(await supabase.from('pickup_locations')
  .select('id, label, street, city, is_default').eq('company_id', companyId).order('is_default', { ascending: false }))
export const addReview = async (order, reviewer, reviewed, rating, comment) => unwrap(await supabase.from('reviews').insert({
  purchase_request_id: order.id, reviewer_company_id: reviewer, reviewed_company_id: reviewed, rating, comment: comment.trim() || null,
}))

export const settleAuctions = async () => unwrap(await supabase.rpc('settle_auctions'))

export const listNotifications = async () => unwrap(await supabase.from('notifications')
  .select('id, type, title, body, link, read_at, created_at').order('created_at', { ascending: false }).limit(30))
export const markNotificationsRead = async (filter) => {
  let q = supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null)
  for (const [k, v] of Object.entries(filter)) q = q.eq(k, v)
  return unwrap(await q)
}
