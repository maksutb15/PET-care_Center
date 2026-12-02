import Payment, { money } from './Payment'
import React, { useEffect, useState } from 'react'
import { clock, emptyTrip, formatDay, shiftDay, stages } from './data'
import { fetchSlots, request, saveBooking } from './api'
import { useVisitUpdates } from './useVisitUpdates'
import {
  Badge,
  Button,
  Card,
  Detail,
  ErrorText,
  Field,
  Icon,
  Modal,
  Steps,
  Title,
  isActive,
  tripLabel,
  useApp,
} from './ui'
import { PetEditor } from './Owner'

function initialDraft(options, pets, clinic, today, catalogue) {
  const opts = options || {}
  let date = opts.date || today
  if (
    !opts.date &&
    clinic.opening_hours &&
    Object.keys(clinic.opening_hours).length
  ) {
    for (let i = 0; i < 7; i++) {
      const weekday = new Date(date + 'T12:00:00Z')
        .toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' })
        .toLowerCase()
      if (clinic.opening_hours[weekday]?.length) break
      date = shiftDay(date, 1)
    }
  }
  return {
    petId: pets[0]?.id || '',
    service: catalogue[0]?.name || '',
    date,
    time: '',
    startsAt: '',
    withTransport: true,
    trip: { ...emptyTrip },
    ...opts,
    initialized: true,
  }
}
function weekOf(date) {
  const day = new Date(date + 'T12:00:00Z').getUTCDay()
  return shiftDay(date, -((day + 6) % 7))
}
function Summary({ data, pet, service, transport }) {
  return (
    <Card className="summary">
      <h2>Review your visit</h2>
      <div className="row start">
        <Icon id="5c29a" />
        <div className="tight">
          <h2>{pet.name}</h2>
          <small>{[pet.breed, pet.weight].filter(Boolean).join(' · ')}</small>
        </div>
      </div>
      <hr />
      <Detail label="Service">{service.name}</Detail>
      <Detail label="Date">{formatDay(data.date)}</Detail>
      <Detail label="Time">
        {data.time ? clock(data.time) : 'Choose a time'}
      </Detail>
      <Detail label="Duration">{service.minutes} minutes</Detail>
      <Detail label="Service price">{money(service.price)}</Detail>
      <hr />
      <strong>Pet Care Center</strong>
      <small>
        Pay at the clinic. The service price is saved with your booking.
      </small>
      {transport && (
        <>
          <Badge warn={data.withTransport}>
            {data.withTransport
              ? 'Pickup + return requested'
              : 'Owner will arrange travel'}
          </Badge>
          <small>Payment is collected at the clinic.</small>
        </>
      )}
    </Card>
  )
}
export function Booking({ transport }) {
  const { draft, setDraft, pets, catalogue, clinic, today, go, mutate } =
    useApp()
  const data = draft?.initialized
    ? draft
    : initialDraft(draft, pets, clinic, today, catalogue)
  const petsList = pets.filter((p) => !p.archived),
    pet = petsList.find((p) => p.id === data.petId),
    service = catalogue.find((s) => s.name === data.service) || catalogue[0]
  const [week, setWeek] = useState(() => weekOf(data.date)),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [adding, setAdding] = useState(false)
  useEffect(() => {
    if (!draft?.initialized) setDraft(data)
  }, [draft])
  function update(values) {
    setDraft({ ...data, ...values })
    setError('')
  }
  const [slots, setSlots] = useState(null),
    [reload, setReload] = useState(0)
  useEffect(() => {
    if (!service || transport) return
    const controller = new AbortController()
    setSlots(null)
    fetchSlots(clinic.id, service.id, data.date, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        const list = result.slots.map((s) => ({
          ...s,
          time: s.starts_at.slice(11, 16),
        }))
        setSlots(list)
        setDraft((current) => {
          const selected =
            list.find((s) => s.available && s.time === current?.time) ||
            list.find((s) => s.available && s.time === '10:30') ||
            list.find((s) => s.available)
          return {
            ...current,
            time: selected?.time || '',
            startsAt: selected?.starts_at || '',
          }
        })
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(e.message)
          setSlots([])
        }
      })
    return () => controller.abort()
  }, [clinic.id, service?.id, data.date, transport, reload])
  function pickDay(date) {
    setSlots(null)
    update({ date, time: '', startsAt: '' })
  }
  async function submit(e) {
    e.preventDefault()
    setError('')
    if (data.withTransport && !data.trip.pickup.trim()) {
      setError('Pickup address is required.')
      return
    }
    if (data.withTransport && !data.trip.phone.trim()) {
      setError('Contact number is required.')
      return
    }
    if (data.withTransport && !data.trip.destination.trim()) {
      setError('Return address is required.')
      return
    }
    setBusy(true)
    try {
      const saved = await mutate(() => saveBooking(data, clinic, service))
      setDraft(null)
      go('/appointments/' + saved.id)
    } catch (e) {
      if (e.status === 409) {
        setDraft({ ...data, time: '', startsAt: '' })
        setReload((n) => n + 1)
        go('/book')
      }
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  if (transport && (!data.startsAt || data.editId))
    return (
      <>
        <Title>Choose a visit time</Title>
        <Button onClick={() => go('/book')}>Back to visit details</Button>
      </>
    )
  if (!service)
    return (
      <>
        <Title>Booking unavailable</Title>
        <p>The clinic has no active services.</p>
      </>
    )
  if (!pet)
    return (
      <>
        <Title sub="Add a pet before choosing a visit.">
          Let’s plan a visit
        </Title>
        <Card>
          <Button tone="primary" onClick={() => setAdding(true)}>
            Add pet
          </Button>
        </Card>
        {adding && (
          <PetEditor
            onClose={() => setAdding(false)}
            onSave={(id) => {
              update({ petId: id })
              setAdding(false)
            }}
          />
        )}
      </>
    )
  return (
    <>
      <Title
        sub={
          transport
            ? 'Attach a transport request to ' + pet.name + '’s appointment.'
            : 'Choose a service and an available appointment slot.'
        }
      >
        {transport ? 'A smoother journey' : 'Let’s plan a visit'}
      </Title>
      <Steps active={transport ? 1 : 0} />
      <div className="columns">
        {transport ? (
          <form className="card" onSubmit={submit} noValidate>
            <div className="between">
              <h2 className="row">
                <Icon id="e37c8" />
                Request pickup &amp; return
              </h2>
              <input
                className="toggle"
                type="checkbox"
                aria-label="Request transport"
                checked={data.withTransport}
                onChange={(e) => update({ withTransport: e.target.checked })}
              />
            </div>
            {data.withTransport ? (
              <>
                <Badge warn>Clinic confirmation required</Badge>
                <div className="fields">
                  {[
                    ['Pickup address', 'pickup'],
                    ['Contact number', 'phone'],
                    ['Preferred pickup', 'window'],
                    ['Return address', 'destination'],
                    ['Handling notes', 'notes'],
                  ].map(([label, key]) => (
                    <label
                      key={key}
                      className={
                        'field ' +
                        (['phone', 'window'].includes(key) ? '' : 'wide')
                      }
                    >
                      <span>{label}</span>
                      <input
                        type={key === 'phone' ? 'tel' : 'text'}
                        value={data.trip[key] || ''}
                        aria-required={[
                          'pickup',
                          'phone',
                          'destination',
                        ].includes(key)}
                        onChange={(e) =>
                          update({
                            trip: { ...data.trip, [key]: e.target.value },
                          })
                        }
                      />
                    </label>
                  ))}
                </div>
                <div className="help">
                  <strong>A request is not a confirmed trip.</strong>
                  <small>
                    Our team checks vehicle capacity and assigns the driver
                    manually. We’ll show the confirmed pickup window and return
                    plan here.
                  </small>
                </div>
              </>
            ) : (
              <p>You’ll arrange your pet’s travel to and from the clinic.</p>
            )}
            <ErrorText message={error} />
            <div className="between">
              <Button onClick={() => go('/book')}>Back</Button>
              <Button type="submit" tone="primary" disabled={busy}>
                Confirm booking
              </Button>
            </div>
          </form>
        ) : (
          <Card>
            <h2>1. Visit details</h2>
            <div className="fields">
              <Field label="Pet">
                <select
                  disabled={!!data.editId}
                  value={pet.id}
                  onChange={(e) => update({ petId: e.target.value })}
                >
                  {petsList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {[p.name, p.breed].filter(Boolean).join(' · ')}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Service">
                <select
                  disabled={!!data.editId}
                  value={data.service}
                  onChange={(e) => {
                    setSlots(null)
                    update({ service: e.target.value, time: '', startsAt: '' })
                  }}
                >
                  {catalogue.map((s) => (
                    <option key={s.name} value={s.name}>
                      {s.name} · {s.minutes} min
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <hr />
            <div className="between">
              <h2>{formatDay(week, { month: 'long', year: 'numeric' })}</h2>
              <div className="row">
                {week > weekOf(today) && (
                  <button
                    className="link"
                    onClick={() => {
                      const d = shiftDay(week, -7)
                      setWeek(d)
                      pickDay(d < today ? today : d)
                    }}
                  >
                    Previous
                  </button>
                )}
                <button
                  className="quiet-link"
                  onClick={() => {
                    const d = shiftDay(week, 7)
                    setWeek(d)
                    pickDay(d)
                  }}
                >
                  Next available week
                </button>
              </div>
            </div>
            <div className="dates">
              {Array.from({ length: 7 }, (_, i) => shiftDay(week, i)).map(
                (d) => (
                  <button
                    key={d}
                    disabled={d < today}
                    className={d === data.date ? 'selected' : ''}
                    aria-pressed={d === data.date}
                    onClick={() => pickDay(d)}
                  >
                    <small>{formatDay(d, { weekday: 'short' })}</small>
                    <b>{Number(d.slice(-2))}</b>
                  </button>
                ),
              )}
            </div>
            <strong>
              Available times ·{' '}
              {formatDay(data.date, {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
              }).replace(',', '')}
            </strong>
            <div className="slots">
              {slots?.map((s) => (
                <Button
                  key={s.starts_at}
                  disabled={!s.available}
                  tone={s.time === data.time && s.available ? 'primary' : ''}
                  aria-pressed={s.time === data.time && s.available}
                  onClick={() =>
                    update({ time: s.time, startsAt: s.starts_at })
                  }
                >
                  {s.time}
                  {s.available ? '' : ' · Full'}
                </Button>
              ))}
            </div>
            {slots === null ? (
              <small>Loading clinic availability…</small>
            ) : (
              !slots.some((s) => s.available) && (
                <small>No open slots on this date. Choose another day.</small>
              )
            )}
            <small>
              Unavailable slots cannot be selected. If a slot is taken before
              confirmation, we’ll ask you to choose another.
            </small>
            <ErrorText message={error} />
            <div className="between">
              <Button onClick={() => go('/services')}>Back to services</Button>
              <Button
                disabled={
                  busy ||
                  !slots?.some(
                    (s) => s.available && s.starts_at === data.startsAt,
                  )
                }
                tone="primary"
                onClick={async () => {
                  if (!data.editId) {
                    go('/book/transport')
                    return
                  }
                  setBusy(true)
                  try {
                    const saved = await mutate(() =>
                      saveBooking(data, clinic, service),
                    )
                    setDraft(null)
                    go('/appointments/' + saved.id)
                  } catch (e) {
                    setError(e.message)
                    setReload((n) => n + 1)
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                {data.editId ? 'Save new time' : 'Continue'}
              </Button>
            </div>
          </Card>
        )}
        <Summary
          data={data}
          pet={pet}
          service={service}
          transport={transport}
        />
      </div>
    </>
  )
}
export function Status({ visit: v }) {
  const { petFor, go, book, mutate, refresh } = useApp(),
    [cancel, setCancel] = useState(false),
    [err, setErr] = useState('')
  useVisitUpdates(v?.id, v?.transport?.id, refresh)
  if (!v)
    return (
      <>
        <Title>Appointment unavailable</Title>
        <Button onClick={() => go('/appointments')}>
          Back to appointments
        </Button>
      </>
    )
  const pet = petFor(v),
    t = v.transport,
    confirmed = v.status === 'Confirmed',
    requested = v.status === 'Requested'
  const active = isActive(v),
    journeyActive = v.status !== 'Cancelled' && t && t.status !== 'Rejected'
  const editable =
    active && (!t || ['Requested', 'Rejected'].includes(t.status))
  async function cancelVisit() {
    try {
      await mutate(() =>
        request('appointments/' + v.id + '/cancel/', { method: 'POST' }),
      )
      setCancel(false)
    } catch (e) {
      setErr(e.message)
    }
  }
  return (
    <>
      <Title
        sub={
          active
            ? 'Your appointment is ' +
              v.status.toLowerCase() +
              '. ' +
              (t
                ? 'Transport is ' + tripLabel(t).toLowerCase() + '.'
                : 'You are arranging travel.')
            : 'Visit reference ' + v.id
        }
      >
        {confirmed
          ? 'Your visit is booked'
          : requested
            ? 'Your visit is requested'
            : 'Your visit is ' + v.status.toLowerCase()}
      </Title>
      <Steps active={2} />
      <Card className="mint row start gap24">
        <Icon id="7e734" />
        <div className="tight">
          <h2>
            {pet?.name}’s{' '}
            {v.service === 'Wellness exam'
              ? 'wellness visit'
              : v.service.toLowerCase()}{' '}
            is {v.status.toLowerCase()}
          </h2>
          <p>
            {formatDay(v.date, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}{' '}
            at {clock(v.time)}  •  Reference {v.id}
          </p>
        </div>
      </Card>
      <div className="halves">
        <Card>
          <h2>Appointment</h2>
          <Detail label="Pet">{pet?.name}</Detail>
          <Detail label="Service">{v.service}</Detail>
          <Detail label="Clinic">Pet Care Center</Detail>
          <Detail label="Date & time">
            {formatDay(v.date, { day: 'numeric', month: 'short' })} ·{' '}
            {clock(v.time)}
          </Detail>
          <Badge>{v.status}</Badge>
          <Payment visit={v} />
        </Card>
        <Card>
          <h2>Pickup &amp; return</h2>
          <Badge warn={t?.status === 'Requested'}>{tripLabel(t)}</Badge>
          {t && (
            <>
              {t.status === 'Requested' && (
                <small>
                  The clinic will check capacity and confirm both journeys.
                  Please wait for approval before preparing for pickup.
                </small>
              )}
              {t.reason && <p>{t.reason}</p>}
              <Detail label="Address">{t.pickup}</Detail>
              <Detail label={t.driver ? 'Pickup window' : 'Preferred pickup'}>
                {t.window || 'To be agreed'}
              </Detail>
              {t.driver && (
                <>
                  <Detail label="Assigned driver">{t.driver}</Detail>
                  <Detail label="Estimated return">{t.returnTime}</Detail>
                </>
              )}
            </>
          )}
        </Card>
      </div>
      {journeyActive && (
        <Card>
          <h2>The journey, step by step</h2>
          <div className="journey">
            {[
              'Request received',
              'Confirmed',
              'Pet collected',
              'At the clinic',
              'Returned home',
            ].map((s, i) => {
              const stage = stages.indexOf(t.status)
              return (
                <div
                  key={s}
                  className={
                    i === 0 && stage === 0 ? 'warm' : i <= stage ? 'mint' : ''
                  }
                >
                  <strong>0{i + 1}</strong>
                  <strong>{s}</strong>
                  <small>
                    {i > stage
                      ? 'Not started'
                      : i === stage && stage === 0
                        ? 'Pending review'
                        : i === stage
                          ? 'Current stage'
                          : 'Completed'}
                  </small>
                </div>
              )
            })}
          </div>
        </Card>
      )}
      <div className="row actions">
        <Button tone="primary" onClick={() => go('/dashboard')}>
          Back to overview
        </Button>
        {editable && (
          <>
            <Button
              onClick={() =>
                book({
                  editId: v.id,
                  petId: v.petId,
                  service: v.service,
                  date: v.date,
                  time: v.time,
                  withTransport: !!t,
                  trip: t || { ...emptyTrip },
                })
              }
            >
              Reschedule visit
            </Button>
            <Button onClick={() => setCancel(true)}>Cancel visit</Button>
          </>
        )}
      </div>
      {cancel && (
        <Modal title="Cancel this visit?" onClose={() => setCancel(false)}>
          <p>
            The clinic slot will become available and any linked transport will
            be cancelled.
          </p>
          <ErrorText message={err} />
          <div className="row">
            <Button onClick={() => setCancel(false)}>Keep visit</Button>
            <Button tone="primary" onClick={cancelVisit}>
              Confirm cancellation
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
