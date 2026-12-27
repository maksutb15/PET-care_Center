import Payment, { money } from './Payment'
import TripLocation from './TripLocation'
import { DriverPicker, RequestTransport, TransportHistory } from './VisitActions'
import React, { useEffect, useState } from 'react'
import { usePreferences } from './Preferences'
import { emptyTrip, shiftDay, stages } from './data'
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
import { petChoices } from './petChoices'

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
    serviceId: catalogue[0]?.id || '',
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
function Summary({ data, pet, petDetail, service, transport }) {
  const { tr, formatDay, clock, weightLabel } = usePreferences()
  return (
    <Card className="summary">
      <h2>{tr('Review your visit')}</h2>
      <div className="row start">
        <Icon id="5c29a" />
        <div className="tight">
          <h2>{pet.name}</h2>
          <small>{[petDetail, weightLabel(pet.weight_kg)].filter(Boolean).join(' · ')}</small>
        </div>
      </div>
      <hr />
      <Detail label={tr('Service')}>{tr(service.name)}</Detail>
      <Detail label={tr('Date')}>{formatDay(data.date)}</Detail>
      <Detail label={tr('Time')}>
        {data.time ? clock(data.time) : tr('Choose a time')}
      </Detail>
      <Detail label={tr('Duration')}>{tr('{count} min', { count: service.minutes })}</Detail>
      <Detail label={tr('Service price')}>{money(service.price)}</Detail>
      <hr />
      <strong>Pet Care Center</strong>
      <small>
        {tr('The service price is saved with your booking.')}
      </small>
      {transport && (
        <>
          <Badge warn={data.withTransport}>
            {data.withTransport
              ? tr('Pickup + return requested')
              : tr('Owner will arrange travel')}
          </Badge>
        </>
      )}
    </Card>
  )
}
export function Booking({ transport }) {
  const { tr, formatDay, clock } = usePreferences()
  const [driverId, setDriverId] = useState('')
  const { draft, setDraft, pets, catalogue, clinic, today, go, mutate } =
    useApp()
  const data = draft?.initialized
    ? draft
    : initialDraft(draft, pets, clinic, today, catalogue)
  const petsList = pets.filter((p) => !p.archived),
    pet = petsList.find((p) => p.id === data.petId),
    service = catalogue.find((s) => s.id === data.serviceId)
  const choices = petChoices(petsList, tr, formatDay)
  const week = weekOf(data.date)
  const [error, setError] = useState(''),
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
    [slotError, setSlotError] = useState(''),
    [reload, setReload] = useState(0)
  useEffect(() => {
    if (!service || transport) return
    const controller = new AbortController()
    setSlotError('')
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
          setSlotError(e.message)
          setSlots([])
          setDraft((current) => ({ ...current, time: '', startsAt: '' }))
        }
      })
    return () => controller.abort()
  }, [clinic.id, service?.id, data.date, transport, reload])
  function pickDay(date) {
    if (date === data.date) return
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
      const saved = await mutate(() => saveBooking({ ...data, driverId: Number(driverId) }, clinic, service))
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
        <Title>{tr('Choose a visit time')}</Title>
        <Button onClick={() => go('/book')}>{tr('Back to visit details')}</Button>
      </>
    )
  if (!service)
    return (
      <>
        <Title>{tr('Booking unavailable')}</Title>
        <p>{tr('The clinic has no active services.')}</p>
      </>
    )
  if (!pet)
    return (
      <>
        <Title sub={tr('Add a pet before choosing a visit.')}>
          {tr('Let’s plan a visit')}
        </Title>
        <Card>
          <Button tone="primary" onClick={() => setAdding(true)}>
            {tr('Add pet')}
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
            ? tr('Attach a transport request to the appointment for {name}.', { name: pet.name })
            : tr('Choose a service and an available appointment slot.')
        }
      >
        {transport ? tr('A smoother journey') : tr('Let’s plan a visit')}
      </Title>
      <Steps active={transport ? 1 : 0} />
      <div className="columns">
        {transport ? (
          <form className="card" onSubmit={submit} noValidate>
            <div className="between">
              <h2 className="row">
                <Icon id="e37c8" />
                {tr('Request pickup & return')}
              </h2>
              <input
                className="toggle"
                type="checkbox"
                aria-label={tr('Request transport')}
                checked={data.withTransport}
                onChange={(e) => update({ withTransport: e.target.checked })}
              />
            </div>
            {data.withTransport ? (
              <>
                <DriverPicker value={driverId} onChange={setDriverId}/>
                <div className="fields">
                  {[
                    ['Pickup address', 'pickup'],
                    ['Contact number', 'phone'],
                    ['Preferred pickup', 'window'],
                    ['Return address', 'destination'],
                    ['Handling notes', 'notes'],
                    ['Pickup latitude (optional)', 'pickup_latitude'],
                    ['Pickup longitude (optional)', 'pickup_longitude'],
                    ['Return latitude (optional)', 'return_latitude'],
                    ['Return longitude (optional)', 'return_longitude'],
                  ].map(([label, key]) => (
                    <label
                      key={key}
                      className={
                        'field ' +
                        (['phone', 'window'].includes(key) ? '' : 'wide')
                      }
                    >
                      <span>{tr(label)}</span>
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
                  <strong>{tr('A request is not a confirmed trip.')}</strong>
                  <small>
                    {tr('Your chosen driver will receive your request. We’ll show their phone and license plate after acceptance.')}
                  </small>
                </div>
              </>
            ) : (
              <p>{tr('You’ll arrange your pet’s travel to and from the clinic.')}</p>
            )}
            <ErrorText message={error} />
            <div className="between">
              <Button onClick={() => go('/book')}>{tr('Back')}</Button>
              <Button type="submit" tone="primary" disabled={busy || (data.withTransport && !driverId)}>
                {tr('Confirm booking')}
              </Button>
            </div>
          </form>
        ) : (
          <Card>
            <h2>{tr('1. Visit details')}</h2>
            <div className="fields">
              <Field label={tr('Pet')}>
                <select
                  disabled={!!data.editId}
                  value={pet.id}
                  onChange={(e) => update({ petId: e.target.value })}
                >
                  {petsList.map((p) => (
                    <option key={p.id} value={p.id}>
                      {choices.get(p.id).label}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={tr('Service')}>
                <select
                  disabled={!!data.editId}
                  value={data.serviceId}
                  onChange={(e) => {
                    setSlots(null)
                    update({ serviceId: Number(e.target.value), time: '', startsAt: '' })
                  }}
                >
                  {catalogue.map((s) => (
                    <option key={s.id} value={s.id}>
                      {tr(s.name)} · {tr('{count} min', { count: s.minutes })}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <hr />
            <div className="between">
              <h2>{formatDay(data.date, { month: 'long', year: 'numeric' })}</h2>
              <div className="row">
                {week > weekOf(today) && (
                  <button
                    className="link"
                    onClick={() => {
                      const d = shiftDay(week, -7)
                      pickDay(d < today ? today : d)
                    }}
                  >
                    {tr('Previous')}
                  </button>
                )}
                <button
                  className="quiet-link"
                  onClick={() => pickDay(shiftDay(week, 7))}
                >
                  {tr('Next available week')}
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
              {tr('Available times')} ·{' '}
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
                  {s.available ? '' : ' · ' + tr('Full')}
                </Button>
              ))}
            </div>
            {slotError ? (
              <div>
                <ErrorText message={slotError} />
                <Button onClick={() => setReload((n) => n + 1)}>{tr('Retry')}</Button>
              </div>
            ) : slots === null ? (
              <small>{tr('Loading clinic availability…')}</small>
            ) : (
              !slots.some((s) => s.available) && (
                <small>{tr('No open slots on this date. Choose another day.')}</small>
              )
            )}
            <small>
              {tr('Unavailable slots cannot be selected. If a slot is taken before confirmation, we’ll ask you to choose another.')}
            </small>
            <ErrorText message={error} />
            <div className="between">
              <Button onClick={() => go('/services')}>{tr('Back to services')}</Button>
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
                {data.editId ? tr('Save new time') : tr('Continue')}
              </Button>
            </div>
          </Card>
        )}
        <Summary
          data={data}
          pet={pet}
          petDetail={choices.get(pet.id).detail}
          service={service}
          transport={transport}
        />
      </div>
    </>
  )
}
export function Status({ visit: v }) {
  const { tr, formatDay, clock } = usePreferences()
  const { pets, petFor, go, book, mutate, refresh } = useApp(),
    [cancel, setCancel] = useState(false),
    [err, setErr] = useState('')
  useVisitUpdates(v?.id, v?.transport?.id, refresh)
  if (!v)
    return (
      <>
        <Title>{tr('Appointment unavailable')}</Title>
        <Button onClick={() => go('/appointments')}>
          {tr('Back to appointments')}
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
            ? tr('Appointment') + ' · ' + tr(v.status) + '. ' +
              (t ? tr('Transport') + ' · ' + tr(tripLabel(t)) : tr('You are arranging travel.'))
            : tr('Visit reference {id}', { id: v.id })
        }
      >
        {confirmed
          ? tr('Your visit is booked')
          : requested
            ? tr('Your visit is requested')
            : tr('Appointment') + ' · ' + tr(v.status)}
      </Title>
      <Steps active={2} />
      <Card className="mint row start gap24">
        <Icon id="7e734" />
        <div className="tight">
          <h2>
            {pet?.name} · {tr(v.service)} · {tr(v.status)}
          </h2>
          <p>
            {formatDay(v.date, {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}{' '}
            · {clock(v.time)} · {tr('Visit reference {id}', { id: v.id })}
          </p>
        </div>
      </Card>
      <div className="halves">
        <Card>
          <h2>{tr('Appointment')}</h2>
          <Detail label={tr('Pet')}>{petChoices(pets, tr, formatDay).get(v.petId)?.label || pet?.name || v.petName}</Detail>
          <Detail label={tr('Service')}>{tr(v.service)}</Detail>
          <Detail label={tr('Clinic')}>Pet Care Center</Detail>
          <Detail label={tr('Date & time')}>
            {formatDay(v.date, { day: 'numeric', month: 'short' })} ·{' '}
            {clock(v.time)}
          </Detail>
          <Badge>{tr(v.status)}</Badge>
          <Payment visit={v} />
        </Card>
        <Card>
          <h2>{tr('Pickup & return')}</h2>
          <Badge warn={t?.status === 'Requested'}>{tr(tripLabel(t))}</Badge>
          {!t && confirmed && Date.parse(v.startsAt) > Date.now() && <RequestTransport visit={v}/>}
          {t && <TransportHistory events={t.history}/>}
          {t && (
            <>
              {t.status === 'Requested' && !t.ownerSelected && (
                <small>
                  {tr('The clinic will check capacity and confirm both journeys. Please wait for approval before preparing for pickup.')}
                </small>
              )}
              {t.reason && <Detail label={tr('Reason')}>{t.reason}</Detail>}
                {t.staffNotes && <Detail label={tr('Trip notes')}>{t.staffNotes}</Detail>}
              <Detail label={tr('Address')}>{t.pickup}</Detail>
              {['Confirmed','Picked Up','At Clinic'].includes(t.status) && <TripLocation id={t.id} />}
              <Detail label={t.driverId && !t.ownerSelected ? tr('Pickup window') : tr('Preferred pickup')}>
                {t.window || tr('To be agreed')}
              </Detail>
              {(t.driverId || t.driverDetails) && (
                <>
                  <Detail label={tr('Assigned driver')}>{t.driver || tr('Driver #{id}', { id: t.driverId })}</Detail>
                  {t.driverDetails?.vehicle_model && <Detail label={tr('Vehicle make and model')}>{t.driverDetails.vehicle_model}</Detail>}
                  {t.driverDetails?.vehicle_color && <Detail label={tr('Vehicle color')}>{t.driverDetails.vehicle_color}</Detail>}
                  {t.driverDetails?.phone && <Detail label={tr('Driver phone')}>{t.driverDetails.phone}</Detail>}
                  {t.driverDetails?.license_plate && <Detail label={tr('License plate')}>{t.driverDetails.license_plate}</Detail>}
                  {t.returnTime && <Detail label={tr('Estimated return')}>{t.returnTime}</Detail>}
                </>
              )}
            </>
          )}
        </Card>
      </div>
      {journeyActive && (
        <Card>
          <h2>{tr('The journey, step by step')}</h2>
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
                  <strong>{tr(s)}</strong>
                  <small>
                    {i > stage
                      ? tr('Not started')
                      : i === stage && stage === 0
                        ? tr(t.ownerSelected ? 'Waiting for the driver’s response' : 'Pending review')
                        : i === stage
                          ? tr('Current stage')
                          : tr('Completed')}
                  </small>
                </div>
              )
            })}
          </div>
        </Card>
      )}
      <div className="row actions">
        <Button tone="primary" onClick={() => go('/dashboard')}>
          {tr('Back to overview')}
        </Button>
        {editable && (
          <>
            <Button
              onClick={() =>
                book({
                  editId: v.id,
                  petId: v.petId,
                  serviceId: v.serviceId,
                  date: v.date,
                  time: v.time,
                  withTransport: !!t,
                  trip: t || { ...emptyTrip },
                })
              }
            >
              {tr('Reschedule visit')}
            </Button>
            <Button onClick={() => setCancel(true)}>{tr('Cancel visit')}</Button>
          </>
        )}
      </div>
      {cancel && (
        <Modal title={tr('Cancel this visit?')} onClose={() => setCancel(false)}>
          <p>
            {tr('The clinic slot will become available and any linked transport will be cancelled.')}
          </p>
          <ErrorText message={err} />
          <div className="row">
            <Button onClick={() => setCancel(false)}>{tr('Keep visit')}</Button>
            <Button tone="primary" onClick={cancelVisit}>
              {tr('Confirm cancellation')}
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
