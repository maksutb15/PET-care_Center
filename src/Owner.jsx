import PetPhoto from './PetPhoto'
import { petChoices } from './petChoices'
import React, { useState } from 'react'
import { usePreferences } from './Preferences'
import { request } from './api'
import { visitTiming } from './data'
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
  tripLabel,
  useApp,
} from './ui'

export function Overview() {
  const { tr, formatDay, clock, ageLabel } = usePreferences()
  const { go, book, user, visits, pets, petFor } = useApp()
  const next = visits.find((v) => visitTiming(v) === 'Upcoming'),
    pet = petFor(next) || pets[0]
  return (
    <>
      <Title sub={tr('Everything your companion needs, in one place.')}>
        {tr('Good morning, {name}', { name: user.name.split(' ')[0] })}
      </Title>
      <Card className="mint hero">
        <div className="stack">
          <h1>{tr('A little care. A lot of love.')}</h1>
          <p>
            {tr('Book a vet visit and let us help with the journey.')}
            <br />
            {tr('From your doorstep to our clinic — and back home.')}
          </p>
          <div className="row actions">
            <Button tone="primary" onClick={() => book()}>
              {tr('Book a visit')}
            </Button>
            <Button onClick={() => go('/services')}>{tr('Explore services')}</Button>
          </div>
        </div>
        <Icon
          id="ea66d"
          alt={tr('A dog and cat sitting together')}
          className="companions"
        />
      </Card>
      <div className="columns">
        <Card>
          <h2>{tr('Your next visit')}</h2>
          {next ? (
            <>
              <div className="row gap24 start">
                <Icon id="878e2" />
                <div className="tight">
                  <h2>
                    {next.service === 'Wellness exam'
                      ? tr('Annual wellness exam')
                      : tr(next.service)}{' '}
                    · {pet.name}
                  </h2>
                  <p>
                    {formatDay(next.date, {
                      weekday: 'long',
                      day: 'numeric',
                      month: 'long',
                    })}
                      •  {clock(next.time)}
                  </p>
                  <Badge>{tr('Appointment')} · {tr(next.status)}</Badge>
                </div>
              </div>
              <Detail label={tr('Pickup & return')}>
                {tr(tripLabel(next.transport))}
              </Detail>
              {next.transport?.status === 'Confirmed' && next.transport.window && (
                <Detail label={tr(next.transport.ownerSelected ? 'Preferred pickup' : 'Pickup window')}>{next.transport.window}</Detail>
              )}
              <Button onClick={() => go('/appointments/' + next.id)}>
                {tr('View appointment')}
              </Button>
            </>
          ) : (
            <>
              <p>{tr('No upcoming visits.')}</p>
              <Button onClick={() => book()}>{tr('Book a visit')}</Button>
            </>
          )}
        </Card>
        <Card>
          <div className="row start">
            <Icon id="040f7" />
            <div className="tight">
              <h2>{pet?.name || tr('Your pet')}</h2>
              {pet && (
                <small>
                  {[pet.breed, ageLabel(pet.age)].filter(Boolean).join(' · ') ||
                    tr(pet.species)}
                </small>
              )}
            </div>
          </div>
          <p>
            {pet
              ? tr('Keep the profile for {name} up to date.', { name: pet.name })
              : tr('Add your first pet to start planning a visit.')}
          </p>
          <Button
            tone="soft"
            onClick={() => go('/pets' + (pet ? '/' + pet.id : ''))}
          >
            {pet ? tr('Open pet profile') : tr('Add pet')}
          </Button>
        </Card>
      </div>
      <Card>
        <h2>{tr('Care made simple')}</h2>
        <div className="quick">
          {[
            ['b33e7', 'Your pets', 'Profiles & handling notes', '/pets'],
            [
              'e2d31',
              'Your appointments',
              'Upcoming and past visits',
              '/appointments',
            ],
            [
              '3d66a',
              'Pickup & return',
              'Latest transport updates',
              '/transport',
            ],
          ].map(([ico, title, sub, url]) => (
            <button key={url} onClick={() => go(url)} className="row start">
              <Icon id={ico} />
              <span className="tight">
                <strong>{tr(title)}</strong>
                <small>{tr(sub)}</small>
              </span>
            </button>
          ))}
        </div>
      </Card>
    </>
  )
}
export function Catalogue() {
  const { tr } = usePreferences()
  const { catalogue, book, user, mutate, clinic } = useApp(),
    staff = user.role === 'staff',
    admin = staff && user.apiRole === 'admin'
  const [category, setCategory] = useState('All services'),
    [edit, setEdit] = useState(null),
    [error, setError] = useState(''),
    [saving, setSaving] = useState(false)
  function openEditor(service) {
    setError('')
    setEdit(service)
  }
  async function saveService(event) {
    event.preventDefault()
    if (saving) return
    const form = new FormData(event.currentTarget)
    const isNew = !edit.id
    const body = {
      description: form.get('description').trim(),
      duration_minutes: Number(form.get('minutes')),
      price: form.get('cost'),
      is_active: form.has('active'),
    }
    if (isNew) {
      body.clinic = clinic.id
      body.name = form.get('name').trim()
    }
    setError('')
    setSaving(true)
    try {
      await mutate(() => request(isNew ? 'services/' : 'services/' + edit.id + '/', {
        method: isNew ? 'POST' : 'PATCH',
        body,
      }))
      setEdit(null)
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }
  return (
    <>
      <Title sub={tr('Choose a service. We’ll help you find the right time.')}>
        {tr('Care for every chapter')}
      </Title>
      {admin && <Button tone="primary" onClick={() => openEditor({ minutes: 30, price: '', active: true })}>
        {tr('Add service')}
      </Button>}
      <div className="row filters">
        {['All services', 'Wellness', 'Preventive care', 'Diagnostics'].map(
          (c) => (
            <button
              key={c}
              aria-pressed={category === c}
              className={category === c ? 'active' : ''}
              onClick={() => setCategory(c)}
            >
              {tr(c)}
            </button>
          ),
        )}
      </div>
      <div className="service-grid">
        {catalogue
          .filter((s) => category === 'All services' || s.category === category)
          .map((s) => (
            <Card key={s.id}>
              <Icon id={s.icon} />
              <h2>{tr(s.name)}</h2>
              <p>{tr(s.description)}</p>
              {!s.active && <Badge>{tr('Unavailable for booking')}</Badge>}
              <small className="row">
                <em>{tr('{count} min', { count: s.minutes })}</em>{tr('In-clinic visit')}
                {s.cost && ' · ' + s.cost}
              </small>
              {(!staff || user.apiRole === 'admin') && (
                <Button
                  className="full"
                  onClick={() =>
                    staff ? openEditor(s) : book({ serviceId: s.id })
                  }
                >
                  {staff ? tr('Edit service') : tr('Choose service')}
                </Button>
              )}
            </Card>
          ))}
      </div>
      <Card className="mint row start gap24">
        <Icon id="e37c8" />
        <div className="tight">
          <h2>{tr('Need a lift for your pet?')}</h2>
          <p>
            {tr('Add pickup and return during booking. Our staff will check availability and confirm the journey.')}
          </p>
        </div>
      </Card>
      {edit && (
        <Modal title={edit.id ? tr(edit.name) : tr('Add service')} onClose={() => !saving && setEdit(null)}>
          <form className="stack" onSubmit={saveService}>
            {!edit.id && <Field label={tr('Service name')} name="name" maxLength={120} required />}
            <Field
              label={tr('Description')}
              name="description"
              defaultValue={edit.description || ''}
            />
            <Field
              label={tr('Duration (minutes)')}
              name="minutes"
              type="number"
              min="1"
              defaultValue={edit.minutes}
              required
            />
            <Field
              label={tr('Estimated cost (₸)')}
              name="cost"
              type="number"
              min="0"
              step=".01"
              max="99999999.99"
              defaultValue={edit.price}
              required
            />
            <label className="row">
              <input type="checkbox" name="active" defaultChecked={edit.active} />
              {tr('Available for booking')}
            </label>
            <ErrorText message={error} />
            <Button type="submit" tone="primary" disabled={saving}>
              {tr('Save service')}
            </Button>
          </form>
        </Modal>
      )}
    </>
  )
}
export function PetEditor({ pet, onClose, onSave }) {
  const [portrait, setPortrait] = useState(pet?.portrait || '')
  const [processingPhoto, setProcessingPhoto] = useState(false)
  const { tr } = usePreferences()
  const { mutate, clinic } = useApp(),
    [error, setError] = useState(''),
    [removing, setRemoving] = useState(false)
  async function save(e) {
    e.preventDefault()
    const values = Object.fromEntries(
      [...new FormData(e.currentTarget)].map(([k, v]) => [k, v.trim()]),
    )
    try {
      if (!values.name || !values.species)
        throw Error('Pet name and species are required.')
      const body = {
        portrait,
        name: values.name,
        species: values.species,
        breed: values.breed,
        color: values.color,
        gender: values.gender,
        microchip_number: values.microchip_number || null,
        allergies: values.allergies,
        size: values.size.toLowerCase(),
        weight_kg: values.weight || null,
        date_of_birth: values.birthday || null,
        notes: values.notes,
        clinic: clinic.id,
      }
      const saved = await mutate(() =>
        request(pet ? 'pets/' + pet.id + '/' : 'pets/', {
          method: pet ? 'PATCH' : 'POST',
          body,
        }),
      )
      onSave(saved.id)
    } catch (e) {
      setError(e.message)
    }
  }
  async function remove() {
    try {
      await mutate(() => request('pets/' + pet.id + '/', { method: 'DELETE' }))
      onSave('')
    } catch (e) {
      setError(e.message)
    }
  }
  return (
    <Modal
      title={
        removing ? tr('Remove pet profile?') : pet ? tr('Edit profile') : tr('Add pet')
      }
      onClose={onClose}
    >
      {removing ? (
        <>
          <p>
            {tr('Remove {name} from your pet list? Profiles with visit records are kept in the clinic history.', { name: pet.name })}
          </p>
          <ErrorText message={error} />
          <div className="row">
            <Button onClick={() => setRemoving(false)}>{tr('Back')}</Button>
            <Button onClick={remove}>{tr('Remove profile')}</Button>
          </div>
        </>
      ) : (
        <form className="stack" onSubmit={save}>
          <PetPhoto value={portrait} onChange={setPortrait} onBusy={setProcessingPhoto} onError={setError} />
          <div className="fields">
            {[
              ['Name', 'name'],
              ['Species', 'species'],
              ['Breed', 'breed'],
              ['Coat colour', 'color'],
              ['Microchip number', 'microchip_number'],
              ['Weight (kg)', 'weight'],
              ['Date of birth', 'birthday'],
            ].map(([label, key]) => (
              <Field
                key={key}
                label={tr(label)}
                name={key}
                type={
                  key === 'weight'
                    ? 'number'
                    : key === 'birthday'
                      ? 'date'
                      : 'text'
                }
                min={key === 'weight' ? '0.01' : undefined}
                step={key === 'weight' ? '.01' : undefined}
                defaultValue={
                  (key === 'weight'
                    ? pet?.weight_kg
                    : key === 'birthday'
                      ? pet?.date_of_birth
                      : pet?.[key]) || ''
                }
                required={['name', 'species'].includes(key)}
              />
            ))}
            <Field label={tr('Size')}>
              <select name="size" defaultValue={pet?.size || 'Small'}>
                {['Unknown', 'Small', 'Medium', 'Large'].map((s) => (
                  <option key={s} value={s}>{tr(s)}</option>
                ))}
              </select>
            </Field>
            <Field label={tr('Sex')}>
              <select name="gender" defaultValue={pet?.gender || 'unknown'}>
                {['unknown', 'male', 'female'].map(key => <option key={key} value={key}>{tr(key)}</option>)}
              </select>
            </Field>
          </div>
          <Field label={tr('Allergies')}><textarea name="allergies" defaultValue={pet?.allergies || ''}/></Field>
          <Field label={tr('Handling notes')}>
            <textarea name="notes" defaultValue={pet?.notes || ''} />
          </Field>
          <ErrorText message={error} />
          <div className="between">
            {pet && (
              <button
                type="button"
                className="link danger"
                onClick={() => setRemoving(true)}
              >
                {tr('Remove profile')}
              </button>
            )}
            <Button type="submit" tone="primary" disabled={processingPhoto}>
              {tr('Save pet')}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
export function PetPage({ id }) {
  const { tr, formatDay, ageLabel, weightLabel } = usePreferences()
  const { pets, visits, user, book, go } = useApp(),
    list = pets.filter((p) => !p.archived)
  const choices = petChoices(list, tr, formatDay)
  const pet = id ? list.find((p) => p.id === id) : list[0],
    [editing, setEditing] = useState('')
  return (
    <>
      <div className="between">
        <Title sub={tr('A little context helps us provide better care.')}>
          {pet ? tr('Meet {name}', { name: pet.name }) : tr('My pets')}
        </Title>
        <div className="row">
          {list.length > 1 && (
            <select
              aria-label={tr('My pets')}
              value={pet?.id || ''}
              onChange={(e) => go('/pets/' + e.target.value)}
            >
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {choices.get(p.id).label}
                </option>
              ))}
            </select>
          )}
          <button className="link" onClick={() => setEditing('add')}>
            {tr('+ Add pet')}
          </button>
        </div>
      </div>
      {pet ? (
        <>
          <div className="profile-cols">
            <Card className="mint">
              {pet.portrait ? <img className="pet-portrait" src={pet.portrait} alt={pet.name} /> : <Icon className="companions" id="ea66d" alt={tr('Dog and cat')} />}
              <h1>{pet.name}</h1>
              <p>{pet.breed}</p>
              <Badge>
                {[tr(pet.species), tr(pet.size), ageLabel(pet.age)].filter(Boolean).join(' · ')}
              </Badge>
              <Button
                tone="primary"
                className="full"
                onClick={() => book({ petId: pet.id })}
              >
                {tr('Book a visit for {name}', { name: pet.name })}
              </Button>
            </Card>
            <Card>
              <div className="between">
                <h2>{tr('Pet information')}</h2>
                <Button onClick={() => setEditing('edit')}>{tr('Edit profile')}</Button>
              </div>
              <div className="fields">
                {[
                  ['Name', pet.name],
                  ['Species', tr(pet.species)],
                  ['Breed', pet.breed],
                  ['Coat colour', pet.color],
                  ['Sex', tr(pet.gender || 'unknown')],
                  ['Microchip number', pet.microchip_number],
                  ['Allergies', pet.allergies],
                  [
                    'Size / weight',
                    [tr(pet.size), weightLabel(pet.weight_kg)].filter(Boolean).join(' · '),
                  ],
                  ['Age', ageLabel(pet.age)],
                  ['Owner', user.name],
                ].map(([k, v]) => (
                  <Field label={tr(k)} key={k} value={v || '—'} readOnly />
                ))}
              </div>
              <hr />
              <strong>{tr('Handling notes')}</strong>
              <p>{pet.notes || tr('No handling notes added.')}</p>
            </Card>
          </div>
          <Card>
            <h2>{tr('Recent visits')}</h2>
            {visits
              .filter((v) => v.petId === pet.id)
              .slice()
              .reverse()
              .map((v) => (
                <button
                  className="history"
                  key={v.id}
                  onClick={() => go('/appointments/' + v.id)}
                >
                  <small>
                    {formatDay(v.date, {
                      day: 'numeric',
                      month: 'short',
                      year: 'numeric',
                    })}
                  </small>
                  <strong>{tr(v.service)}</strong>
                  <Badge>{tr(visitTiming(v))}</Badge>
                </button>
              ))}
            {!visits.some((v) => v.petId === pet.id) && <p>{tr('No visits yet.')}</p>}
          </Card>
        </>
      ) : (
        <Card>
          <h2>{id ? tr('Profile unavailable') : tr('Add your first pet')}</h2>
          <p>
            {tr('Pet profiles keep booking details and handling instructions together.')}
          </p>
          <Button tone="primary" onClick={() => setEditing('add')}>
            {tr('Add pet')}
          </Button>
        </Card>
      )}
      {editing && (
        <PetEditor
          pet={editing === 'edit' ? pet : null}
          onClose={() => setEditing('')}
          onSave={(id) => {
            setEditing('')
            go(id ? '/pets/' + id : '/pets')
          }}
        />
      )}
    </>
  )
}
export function VisitList({ transport }) {
  const { tr, formatDay, clock } = usePreferences()
  const { visits, petFor, accountFor, go, user, book } = useApp(),
    staff = user.role === 'staff'
  const [search, setSearch] = useState(''),
    [date, setDate] = useState(''),
    [status, setStatus] = useState('')
  const list = visits.filter((v) => !transport || v.transport)
  const filtered = list.filter(
    (v) =>
      (!date || date === v.date) &&
      (!status || status === (transport ? v.transport.status : v.status)) &&
      [petFor(v)?.name, accountFor(v), v.id, v.service, tr(v.service)]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase()),
  )
  return (
    <>
      <Title
        sub={
          transport
            ? tr('Pickup and return arrangements linked to each visit.')
            : tr('Upcoming and past visits at Pet Care Center.')
        }
      >
        {transport
          ? tr('Pickup & return')
          : staff
            ? tr('Clinic appointments')
            : tr('Your appointments')}
      </Title>
      {staff && (
        <Card>
          <div className="fields filters-grid">
            <Field
              label={tr('Search by pet or reference')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Field
              label={tr('Date')}
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <Field label={tr('Status')}>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">{tr('All statuses')}</option>
                {[
                  ...new Set(
                    list.map((v) =>
                      transport ? v.transport.status : v.status,
                    ),
                  ),
                ].map((s) => (
                  <option key={s} value={s}>{tr(s)}</option>
                ))}
              </select>
            </Field>
          </div>
        </Card>
      )}
      <Card>
        {filtered.length ? (
          filtered.map((v) => (
            <button
              className="list-link"
              key={v.id}
              onClick={() =>
                go((staff ? '/admin/review/' : '/appointments/') + v.id)
              }
            >
              <div className="between">
                <strong>
                  {petFor(v)?.name} · {tr(v.service)}
                </strong>
                <Badge
                  warn={
                    (transport ? v.transport.status : v.status) === 'Requested'
                  }
                >
                  {tr(transport ? tripLabel(v.transport) : v.status)}
                </Badge>
              </div>
              <small>
                {formatDay(v.date)} · {clock(v.time)} · {v.id}
                {staff ? ' · ' + accountFor(v) : ''}
              </small>
            </button>
          ))
        ) : (
          <p>
            {tr(transport ? 'No matching transport requests.' : 'No matching appointments.')}
          </p>
        )}
        {!staff && (
          <Button tone="primary" onClick={() => book()}>
            {tr('Book a visit')}
          </Button>
        )}
      </Card>
    </>
  )
}
