import Payment from './Payment'
import TripLocation from './TripLocation'
import { StaffScheduleActions, TransportHistory } from './VisitActions'
import ClinicReport from './ClinicReport'
import React, { useState } from 'react'
import { usePreferences } from './Preferences'
import { stages } from './data'
import { request } from './api'
import {
  Badge,
  Button,
  Card,
  Detail,
  ErrorText,
  Field,
  Icon,
  Modal,
  Title,
  isActive,
  tripLabel,
  useApp,
} from './ui'

export function Clinic() {
  const { tr, formatDay, clock } = usePreferences()
  const { visits, go, petFor, accountFor, today: clinicDay, clinic, clinicDashboard } = useApp()
  const scheduleDay =
    visits.find((v) => v.date >= clinicDay && v.status !== 'Cancelled')?.date ||
    clinicDay
  const today = visits.filter(
    (v) => v.date === scheduleDay && v.status !== 'Cancelled',
  )
  const trips = visits.filter((v) => isActive(v) && v.transport),
    pending = trips.filter((v) => v.transport.status === 'Requested' && !v.transport.ownerSelected),
    first = pending[0]
  const metrics = [
    [
      today.length,
      scheduleDay === clinicDay ? 'Appointments today' : 'Next clinic day',
      tr('Completed: {count}', { count: today.filter((v) => v.status === 'Completed').length }),
    ],
    [trips.length, 'Transport requests', tr('Awaiting review: {count}', { count: clinicDashboard?.pending_transport ?? pending.length })],
    [
      trips.filter((v) => v.transport.status === 'Confirmed').length,
      'Scheduled pickups',
      tr('Picked Up') + ': ' + trips.filter((v) => v.transport.status === 'Picked Up').length,
    ],
    [
      trips.filter((v) => v.transport.status === 'At Clinic').length,
      'Return trip',
      tr('Returned') + ': ' + visits.filter((v) => v.transport?.status === 'Returned').length,
    ],
  ]
  return (
    <>
      <Title
        sub={
          formatDay(clinicDay, {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          }) +
          ' · ' +
          clinic.name
        }
      >
        {tr('A good day starts with a clear plan')}
      </Title>
      <div className="metrics">
        {metrics.map(([n, label, note]) => (
          <Card key={label}>
            <h1>{n}</h1>
            <strong>{tr(label)}</strong>
            <small>{tr(note)}</small>
          </Card>
        ))}
      </div>
      <Card>
        <div className="between">
          <h2>
            {scheduleDay === clinicDay
              ? tr('Today’s appointments')
              : tr('Upcoming appointments')}
          </h2>
          <Badge>
            {scheduleDay === clinicDay ? tr('Today') + ' · ' : ''}
            {formatDay(scheduleDay, { day: 'numeric', month: 'long' })}
          </Badge>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {['Time', 'Pet / owner', 'Service', 'Transport', 'Action'].map(
                  (h) => (
                    <th key={h}>{tr(h)}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {today.map((v) => (
                <tr key={v.id}>
                  <td>
                    <strong>{v.time}</strong>
                  </td>
                  <td>
                    <strong>
                      {petFor(v)?.name || v.petName} · {accountFor(v)}
                    </strong>
                  </td>
                  <td>{tr(v.service)}</td>
                  <td>
                    <Badge warn={v.transport?.status === 'Requested' && !v.transport.ownerSelected}>
                      {v.transport?.status === 'Requested' && !v.transport.ownerSelected
                        ? tr('Needs review')
                        : tr(tripLabel(v.transport))}
                    </Badge>
                  </td>
                  <td>
                    <Button onClick={() => go('/admin/review/' + v.id)}>
                      {v.transport?.status === 'Requested' && !v.transport.ownerSelected
                        ? tr('Review')
                        : tr('Details')}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <div className="halves">
        <Card>
          <h2>{tr('Needs your attention')}</h2>
          {first ? (
            <>
              <Badge warn>{first.id} · {tr('Pending review')}</Badge>
              <p>
                {tr('{name} needs transport for {service} at {time}. Check capacity and confirm the trip.', {
                  name: petFor(first)?.name, service: tr(first.service), time: clock(first.time),
                })}
              </p>
              <Button
                tone="primary"
                onClick={() => go('/admin/review/' + first.id)}
              >
                {tr('Review transport request')}
              </Button>
            </>
          ) : (
            <p>{tr('All transport requests have been reviewed.')}</p>
          )}
        </Card>
        <Card className="mint">
          <h2>{tr('Before the first pickup')}</h2>
          {[
            'Check vehicle capacity and pet size',
            'Confirm carrier and handling instructions',
            'Share the pickup window with the owner',
          ].map((s) => (
            <p key={s} className="row green">
              <Icon id="06d4a" />
              {tr(s)}
            </p>
          ))}
        </Card>
      </div>
      <ClinicReport/>
    </>
  )
}
export function Review({ visit: v }) {
  const { tr, formatDay, clock, weightLabel } = usePreferences()
  const { go, petFor, accountFor, mutate, drivers, user } = useApp()
  const t = v?.transport,
    pet = petFor(v)
  const [fields, setFields] = useState({
    driver: String(t?.driverId || ''),
    capacity: t?.capacity || '',
    window: t?.window || '',
    returnTime: t?.returnTime || '',
  })
  const [reject, setReject] = useState(false),
    [reason, setReason] = useState(''),
    [err, setErr] = useState('')
  const [staffNotes, setStaffNotes] = useState(t?.staffNotes || '')
  async function update(next) {
    try {
      if (next === 'Confirmed' && Object.values(fields).some((s) => !s.trim()))
        throw Error(
          'Enter the driver, available capacity, pickup window and estimated return.',
        )
      if (next === 'Rejected' && !reason.trim())
        throw Error('Enter a reason for the owner.')
      const body = { status: next.toLowerCase().replaceAll(' ', '_') }
      if (staffNotes !== (t?.staffNotes || '')) body.staff_notes = staffNotes.trim()
      if (next === 'Confirmed')
        Object.assign(body, {
          assigned_driver: Number(fields.driver),
          vehicle_capacity: fields.capacity,
          pickup_window: fields.window,
          estimated_return: fields.returnTime,
        })
      if (next === 'Rejected') body.rejection_reason = reason.trim()
      await mutate(() =>
        request('transport/' + t.id + '/advance/', { method: 'POST', body }),
      )
      setReject(false)
      setErr('')
    } catch (e) {
      setErr(e.message)
    }
  }
  async function completeVisit() {
    try {
      await mutate(() =>
        request('appointments/' + v.id + '/complete/', { method: 'POST' }),
      )
      setErr('')
    } catch (e) {
      setErr(e.message)
    }
  }
  if (!v)
    return (
      <>
        <Title>{tr('Appointment unavailable')}</Title>
        <Button onClick={() => go('/admin')}>{tr('Back to clinic')}</Button>
      </>
    )
  const requested = t?.status === 'Requested' && !t.ownerSelected && v.status !== 'Cancelled',
    step = t ? stages.indexOf(t.status) : -1
  const appointment = (
    <Card>
      <h2>{tr('Appointment details')}</h2>
      <Detail label={tr('Pet / owner')}>
        {pet?.name} · {accountFor(v)}
      </Detail>
      <Detail label={tr('Visit')}>
        {tr(v.service)} · {clock(v.time)}
      </Detail>
      <Detail label={tr('Status')}>{tr(v.status)}</Detail>
      <Payment visit={v} />
      <StaffScheduleActions visit={v}/>
      {v.status === 'Confirmed' && (
        <Button tone="primary" onClick={completeVisit}>
          {tr('Complete appointment')}
        </Button>
      )}
    </Card>
  )
  return (
    <>
      <Title
        sub={
          [tr('Visit reference {id}', { id: v.id }), pet?.name || v.petName,
            formatDay(v.date, { day: 'numeric', month: 'long' })].join(' · ')
        }
      >
        {t ? tr('Review pickup & return') : tr('Review appointment')}
      </Title>
      {appointment}
      {t && (
        <>
          <Card className={requested ? 'warm notice' : 'mint notice'}>
            <h2>{requested ? tr('Pending transport review') : tr(tripLabel(t))}</h2>
            <small>
              {requested
                ? (v.status === 'Confirmed'
                    ? tr('The appointment is already confirmed.') + ' '
                    : '') +
                  tr('Approve transport only after checking capacity and both journeys.')
                : t.reason ||
                  tr('The latest transport status is visible to the owner.')}
            </small>
          </Card>
          <div className="columns">
            <Card>
              <h2>{tr('Request details')}</h2>
              <Detail label={tr('Pet')}>
                {[pet?.name, tr(pet?.species), tr(pet?.size), weightLabel(pet?.weight_kg)]
                  .filter(Boolean)
                  .join(' · ')}
              </Detail>
              <Detail label={tr('Pickup address')}>{t.pickup}</Detail>
              <Detail label={tr('Return address')}>{t.destination}</Detail>
              <Detail label={tr('Contact')}>{t.phone}</Detail>
              {['Confirmed','Picked Up','At Clinic'].includes(t.status) && <TripLocation id={t.id} />}
              <hr />
              <strong>{tr('Handling instructions')}</strong>
              <small>
                {t.notes || pet?.notes || tr('No special instructions.')}
              </small>
              {t.ownerSelected && <Detail label={tr('Assigned driver')}>{t.driver}</Detail>}
              {!t.ownerSelected && t.status !== 'Rejected' && t.status !== 'Cancelled' && (
                <div className="fields">
                  {[
                    ['Assigned driver', 'driver'],
                    ['Vehicle capacity', 'capacity'],
                    ['Pickup window', 'window'],
                    ['Estimated return', 'returnTime'],
                  ].map(([label, key]) =>
                    key === 'driver' && requested ? (
                      <Field label={tr(label)} key={key}>
                        <select
                          value={fields.driver}
                          onChange={(e) =>
                            setFields({ ...fields, driver: e.target.value })
                          }
                        >
                          <option value="">{tr('Choose an active driver')}</option>
                          {drivers.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.first_name} {d.last_name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    ) : (
                      <Field
                        label={tr(label)}
                        key={key}
                        value={key === 'driver' ? t.driver : fields[key]}
                        readOnly={!requested}
                        onChange={(e) =>
                          setFields({ ...fields, [key]: e.target.value })
                        }
                      />
                    ),
                  )}
                </div>
              )}
              {!t.ownerSelected && <small>
                {tr('Pickup and return are assigned manually. Times are estimates; update the owner if the plan changes.')}
              </small>}
              {(requested || (!t.ownerSelected && user.apiRole==='admin' && step>0 && step<stages.length-1)) && <Field label={tr('Trip notes visible to the pet owner')}><textarea value={staffNotes} onChange={e=>setStaffNotes(e.target.value)}/></Field>}
              <TransportHistory events={t.history}/>
              {requested ? (
                <div className="row actions">
                  <Button tone="primary" onClick={() => update('Confirmed')}>
                    {tr('Approve transport')}
                  </Button>
                  <Button
                    onClick={() => {
                      setErr('')
                      setReject(true)
                    }}
                  >
                    {tr('Reject request')}
                  </Button>
                </div>
              ) : !t.ownerSelected && user.apiRole === 'admin' &&
                v.status !== 'Cancelled' &&
                step > 0 &&
                step < stages.length - 1 ? (
                <Button tone="primary" onClick={() => update(stages[step + 1])}>
                  {tr('Mark as {status}', { status: tr(stages[step + 1]) })}
                </Button>
              ) : null}
            </Card>
            <Card className="mint summary">
              <h2>{tr('Two trips. One visit.')}</h2>
              {[
                [fields.window, 'Home → clinic', t.pickup],
                [
                  v.time,
                  v.service,
                  'Pet Care Center · ' + tr('{count} min', { count: v.minutes }),
                ],
                [fields.returnTime, 'Clinic → home', t.destination],
              ].map(([time, title, sub]) => (
                <React.Fragment key={title}>
                  <div className="tight">
                    <h2 className="green">
                      {time?.split(/\s+[–-]\s+/)[0] || tr('To be agreed')}
                    </h2>
                    <strong>{tr(title)}</strong>
                    <small>{sub}</small>
                  </div>
                  <hr />
                </React.Fragment>
              ))}
            </Card>
          </div>
        </>
      )}
      {!reject && <ErrorText message={err} />}
      {reject && (
        <Modal
          title={tr('Reject transport request')}
          onClose={() => setReject(false)}
        >
          <p>
            {tr('The owner will see the reason. The appointment keeps its current status.')}
          </p>
          <Field label={tr('Reason')}>
            <textarea
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <ErrorText message={err} />
          <div className="row">
            <Button onClick={() => setReject(false)}>{tr('Back')}</Button>
            <Button tone="primary" onClick={() => update('Rejected')}>
              {tr('Confirm rejection')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
export function StaffPets() {
  const { tr } = usePreferences()
  const { pets, accountFor, mutate } = useApp()
  const [search, setSearch] = useState('')
  const [editing, setEditing] = useState(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  async function saveRecord(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    const body = { weight_kg: fields.get('weight_kg') || null, allergies: fields.get('allergies').trim(), notes: fields.get('notes').trim() }
    setSaving(true)
    setError('')
    try {
      await mutate(() => request('pets/' + editing.id + '/', { method: 'PATCH', body }))
      setEditing(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setSaving(false)
    }
  }
  const filtered = pets.filter(
    (p) =>
      !p.archived &&
      (p.name + ' ' + accountFor(p))
        .toLowerCase()
        .includes(search.toLowerCase()),
  )
  return (
    <>
      <Title sub={tr('Pet profiles and handling notes for clinic staff.')}>
        {tr('Pet records')}
      </Title>
      <Field
        label={tr('Find a pet or owner')}
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="service-grid">
        {filtered.map((p) => (
          <Card key={p.id}>
            {p.portrait ? <img className="pet-portrait" src={p.portrait} alt={p.name}/> : <Icon id="b33e7" />}
            <h2>{p.name}</h2>
            <Detail label={tr('Owner')}>{accountFor(p)}</Detail>
            <Detail label={tr('Species')}>{tr(p.species)}</Detail>
            <Detail label={tr('Size')}>{tr(p.size)}</Detail>
            <strong>{tr('Handling notes')}</strong>
            <p>{p.notes || tr('No handling notes added.')}</p>
            {p.allergies && <Detail label={tr('Allergies')}>{p.allergies}</Detail>}
            <Button onClick={() => {setEditing(p); setError('')}}>{tr('Edit pet record')}</Button>
          </Card>
        ))}
      </div>
      {!filtered.length && <p>{tr('No pets found.')}</p>}
      {editing && <Modal title={editing.name} onClose={() => !saving && setEditing(null)}>
        <form className="stack" onSubmit={saveRecord}>
          <Field label={tr('Weight (kg)')} name="weight_kg" type="number" step="0.01" min="0.01" max="9999.99" defaultValue={editing.weight_kg ?? ''}/>
          <Field label={tr('Allergies')}><textarea name="allergies" defaultValue={editing.allergies}/></Field>
          <Field label={tr('Handling notes')}><textarea name="notes" defaultValue={editing.notes}/></Field>
          <ErrorText message={error}/>
          <Button type="submit" tone="primary" disabled={saving}>{tr('Save changes')}</Button>
        </form>
      </Modal>}
    </>
  )
}
