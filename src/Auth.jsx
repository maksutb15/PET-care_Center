import React, { useState } from 'react'
import { authenticate, demoEmail, demoEnabled } from './api'
import {
  Badge,
  Brand,
  Button,
  ErrorText,
  Field,
  Icon,
  Modal,
  useApp,
} from './ui'

export default function Auth({ register = false, clinic = false, driver = false }) {
  const { login, go } = useApp()
  const [error, setError] = useState(''),
    [help, setHelp] = useState(false),
    [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const email = values.get('email').trim().toLowerCase(),
      password = values.get('password')
    setBusy(true)
    setError('')
    try {
      const name = register ? values.get('name').trim() : undefined
      if (register && !name) throw Error('Full name is required.')
      login(await authenticate(email, password, name))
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
          Their care.
          <br />
          Your peace of mind.
        </h1>
        <p>
          Book a visit, arrange the journey and stay informed — all in one
          caring place.
        </p>
        <Icon
          id="ff19e"
          alt="A dog and cat sitting together"
          className="companions"
        />
        <strong className="row promise">
          <Icon id="35263" />
          One clinic. Care from doorstep to doorstep.
        </strong>
      </section>
      <section className="auth-panel">
        <form className="auth-form" onSubmit={submit}>
          <div className="workspace-choice" role="group" aria-label="Account type">
            <Button aria-pressed={!clinic && !driver} onClick={() => go('/login')}>{'Pet owner'}</Button>
            <Button aria-pressed={clinic} onClick={() => go('/clinic/login')}>{'Clinic employee'}</Button>
            <Button aria-pressed={driver} onClick={() => go('/driver/login')}>Driver</Button>
          </div>
          <Badge>WELCOME TO PET CARE</Badge>
          <h1>{register ? 'Create an account' : driver ? 'Driver sign in' : clinic ? 'Clinic sign in' : 'Pet owner sign in'}</h1>
          <p>
            {register
              ? 'Register to manage your pets and book a visit.'
              : driver ? 'View assigned journeys and confirm pickup and return.' : clinic ? 'Manage appointments, transport and pet records.' : 'Sign in to manage your pet’s next visit.'}
          </p>
          {register && (
            <Field label="Full name" name="name" autoComplete="name" required />
          )}
          <Field
            label="Email"
            type="email"
            name="email"
            autoComplete="username"
            defaultValue={register || !demoEnabled ? '' : driver ? 'driver@petcare.example' : clinic ? 'admin@petcare.example' : demoEmail}
            required
          />
          <Field
            label="Password"
            type="password"
            name="password"
            autoComplete={register ? 'new-password' : 'current-password'}
            minLength={register ? 8 : undefined}
            defaultValue={register || !demoEnabled ? '' : 'DemoOnly-2026!'}
            required
          />
          {register ? (
            <Field label="Role">
              <select name="role">
                <option>Owner</option>
              </select>
            </Field>
          ) : (
            <button
              type="button"
              className="link"
              onClick={() => setHelp(true)}
            >
              Forgot password?
            </button>
          )}
          <ErrorText message={error} />
          <Button type="submit" tone="primary" disabled={busy}>
            {register ? 'Create account' : 'Sign in'}
          </Button>
          {clinic || driver ? (
            <div className="stack"><p>Use your personal team account.</p><Button onClick={() => go('/join')}>Join with an invitation</Button></div>
          ) : (
            <button type="button" className="link" onClick={() => go(register ? '/login' : '/register')}>
              {register ? 'Already registered? Sign in' : 'New here? Create an account'}
            </button>
          )}
          <small>
            {demoEnabled
              ? 'Prototype preview · sample account'
              : 'Pet Care Center'}
            <br />
            {demoEnabled
              ? 'All pet and contact details are fictional.'
              : 'Access is linked to your clinic account.'}
          </small>
        </form>
      </section>
      {help && (
        <Modal title="Account recovery" onClose={() => setHelp(false)}>
          <p>
            {demoEnabled
              ? 'For the sample owner, use alex@example.test and the password DemoOnly-2026!.'
              : 'Contact the clinic administrator for account recovery.'}
          </p>
          <Button onClick={() => setHelp(false)}>Back to sign in</Button>
        </Modal>
      )}
    </main>
  )
}
