import React, { useEffect, useState } from 'react'
import { fetchSlots, request } from './api'
import { usePreferences } from './Preferences'
import { Button, ErrorText, Field, Modal, useApp } from './ui'

const tripStates = {
  requested: 'Requested', confirmed: 'Confirmed', rejected: 'Rejected',
  picked_up: 'Picked Up', at_clinic: 'At Clinic', returned: 'Returned',
}

export function TransportHistory({ events }) {
  const { tr, language } = usePreferences()
  const { clinic, user } = useApp()
  if (!events?.length) return null
  return <details><summary>{tr('Trip history')}</summary><ol>
    {events.map(event => <li key={event.id}>
      <strong>{tr(tripStates[event.to_status] || event.to_status)}</strong>
      <small>{new Date(event.created_at).toLocaleString(language, { timeZone: clinic.timezone })}</small>
      {event.note && user.role !== 'driver' && <p>{event.note}</p>}
    </li>)}
  </ol></details>
}

export function DriverPicker({ value, onChange }) {
  const { clinic } = useApp()
  const { tr } = usePreferences()
  const [drivers, setDrivers] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    setDrivers(null)
    setError('')
    onChange('')
    request('clinics/' + clinic.id + '/transport-drivers/', { signal: controller.signal })
      .then(rows => { if (!controller.signal.aborted) setDrivers(rows) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [clinic.id, attempt, onChange])
  return <div className="stack">
    <Field label={tr('Which driver would you like to choose?')}>
      <select name="driver_id" required value={value} onChange={e => onChange(e.target.value)}>
        <option value="">{tr('Choose a driver')}</option>
        {drivers?.map(d => <option key={d.id} value={d.id}>
          {d.first_name} {d.last_name} · {d.vehicle_model} · {d.vehicle_color}
        </option>)}
      </select>
    </Field>
    <ErrorText message={error}/>
    {!error && !drivers && <small role="status">{tr('Loading…')}</small>}
    {drivers?.length === 0 && <p role="status">{tr('No drivers are available. You can still book a visit without transport.')}</p>}
    <Button onClick={() => setAttempt(n => n + 1)}>{tr('Refresh')}</Button>
  </div>
}

export function RequestTransport({ visit }) {
  const [driverId, setDriverId] = useState('')
  const { tr } = usePreferences()
  const { mutate } = useApp()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(event) {
    event.preventDefault()
    const entries = Array.from(new FormData(event.currentTarget), ([key, value]) => [key, value.trim()])
    const body = Object.fromEntries(entries.filter(([, value]) => value))
    setBusy(true)
    setError('')
    try {
      await mutate(() => request('transport/', { method: 'POST', body: { ...body, appointment: visit.id, driver_id: Number(driverId) } }))
      setOpen(false)
    } catch (err) { setError(err.message) }
    finally { setBusy(false) }
  }
  return <>
    <Button onClick={() => {setOpen(true); setError('')}}>{tr('Request pickup & return')}</Button>
    {open && <Modal title={tr('Request pickup & return')} onClose={() => !busy && setOpen(false)}>
      <form className="stack" onSubmit={submit}>
        <DriverPicker value={driverId} onChange={setDriverId}/>
        <Field label={tr('Pickup address')} name="pickup_address" maxLength={255} required/>
        <Field label={tr('Return address')} name="return_address" maxLength={255} required/>
        <Field label={tr('Contact number')} name="contact_phone" type="tel" maxLength={40} required/>
        <Field label={tr('Preferred pickup')} name="preferred_pickup" maxLength={100}/>
        <Field label={tr('Handling notes')}><textarea name="handling_notes"/></Field>
        <div className="fields">
          {['pickup','return'].flatMap(leg => ['latitude','longitude'].map(axis => {
            const label = (leg==='pickup'?'Pickup':'Return')+' '+axis+' (optional)'
            const limit = axis==='latitude' ? 90 : 180
            return <Field key={label} label={tr(label)} name={leg+'_'+axis} type="number" step=".000001" min={-limit} max={limit}/>
          }))}
        </div>
        <ErrorText message={error}/><Button type="submit" tone="primary" disabled={busy || !driverId}>{tr('Request pickup & return')}</Button>
      </form>
    </Modal>}
  </>
}

export function StaffScheduleActions({ visit }) {
  const { tr, language } = usePreferences()
  const { mutate, today, clinic, catalogue } = useApp()
  const [action, setAction] = useState('')
  const [date, setDate] = useState(visit.date < today ? today : visit.date)
  const [slots, setSlots] = useState(null)
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (action !== 'reschedule' || !date) return
    const controller = new AbortController()
    setSlots(null); setSelected(''); setError('')
    fetchSlots(clinic.id, visit.serviceId, date, controller.signal)
      .then(data => {if (!controller.signal.aborted) setSlots(data.slots.filter(slot => slot.available))})
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [action, date, clinic.id, visit.serviceId])
  if (visit.status !== 'Confirmed' || (visit.transport && !['Requested','Rejected'].includes(visit.transport.status))) return null
  const cancelling = action === 'cancel'
  async function submit(event) {
    event.preventDefault()
    setBusy(true); setError('')
    try {
      await mutate(() => request('appointments/' + visit.id + '/' + action + '/', {
        method:'POST', body: cancelling ? undefined : { starts_at:selected },
      }))
      setAction('')
    } catch (err) {setError(err.message)}
    finally {setBusy(false)}
  }
  return <div className="row">
    {catalogue.some(s=>s.id===visit.serviceId && s.active) && <Button onClick={()=>{setError('');setAction('reschedule')}}>{tr('Reschedule visit')}</Button>}
    <Button onClick={()=>{setError('');setAction('cancel')}}>{tr('Cancel visit')}</Button>
    {action && <Modal title={tr(cancelling ? 'Cancel this visit?' : 'Reschedule visit')} onClose={()=>!busy && setAction('')}>
      <form className="stack" onSubmit={submit}>
        {cancelling ? <p>{tr('The clinic slot will become available and any linked transport will be cancelled.')}</p> : <>
          <Field label={tr('Date')} value={date} type="date" min={today} required onChange={e=>{setSelected('');setDate(e.target.value)}}/>
          <Field label={tr('Time')}><select required value={selected} onChange={e=>setSelected(e.target.value)}>
            <option value="">{tr(slots?.length === 0 ? 'No available slots' : 'Choose a time')}</option>
            {slots?.map(slot=><option key={slot.starts_at} value={slot.starts_at}>{new Date(slot.starts_at).toLocaleTimeString(language,{hour:'2-digit',minute:'2-digit',timeZone:clinic.timezone})}</option>)}
          </select></Field>
        </>}
        <ErrorText message={error}/><Button type="submit" tone="primary" disabled={busy || (!cancelling && (!date || !selected))}>{tr(cancelling?'Confirm cancellation':'Reschedule visit')}</Button>
      </form>
    </Modal>}
  </div>
}
