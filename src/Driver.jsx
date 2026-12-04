import { usePreferences } from './Preferences'
import TripLocation from './TripLocation'
import { TransportHistory } from './VisitActions'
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
  const { tr, language } = usePreferences()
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
    <div className="between"><h2>{trip.pet_name || 'Pet transport'}</h2><Badge>{tr(trip.appointment_status === 'cancelled' ? 'Appointment cancelled' : labels[trip.status] || trip.status)}</Badge></div>
    <Detail label={tr("Appointment")}>{new Date(trip.starts_at).toLocaleString(language, { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' })}</Detail>
    <Detail label={tr("Pickup address")}>{trip.pickup_address}</Detail>
    <Detail label={tr("Clinic address")}>{trip.clinic_address || 'Contact the clinic'}</Detail>
    <Detail label={tr("Return address")}>{trip.return_address}</Detail>
    <Detail label={tr("Pickup window")}>{trip.pickup_window || trip.preferred_pickup || 'To be agreed'}</Detail>
    <Detail label={tr("Estimated return")}>{trip.estimated_return || 'To be agreed'}</Detail>
    <Detail label={tr("Contact phone")}>{trip.contact_phone || 'Contact the clinic'}</Detail>
    <Detail label={tr("Pet size / vehicle capacity")}>{trip.pet_size} / {trip.vehicle_capacity || 'Ask the clinic'}</Detail>
    <p><strong>{tr("Handling instructions")}</strong><br />{trip.handling_notes || 'No additional instructions.'}</p>
    <ErrorText message={error} />
    <TransportHistory events={trip.history}/>
    {next && <TripLocation id={trip.id} driver />}
    {next && <Button tone="primary" disabled={busy} onClick={advance}>{tr(busy ? 'Saving…' : next[1])}</Button>}
  </Card>
}

export default function Driver() {
  const { tr, language } = usePreferences()
  const { trips, user, clinic } = useApp()
  const [history, setHistory] = useState(false)
  const assigned = trips.filter(t => t.assigned_driver === user.id)
  const active = assigned.filter(t => t.appointment_status !== 'cancelled' && nextSteps[t.status])
  const rows = history ? assigned.filter(t => !active.includes(t)) : active
  return <>
    <Title sub={tr("Your assigned pickups and returns. Record each handoff when it happens.")}>{tr("Driver workspace")}</Title>
    <div className="row filters">
      <Button aria-pressed={!history} tone={!history ? 'primary' : ''} onClick={() => setHistory(false)}>{tr('Active trips')} ({active.length})</Button>
      <Button aria-pressed={history} tone={history ? 'primary' : ''} onClick={() => setHistory(true)}>{tr("Trip history")}</Button>
    </div>
    <div className="service-grid">{rows.map(t => <Trip key={t.id} trip={t} timezone={clinic.timezone} />)}</div>
    {!rows.length && <Card><h2>{tr(history ? 'No completed trips yet' : 'No trips assigned')}</h2><p>{tr(history ? 'Completed journeys will appear here.' : 'Your clinic will assign a driver after reviewing a transport request.')}</p></Card>}
  </>
}
