import React, { useState } from 'react'
import { request } from './api'
import { usePreferences } from './Preferences'
import { Button, Card, ErrorText, Field, useApp } from './ui'

const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']
const fields = [
  ['name', 'Clinic name', 200], ['email', 'Email', 254], ['address', 'Clinic address', 255],
  ['phone', 'Clinic phone', 30], ['city', 'City', 100], ['country', 'Country', 100], ['timezone', 'Time zone', 100],
]

export default function ClinicSettings() {
  const { clinic, mutate } = useApp()
  const { tr, language } = usePreferences()
  const [hours, setHours] = useState(clinic.opening_hours || {})
  const [scheduled, setScheduled] = useState(Boolean(Object.keys(hours).length))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  function updateWindow(day, index, side, value) {
    setHours({ ...hours, [day]: hours[day].map((pair, i) => i === index ? pair.map((time, j) => j === side ? value : time) : pair) })
  }
  async function save(event) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const body = Object.fromEntries(fields.map(([key]) => [key, data.get(key).trim()]))
    body.description = data.get('description').trim()
    body.opening_hours = scheduled ? Object.fromEntries(weekdays.map(day => [day, hours[day] || []])) : {}
    const latitude = data.get('latitude'), longitude = data.get('longitude')
    setSaved(false); setError('')
    if (Boolean(latitude) !== Boolean(longitude)) { setError('Enter both clinic coordinates.'); return }
    if (latitude) Object.assign(body, { latitude, longitude })
    setBusy(true)
    try {
      await mutate(() => request('clinics/' + clinic.id + '/', { method:'PATCH', body }))
      setSaved(true)
    } catch (err) {setError(err.message)}
    finally {setBusy(false)}
  }
  return <Card><h2>{clinic.name}</h2><form className="stack" onSubmit={save} onChange={()=>setSaved(false)}>
    <div className="fields">{fields.map(([key,label,max]) => <Field key={key} name={key} label={tr(label)} defaultValue={clinic[key]} type={key==='email'?'email':'text'} required={key!=='phone'} maxLength={max}/>)}</div>
    <Field label={tr('Description')}><textarea name="description" defaultValue={clinic.description}/></Field>
    <details><summary>{tr('Clinic coordinates for trip estimates')}</summary><div className="fields">
      <Field name="latitude" label={tr('Latitude')} type="number" step=".000001" min="-90" max="90"/>
      <Field name="longitude" label={tr('Longitude')} type="number" step=".000001" min="-180" max="180"/>
    </div><small>{tr('Fill both fields to replace the current location.')}</small></details>
    <details><summary>{tr('Opening hours')}</summary><label className="row"><input type="checkbox" checked={scheduled} onChange={e=>setScheduled(e.target.checked)}/>{tr('Use a weekly schedule')}</label>
      {scheduled && weekdays.map((day, i) => {
        const label = new Intl.DateTimeFormat(language,{weekday:'long',timeZone:'UTC'}).format(Date.UTC(2024,0,1+i))
        return <fieldset key={day}><legend>{label}</legend>
          {(hours[day] || []).map(([from, to], index)=><div key={index} className="row">
            <Field type="time" label={tr('Opens')} required value={from} onChange={e=>updateWindow(day,index,0,e.target.value)}/>
            <Field type="time" label={tr('Closes')} required value={to} onChange={e=>updateWindow(day,index,1,e.target.value)}/>
            <Button onClick={()=>setHours({...hours,[day]:hours[day].filter((_,j)=>j!==index)})}>{tr('Remove interval')}</Button>
          </div>)}
          <Button onClick={()=>setHours({...hours,[day]:[...(hours[day]||[]),['','']]})}>{tr('Add interval')}</Button>
        </fieldset>
      })}
    </details>
    <ErrorText message={error}/>{saved && <small role="status">{tr('Changes saved.')}</small>}
    <Button disabled={busy} type="submit" tone="primary">{tr('Save clinic details')}</Button>
  </form></Card>
}
