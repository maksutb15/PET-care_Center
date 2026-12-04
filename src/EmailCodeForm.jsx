import React, { useEffect, useState } from 'react'
import { authenticate, request, list } from './api'
import { Badge, Button, ErrorText, Field, useApp } from './ui'
import { AdministratorCodeForm, RecoverySupport } from './RecoverySupport'

const onLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)

export default function EmailCodeForm({ register, teamRole, onRegistered, tr = text => text }) {
  const { login, go } = useApp()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [code, setCode] = useState('')
  const [step, setStep] = useState('request')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [mailStatus, setMailStatus] = useState(null)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (register && !onLoopback) return
    const controller = new AbortController()
    setError('')
    request('auth/mail-status/', { token: null, signal: controller.signal })
      .then(result => {if (!controller.signal.aborted) setMailStatus(result)})
      .catch(err => { if (!controller.signal.aborted && !register) setError(err.message) })
    return () => controller.abort()
  }, [register, attempt])
  const signInPath = teamRole === 'clinic_staff' ? '/clinic/login' : teamRole === 'clinic_transport' ? '/driver/login' : '/login'
  const [created, setCreated] = useState(false)
  const verifying = step === 'verify'
  function post(path, body) {
    return request(path, { method: 'POST', body, token: null })
  }
  async function submit(event, resend = false) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const address = email.trim().toLowerCase()
      const confirm = verifying && !resend
      if (register) {
        const [first_name, ...surname] = name.trim().split(/\s+/)
        const body = { email: address, first_name, last_name: surname.join(' '), password }
        if (confirm) body.code = code
        const result = created ? {} : await post('auth/register/', body)
        if (!result.code_required) {
          setCreated(true)
          const next = await authenticate(address, password)
          if (teamRole) {
            const clinics = await list('clinics/', next.token)
            const clinic = clinics.find(c => c.is_active)
            if (!clinic) throw Error(tr('No active clinic is available.'))
            await request('clinics/' + clinic.id + '/request-access/', { token: next.token, method: 'POST', body: { role: teamRole } })
            setPassword('')
            setStep('pending')
            return
          }
          if (onRegistered) await onRegistered(next)
          else login(next)
          return
        }
      } else if (confirm) {
        if (password !== repeat) throw Error(tr('Passwords do not match.'))
        await post('auth/password-reset/confirm/', {email: address, code, password})
        setPassword('')
        setRepeat('')
        setStep('done')
        return
      } else {
        await post('auth/password-reset/', {email: address})
      }
      setCode('')
      setStep('verify')
      if (resend) setNotice(tr('Use the latest code in your inbox. A new code can be sent once a minute.'))
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  if (step === 'pending') return <section className="auth-form"><h1>{tr('Account created')}</h1><p role="status">{tr('Your clinic administrator must activate your access in Team. Then sign in with the email and password you chose.')}</p><Button onClick={() => go(signInPath)}>{tr('Back to sign in')}</Button></section>
  if (!register && !mailStatus?.email_codes) return <section className="auth-form">
    <h1>{tr('Reset your password')}</h1>
    {error ? <><ErrorText message={error}/><Button onClick={() => setAttempt(attempt + 1)}>{tr('Retry')}</Button></>
      : mailStatus ? <RecoverySupport clinics={mailStatus.clinics || []} tr={tr}/> : <p role="status">{tr('Loading…')}</p>}
    {mailStatus && <AdministratorCodeForm tr={tr}/>}
    <Button onClick={() => go(signInPath)}>{tr('Back to sign in')}</Button>
  </section>
  const title = step === 'done' ? 'Password updated' : verifying ? (register ? 'Verify your email' : 'Choose a new password') : register ? (teamRole === 'clinic_transport' ? 'Create a driver account' : teamRole === 'clinic_staff' ? 'Create an employee account' : 'Create an account') : 'Reset your password'
  return (
    <><form className="auth-form" onSubmit={submit}>
      <Badge>{tr('WELCOME TO PET CARE')}</Badge>
      <h1>{tr(title)}</h1>
      {step === 'done' ? <p role="status">{tr('You can now sign in with your new password.')}</p> : <>
        {verifying ? <p>{tr(register ? 'Enter the six-digit code sent to' : 'If an account exists, a six-digit code was sent to')} <strong>{email}</strong>. {tr('The code expires in 10 minutes.')}</p> : <>
          {register && <Field label={tr('Full name')} value={name} onChange={e => setName(e.target.value)} autoComplete="name" required />}
          <Field label={tr('Email')} type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required />
        </>}
        {verifying && onLoopback && mailStatus?.local_mailpit === true && <a href="http://127.0.0.1:8025" target="_blank" rel="noopener noreferrer">{tr('Open the local Mailpit inbox')}</a>}
        {verifying && <Field label={tr('Verification code')} value={code} onChange={e => setCode(e.target.value)}
          inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required />}
        {((register && !verifying) || (!register && verifying)) && <Field
          label={tr(register ? 'Password' : 'New password')} type="password" value={password}
          autoComplete="new-password" minLength={8} onChange={e => setPassword(e.target.value)} required />}
        {!register && verifying && <Field label={tr('Confirm new password')} type="password" value={repeat}
          autoComplete="new-password" onChange={e => setRepeat(e.target.value)} required />}
        {register && !verifying && !onRegistered && <p>{tr(teamRole ? 'Your clinic administrator will review this request. No invitation code is needed.' : 'Register to manage your pets and book a visit.')}</p>}
        <ErrorText message={error} />
        {notice && <p role="status">{notice}</p>}
        <Button type="submit" tone="primary" disabled={busy}>{tr(verifying ? (register ? 'Verify and sign in' : 'Save new password') : register ? 'Create account' : 'Send code')}</Button>
        {verifying && <>
          <Button disabled={busy} onClick={e => submit(e, true)}>{tr('Resend code')}</Button>
          <Button disabled={busy} onClick={() => { setCode(''); setStep('request'); setError(''); setNotice('') }}>{tr('Change email')}</Button>
        </>}
      </>}
      <Button disabled={busy} onClick={() => go(signInPath)}>{tr('Back to sign in')}</Button>
    </form>{!register && step === 'request' && <AdministratorCodeForm tr={tr}/>}</>
  )
}
