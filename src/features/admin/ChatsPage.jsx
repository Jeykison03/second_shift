import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { Check, MessageCircle } from 'lucide-react'
import { errorMessage, formatDateTime, timeAgo } from '../../lib/format'
import { Alert, Badge, Button, Modal, Spinner } from '../../components/ui'
import { PageHeader } from '../seller/PageHeader'
import { getThread, listMessages } from '../help/helpApi'
import { Composer, Messages, Scroll } from '../help/HelpChat'
import { closeChat, getPerson, listChats, replyToChat } from './adminApi'
import { CHAT_STATUS } from './constants'
import { DataTable, useAction, useFilters, useLoad } from './parts'

const FILTERS = [
  { key: 'waiting', label: 'Waiting' }, { key: 'answered', label: 'Answered' },
  { key: 'closed', label: 'Closed' }, { key: 'all', label: 'All' },
]

export default function ChatsPage() {
  const state = useFilters('waiting')
  const { reload: reloadStats } = useOutletContext()
  const query = useLoad(() => listChats({ status: state.filter, n: state.n }), [state.filter, state.n])
  const { reload } = query
  const refresh = useCallback(() => { reload(); reloadStats() }, [reload, reloadStats])
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) refresh() }, 20000)
    return () => clearInterval(timer)
  }, [refresh])

  return (
    <>
      <PageHeader title="Chats" description="Questions the help chat couldn't answer. Your reply appears in the user's chat." />
      <DataTable label="Chats" filters={FILTERS} state={state} query={query}
        columns={['User', 'Last message', 'When', 'Status']}
        empty={{ icon: MessageCircle, title: state.filter === 'waiting' ? 'Nobody is waiting' : 'Nothing here', text: 'Messages from the help chat appear here.' }}
        renderRow={(t) => (
          <tr key={t.user_id}>
            <td data-label="User"><button type="button" className="cell-link" onClick={() => state.set({ open: t.user_id })}>{t.person?.full_name || 'No name'}</button></td>
            <td data-label="Last message"><span className="clamp">{t.last_message}</span></td>
            <td data-label="When" className="nowrap" title={formatDateTime(t.last_message_at)}>{timeAgo(t.last_message_at)}</td>
            <td data-label="Status"><Badge tone={CHAT_STATUS[t.status].tone}>{CHAT_STATUS[t.status].label}</Badge></td>
          </tr>
        )} />
      {state.open && <ChatDialog key={state.open} userId={state.open} onClose={() => state.set({ open: '' })} onChanged={refresh} />}
    </>
  )
}

function ChatDialog({ userId, onClose, onChanged }) {
  const [chat, setChat] = useState(null)
  const [person, setPerson] = useState(null)
  const [error, setError] = useState(null)
  const [text, setText] = useState('')
  const [run, busy] = useAction()

  const load = useCallback(async () => {
    try {
      const [thread, rows] = await Promise.all([getThread(userId), listMessages(userId)])
      setChat((old) => ({ thread, rows: old?.rows.at(-1)?.id === rows.at(-1)?.id ? old?.rows ?? rows : rows }))
      setError(null)
    } catch (e) { setError(errorMessage(e)) }
  }, [userId])
  useEffect(() => {
    load()
    getPerson(userId).then(setPerson, () => {})
    const timer = setInterval(() => { if (!document.hidden) load() }, 8000)
    return () => clearInterval(timer)
  }, [load, userId])

  async function reply(e) {
    e.preventDefault()
    if (!text.trim() || busy) return
    if (await run(() => replyToChat(userId, text), 'Reply sent')) { setText(''); load(); onChanged() }
  }
  async function finish() {
    if (await run(() => closeChat(userId), 'Chat closed')) { onChanged(); onClose() }
  }

  return (
    <Modal open wide title={person?.full_name || 'Chat'} onClose={onClose}>
      <div className="stack">
        <div className="row-between">
          <span className="small muted">{person && (person.account_type === 'seller' ? 'Seller' : 'Buyer')}</span>
          <div className="row" style={{ gap: 8 }}>
            {person?.full_name && <Button size="sm" variant="ghost" to={`/admin/users?q=${encodeURIComponent(person.full_name)}`}>View user</Button>}
            {chat?.thread && chat.thread.status !== 'closed' && <Button size="sm" icon={Check} disabled={busy} onClick={finish}>Close chat</Button>}
          </div>
        </div>
        {error && <Alert tone="danger">{error}</Alert>}
        {!chat ? !error && <Spinner center /> : !chat.thread ? <p className="muted">This chat no longer exists.</p> : (
          <div className="admin-chat">
            <Scroll deps={chat.rows} className="help-body"><Messages rows={chat.rows} mine={(m) => m.from_admin} /></Scroll>
            <Composer value={text} onChange={setText} onSubmit={reply} placeholder="Write your reply" busy={busy} maxLength={2000} />
          </div>
        )}
      </div>
    </Modal>
  )
}
