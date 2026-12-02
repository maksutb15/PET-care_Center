import React, { useState } from 'react'
import { account, authenticate, request } from './api'
import { Badge, Brand, Button, Card, ErrorText, Field, Title, useApp } from './ui'

export const roleLabels = { clinic_admin: 'Clinic administrator', clinic_staff: 'Clinic employee', clinic_transport: 'Driver' }

export function Team() {
  const { clinic, members, mutate, user } = useApp()
  const [invitation, setInvitation] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function invite(e) {
    e.preventDefault()
    const values = new FormData(e.currentTarget)
    setBusy(true); setError(''); setInvitation(null)
    try {
      setInvitation(await request('invitations/', { method: 'POST', body: { clinic: clinic.id, email: values.get('email').trim(), role: values.get('role') } }))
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
    <Title sub={`Manage access to ${clinic.name}. Each team member signs in with their own email.`}>Clinic team</Title>
    <div className="halves">
      <Card><h2>Invite a team member</h2><form className="stack" onSubmit={invite}>
        <Field label="Team member email" name="email" type="email" required />
        <Field label="Access role"><select name="role" defaultValue="clinic_staff">{Object.entries(roleLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></Field>
        <Button type="submit" tone="primary" disabled={busy}>{busy ? 'Saving…' : 'Create invitation'}</Button>
      </form></Card>
      <Card className="mint"><h2>How team access works</h2><p>Create an invitation, then give the code to the intended person. They open <a href="/join">Join clinic team</a>, enter the code and sign in or create an account using the invited email.</p><p>Invitations expire after seven days and can be used once. Email delivery is not required for this step.</p>
        {invitation && <div role="status"><strong>Invitation for {invitation.email}</strong><Field label="Invitation code" readOnly value={invitation.invitation_token} onFocus={e => e.target.select()} /><small>Share this code privately with the invited person.</small></div>}
      </Card>
    </div>
    <ErrorText message={error} />
    <Card><h2>Team members</h2><div className="table-wrap"><table><thead><tr><th>Email</th><th>Role</th><th>Access</th></tr></thead><tbody>
      {members.map(m => <tr key={m.id}><td>{m.user_email}{m.user === user.id ? ' (you)' : ''}</td><td><select aria-label={`Role for ${m.user_email}`} value={m.role} disabled={busy || m.user === user.id} onChange={e => change(m, { role: e.target.value })}>{Object.entries(roleLabels).map(([v, label]) => <option key={v} value={v}>{label}</option>)}</select></td><td><Button disabled={busy || m.user === user.id} onClick={() => change(m, { is_active: !m.is_active })}>{m.is_active ? 'Deactivate access' : 'Activate access'}</Button></td></tr>)}
    </tbody></table></div></Card>
  </>
}

export function Join() {
  const { login, go } = useApp()
  const [create, setCreate] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setBusy(true); setError('')
    try {
      const next = await authenticate(f.get('email').trim(), f.get('password'), create ? f.get('name').trim() : undefined)
      // Keep the token in memory until the clinic confirms the invitation.
      await request('invitations/accept/', { method: 'POST', token: next.token, body: { token: f.get('invitation').trim() } })
      next.user = account(await request('auth/me/', { token: next.token }))
      login(next)
    } catch (e) { setError(e.message + (create ? ' If your account was created, select “I already have an account” to retry the invitation.' : '')) }
    finally { setBusy(false) }
  }
  return <main className="join-page"><Brand /><Card><Title sub="Use the email and invitation code provided by your clinic administrator.">Join clinic team</Title>
    <div className="row filters"><Button disabled={busy} aria-pressed={!create} onClick={() => setCreate(false)}>I already have an account</Button><Button disabled={busy} aria-pressed={create} onClick={() => setCreate(true)}>Create my account</Button></div>
    <form className="stack" onSubmit={submit}>
      {create && <Field label="Full name" name="name" required />}
      <Field label="Email" type="email" name="email" autoComplete="username" required />
      <Field label="Password" type="password" name="password" minLength={create ? 8 : undefined} autoComplete={create ? 'new-password' : 'current-password'} required />
      <Field label="Invitation code" name="invitation" autoComplete="off" required />
      <ErrorText message={error} /><Button type="submit" tone="primary" disabled={busy}>{busy ? 'Joining…' : 'Join clinic'}</Button>
      <Button onClick={() => go('/clinic/login')}>Back to sign in</Button>
    </form></Card></main>
}

export function Profile() {
  const { user, clinic, mutate } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState('')
  async function save(e, path, fields) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const body = Object.fromEntries(fields.map(k => [k, data.get(k).trim()]))
    setBusy(true); setError(''); setSaved('')
    try { await mutate(() => request(path, { method: 'PATCH', body })); setSaved('Changes saved.') }
    catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  return <><Title sub="Your personal account and clinic details.">My account</Title><div className="halves">
    <Card><h2>{user.name}</h2><Badge>{user.apiRole === 'admin' ? 'Clinic administrator' : user.role === 'driver' ? 'Driver' : user.role === 'staff' ? 'Clinic employee' : 'Pet owner'}</Badge><p>{user.email}</p>
      <form className="stack" onSubmit={e => save(e, 'auth/me/', ['first_name', 'last_name'])}>
        <Field label="First name" name="first_name" defaultValue={user.firstName} required maxLength="100" />
        <Field label="Last name" name="last_name" defaultValue={user.lastName} maxLength="150" />
        <Button disabled={busy} type="submit" tone="primary">Save profile</Button>
      </form>
    </Card>
    <Card><h2>{clinic.name}</h2>{user.apiRole === 'admin' ? <form className="stack" onSubmit={e => save(e, `clinics/${clinic.id}/`, ['name', 'address', 'phone'])}>
      <Field label="Clinic name" name="name" defaultValue={clinic.name} required maxLength="200" />
      <Field label="Clinic address" name="address" defaultValue={clinic.address} required maxLength="255" />
      <Field label="Clinic phone" name="phone" defaultValue={clinic.phone} maxLength="30" />
      <Button disabled={busy} type="submit" tone="primary">Save clinic details</Button>
    </form> : <><p>{clinic.address}</p><p>{clinic.phone}</p></>}</Card>
    </div><ErrorText message={error} />{saved && <p role="status">{saved}</p>}</>
}
