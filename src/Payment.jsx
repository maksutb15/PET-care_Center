import React, { useState } from 'react'
import { request } from './api'
import { Button, Detail, ErrorText, Modal, useApp } from './ui'

export const money = value => value == null ? 'Not available' : new Intl.NumberFormat('en-KZ', { style: 'currency', currency: 'KZT' }).format(Number(value))
const names = { pending_on_site: 'Awaiting payment at clinic', paid_on_site: 'Paid at clinic', paid: 'Paid', pending: 'Pending', refunded: 'Refunded', cancelled: 'Cancelled', failed: 'Failed' }

export default function Payment({ visit }) {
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
    <Detail label="Visit total">{money(visit.price)}</Detail>
    <Detail label="Payment">{visit.status === 'Cancelled' && visit.paymentStatus === 'pending_on_site' ? 'Not due — appointment cancelled' : names[visit.paymentStatus] || 'Not available'}</Detail>
    {user.role === 'owner' && payable && <small>Pay at the clinic. Your receipt status is updated by clinic staff.</small>}
    {user.role === 'staff' && payable && <Button onClick={() => setConfirm(true)}>Record on-site payment</Button>}
    {confirm && <Modal title="Confirm payment received" onClose={() => !busy && setConfirm(false)}><p>Confirm that the clinic received {money(visit.price)} for {visit.petName}’s visit. This records a payment; it does not charge a bank card.</p><ErrorText message={error} /><div className="row"><Button disabled={busy} onClick={() => setConfirm(false)}>Back</Button><Button disabled={busy} tone="primary" onClick={collect}>{busy ? 'Saving…' : 'Confirm payment received'}</Button></div></Modal>}
  </div>
}
