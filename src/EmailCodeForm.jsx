import React, { useState } from 'react'
import { authenticate, request } from './api'
import { Badge, Button, ErrorText, Field, useApp } from './ui'

export default function EmailCodeForm({ register, tr = text => text }) {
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
        const result = await post('auth/register/', body)
        if (!result.code_required) {
          login(await authenticate(address, password))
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
  const title = step === 'done' ? 'Password updated' : verifying ? (register ? 'Verify your email' : 'Choose a new password') : register ? 'Create an account' : 'Reset your password'
  return (
    <form className="auth-form" onSubmit={submit}>
      <Badge>{tr('WELCOME TO PET CARE')}</Badge>
      <h1>{tr(title)}</h1>
      {step === 'done' ? <p role="status">{tr('You can now sign in with your new password.')}</p> : <>
        {verifying ? <p>{tr(register ? 'Enter the six-digit code sent to' : 'If an account exists, a six-digit code was sent to')} <strong>{email}</strong>. {tr('The code expires in 10 minutes.')}</p> : <>
          {register && <Field label={tr('Full name')} value={name} onChange={e => setName(e.target.value)} autoComplete="name" required />}
          <Field label={tr('Email')} type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" required />
        </>}
        {verifying && <Field label={tr('Verification code')} value={code} onChange={e => setCode(e.target.value)}
          inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" minLength={6} maxLength={6} required />}
        {((register && !verifying) || (!register && verifying)) && <Field
          label={tr(register ? 'Password' : 'New password')} type="password" value={password}
          autoComplete="new-password" minLength={8} onChange={e => setPassword(e.target.value)} required />}
        {!register && verifying && <Field label={tr('Confirm new password')} type="password" value={repeat}
          autoComplete="new-password" onChange={e => setRepeat(e.target.value)} required />}
        {register && !verifying && <Field label={tr('Role')}><select><option>{tr('Owner')}</option></select></Field>}
        <ErrorText message={error} />
        {notice && <p role="status">{notice}</p>}
        <Button type="submit" tone="primary" disabled={busy}>{tr(verifying ? (register ? 'Verify and sign in' : 'Save new password') : 'Send code')}</Button>
        {verifying && <>
          <Button disabled={busy} onClick={e => submit(e, true)}>{tr('Resend code')}</Button>
          <Button disabled={busy} onClick={() => { setCode(''); setStep('request'); setError(''); setNotice('') }}>{tr('Change email')}</Button>
        </>}
      </>}
      <Button disabled={busy} onClick={() => go('/login')}>{tr('Back to sign in')}</Button>
    </form>
  )
}
