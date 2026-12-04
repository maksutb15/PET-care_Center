import React, { useEffect, useState } from 'react'
import { list, request } from './api'
import { usePreferences } from './Preferences'
import { Button, ErrorText, useApp } from './ui'

export function HalykDemo() {
  const { tr } = usePreferences()
  return <div className="stack halyk-demo">
    <a href="https://epayment.kz/ru/docs-new/demoshop" target="_blank" rel="noopener noreferrer">{tr('Open Halyk ePay demo')} ↗</a>
    <small>{tr('Use a test card in the bank’s demo shop. Your clinic balance stays the same.')} <a href="https://epayment.kz/ru/docs-new/test-credentials" target="_blank" rel="noopener noreferrer">{tr('Halyk test cards')}</a></small>
  </div>
}

function launchBank(data) {
  const form = document.createElement('form')
  form.method = 'POST'
  form.action = data.launch_url
  const ticket = document.createElement('input')
  ticket.type = 'hidden'
  ticket.name = 'ticket'
  ticket.value = data.ticket
  form.append(ticket)
  document.body.append(form)
  form.submit()
  form.remove()
}

export function HalykResult({ reference }) {
  const { tr } = usePreferences()
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!reference) return
    const controller = new AbortController()
    setResult(null)
    setError('')
    request('payments/halyk/receipt/' + encodeURIComponent(reference) + '/', {method:'POST',signal:controller.signal})
      .then(setResult)
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [reference, retry])
  if (!reference) return null
  return <section className="card" aria-live="polite">
    <h2>{tr(result?.mode === 'test' ? 'Halyk ePay · test payment' : 'Halyk ePay')}</h2>
    {result && <p>{tr(({paid:'Bank confirmed the payment.',failed:'Payment was declined.',refunded:'The bank confirmed a full refund.'})[result.status] || 'Awaiting bank confirmation.')}</p>}
    {result?.mode === 'test' && <small>{tr('Test payments do not settle your clinic bill.')}</small>}
    <ErrorText message={error}/>
    {!error && !result && <p>{tr('Loading…')}</p>}
    {(error || result?.status === 'pending') && <Button onClick={() => setRetry(retry + 1)}>{tr('Check payment status')}</Button>}
  </section>
}

export function HalykHistory() {
  const { tr, language } = usePreferences()
  const [rows, setRows] = useState([])
  const [error, setError] = useState('')
  useEffect(() => {
    let current = true
    list('payments/halyk/history/')
      .then(data => { if (current) setRows(data) })
      .catch(err => { if (current) setError(err.message) })
    return () => { current = false }
  }, [])
  if (error) return <ErrorText message={error}/>
  if (!rows.length) return null
  const money = new Intl.NumberFormat(language, {style:'currency',currency:'KZT'})
  return <section className="card stack"><h2>Halyk ePay</h2>{rows.map(row => {
    const path = row.order ? '/pharmacy?tab=orders&' : '/appointments/' + row.appointment + '?'
    return <a className="list-link" key={row.reference} href={path+'halyk='+row.reference}>
      <strong>{money.format(row.amount)} · {tr(row.status)}</strong>
      <small>{tr(row.mode === 'test' ? 'Halyk ePay · test payment' : 'Halyk ePay')} · {new Date(row.created_at).toLocaleDateString(language)}</small>
    </a>
  })}</section>
}

export default function CardPay({ target, pending, onPaid, provider, freeDemo = false }) {
  const { tr, language } = usePreferences()
  const { clinic, refresh } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const showHalyk = !!clinic.halyk_mode && (!pending || provider === 'halyk')
  async function openHalyk() {
    setBusy(true)
    setError('')
    try {
      const data = await request('payments/halyk/checkout/', {method:'POST',body:target,extraHeaders:{'Accept-Language':language}})
      if (data.ticket) launchBank(data)
      else {
        const url = new URL(window.location.href)
        url.searchParams.set('halyk', data.reference)
        window.location.assign(url.href)
      }
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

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
      {showHalyk && <Button onClick={openHalyk} disabled={busy} tone="primary">{tr(freeDemo ? 'Test Halyk with 100 ₸' : clinic.halyk_mode === 'test' ? 'Try Halyk ePay (test)' : 'Pay with Halyk ePay')}</Button>}
      {!freeDemo && (!showHalyk || clinic.card_checkout_enabled) && provider !== 'halyk' && <Button onClick={() => choosePayment()} disabled={busy || !clinic.card_checkout_enabled}>
        {tr(pending ? 'Resume card payment' : 'Pay by card')}
      </Button>}
      {pending && provider !== 'halyk' && <Button onClick={() => choosePayment(true)} disabled={busy}>
        {tr('Switch to on-site payment')}
      </Button>}
    </div>
    {showHalyk && clinic.halyk_mode === 'test' && <small>{tr('Test payments do not settle your clinic bill.')} <a href="https://epayment.kz/ru/docs-new/test-credentials" target="_blank" rel="noopener noreferrer">{tr('Halyk test cards')}</a></small>}
    {!clinic.card_checkout_enabled && !clinic.halyk_mode && <><small>{tr('Card payments are not enabled at this clinic.')}</small><HalykDemo/></>}
    <ErrorText message={error}/>
  </div>
}
