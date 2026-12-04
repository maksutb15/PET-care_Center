import { PreferenceControls, usePreferences } from './Preferences'
import React, { useState } from 'react'
import EmailCodeForm from './EmailCodeForm'
import { RecoveryInbox } from './RecoverySupport'
import ClinicSettings from './ClinicSettings'
import PetPhoto from './PetPhoto'
import { BackupCodeSettings } from './BackupCode'
import { account, authenticate, request } from './api'
import { Badge, Brand, Button, Card, ErrorText, Field, Title, useApp } from './ui'

export const roleLabels = { clinic_admin: 'Clinic administrator', clinic_staff: 'Clinic employee', clinic_transport: 'Driver' }

export function Team() {
  const { tr } = usePreferences()
  const { clinic, members, invitations, mutate, user } = useApp()
  const [invitation, setInvitation] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function invite(e) {
    e.preventDefault()
    const values = new FormData(e.currentTarget)
    setBusy(true); setError(''); setInvitation(null)
    try {
      setInvitation(await mutate(() => request('invitations/', { method: 'POST', body: { clinic: clinic.id, email: values.get('email').trim(), role: values.get('role') } })))
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  async function change(member, body) {
    setBusy(true); setError('')
    try { await mutate(() => request(`memberships/${member.id}/`, { method: 'PATCH', body })) }
    catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  return <>
    <Title sub={clinic.name}>{tr('Clinic team')}</Title>
    <div className="halves">
      <Card><h2>{tr("Invite a team member")}</h2><form className="stack" onSubmit={invite}>
        <Field label={tr("Team member email")} name="email" type="email" required />
        <Field label={tr("Access role")}><select name="role" defaultValue="clinic_staff">{Object.entries(roleLabels).map(([v, label]) => <option key={v} value={v}>{tr(label)}</option>)}</select></Field>
        <Button type="submit" tone="primary" disabled={busy}>{tr(busy ? 'Saving…' : 'Create invitation')}</Button>
      </form></Card>
      <Card className="mint"><h2>{tr('How team access works')}</h2><p>{tr('Send the code to the invited person. They enter it with the same email on the Join clinic team page. The code expires in seven days.')}</p><a href="/join">{tr('Join clinic team')}</a>
        {invitation && <div role="status"><strong>{tr('Invitation code')} · {invitation.email}</strong><Field label={tr("Invitation code")} readOnly value={invitation.invitation_token} onFocus={e => e.target.select()} /><small>{tr("Share this code privately with the invited person.")}</small></div>}
      </Card>
    </div>
    <ErrorText message={error} />
    <Card><h2>{tr('Team members')}</h2><p>{tr('Review the email and role before activating a team member. New requests appear here with inactive access.')}</p><div className="table-wrap"><table><thead><tr><th>{tr("Email")}</th><th>{tr("Role")}</th><th>{tr("Access")}</th></tr></thead><tbody>
      {members.map(m => <tr key={m.id}><td>{m.user_email}{m.user === user.id ? ' (you)' : ''}</td><td><select aria-label={`Role for ${m.user_email}`} value={m.role} disabled={busy || m.user === user.id} onChange={e => change(m, { role: e.target.value })}>{Object.entries(roleLabels).map(([v, label]) => <option key={v} value={v}>{tr(label)}</option>)}</select></td><td><Button disabled={busy || m.user === user.id} onClick={() => change(m, { is_active: !m.is_active })}>{tr(m.is_active ? 'Deactivate access' : 'Activate access')}</Button></td></tr>)}
    </tbody></table></div></Card>
    <Card><h2>{tr('Invitation history')}</h2>{invitations.length === 0 ? <p>{tr('No invitations yet.')}</p> : <div className="table-wrap"><table>
      <thead><tr>{['Email','Role','Status','Expires'].map(label=><th key={label}>{tr(label)}</th>)}</tr></thead>
      <tbody>{invitations.map(row=><tr key={row.id}><td>{row.email}</td><td>{tr(roleLabels[row.role])}</td><td>{tr(row.accepted_at?'Accepted':Date.parse(row.expires_at)<Date.now()?'Expired':'Pending')}</td><td>{new Date(row.expires_at).toLocaleDateString(document.documentElement.lang)}</td></tr>)}</tbody>
    </table></div>}</Card>
    <RecoveryInbox key={clinic.id} clinicId={clinic.id}/>
  </>
}

export function Join() {
  const { login, go } = useApp()
  const { tr } = usePreferences()
  const [create, setCreate] = useState(false)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function accept(next) {
    await request('invitations/accept/', { method: 'POST', token: next.token, body: { token: code.trim() } })
    next.user = account(await request('auth/me/', { token: next.token }))
    login(next)
  }
  async function submit(e) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true); setError('')
    try { await accept(await authenticate(f.get('email').trim(), f.get('password'))) }
    catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  return <main className="join-page"><Brand /><PreferenceControls /><Card><Title sub={tr('Use the email and invitation code provided by your clinic administrator.')}>{tr('Join clinic team')}</Title>
    <Field label={tr('Invitation code')} value={code} onChange={e => setCode(e.target.value)} autoComplete="off" required />
    <div className="row filters"><Button onClick={() => setCreate(false)} aria-pressed={!create}>{tr('I already have an account')}</Button><Button disabled={!code.trim()} onClick={() => setCreate(true)} aria-pressed={create}>{tr('Create my account')}</Button></div>
    {create ? <EmailCodeForm register tr={tr} onRegistered={accept} /> : <form className="stack" onSubmit={submit}>
      <Field label={tr('Email')} type="email" name="email" autoComplete="username" required />
      <Field label={tr('Password')} type="password" name="password" autoComplete="current-password" required />
      <ErrorText message={error} /><Button type="submit" tone="primary" disabled={busy || !code.trim()}>{tr(busy ? 'Joining…' : 'Join clinic')}</Button>
      <Button onClick={() => go('/clinic/login')}>{tr('Back to sign in')}</Button>
    </form>}</Card></main>
}

export function Profile() {
  const { tr, setLanguage } = usePreferences()
  const { user, clinic, mutate } = useApp()
  const [portrait, setPortrait] = useState(user.portrait)
  const [processingPhoto, setProcessingPhoto] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  async function save(e, path, fields) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const body = Object.fromEntries(fields.map(k => [k, data.get(k).trim()]))
    if (portrait !== user.portrait) body.portrait = portrait
    setBusy(true); setError(''); setSaved('')
    try {
      new Intl.DateTimeFormat('en', {timeZone:body.timezone})
      await mutate(() => request(path, { method: 'PATCH', body }))
      setLanguage(body.preferred_language === 'kz' ? 'kk' : body.preferred_language)
      setSaved('Changes saved.')
    }
    catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  return <><Title sub={tr("Your personal account and clinic details.")}>{tr("My account")}</Title><div className="halves">
    <Card><h2>{user.name}</h2><Badge>{tr(user.apiRole === 'admin' ? 'Clinic administrator' : user.role === 'driver' ? 'Driver' : user.role === 'staff' ? 'Clinic employee' : 'Pet owner')}</Badge><p>{user.email}</p>
      <form className="stack" onSubmit={e => save(e, 'auth/me/', ['first_name', 'last_name', 'preferred_language', 'timezone'])}>
        <PetPhoto label="Profile photo" value={portrait || user.avatar} onChange={setPortrait} onBusy={setProcessingPhoto} onError={setError}/>
        <Field label={tr("First name")} name="first_name" defaultValue={user.firstName} required maxLength="100" />
        <Field label={tr("Last name")} name="last_name" defaultValue={user.lastName} maxLength="150" />
        <Field label={tr('Preferred language')}><select name="preferred_language" defaultValue={user.preferredLanguage}>
          <option value="en">English</option><option value="ru">Русский</option><option value="kz">Қазақша</option>
        </select></Field>
        <Field label={tr('Time zone')} name="timezone" defaultValue={user.timezone} maxLength={100} required/>
        <Button disabled={busy || processingPhoto} type="submit" tone="primary">{tr("Save profile")}</Button>
      </form>
    </Card>
    {user.apiRole === 'admin' ? <ClinicSettings key={clinic.id}/> : <Card><h2>{clinic.name}</h2><p>{clinic.address}</p><p>{clinic.phone}</p><p>{clinic.email}</p></Card>}
    </div><ErrorText message={error} />{saved && <p role="status">{tr(saved)}</p>}<BackupCodeSettings/></>
}
