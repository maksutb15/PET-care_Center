import React, { useState } from 'react'
import { request } from './api'
import { usePreferences } from './Preferences'
import { Button, ErrorText, useApp } from './ui'

export default function CardPay({ target, pending, onPaid }) {
  const { tr } = usePreferences()
  const { clinic, refresh } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function choosePayment(onSite = false) {
    setBusy(true)
    setError('')
    try {
      const action = onSite ? 'card-on-site' : 'card-checkout'
      const result = await request('payments/' + action + '/', { method: 'POST', body: target })
      if (onSite || result.paid) {
        await (onPaid || refresh)()
      } else {
        window.location.assign(result.url)
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return <div>
    <div className="row">
      <Button onClick={() => choosePayment()} disabled={busy || !clinic.card_checkout_enabled}>
        {tr(pending ? 'Resume card payment' : 'Pay by card')}
      </Button>
      {pending && <Button onClick={() => choosePayment(true)} disabled={busy}>
        {tr('Switch to on-site payment')}
      </Button>}
    </div>
    {!clinic.card_checkout_enabled && <small>{tr('Card payments are not enabled at this clinic.')}</small>}
    <ErrorText message={error}/>
  </div>
}
