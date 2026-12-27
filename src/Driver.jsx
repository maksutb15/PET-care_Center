import { usePreferences } from './Preferences'
import TripLocation from './TripLocation'
import { TransportHistory } from './VisitActions'
import React, { useEffect, useState } from 'react'
import { request } from './api'
import { Badge, Button, Card, Detail, ErrorText, Field, Title, useApp } from './ui'

const nextSteps = {
  confirmed: ['picked_up', 'Confirm pet collected'],
  picked_up: ['at_clinic', 'Confirm arrival at clinic'],
  at_clinic: ['returned', 'Confirm pet returned home'],
}
const labels = { requested: 'New request', confirmed: 'Ready for pickup', picked_up: 'On the way to clinic', at_clinic: 'At the clinic', returned: 'Returned home', rejected: 'Rejected' }

const profileFields = [
  ['first_name', 'First name', 100], ['last_name', 'Last name', 150],
  ['phone', 'Driver phone', 40], ['vehicle_model', 'Vehicle make and model', 120],
  ['vehicle_color', 'Vehicle color', 60], ['license_plate', 'License plate', 32],
]

function DriverProfile() {
  const { tr } = usePreferences()
  const { mutate } = useApp()
  const [profile, setProfile] = useState(null)
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    request('auth/driver-profile/', { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return
      setProfile(data)
      setEditing(profileFields.some(([key]) => !data[key]))
    }).catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [attempt])

  async function save(body) {
    setBusy(true)
    setError('')
    try {
      const saved = await mutate(() => request('auth/driver-profile/', { method: 'PATCH', body }))
      setProfile(saved)
      setEditing(false)
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }

  if (!profile) return error
    ? <Card><ErrorText message={error}/><Button onClick={() => setAttempt(n => n + 1)}>{tr('Retry')}</Button></Card>
    : <p>{tr('Loading…')}</p>
  return <Card>
    <div className="between">
      <h2>{tr('Driver profile')}</h2>
      {!editing && <Button onClick={() => setEditing(true)}>{tr('Edit profile')}</Button>}
    </div>
    {editing ? <form className="stack" onSubmit={e => {
      e.preventDefault()
      const form = new FormData(e.currentTarget)
      save({ ...Object.fromEntries(form), accepting_requests: form.has('accepting_requests') })
    }}>
      <div className="fields">
        {profileFields.map(([key, label, limit]) =>
          <Field key={key} label={tr(label)} name={key} defaultValue={profile[key]}
            type={key === 'phone' ? 'tel' : 'text'} required maxLength={limit} pattern=".*\S.*"/>)}
      </div>
      <label className="between">{tr('Accept new requests')}
        <input className="toggle" name="accepting_requests" type="checkbox" defaultChecked={profile.accepting_requests}/>
      </label>
      <Button type="submit" disabled={busy} tone="primary">{tr('Save profile')}</Button>
    </form> : <>
      <p>{profile.first_name} {profile.last_name} · {profile.vehicle_model} · {profile.vehicle_color} · {profile.license_plate}</p>
      <label className="between">{tr('Accept new requests')}
        <input className="toggle" type="checkbox" checked={profile.accepting_requests}
          disabled={busy} onChange={e => save({accepting_requests: e.target.checked})}/>
      </label>
    </>}
    <ErrorText message={error}/>
  </Card>
}

