import React, { useEffect, useState } from 'react'
import { request } from './api'
import { usePreferences } from './Preferences'
import { Button, Card, ErrorText, Field, useApp } from './ui'

const statuses = { booked:'Confirmed', completed:'Completed', cancelled:'Cancelled' }

export default function ClinicReport() {
  const { tr, language } = usePreferences()
  const { clinic, clinicDashboard, go, today } = useApp()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState({date_from:today, date_to:today, status:''})
  const [retry, setRetry] = useState(0)
  const [report, setReport] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!open) return
    setReport(null); setError('')
    if (query.date_from && query.date_to && query.date_from>query.date_to) {
      setError('Start date must be on or before end date.')
      return
    }
    const controller = new AbortController()
    const params = new URLSearchParams({clinic:clinic.id})
    for (const [key, value] of Object.entries(query)) if (value) params.set(key, value)
    request('overview/?' + params, {signal:controller.signal})
      .then(result=>{if (!controller.signal.aborted) setReport(result)})
      .catch(err=>{if (!controller.signal.aborted) setError(err.message)})
    return () => controller.abort()
  },[open, query, retry, clinic.id])
  return <Card><details onToggle={e=>setOpen(e.currentTarget.open)}><summary>{tr('Clinic activity report')}</summary>
    {clinicDashboard && <p>{tr('Active services: {count}', {count:clinicDashboard.active_services})} · {tr('Upcoming visits: {count}', {count:clinicDashboard.upcoming_appointments})}</p>}
    <div className="fields">
      <Field label={tr('From date')} type="date" value={query.date_from} onChange={e=>setQuery({...query,date_from:e.target.value})}/>
      <Field label={tr('To date')} type="date" value={query.date_to} onChange={e=>setQuery({...query,date_to:e.target.value})}/>
      <Field label={tr('Status')}><select value={query.status} onChange={e=>setQuery({...query,status:e.target.value})}>
        <option value="">{tr('All statuses')}</option>{Object.entries(statuses).map(([value,label])=><option key={value} value={value}>{tr(label)}</option>)}
      </select></Field>
    </div><Button onClick={()=>setRetry(retry+1)}>{tr('Refresh')}</Button><ErrorText message={error}/>
    {report ? <>
      <p>{tr('Appointments')}: {report.counters.total} · {tr('Transport queue')}: {report.counters.transport_queue}</p>
      {report.appointments.map(row=><button key={row.id} className="list-link" onClick={()=>go('/admin/review/'+row.id)}>
        <strong>{row.pet_name} · {tr(row.service_name)}</strong>
        <small>{new Date(row.starts_at).toLocaleString(language,{timeZone:clinic.timezone})} · {tr(statuses[row.status])} · {row.owner_name}</small>
      </button>)}
    </> : open && !error && <p role="status">{tr('Loading…')}</p>}
  </details></Card>
}
