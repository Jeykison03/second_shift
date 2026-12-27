import { useState } from 'react'
import { MessageCircleQuestion, Plus, Trash2 } from 'lucide-react'
import { Alert, Badge, Button, Card, Input, Modal, Select, Switch, Textarea } from '../../components/ui'
import { PageHeader } from '../seller/PageHeader'
import { matchAnswer } from '../help/matchAnswer'
import { deleteAnswer, listAllAnswers, saveAnswer } from './adminApi'
import { DataTable, useAction, useFilters, useLoad } from './parts'

const AUDIENCES = [{ value: 'all', label: 'All' }, { value: 'buyer', label: 'Buyers' }, { value: 'seller', label: 'Sellers' }]

export default function AnswersPage() {
  const state = useFilters('all')
  const query = useLoad(listAllAnswers, [])
  const [test, setTest] = useState('')
  const [asker, setAsker] = useState('buyer')
  const rows = query.data?.rows ?? []
  const editing = state.open === 'new' ? {} : rows.find((a) => a.id === state.open)
  const found = test.trim() ? matchAnswer(test, rows.filter((a) => a.is_active && ['all', asker].includes(a.audience))).best : null
  const close = () => state.set({ open: '' })

  return (
    <>
      <PageHeader title="Chat answers" description="The help chat picks the answer whose keywords fit the question best."
        actions={<Button variant="primary" icon={Plus} onClick={() => state.set({ open: 'new' })}>New answer</Button>} />
      <div className="stack-lg">
        <Card>
          <div className="stack-sm">
            <div className="grid-2">
              <Input label="Try a question" placeholder="Can I test the laptop first?" value={test} onChange={(e) => setTest(e.target.value)} />
              <Select label="Asked by" value={asker} options={AUDIENCES.slice(1)} onChange={(e) => setAsker(e.target.value)} />
            </div>
            {test.trim() && <p className="small" role="status">{found ? <>Users get: <strong>{found.question}</strong></> : 'No answer fits. Users are offered to write to you.'}</p>}
          </div>
        </Card>
        <DataTable label="Chat answers" state={{ ...state, n: 0 }} query={query} columns={['Question', 'For', 'Keywords', 'Order', 'Status']}
          empty={{ icon: MessageCircleQuestion, title: 'No answers yet', text: 'Add the questions people ask most.' }}
          renderRow={(a) => (
            <tr key={a.id}>
              <td data-label="Question"><button type="button" className="cell-link" onClick={() => state.set({ open: a.id })}>{a.question}</button></td>
              <td data-label="For">{AUDIENCES.find((x) => x.value === a.audience)?.label}</td>
              <td data-label="Keywords"><span className="clamp">{a.keywords.join(', ')}</span></td>
              <td data-label="Order">{a.position}</td>
              <td data-label="Status"><Badge tone={a.is_active ? 'success' : 'neutral'}>{a.is_active ? 'Shown' : 'Hidden'}</Badge></td>
            </tr>
          )} />
      </div>
      {editing && <AnswerDialog key={state.open} answer={editing} onClose={close} onSaved={() => { query.reload(); close() }} />}
    </>
  )
}

function AnswerDialog({ answer, onClose, onSaved }) {
  const [form, setForm] = useState({
    question: answer.question ?? '', keywords: answer.keywords?.join(', ') ?? '', answer: answer.answer ?? '',
    link: answer.link ?? '', position: String(answer.position ?? 100), is_active: answer.is_active ?? true, audience: answer.audience ?? 'all',
  })
  const [run, busy] = useAction()
  const [confirming, setConfirming] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const keywords = [...new Set(form.keywords.split(/[,\n]/).map((k) => k.trim().toLowerCase()).filter(Boolean))]
  const link = form.link.trim()
  const badLink = link && !/^\/[a-z0-9/-]*$/.test(link) ? 'Use a page inside the app, for example /seller/verification' : null
  const ready = form.question.trim().length >= 3 && form.answer.trim().length >= 3 && keywords.length > 0 && keywords.length <= 40 && !badLink

  async function save() {
    const row = { question: form.question.trim(), keywords, answer: form.answer.trim(), link: link || null, position: Number.parseInt(form.position, 10) || 100, is_active: form.is_active, audience: form.audience }
    if (await run(() => saveAnswer(answer.id, row), 'Answer saved')) onSaved()
  }
  async function remove() {
    if (await run(() => deleteAnswer(answer.id), 'Answer deleted')) onSaved()
  }

  return (
    <Modal open wide title={answer.id ? 'Edit answer' : 'New answer'} onClose={onClose}
      footer={confirming ? <>
        <Button variant="ghost" onClick={() => setConfirming(false)}>Keep it</Button>
        <Button variant="danger" icon={Trash2} loading={busy} onClick={remove}>Delete permanently</Button>
      </> : <>
        {answer.id && <Button variant="ghost" icon={Trash2} onClick={() => setConfirming(true)}>Delete</Button>}
        <Button variant="primary" loading={busy} disabled={!ready} onClick={save}>Save answer</Button>
      </>}>
      <div className="stack">
        {confirming && <Alert tone="warning" title="Delete this answer?">This can't be undone. You can hide it instead.</Alert>}
        <Input label="Question" required maxLength={200} value={form.question} onChange={set('question')} placeholder="How do I sell a device?" />
        <Select label="Who asks this?" value={form.audience} options={AUDIENCES} onChange={set('audience')} />
        <Textarea label="Keywords" required rows={2} value={form.keywords} onChange={set('keywords')} placeholder="sell, new listing, post ad"
          hint="Words people use for this, separated by commas. Other languages work too." />
        <Textarea label="Answer" required rows={5} maxLength={2000} value={form.answer} onChange={set('answer')} />
        <Input label="Link to a page" value={form.link} onChange={set('link')} error={badLink} placeholder="/seller/verification" hint="Optional. Shows an “Open this page” button." />
        <Input label="Order" type="number" min={0} value={form.position} onChange={set('position')} hint="The four lowest numbers for buyers or sellers are suggested when the chat opens." />
        <Switch label="Show in the help chat" checked={form.is_active} onChange={(is_active) => setForm((f) => ({ ...f, is_active }))} />
      </div>
    </Modal>
  )
}