function Trip({ trip, timezone, setSection }) {
  const { tr, language } = usePreferences()
  const { mutate } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const next = trip.appointment_status !== 'cancelled' && nextSteps[trip.status]
  const [rejecting, setRejecting] = useState(false)
  const [reason, setReason] = useState('')
  async function advance(status) {
    setBusy(true)
    setError('')
    try {
      await mutate(() => request(`transport/${trip.id}/advance/`, { method: 'POST', body: {
        status, ...(status === 'rejected' ? { rejection_reason: reason.trim() } : {}),
      } }))
      if (status === 'confirmed') setSection('active')
      if (status === 'returned' || status === 'rejected') setSection('history')
    } catch (e) { setError(e.message) }
    finally { setBusy(false) }
  }
  return <Card>
    <div className="between"><h2>{trip.pet_name || 'Pet transport'}</h2><Badge>{tr(trip.appointment_status === 'cancelled' ? 'Appointment cancelled' : labels[trip.status] || trip.status)}</Badge></div>
    <Detail label={tr("Appointment")}>{new Date(trip.starts_at).toLocaleString(language, { timeZone: timezone, dateStyle: 'medium', timeStyle: 'short' })}</Detail>
    <Detail label={tr("Pickup address")}>{trip.pickup_address}</Detail>
    <Detail label={tr("Clinic address")}>{trip.clinic_address || 'Contact the clinic'}</Detail>
    <Detail label={tr("Return address")}>{trip.return_address}</Detail>
    <Detail label={tr(trip.pickup_window ? "Pickup window" : "Preferred pickup")}>{trip.pickup_window || trip.preferred_pickup || 'To be agreed'}</Detail>
    {trip.estimated_return && <Detail label={tr("Estimated return")}>{trip.estimated_return}</Detail>}
    <Detail label={tr("Contact phone")}>{trip.contact_phone || 'Contact the clinic'}</Detail>
    <Detail label={tr(trip.vehicle_capacity ? 'Pet size / vehicle capacity' : 'Size')}>{tr(trip.pet_size)}{trip.vehicle_capacity && ' / ' + trip.vehicle_capacity}</Detail>
    <p><strong>{tr("Handling instructions")}</strong><br />{trip.handling_notes || 'No additional instructions.'}</p>
    <ErrorText message={error} />
    <TransportHistory events={trip.history}/>
    {trip.status === 'requested' && !rejecting && <div className="row actions">
      <Button tone="primary" disabled={busy} onClick={() => advance('confirmed')}>{tr('Accept')}</Button>
      <Button disabled={busy} onClick={() => setRejecting(true)}>{tr('Decline')}</Button>
    </div>}
    {rejecting && <form className="stack" onSubmit={e => { e.preventDefault(); if (reason.trim()) advance('rejected') }}>
      <Field label={tr('Reason')}><textarea required value={reason} onChange={e => setReason(e.target.value)}/></Field>
      <div className="row actions">
        <Button disabled={busy} onClick={() => setRejecting(false)}>{tr('Back')}</Button>
        <Button type="submit" disabled={busy || !reason.trim()}>{tr('Confirm rejection')}</Button>
      </div>
    </form>}
    {next && <TripLocation id={trip.id} driver />}
    {next && <Button tone="primary" disabled={busy} onClick={() => advance(next[0])}>{tr(busy ? 'Saving…' : next[1])}</Button>}
  </Card>
}

export default function Driver() {
  const { tr } = usePreferences()
  const { trips, user, clinic, refresh } = useApp()
  const [section, setSection] = useState('new')
  const groups = { new: [], active: [], history: [] }
  for (const trip of trips) {
    if (trip.assigned_driver !== user.id) continue
    if (trip.appointment_status === 'cancelled') groups.history.push(trip)
    else if (trip.status === 'requested') groups.new.push(trip)
    else if (nextSteps[trip.status]) groups.active.push(trip)
    else groups.history.push(trip)
  }
  const rows = groups[section]
  return <>
    <Title>{tr('Driver workspace')}</Title>
    <DriverProfile/>
    <div className="row filters">
      {Object.entries({new: 'New requests', active: 'Active trips', history: 'History'}).map(([key, title]) =>
        <Button key={key} aria-pressed={section === key} tone={section === key ? 'primary' : ''}
          onClick={() => setSection(key)}>{tr(title)} ({groups[key].length})</Button>)}
      <Button onClick={refresh}>{tr('Refresh')}</Button>
    </div>
    <div className="service-grid">
      {rows.map(t => <Trip key={t.id} trip={t} timezone={clinic.timezone} setSection={setSection}/>)}
    </div>
    {!rows.length && <Card><h2>{tr(section === 'new' ? 'No new requests' :
      section === 'history' ? 'No completed trips yet' : 'No trips assigned')}</h2></Card>}
  </>
}
