import React, { useState } from 'react'
import { request } from './api'
import { usePreferences } from './Preferences'
import { Button, Card, ErrorText, Field, useApp } from './ui'

export function BackupCodeSettings() {
  const { tr } = usePreferences()
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function generate(event) {
    event.preventDefault()
    const form = event.currentTarget
    const current_password = new FormData(form).get('current_password')
    setError('')
    setBusy(true)
    try {
      const result = await request('auth/backup-code/', { method: 'POST', body: { current_password } })
      form.reset()
      setCode(result.backup_code)
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return <Card><h2>{tr('Password recovery code')}</h2>
    {code ? <div className="stack">
      <p role="status">{tr('Save this code in your password manager. It is shown once and can be used once.')}</p>
      <Field label={tr('Backup code')} value={code} readOnly onFocus={e => e.target.select()}/>
      <Button onClick={() => setCode('')}>{tr('I saved my code')}</Button>
    </div> : <form className="stack" onSubmit={generate}>
      <p>{tr('Create a backup code to reset your password without email. Creating a new code replaces the previous one.')}</p>
      <Field label={tr('Current password')} name="current_password" type="password" autoComplete="current-password" maxLength={256} required/>
      <ErrorText message={error}/>
      <Button type="submit" disabled={busy}>{tr('Generate backup code')}</Button>
    </form>}
  </Card>
}

export function BackupResetForm({ onBack }) {
  const { tr } = usePreferences()
  const { go } = useApp()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  async function reset(event) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    setError('')
    if (data.get('password') !== data.get('repeat')) {
      setError('Passwords do not match.')
      return
    }
    setBusy(true)
    try {
      await request('auth/password-reset/backup/', {
        method:'POST', token:null,
        body:{email:data.get('email').trim(), backup_code:data.get('backup_code').trim(), password:data.get('password')},
      })
      form.reset()
      setDone(true)
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  if (done) return <section className="auth-form"><h1>{tr('Password updated')}</h1>
    <p role="status">{tr('You can now sign in with your new password.')}</p>
    <Button onClick={() => go('/login')}>{tr('Back to sign in')}</Button>
  </section>
  return <form className="auth-form" onSubmit={reset}>
    <h1>{tr('Reset with a backup code')}</h1>
    <p>{tr('Enter the backup code you saved from My account.')}</p>
    <Field label={tr('Email')} name="email" type="email" autoComplete="username" maxLength={100} required/>
    <Field label={tr('Backup code')} name="backup_code" autoComplete="off" autoCapitalize="characters" spellCheck={false} maxLength={64} required/>
    <Field label={tr('New password')} name="password" type="password" autoComplete="new-password" minLength={8} maxLength={256} required/>
    <Field label={tr('Confirm new password')} name="repeat" type="password" autoComplete="new-password" minLength={8} maxLength={256} required/>
    <ErrorText message={error}/>
    <Button type="submit" disabled={busy} tone="primary">{tr('Save new password')}</Button>
    <Button disabled={busy} onClick={onBack}>{tr('Back')}</Button>
  </form>
}
