import { supabase, unwrap } from '../../lib/supabase'

export const PAGE_SIZE = 20

const rpc = async (name, args) => unwrap(await supabase.rpc(name, args))

/** % and _ are wildcards in ILIKE; the user means them literally. */
const like = (q) => `%${q.trim().replace(/[\\%_]/g, '\\$&')}%`

async function page(query, n) {
  const { data, count, error } = await query.range(n * PAGE_SIZE, (n + 1) * PAGE_SIZE - 1)
  if (error) throw error
  return { rows: data, total: count ?? 0 }
}

/** reporter/admin columns point at auth.users, so names are looked up separately. */
async function withNames(result, column, as) {
  const ids = [...new Set(result.rows.map((r) => r[column]).filter(Boolean))]
  const people = ids.length ? unwrap(await supabase.from('profiles').select('id, full_name, phone').in('id', ids)) : []
  const byId = new Map(people.map((p) => [p.id, p]))
  return { ...result, rows: result.rows.map((r) => ({ ...r, [as]: byId.get(r[column]) ?? null })) }
}

// ---------- read ----------
export const getStats = () => rpc('admin_stats')

export async function listVerifications({ status = 'pending', n = 0 }) {
  let q = supabase.from('seller_verifications').select('*, company:companies(*)', { count: 'exact' })
  if (status !== 'all') q = q.eq('status', status)
  // waiting requests: oldest first; reviewed ones: newest first
  q = q.order('created_at', { ascending: status === 'pending' }).order('id')
  return withNames(await page(q, n), 'submitted_by', 'submitter')
}

export async function listReports({ status = 'open', n = 0 }) {
  let q = supabase.from('reports')
    .select('*, listing:listings(id, title, status, company:companies(id, name)), company:companies(id, name, city, verification_status)', { count: 'exact' })
  if (status === 'open') q = q.in('status', ['open', 'reviewing'])
  else if (status !== 'all') q = q.eq('status', status)
  q = q.order('created_at', { ascending: status === 'open' }).order('id')
  return withNames(await page(q, n), 'reporter_id', 'reporter')
}

/** How many other reports exist about the same listing or company. */
export async function countOtherReports(report) {
  if (!report.listing_id && !report.company_id) return 0
  const column = report.listing_id ? 'listing_id' : 'company_id'
  const { count, error } = await supabase.from('reports').select('id', { count: 'exact', head: true })
    .eq(column, report[column]).neq('id', report.id)
  if (error) throw error
  return count ?? 0
}

export async function listUsers({ search = '', filter = 'all', n = 0 }) {
  const rows = await rpc('admin_list_users', { p_search: search, p_filter: filter, p_limit: PAGE_SIZE, p_offset: n * PAGE_SIZE })
  return { rows, total: Number(rows[0]?.total ?? 0) }
}

export function listCompanies({ search = '', filter = 'all', n = 0 }) {
  let q = supabase.from('companies').select('*, listings(count)', { count: 'exact' }).eq('is_personal', false)
  if (search.trim()) q = q.ilike('name', like(search))
  if (filter !== 'all') q = q.eq('verification_status', filter)
  return page(q.order('created_at', { ascending: false }).order('id'), n)
}

export async function getCompany(id) {
  const [company, members, verifications] = await Promise.all([
    supabase.from('companies').select('*, listings(count)').eq('id', id).single().then(unwrap),
    supabase.from('company_members').select('user_id, role').eq('company_id', id).then(unwrap),
    supabase.from('seller_verifications').select('*').eq('company_id', id).order('created_at', { ascending: false }).then(unwrap),
  ])
  const named = await withNames({ rows: members }, 'user_id', 'person')
  return { company, members: named.rows, verifications }
}

export function listListings({ search = '', filter = 'all', company = '', n = 0 }) {
  let q = supabase.from('listings')
    .select('id, title, status, condition_grade, unit_price_cents, quantity_total, quantity_available, sale_type, auction_start_cents, current_bid_cents, bid_count, auction_ends_at, removed_reason, view_count, created_at, company:companies(id, name, verification_status), photos:listing_photos(storage_path, is_cover, position)', { count: 'exact' })
  if (search.trim()) q = q.ilike('title', like(search))
  if (filter === 'auction') q = q.eq('sale_type', 'auction')
  else if (filter !== 'all') q = q.eq('status', filter)
  if (company) q = q.eq('company_id', company)
  return page(q.order('created_at', { ascending: false }).order('id'), n)
}

export async function listChats({ status = 'waiting', n = 0 }) {
  let q = supabase.from('support_threads').select('*', { count: 'exact' })
  if (status !== 'all') q = q.eq('status', status)
  // people who are waiting: oldest first
  return withNames(await page(q.order('last_message_at', { ascending: status === 'waiting' }).order('user_id'), n), 'user_id', 'person')
}

export const getPerson = async (id) => unwrap(await supabase.from('profiles').select('id, full_name, account_type').eq('id', id).maybeSingle())

export async function listAllAnswers() {
  const rows = unwrap(await supabase.from('help_answers').select('*').order('position').order('question'))
  return { rows, total: 0 } // short list, no paging
}

export async function listActivity({ n = 0, size }) {
  let q = supabase.from('admin_actions').select('*', { count: 'exact' }).order('created_at', { ascending: false }).order('id')
  if (size) {
    const { data, error } = await q.limit(size)
    if (error) throw error
    return withNames({ rows: data, total: data.length }, 'admin_id', 'admin')
  }
  return withNames(await page(q, n), 'admin_id', 'admin')
}

// ---------- actions (checked and logged in the database) ----------
export const reviewVerification = (id, approve, note) => rpc('admin_review_verification', { p_id: id, p_approve: approve, p_note: note || null })
export const revokeVerification = (companyId, reason) => rpc('admin_revoke_verification', { p_company_id: companyId, p_reason: reason })
export const suspendUser = (id, reason) => rpc('admin_suspend_user', { p_user_id: id, p_reason: reason })
export const reactivateUser = (id) => rpc('admin_reactivate_user', { p_user_id: id })
export const removeListing = (id, reason) => rpc('admin_remove_listing', { p_listing_id: id, p_reason: reason })
export const restoreListing = (id) => rpc('admin_restore_listing', { p_listing_id: id })
export const updateReport = (id, status, note) => rpc('admin_update_report', { p_id: id, p_status: status, p_note: note || null })
export const replyToChat = (userId, body) => rpc('admin_reply_support', { p_user_id: userId, p_body: body })
export const closeChat = (userId) => rpc('admin_close_support', { p_user_id: userId })

// ---------- chat answers (RLS: only admins can write) ----------
export const saveAnswer = async (id, row) => unwrap(await (id
  ? supabase.from('help_answers').update(row).eq('id', id).select('id').single()
  : supabase.from('help_answers').insert(row).select('id').single()))
export const deleteAnswer = async (id) => unwrap(await supabase.from('help_answers').delete().eq('id', id).select('id').single())
