import React, { useState } from 'react'
import EmailCodeForm from './EmailCodeForm'
import { BackupResetForm } from './BackupCode'
import { PreferenceControls, usePreferences } from './Preferences'
import { authenticate, demoEmail, demoEnabled } from './api'
import {
  Badge,
  Brand,
  Button,
  ErrorText,
  Field,
  Icon,
  useApp,
} from './ui'

export default function Auth({ register = false, recovery = false, clinic = false, driver = false }) {
  const { tr } = usePreferences()
  const { login, go } = useApp()
  const [useBackup, setUseBackup] = useState(false)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const email = values.get('email').trim().toLowerCase(),
      password = values.get('password')
    setBusy(true)
    setError('')
    try {
      const next = await authenticate(email, password)
      if ((clinic || driver) && next.user.role === 'owner') throw Error(tr('You can sign in here after the clinic administrator activates your access in Team.'))
      login(next)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="auth">
      <section className="welcome">
        <Brand />
        <h1>
          {tr('Their care.')}
          <br />
          {tr('Your peace of mind.')}
        </h1>
        <p>
          {tr('Book a visit, arrange the journey and stay informed — all in one caring place.')}
        </p>
        <Icon
          id="ff19e"
          alt={tr('A dog and cat sitting together')}
          className="companions"
        />
        <strong className="row promise">
          <Icon id="35263" />
          {tr('One clinic. Care from doorstep to doorstep.')}
        </strong>
      </section>
      <section className="auth-panel">
        <PreferenceControls />
        {register || recovery ? (recovery && useBackup ? <BackupResetForm onBack={() => setUseBackup(false)}/> : <>
          <EmailCodeForm register={register} teamRole={clinic ? 'clinic_staff' : driver ? 'clinic_transport' : null} tr={tr} />
          {recovery && <Button onClick={() => setUseBackup(true)}>{tr('Use a backup code')}</Button>}
          {register && <small>{tr('After signing in, you can save a password recovery code in My account.')}</small>}
        </>) : <form className="auth-form" onSubmit={submit}>
          <div className="workspace-choice" role="group" aria-label="Account type">
            <Button aria-pressed={!clinic && !driver} onClick={() => go('/login')}>{tr('Pet owner')}</Button>
            <Button aria-pressed={clinic} onClick={() => go('/clinic/login')}>{tr('Clinic employee')}</Button>
            <Button aria-pressed={driver} onClick={() => go('/driver/login')}>{tr('Driver')}</Button>
          </div>
          <Badge>{tr('WELCOME TO PET CARE')}</Badge>
          <h1>{driver ? tr('Driver sign in') : clinic ? tr('Clinic sign in') : tr('Pet owner sign in')}</h1>
          <p>{driver ? tr('View assigned journeys and confirm pickup and return.') : clinic ? tr('Manage appointments, transport and pet records.') : tr('Sign in to manage your pet’s next visit.')}</p>
          <Field
            label={tr('Email')}
            type="email"
            name="email"
            autoComplete="username"
            defaultValue={register || !demoEnabled ? '' : driver ? 'driver@petcare.example' : clinic ? 'admin@petcare.example' : demoEmail}
            required
          />
          <Field
            label={tr('Password')}
            type="password"
            name="password"
            autoComplete="current-password"
            defaultValue={!demoEnabled ? '' : 'DemoOnly-2026!'}
            required
          />
          <button
            type="button"
            className="link"
            onClick={() => go('/forgot-password')}
          >
            {tr('Forgot password?')}
          </button>
          <ErrorText message={error} />
          <Button type="submit" tone="primary" disabled={busy}>
            {tr('Sign in')}
          </Button>
          <Button onClick={() => go(driver ? '/driver/register' : clinic ? '/clinic/register' : '/register')}>{tr('Create account')}</Button>
          {(clinic || driver) && <Button onClick={() => go('/join')}>{tr('Join with an invitation')}</Button>}
          <small>
            {demoEnabled
              ? tr('Prototype preview · sample account')
              : 'Pet Care Center'}
            <br />
            {demoEnabled
              ? tr('All pet and contact details are fictional.')
              : tr('Access is linked to your clinic account.')}
          </small>
        </form>}
      </section>
    </main>
  )
}
