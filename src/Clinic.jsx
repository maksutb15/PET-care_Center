import React, { useState } from 'react'
import { clock, formatDay, stages } from './data'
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
  const { visits, go, petFor, accountFor, today: clinicDay, clinic } = useApp()
  const scheduleDay =
    visits.find((v) => v.date >= clinicDay && v.status !== 'Cancelled')?.date ||
    clinicDay
  const today = visits.filter(
    (v) => v.date === scheduleDay && v.status !== 'Cancelled',
  )
  const trips = visits.filter((v) => isActive(v) && v.transport),
    pending = trips.filter((v) => v.transport.status === 'Requested'),
    first = pending[0]
  const metrics = [
    [
      today.length,
      scheduleDay === clinicDay ? 'Appointments today' : 'Next clinic day',
      today.filter((v) => v.status === 'Completed').length + ' completed',
    ],
    [trips.length, 'Transport requests', pending.length + ' awaiting review'],
    [
      trips.filter((v) => v.transport.status === 'Confirmed').length,
      'Scheduled pickups',
      'Capacity available',
    ],
    [
      trips.filter((v) => v.transport.status === 'At Clinic').length,
      'Return trip',
      'Ready to assign',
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
        A good day starts with a clear plan
      </Title>
      <div className="metrics">
        {metrics.map(([n, label, note]) => (
          <Card key={label}>
            <h1>{n}</h1>
            <strong>{label}</strong>
            <small>{note}</small>
          </Card>
        ))}
      </div>
      <Card>
        <div className="between">
          <h2>
            {scheduleDay === clinicDay
              ? 'Today’s appointments'
              : 'Upcoming appointments'}
          </h2>
          <Badge>
            {scheduleDay === clinicDay ? 'Today · ' : ''}
            {formatDay(scheduleDay, { day: 'numeric', month: 'long' })}
          </Badge>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {['Time', 'Pet / owner', 'Service', 'Transport', 'Action'].map(
                  (h) => (
                    <th key={h}>{h}</th>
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
                  <td>{v.service}</td>
                  <td>
                    <Badge warn={v.transport?.status === 'Requested'}>
                      {v.transport?.status === 'Requested'
                        ? 'Needs review'
                        : tripLabel(v.transport)}
                    </Badge>
                  </td>
                  <td>
                    <Button onClick={() => go('/admin/review/' + v.id)}>
                      {v.transport?.status === 'Requested'
                        ? 'Review'
                        : 'Details'}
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
          <h2>Needs your attention</h2>
          {first ? (
            <>
              <Badge warn>{first.id} · Pending review</Badge>
              <p>
                {petFor(first)?.name} needs pickup and return for a{' '}
                {clock(first.time)}{' '}
                {first.service === 'Wellness exam'
                  ? 'wellness visit'
                  : first.service.toLowerCase()}
                . Check capacity and confirm the handoff.
              </p>
              <Button
                tone="primary"
                onClick={() => go('/admin/review/' + first.id)}
              >
                Review transport request
              </Button>
            </>
          ) : (
            <p>All transport requests have been reviewed.</p>
          )}
        </Card>
        <Card className="mint">
          <h2>Before the first pickup</h2>
          {[
            'Check vehicle capacity and pet size',
            'Confirm carrier and handling instructions',
            'Share the pickup window with the owner',
          ].map((s) => (
            <p key={s} className="row green">
              <Icon id="06d4a" />
              {s}
            </p>
          ))}
        </Card>
      </div>
    </>
  )
}
export function Review({ visit: v }) {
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
  async function update(next) {
    try {
      if (next === 'Confirmed' && Object.values(fields).some((s) => !s.trim()))
        throw Error(
          'Enter the driver, available capacity, pickup window and estimated return.',
        )
      if (next === 'Rejected' && !reason.trim())
        throw Error('Enter a reason for the owner.')
      const body = { status: next.toLowerCase().replaceAll(' ', '_') }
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
        <Title>Appointment unavailable</Title>
        <Button onClick={() => go('/admin')}>Back to clinic</Button>
      </>
    )
  const requested = t?.status === 'Requested' && v.status !== 'Cancelled',
    step = t ? stages.indexOf(t.status) : -1
  const appointment = (
    <Card>
      <h2>Appointment details</h2>
      <Detail label="Pet / owner">
        {pet?.name} · {accountFor(v)}
      </Detail>
      <Detail label="Visit">
        {v.service} · {clock(v.time)}
      </Detail>
      <Detail label="Status">{v.status}</Detail>
      <Detail label="Payment">{v.paymentStatus.replaceAll('_', ' ')}</Detail>
      {v.status === 'Confirmed' && (
        <Button tone="primary" onClick={completeVisit}>
          Complete appointment
        </Button>
      )}
    </Card>
  )
  return (
    <>
      <Title
        sub={
          v.id +
          ' · Linked to ' +
          (pet?.name || v.petName) +
          '’s appointment on ' +
          formatDay(v.date, { day: 'numeric', month: 'long' }) +
          '.'
        }
      >
        {t ? 'Review pickup & return' : 'Review appointment'}
      </Title>
      {(!t || !requested) && appointment}
      {t && (
        <>
          <Card className={requested ? 'warm notice' : 'mint notice'}>
            <h2>{requested ? 'Pending transport review' : t.status}</h2>
            <small>
              {requested
                ? (v.status === 'Confirmed'
                    ? 'The appointment is already confirmed. '
                    : '') +
                  'Approve transport only after checking capacity and both journeys.'
                : t.reason ||
                  'The latest transport status is visible to the owner.'}
            </small>
          </Card>
          <div className="columns">
            <Card>
              <h2>Request details</h2>
              <Detail label="Pet">
                {[pet?.name, pet?.species, pet?.size, pet?.weight]
                  .filter(Boolean)
                  .join(' · ')}
              </Detail>
              <Detail label="Pickup address">{t.pickup}</Detail>
              <Detail label="Return address">{t.destination}</Detail>
              <Detail label="Contact">{t.phone}</Detail>
              <hr />
              <strong>Handling instructions</strong>
              <small>
                {t.notes || pet?.notes || 'No special instructions.'}
              </small>
              {t.status !== 'Rejected' && t.status !== 'Cancelled' && (
                <div className="fields">
                  {[
                    ['Assigned driver', 'driver'],
                    ['Vehicle capacity', 'capacity'],
                    ['Pickup window', 'window'],
                    ['Estimated return', 'returnTime'],
                  ].map(([label, key]) =>
                    key === 'driver' && requested ? (
                      <Field label={label} key={key}>
                        <select
                          value={fields.driver}
                          onChange={(e) =>
                            setFields({ ...fields, driver: e.target.value })
                          }
                        >
                          <option value="">Choose an active driver</option>
                          {drivers.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.first_name} {d.last_name}
                            </option>
                          ))}
                        </select>
                      </Field>
                    ) : (
                      <Field
                        label={label}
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
              <small>
                Pickup and return are assigned manually. Times are estimates;
                update the owner if the plan changes.
              </small>
              {requested ? (
                <div className="row actions">
                  <Button tone="primary" onClick={() => update('Confirmed')}>
                    Approve transport
                  </Button>
                  <Button
                    onClick={() => {
                      setErr('')
                      setReject(true)
                    }}
                  >
                    Reject request
                  </Button>
                </div>
              ) : user.apiRole === 'admin' &&
                v.status !== 'Cancelled' &&
                step > 0 &&
                step < stages.length - 1 ? (
                <Button tone="primary" onClick={() => update(stages[step + 1])}>
                  Mark as {stages[step + 1]}
                </Button>
              ) : null}
            </Card>
            <Card className="mint summary">
              <h2>Two trips. One visit.</h2>
              {[
                [fields.window, 'Home → clinic', t.pickup],
                [
                  v.time,
                  v.service,
                  'Pet Care Center · ' + v.minutes + ' minutes',
                ],
                [fields.returnTime, 'Clinic → home', t.destination],
              ].map(([time, title, sub]) => (
                <React.Fragment key={title}>
                  <div className="tight">
                    <h2 className="green">
                      {time?.split(/\s+[–-]\s+/)[0] || 'To be agreed'}
                    </h2>
                    <strong>{title}</strong>
                    <small>{sub}</small>
                  </div>
                  <hr />
                </React.Fragment>
              ))}
              <small>
                Status updates are recorded by staff. No live tracking is used.
              </small>
            </Card>
          </div>
        </>
      )}
      {!reject && <ErrorText message={err} />}
      {reject && (
        <Modal
          title="Reject transport request"
          onClose={() => setReject(false)}
        >
          <p>
            The owner will see the reason. The appointment keeps its current
            status.
          </p>
          <Field label="Reason">
            <textarea
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
          <ErrorText message={err} />
          <div className="row">
            <Button onClick={() => setReject(false)}>Back</Button>
            <Button tone="primary" onClick={() => update('Rejected')}>
              Confirm rejection
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
export function StaffPets() {
  const { pets, accountFor } = useApp()
  const [search, setSearch] = useState('')
  const filtered = pets.filter(
    (p) =>
      !p.archived &&
      (p.name + ' ' + accountFor(p))
        .toLowerCase()
        .includes(search.toLowerCase()),
  )
  return (
    <>
      <Title sub="Pet profiles and handling notes for clinic staff.">
        Pet records
      </Title>
      <Field
        label="Find a pet or owner"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="service-grid">
        {filtered.map((p) => (
          <Card key={p.id}>
            <Icon id="b33e7" />
            <h2>{p.name}</h2>
            <Detail label="Owner">{accountFor(p)}</Detail>
            <Detail label="Species">{p.species}</Detail>
            <Detail label="Size">{p.size}</Detail>
            <strong>Handling notes</strong>
            <p>{p.notes || 'No handling notes added.'}</p>
          </Card>
        ))}
      </div>
      {!filtered.length && <p>No pets found.</p>}
    </>
  )
}
