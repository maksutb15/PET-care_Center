import { usePreferences } from './Preferences'
import CardPay from './CardPay'
import React, { useState } from 'react'
import { request } from './api'
import { Button, Detail, ErrorText, Modal, useApp } from './ui'

export const money = value => value == null ? 'Not available' : new Intl.NumberFormat('en-KZ', { style: 'currency', currency: 'KZT' }).format(Number(value))
const names = { pending_on_site: 'Awaiting payment at clinic', paid_on_site: 'Paid at clinic', paid: 'Paid', pending: 'Pending', refunded: 'Refunded', cancelled: 'Cancelled', failed: 'Failed' }

export default function Payment({ visit }) {
  const { tr, language } = usePreferences()
  const { user, mutate } = useApp()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function collect() {
    setBusy(true); setError('')
    try { await mutate(() => request(`appointments/${visit.id}/mark-paid/`, { method: 'POST' })); setConfirm(false) }
    catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  const payable = visit.status !== 'Cancelled' && visit.paymentStatus === 'pending_on_site'
  return <div className="payment-summary">
    {user.role === 'owner' && visit.status !== 'Cancelled' && Number(visit.price)>0 && ['pending_on_site','pending'].includes(visit.paymentStatus) && <CardPay target={{appointment:Number(visit.id)}} pending={visit.paymentStatus==='pending'} />}
    <Detail label={tr("Visit total")}>{money(visit.price)}</Detail>
    <Detail label={tr("Payment")}>{tr(visit.status === 'Cancelled' && visit.paymentStatus === 'pending_on_site' ? 'Not due — appointment cancelled' : names[visit.paymentStatus] || 'Not available')}</Detail>
    {user.role === 'owner' && payable && <small>{tr("Pay at the clinic. Your receipt status is updated by clinic staff.")}</small>}
    {user.role === 'staff' && payable && <Button onClick={() => setConfirm(true)}>{tr("Record on-site payment")}</Button>}
    {confirm && <Modal title={tr("Confirm payment received")} onClose={() => !busy && setConfirm(false)}><p>{tr('Confirm the payment for {pet}: {amount}.', { pet: visit.petName, amount: money(visit.price) })}</p><ErrorText message={error} /><div className="row"><Button disabled={busy} onClick={() => setConfirm(false)}>{tr("Back")}</Button><Button disabled={busy} tone="primary" onClick={collect}>{tr(busy ? 'Saving…' : 'Confirm payment received')}</Button></div></Modal>}
  </div>
}
