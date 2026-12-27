import { supabase, unwrap } from '../../lib/supabase'

export const listAnswers = async () => unwrap(await supabase.from('help_answers').select('id, question, keywords, answer, link, position, audience').eq('is_active', true).order('position').order('question'))

export const getThread = async (userId) => unwrap(await supabase.from('support_threads').select('*').eq('user_id', userId).maybeSingle())

/** Newest 200, shown oldest first. */
export async function listMessages(userId) {
  const rows = unwrap(await supabase.from('support_messages').select('id, from_admin, body, created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(200))
  return rows.reverse()
}

export const sendMessage = async (body) => unwrap(await supabase.rpc('send_support_message', { p_body: body }))
export const markRead = async () => unwrap(await supabase.rpc('mark_support_read'))
export const hasUnread = (thread) => !!thread?.last_reply_at && (!thread.user_read_at || new Date(thread.last_reply_at) > new Date(thread.user_read_at))
