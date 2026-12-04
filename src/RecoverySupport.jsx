import React, { useEffect, useState } from 'react'
import { list, request } from './api'
import { Button, Card, ErrorText, Field, Modal } from './ui'
import { usePreferences } from './Preferences'

export function RecoverySupport({ clinics, tr }) {
  const [clinicId, setClinicId] = useState(clinics[0]?.id)
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const clinic = clinics.find(item => item.id === clinicId)
  async function submit(event) {
    event.preventDefault()
    if (!clinic || busy) return
    setBusy(true)
    setError('')
    try {
      await request('auth/recovery-help/' + clinic.id + '/', {
        method:'POST', token:null, body:{email:email.trim()},
      })
      setSent(true)
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  if (!clinic) return <p role="status">{tr('Account recovery is temporarily unavailable. Please try again later.')}</p>
  return <div className="stack">
    <p>{tr('Email codes are unavailable. Contact the clinic or send a private request to its administrator.')}</p>
    {clinics.length > 1 && <Field label={tr('Clinic')}><select value={clinicId} disabled={busy}
      onChange={e => {setClinicId(Number(e.target.value)); setSent(false); setError('')}}>
      {clinics.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></Field>}
    <strong>{clinic.name}</strong>
    {clinic.email && <a href={'mailto:' + encodeURIComponent(clinic.email).replace('%40','@')}>{clinic.email}</a>}
    {clinic.phone && <a href={'tel:' + clinic.phone.replace(/[^+\d]/g,'')}>{clinic.phone}</a>}
    {sent ? <p role="status">{tr('If this address belongs to an account at this clinic, the administrator will see your request and can contact you by email.')}</p> :
      <form className="stack" onSubmit={submit}>
        <Field label={tr('Account email')} type="email" autoComplete="email" maxLength={100} required value={email} onChange={e => setEmail(e.target.value)}/>
        <ErrorText message={error}/>
        <Button type="submit" tone="primary" disabled={busy}>{tr(busy ? 'Saving…' : 'Send request to administrator')}</Button>
      </form>}
  </div>
}

export function AdministratorCodeForm({ tr }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  async function submit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const password = fields.get('password')
    if (password !== fields.get('repeat')) {setError('Passwords do not match.'); return}
    setError('')
    setBusy(true)
    try {
      await request('auth/recovery-help/confirm/', {method:'POST', token:null, body:{
        email:fields.get('email').trim(), code:fields.get('code').trim(), password,
      }})
      setDone(true)
    } catch (err) {setError(err.message)}
    finally {setBusy(false)}
  }
  return <details><summary>{tr('I have a code from the clinic administrator')}</summary>
    {done ? <p role="status">{tr('You can now sign in with your new password.')}</p> :
      <form className="stack" onSubmit={submit}>
        <Field label={tr('Account email')} type="email" name="email" maxLength={100} autoComplete="email" required/>
        <Field label={tr('Administrator recovery code')} name="code" autoComplete="one-time-code" required/>
        <Field label={tr('New password')} type="password" name="password" autoComplete="new-password" minLength={8} maxLength={256} required/>
        <Field label={tr('Confirm new password')} type="password" name="repeat" autoComplete="new-password" minLength={8} maxLength={256} required/>
        <ErrorText message={error}/><Button tone="primary" type="submit" disabled={busy}>{tr('Save new password')}</Button>
      </form>}
  </details>
}

export function RecoveryInbox({ clinicId }) {
  const { tr, language } = usePreferences()
  const [items, setItems] = useState(null)
  const [error, setError] = useState('')
  const [closing, setClosing] = useState(null)
  const [selected, setSelected] = useState(null)
  const [verified, setVerified] = useState(false)
  const [issued, setIssued] = useState('')
  const [issueError, setIssueError] = useState('')
  const [issuing, setIssuing] = useState(false)
  const [revision, setRevision] = useState(0)
  const path = 'clinics/' + clinicId + '/recovery-requests/'
  useEffect(() => {
    let active = true
    setItems(null)
    setError('')
    list(path).then(rows => {if (active) setItems(rows)})
      .catch(err => {if (active) setError(err.message)})
    return () => {active = false}
  }, [path, revision])
  async function close(item) {
    setClosing(item.id)
    setError('')
    try {
      await request(path + item.id + '/close/', {method:'POST'})
      setItems(rows => rows.filter(row => row.id !== item.id))
    } catch (err) { setError(err.message) }
    finally { setClosing(null) }
  }
  async function issue() {
    if (!verified || issuing) return
    setIssuing(true)
    setIssueError('')
    try {
      const result = await request(path + selected.id + '/issue/', {method:'POST',body:{identity_verified:verified}})
      setIssued(result.code)
    } catch (err) {setIssueError(err.message)}
    finally {setIssuing(false)}
  }
  return <Card><h2>{tr('Account recovery requests')}</h2>
    <ErrorText message={error}/>
    {items?.length ? <><p>{tr('Contact the account holder and verify their identity before arranging password recovery.')}</p>
      <div className="table-wrap"><table><thead><tr><th>{tr('Account email')}</th><th>{tr('Date')}</th><th>{tr('Action')}</th></tr></thead>
        <tbody>{items.map(item => <tr key={item.id}>
          <td><a href={'mailto:' + encodeURIComponent(item.email).replace('%40','@')}>{item.email}</a></td>
          <td>{new Date(item.requested_at).toLocaleDateString(language)}</td>
          <td>{item.can_issue_code && <Button onClick={() => {
            setSelected(item); setVerified(false); setIssued(''); setIssueError('')
          }}>{tr('Issue recovery code')}</Button>}
            <Button disabled={closing !== null} onClick={() => close(item)}>{tr('Close request')}</Button></td>
        </tr>)}</tbody></table></div></> :
      !error && <p>{tr(items ? 'No open recovery requests.' : 'Loading…')}</p>}
    <Button disabled={closing !== null} onClick={() => setRevision(n => n + 1)}>{tr('Refresh')}</Button>
    {selected && <Modal title={tr('Administrator recovery code')} onClose={() => {if (!issuing) {setSelected(null); setIssued('')}}}>
      <p>{selected.email}</p>
      {issued ? <><Field label={tr('Administrator recovery code')} value={issued} readOnly onFocus={e=>e.target.select()}/>
        <p>{tr('Give this one-time code privately to the verified account holder. It expires in 10 minutes.')}</p></> :
        <><label><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> {tr('I verified this person’s identity through a trusted clinic contact.')}</label>
          <ErrorText message={issueError}/><Button disabled={!verified || issuing} tone="primary" onClick={issue}>{tr('Issue recovery code')}</Button></>}
    </Modal>}
  </Card>
}
