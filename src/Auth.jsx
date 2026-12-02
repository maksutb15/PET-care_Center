import React, { useState } from 'react'
import EmailCodeForm from './EmailCodeForm'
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

export default function Auth({ register = false, recovery = false }) {
  const { login, go } = useApp()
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
      login(await authenticate(email, password))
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
        {register || recovery ? <EmailCodeForm register={register} /> : <form className="auth-form" onSubmit={submit}>
          <Badge>WELCOME TO PET CARE</Badge>
          <h1>Welcome back</h1>
          <p>Sign in to manage your pet’s next visit.</p>
          <Field
            label="Email"
            type="email"
            name="email"
            autoComplete="username"
            defaultValue={!demoEnabled ? '' : demoEmail}
            required
          />
          <Field
            label="Password"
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
            Forgot password?
          </button>
          <ErrorText message={error} />
          <Button type="submit" tone="primary" disabled={busy}>
            Sign in
          </Button>
          <button
            type="button"
            className="link"
            onClick={() => go('/register')}
          >
            New here? Create an account
          </button>
          <hr />
          <small>Working at the clinic?</small>
          <Button
            disabled={busy}
            onClick={async (e) => {
              if (!demoEnabled) {
                e.currentTarget.form.elements.email.focus()
                setError(
                  'Enter your clinic email and password, then sign in.',
                )
                return
              }
              setBusy(true)
              try {
                login(
                  await authenticate(
                    'admin@petcare.example',
                    'DemoOnly-2026!',
                  ),
                )
              } catch (error) {
                setError(error.message)
              } finally {
                setBusy(false)
              }
            }}
          >
            Open clinic workspace
          </Button>
          <small>
            {demoEnabled
              ? 'Prototype preview · sample account'
              : 'Pet Care Center'}
            <br />
            {demoEnabled
              ? 'All pet and contact details are fictional.'
              : 'Access is linked to your clinic account.'}
          </small>
        </form>}
      </section>
    </main>
  )
}
