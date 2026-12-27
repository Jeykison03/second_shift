import { useEffect, useState } from 'react'
import { Building2, KeyRound, LogOut, Save } from 'lucide-react'
import { supabase, unwrap } from '../../lib/supabase'
import { errorMessage } from '../../lib/format'
import { DISTRICTS } from '../../lib/constants'
import { useAuth } from '../../context/AuthContext'
import { Alert, Button, Card, Input, Select, useToast } from '../../components/ui'
import { PasswordInput } from '../auth/PasswordInput'
import { PageHeader } from '../seller/PageHeader'

const PHONE = /^\+?[\d\s()-]{9,20}$/

export default function SettingsPage() {
  const { signOut, accountType } = useAuth()
  return (
    <>
      <PageHeader title="Settings" description="Your details, company and password." />
      <div className="stack-lg settings">
        <DetailsCard />
        {accountType === 'seller' ? (
          <Card title="Your company" description="You buy with the same company you sell with."><Button icon={Building2} to="/seller/company">Open company profile</Button></Card>
        ) : <CompanyCard />}
        <PasswordCard />
        <Card title="Log out" description="You need your email and password to sign in again."><Button variant="danger" icon={LogOut} onClick={signOut}>Log out</Button></Card>
      </div>
    </>
  )
}

function useSave() {
  const toast = useToast()
  const { refresh } = useAuth()
  const [busy, setBusy] = useState(false)
  async function save(fn, message) {
    setBusy(true)
    try { await fn(); await refresh(); toast(message); return true } catch (e) { toast(errorMessage(e), 'error'); return false } finally { setBusy(false) }
  }
  return [save, busy]
}

function DetailsCard() {
  const { user, profile } = useAuth()
  const [f, setF] = useState({ name: '', phone: '' })
  const [errors, setErrors] = useState({})
  const [save, busy] = useSave()
  useEffect(() => { if (profile) setF({ name: profile.full_name ?? '', phone: profile.phone ?? '' }) }, [profile])
  function submit(e) {
    e.preventDefault()
    const bad = {}
    if (f.name.trim().length < 2) bad.name = 'Enter your full name.'
    if (f.phone.trim() && !PHONE.test(f.phone.trim())) bad.phone = 'Enter a valid phone number.'
    setErrors(bad)
    if (!Object.keys(bad).length) save(async () => unwrap(await supabase.from('profiles').update({ full_name: f.name.trim(), phone: f.phone.trim() || null }).eq('id', user.id)), 'Your details were saved')
  }
  return (
    <Card title="Your details" description={`You sign in with ${user.email}.`}>
      <form className="stack" onSubmit={submit} noValidate>
        <div className="grid-2">
          <Input label="Full name" autoComplete="name" required maxLength={120} value={f.name} error={errors.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Input label="Phone" type="tel" autoComplete="tel" maxLength={40} placeholder="+94 77 123 4567" value={f.phone} error={errors.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} hint="A seller sees it only after accepting your order." />
        </div>
        <div><Button type="submit" variant="primary" icon={Save} loading={busy}>Save details</Button></div>
      </form>
    </Card>
  )
}

/** Private buyers can add a company; buying companies can change theirs. */
function CompanyCard() {
  const { user, company } = useAuth()
  const own = company && !company.is_personal ? company : null
  const [open, setOpen] = useState(false)
  const [f, setF] = useState(null)
  const [error, setError] = useState(null)
  const [save, busy] = useSave()
  const canEdit = !company || ['owner', 'admin'].includes(company.role)
  useEffect(() => { setF({ name: own?.name ?? '', email: own?.contact_email ?? '', phone: own?.contact_phone ?? '', city: own?.city ?? '', region: own?.region ?? '' }) }, [company]) // eslint-disable-line
  if (!f) return null
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value })
  async function submit(e) {
    e.preventDefault()
    if (f.name.trim().length < 2) return setError('Enter the company name.')
    setError(null)
    const row = { name: f.name.trim(), contact_email: f.email.trim() || null, contact_phone: f.phone.trim() || null, city: f.city.trim() || null, region: f.region || null }
    const ok = await save(async () => unwrap(company
      ? await supabase.from('companies').update({ ...row, is_personal: false }).eq('id', company.id)
      : await supabase.from('companies').insert({ ...row, is_buyer: true, created_by: user.id })), 'Company saved')
    if (ok) setOpen(false)
  }
  if (!own && !open) {
    return <Card title="Buying for a company?" description="Sellers then see the company name instead of yours."><Button icon={Building2} onClick={() => setOpen(true)}>Add your company</Button></Card>
  }
  return (
    <Card title="Your company" description="Sellers see the name when you write to them.">
      {!canEdit ? <Alert tone="info">Only owners and admins can change the company.</Alert> : (
        <form className="stack" onSubmit={submit} noValidate>
          <div className="grid-2">
            <Input label="Company name" autoComplete="organization" required maxLength={120} value={f.name} error={error} onChange={set('name')} />
            <Input label="Company email" type="email" maxLength={200} value={f.email} onChange={set('email')} />
            <Input label="Company phone" type="tel" maxLength={40} value={f.phone} onChange={set('phone')} />
            <Input label="City" value={f.city} maxLength={80} onChange={set('city')} />
            <Select label="District" placeholder="Choose a district" options={[...DISTRICTS].sort()} value={f.region} onChange={set('region')} />
          </div>
          <div className="row"><Button type="submit" variant="primary" icon={Save} loading={busy}>Save company</Button>{!own && <Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>}</div>
        </form>
      )}
    </Card>
  )
}

function PasswordCard() {
  const toast = useToast()
  const [pw, setPw] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  async function submit(e) {
    e.preventDefault()
    if (pw.length < 8) return setError('Use at least 8 characters.')
    setBusy(true); setError(null)
    const { error: failed } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (failed) return setError(errorMessage(failed))
    setPw(''); toast('Password changed')
  }
  return (
    <Card title="Change password">
      <form className="stack" onSubmit={submit} noValidate>
        <div className="settings-narrow"><PasswordInput label="New password" autoComplete="new-password" value={pw} error={error} onChange={(e) => setPw(e.target.value)} /></div>
        <div><Button type="submit" icon={KeyRound} loading={busy} disabled={!pw}>Change password</Button></div>
      </form>
    </Card>
  )
}
