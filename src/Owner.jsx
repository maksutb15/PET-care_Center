import React, { useState } from 'react'
import { formatDay, clock } from './data'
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

export function Overview() {
  const { go, book, user, visits, pets, petFor, today } = useApp()
  const next = visits.find((v) => isActive(v) && v.date >= today),
    pet = petFor(next) || pets[0]
  return (
    <>
      <Title sub="Everything your companion needs, in one place.">
        Good morning, {user.name.split(' ')[0]}
      </Title>
      <Card className="mint hero">
        <div className="stack">
          <h1>A little care. A lot of love.</h1>
          <p>
            Book a vet visit and let us help with the journey.
            <br />
            From your doorstep to our clinic — and back home.
          </p>
          <div className="row actions">
            <Button tone="primary" onClick={() => book()}>
              Book a visit
            </Button>
            <Button onClick={() => go('/services')}>Explore services</Button>
          </div>
        </div>
        <Icon
          id="ea66d"
          alt="A dog and cat sitting together"
          className="companions"
        />
      </Card>
      <div className="columns">
        <Card>
          <h2>Your next visit</h2>
          {next ? (
            <>
              <div className="row gap24 start">
                <Icon id="878e2" />
                <div className="tight">
                  <h2>
                    {next.service === 'Wellness exam'
                      ? 'Annual wellness exam'
                      : next.service}{' '}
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
                  <Badge>Appointment {next.status.toLowerCase()}</Badge>
                </div>
              </div>
              <Detail label="Pickup & return">
                {tripLabel(next.transport)}
              </Detail>
              {next.transport?.status === 'Confirmed' && (
                <Detail label="Pickup window">{next.transport.window}</Detail>
              )}
              <Button onClick={() => go('/appointments/' + next.id)}>
                View appointment
              </Button>
            </>
          ) : (
            <>
              <p>No upcoming visits.</p>
              <Button onClick={() => book()}>Book a visit</Button>
            </>
          )}
        </Card>
        <Card>
          <div className="row start">
            <Icon id="040f7" />
            <div className="tight">
              <h2>{pet?.name || 'Your pet'}</h2>
              {pet && (
                <small>
                  {[pet.breed, pet.age].filter(Boolean).join(' · ') ||
                    pet.species}
                </small>
              )}
            </div>
          </div>
          <p>
            {pet
              ? 'A familiar face, a happier visit. Keep ' +
                pet.name +
                '’s details up to date.'
              : 'Add your first pet to start planning a visit.'}
          </p>
          <Button
            tone="soft"
            onClick={() => go('/pets' + (pet ? '/' + pet.id : ''))}
          >
            {pet ? 'Open pet profile' : 'Add pet'}
          </Button>
        </Card>
      </div>
      <Card>
        <h2>Care made simple</h2>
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
                <strong>{title}</strong>
                <small>{sub}</small>
              </span>
            </button>
          ))}
        </div>
      </Card>
    </>
  )
}
export function Catalogue() {
  const { catalogue, book, user, mutate } = useApp(),
    staff = user.role === 'staff'
  const [category, setCategory] = useState('All services'),
    [edit, setEdit] = useState(null),
    [error, setError] = useState('')
  return (
    <>
      <Title sub="Choose a service. We’ll help you find the right time.">
        Care for every chapter
      </Title>
      <div className="row filters">
        {['All services', 'Wellness', 'Preventive care', 'Diagnostics'].map(
          (c) => (
            <button
              key={c}
              aria-pressed={category === c}
              className={category === c ? 'active' : ''}
              onClick={() => setCategory(c)}
            >
              {c}
            </button>
          ),
        )}
      </div>
      <div className="service-grid">
        {catalogue
          .filter((s) => category === 'All services' || s.category === category)
          .map((s) => (
            <Card key={s.name}>
              <Icon id={s.icon} />
              <h2>{s.name}</h2>
              <p>{s.description}</p>
              <small className="row">
                <em>{s.minutes} min</em>In-clinic visit
                {s.cost && ' · ' + s.cost}
              </small>
              {(!staff || user.apiRole === 'admin') && (
                <Button
                  className="full"
                  onClick={() =>
                    staff ? setEdit(s) : book({ service: s.name })
                  }
                >
                  {staff ? 'Edit service' : 'Choose service'}
                </Button>
              )}
            </Card>
          ))}
      </div>
      <Card className="mint row start gap24">
        <Icon id="e37c8" />
        <div className="tight">
          <h2>Need a lift for your pet?</h2>
          <p>
            Add pickup and return during booking. Our staff will check
            availability and confirm the journey.
          </p>
        </div>
      </Card>
      {edit && (
        <Modal title={edit.name} onClose={() => setEdit(null)}>
          <form
            className="stack"
            onSubmit={async (e) => {
              e.preventDefault()
              const f = new FormData(e.currentTarget)
              try {
                await mutate(() =>
                  request('services/' + edit.id + '/', {
                    method: 'PATCH',
                    body: {
                      description: f.get('description').trim(),
                      duration_minutes: Number(f.get('minutes')),
                      price: f.get('cost') || '0',
                    },
                  }),
                )
                setEdit(null)
                setError('')
              } catch (e) {
                setError(e.message)
              }
            }}
          >
            <Field
              label="Description"
              name="description"
              defaultValue={edit.description}
              required
            />
            <Field
              label="Duration (minutes)"
              name="minutes"
              type="number"
              min="1"
              max="60"
              defaultValue={edit.minutes}
              required
            />
            <Field
              label="Estimated cost (₸)"
              name="cost"
              type="number"
              min="0"
              step=".01"
              defaultValue={edit.price}
            />
            <ErrorText message={error} />
            <Button type="submit" tone="primary">
              Save service
            </Button>
          </form>
        </Modal>
      )}
    </>
  )
}
export function PetEditor({ pet, onClose, onSave }) {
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
        name: values.name,
        species: values.species,
        breed: values.breed,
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
        removing ? 'Remove pet profile?' : pet ? 'Edit profile' : 'Add pet'
      }
      onClose={onClose}
    >
      {removing ? (
        <>
          <p>
            Remove {pet.name} from your pet list? Profiles with visit records
            are kept in the clinic history.
          </p>
          <ErrorText message={error} />
          <div className="row">
            <Button onClick={() => setRemoving(false)}>Back</Button>
            <Button onClick={remove}>Remove profile</Button>
          </div>
        </>
      ) : (
        <form className="stack" onSubmit={save}>
          <div className="fields">
            {[
              ['Name', 'name'],
              ['Species', 'species'],
              ['Breed', 'breed'],
              ['Weight (kg)', 'weight'],
              ['Date of birth', 'birthday'],
            ].map(([label, key]) => (
              <Field
                key={key}
                label={label}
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
            <Field label="Size">
              <select name="size" defaultValue={pet?.size || 'Small'}>
                {['Unknown', 'Small', 'Medium', 'Large'].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </Field>
          </div>
          <Field label="Handling notes">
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
                Remove profile
              </button>
            )}
            <Button type="submit" tone="primary">
              Save pet
            </Button>
          </div>
        </form>
      )}
    </Modal>
  )
}
export function PetPage({ id }) {
  const { pets, visits, user, book, go } = useApp(),
    list = pets.filter((p) => !p.archived)
  const pet = id ? list.find((p) => p.id === id) : list[0],
    [editing, setEditing] = useState('')
  return (
    <>
      <div className="between">
        <Title sub="A little context helps us provide better care.">
          {pet ? 'Meet ' + pet.name : 'My pets'}
        </Title>
        <div className="row">
          {list.length > 1 && (
            <select
              aria-label="My pets"
              value={pet?.id || ''}
              onChange={(e) => go('/pets/' + e.target.value)}
            >
              {list.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <button className="link" onClick={() => setEditing('add')}>
            + Add pet
          </button>
        </div>
      </div>
      {pet ? (
        <>
          <div className="profile-cols">
            <Card className="mint">
              <Icon className="companions" id="ea66d" alt="Dog and cat" />
              <h1>{pet.name}</h1>
              <p>{pet.breed}</p>
              <Badge>
                {[pet.species, pet.size, pet.age].filter(Boolean).join(' · ')}
              </Badge>
              <Button
                tone="primary"
                className="full"
                onClick={() => book({ petId: pet.id })}
              >
                Book a visit for {pet.name}
              </Button>
            </Card>
            <Card>
              <div className="between">
                <h2>Pet information</h2>
                <Button onClick={() => setEditing('edit')}>Edit profile</Button>
              </div>
              <div className="fields">
                {[
                  ['Name', pet.name],
                  ['Species', pet.species],
                  ['Breed', pet.breed],
                  [
                    'Size / weight',
                    [pet.size, pet.weight].filter(Boolean).join(' · '),
                  ],
                  ['Age', pet.age],
                  ['Owner', user.name],
                ].map(([k, v]) => (
                  <Field label={k} key={k} value={v || '—'} readOnly />
                ))}
              </div>
              <hr />
              <strong>Handling notes</strong>
              <p>{pet.notes || 'No handling notes added.'}</p>
            </Card>
          </div>
          <Card>
            <h2>Recent visits</h2>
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
                  <strong>{v.service}</strong>
                  <Badge>{isActive(v) ? 'Upcoming' : v.status}</Badge>
                </button>
              ))}
            {!visits.some((v) => v.petId === pet.id) && <p>No visits yet.</p>}
          </Card>
        </>
      ) : (
        <Card>
          <h2>{id ? 'Profile unavailable' : 'Add your first pet'}</h2>
          <p>
            Pet profiles keep booking details and handling instructions
            together.
          </p>
          <Button tone="primary" onClick={() => setEditing('add')}>
            Add pet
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
      [petFor(v)?.name, accountFor(v), v.id, v.service]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase()),
  )
  return (
    <>
      <Title
        sub={
          transport
            ? 'Pickup and return arrangements linked to each visit.'
            : 'Upcoming and past visits at Pet Care Center.'
        }
      >
        {transport
          ? 'Pickup & return'
          : staff
            ? 'Clinic appointments'
            : 'Your appointments'}
      </Title>
      {staff && (
        <Card>
          <div className="fields filters-grid">
            <Field
              label="Search by pet or reference"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Field
              label="Date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
            <Field label="Status">
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="">All statuses</option>
                {[
                  ...new Set(
                    list.map((v) =>
                      transport ? v.transport.status : v.status,
                    ),
                  ),
                ].map((s) => (
                  <option key={s}>{s}</option>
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
                  {petFor(v)?.name} · {v.service}
                </strong>
                <Badge
                  warn={
                    (transport ? v.transport.status : v.status) === 'Requested'
                  }
                >
                  {transport ? tripLabel(v.transport) : v.status}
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
            No matching {transport ? 'transport requests' : 'appointments'}.
          </p>
        )}
        {!staff && (
          <Button tone="primary" onClick={() => book()}>
            Book a visit
          </Button>
        )}
      </Card>
    </>
  )
}
