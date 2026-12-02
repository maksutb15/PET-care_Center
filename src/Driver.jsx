import React, { useState } from 'react'
import { request } from './api'
import { Badge, Button, Card, Detail, ErrorText, Title, useApp } from './ui'

const nextSteps = {
  confirmed: ['picked_up', 'Confirm pet collected'],
  picked_up: ['at_clinic', 'Confirm arrival at clinic'],
  at_clinic: ['returned', 'Confirm pet returned home'],
}
const labels = { confirmed: 'Ready for pickup', picked_up: 'On the way to clinic', at_clinic: 'At the clinic', returned: 'Returned home', rejected: 'Cancelled' }

function Trip({ trip, timezone }) {
  const { mutate } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const next = trip.appointment_status !== 'cancelled' && nextSteps[trip.status]
  async function advance() {
    setBusy(true)
    setError('')
    try {
      await mutate(() => request(`transport/${trip.id}/advance/`, { method: 'POST', body: { status: next[0] } }))
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  return <Card>
    <div className="between"><h2>{trip.pet_name || 'Pet transport'}</h2><Badge>{trip.appointment_status === 'cancelled' ? 'Appointment cancelled' : labels[trip.status] || trip.status}</Badge></div>
    <Detail label="Appointment">{new Date(trip.starts_at).toLocaleString('en-GB', { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' })}</Detail>
    <Detail label="Pickup address">{trip.pickup_address}</Detail>
    <Detail label="Clinic address">{trip.clinic_address || 'Contact the clinic'}</Detail>
    <Detail label="Return address">{trip.return_address}</Detail>
    <Detail label="Pickup window">{trip.pickup_window || trip.preferred_pickup || 'To be agreed'}</Detail>
    <Detail label="Estimated return">{trip.estimated_return || 'To be agreed'}</Detail>
    <Detail label="Contact phone">{trip.contact_phone || 'Contact the clinic'}</Detail>
    <Detail label="Pet size / vehicle capacity">{trip.pet_size} / {trip.vehicle_capacity || 'Ask the clinic'}</Detail>
    <p><strong>Handling instructions</strong><br />{trip.handling_notes || 'No additional instructions.'}</p>
    <ErrorText message={error} />
    {next && <Button tone="primary" disabled={busy} onClick={advance}>{busy ? 'Saving…' : next[1]}</Button>}
  </Card>
}

export default function Driver() {
  const { trips, user, clinic } = useApp()
  const [history, setHistory] = useState(false)
  const assigned = trips.filter(t => t.assigned_driver === user.id)
  const active = assigned.filter(t => t.appointment_status !== 'cancelled' && nextSteps[t.status])
  const rows = history ? assigned.filter(t => !active.includes(t)) : active
  return <>
    <Title sub="Your assigned pickups and returns. Record each handoff when it happens.">Driver workspace</Title>
    <div className="row filters">
      <Button aria-pressed={!history} tone={!history ? 'primary' : ''} onClick={() => setHistory(false)}>Active trips ({active.length})</Button>
      <Button aria-pressed={history} tone={history ? 'primary' : ''} onClick={() => setHistory(true)}>Trip history</Button>
    </div>
    <div className="service-grid">{rows.map(t => <Trip key={t.id} trip={t} timezone={clinic.timezone} />)}</div>
    {!rows.length && <Card><h2>{history ? 'No completed trips yet' : 'No trips assigned'}</h2><p>{history ? 'Completed journeys will appear here.' : 'Your clinic will assign a driver after reviewing a transport request.'}</p></Card>}
  </>
}
