import React from 'react'
import { request } from './api'
import { HalykDemo, HalykHistory } from './CardPay'
import { money } from './Payment'
import { usePreferences } from './Preferences'
import { Badge, Button, Card, Detail, Field } from './ui'

export default function PharmacyPayments({ payments, staff, admin, clinic, run }) {
  const { tr, language } = usePreferences()
  const timestamp = value => new Date(value).toLocaleString(language, {timeZone:clinic.timezone})
  const record = (path, body, headers) => run(() => request(path, {method:'POST', body, extraHeaders:headers}))
  return <>
    {!staff && !clinic.card_checkout_enabled && clinic.halyk_mode !== 'live' && <Card><HalykDemo/></Card>}
    {!staff && <HalykHistory/>}
    {!payments.length && <Card>{tr('No payments yet.')}</Card>}
    {payments.map(payment => {
      const base = 'payments/' + payment.id + '/'
      const pendingRefund = payment.refunds.some(r => r.status === 'pending')
      const refunded = payment.refunds.filter(r => r.status === 'succeeded').reduce((total,r) => total + Math.round(Number(r.amount)*100), 0)
      const remaining = ((Math.round(Number(payment.amount)*100) - refunded)/100).toFixed(2)
      return <Card key={payment.id}>
        <div className="between"><h2>{money(payment.amount)}</h2><Badge>{tr(payment.status)}</Badge></div>
        <Detail label={tr(payment.order?'Order':'Appointment')}>{payment.order || payment.appointment}</Detail>
        <Detail label={tr('Payment method')}>{tr(payment.method === 'on_site' ? 'Pay at the clinic' : 'Pay by card')}</Detail>
        <Detail label={tr('Created')}>{timestamp(payment.created_at)}</Detail>
        {payment.paid_at && <Detail label={tr('Payment received')}>{timestamp(payment.paid_at)}</Detail>}
        {payment.provider === 'halyk' && <Button onClick={()=>record(base+'halyk-sync/')}>{tr('Check Halyk status')}</Button>}
        {staff && payment.method==='on_site' && payment.status==='pending' && <Button onClick={()=>record(base+'mark-paid/')}>{tr('Confirm payment received')}</Button>}
        {payment.history.length > 0 && <details><summary>{tr('Payment history')}</summary><ul>
          {payment.history.map(event => <li key={event.id}>{timestamp(event.created_at)} · {tr(event.to_status)}</li>)}
        </ul></details>}
        {admin && payment.status === 'paid' && payment.provider === 'halyk' && <small>{tr('Manage Halyk refunds in the merchant account.')}</small>}
        {admin && payment.status==='paid' && payment.provider !== 'halyk' && !pendingRefund && Number(remaining)>0 && <form className="row" onSubmit={event=>{
          event.preventDefault()
          const amount = Number(new FormData(event.currentTarget).get('amount')).toFixed(2)
          record(base+'refund/', {amount}, {'Idempotency-Key':'refund-'+payment.id+'-'+payment.refunds.length+'-'+amount})
        }}>
          <Field name="amount" label={tr('Refund amount')} type="number" min=".01" step=".01" max={remaining} required/>
          <Button type="submit">{tr('Record refund')}</Button>
        </form>}
        {payment.refunds.map(refund => <div key={refund.id}>
          <small>{tr('Refund')} · {money(refund.amount)} · {tr(refund.status)} · {timestamp(refund.created_at)}</small>
          {admin && payment.provider === 'stripe' && refund.status === 'pending' && <Button onClick={()=>record(base+'refunds/'+refund.id+'/sync/')}>{tr('Check refund status')}</Button>}
        </div>)}
      </Card>
    })}
  </>
}
