import { localDay } from './data'
import { session } from './browserSession'
export { session, setSession } from './browserSession'

const base = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, '')
export const demoEnabled =
  import.meta.env.DEV && import.meta.env.VITE_DEMO_LOGIN === '1'
export const demoEmail = 'alex@example.test'
export async function request(
  path,
  { method = 'GET', body, token = session()?.token, signal, extraHeaders = {} } = {},
) {
  const headers = { ...extraHeaders, Accept: 'application/json' }
  if (token) headers.Authorization = 'Token ' + token
  if (body) headers['Content-Type'] = 'application/json'
  const response = await fetch(base + '/' + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    signal,
  })
  if (response.status === 204) return null
  const data = await response.json().catch(() => null)
  if (!response.ok || data === null) {
    const fields = Object.entries(data?.fields || {}).flatMap(([k, v]) =>
      [].concat(v).map((x) => (k === 'non_field_errors' ? x : k + ': ' + x)),
    )
    const known = {
      email_exists: 'An account with this email already exists.',
      slot_conflict:
        'This slot is no longer available. Please choose another time.',
    }
    const message =
      known[data?.code] ||
      fields.join('\n') ||
      data?.detail ||
      'The clinic server is unavailable. Please try again.'
    throw Object.assign(new Error(message), {
      status: response.status,
      code: data?.code,
    })
  }
  return data
}
export async function list(path, token) {
  const records = []
  for (let page = 1; ; page++) {
    const data = await request(
      path + (path.includes('?') ? '&' : '?') + 'page_size=100&page=' + page,
      { token },
    )
    if (Array.isArray(data)) return data
    records.push(...data.results)
    if (!data.next) return records
  }
}
export function account(raw) {
  const staff = ['admin', 'staff'].includes(raw.role)
  return {
    id: raw.id,
    email: raw.email,
    name:
      [raw.first_name, raw.last_name].filter(Boolean).join(' ') || raw.email,
    role: staff ? 'staff' : raw.role === 'driver' ? 'driver' : 'owner',
    firstName: raw.first_name,
    portrait: raw.portrait || '',
    avatar: raw.avatar || '',
    lastName: raw.last_name,
    preferredLanguage: raw.preferred_language,
    timezone: raw.timezone,
    apiRole: raw.role,
    clinic: raw.memberships?.find((m) =>
      (raw.role === 'admin' ? ['clinic_admin'] : raw.role === 'driver' ? ['clinic_transport'] : ['clinic_staff']).includes(m.role),
    )?.clinic,
  }
}
export async function authenticate(email, password) {
  const result = await request('auth/login/', {
    method: 'POST',
    token: null,
    body: { email, password },
  })
  return { user: account(result.user), token: result.token }
}
const statusNames = {
  booked: 'Confirmed',
  cancelled: 'Cancelled',
  completed: 'Completed',
  requested: 'Requested',
  confirmed: 'Confirmed',
  rejected: 'Rejected',
  picked_up: 'Picked Up',
  at_clinic: 'At Clinic',
  returned: 'Returned',
}
const serviceThemes = {
  'Wellness exam': ['Wellness', '8f7b5'],
  Vaccination: ['Preventive care', 'b33e7'],
  'Dental check': ['Preventive care', '8f7b5'],
  'Skin & coat': ['Wellness', 'b33e7'],
  'Diagnostic visit': ['Diagnostics', 'd97c1'],
  'Follow-up visit': ['Wellness', 'e2d31'],
  Checkup: ['Wellness', '8f7b5'],
  Grooming: ['Wellness', 'b33e7'],
  'Lab visit': ['Diagnostics', 'd97c1'],
}
const titleCase = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '')
export async function loadWorkspace({ token }) {
  const user = account(await request('auth/me/', { token }))
  const clinics = await list('clinics/', token)
  const clinic = clinics.find(
    (c) => c.is_active && (!user.clinic || c.id === user.clinic),
  )
  if (!clinic) throw Error('No active clinic is available.')
  const [petRows, serviceRows, visits, trips, drivers, members, invitations, clinicDashboard] = await Promise.all([
    user.role === 'driver' ? [] : list('pets/', token),
    user.role === 'driver' ? [] : list('services/', token),
    user.role === 'driver' ? [] : list('appointments/', token),
    list('transport/', token),
    user.role === 'staff'
      ? request('clinics/' + clinic.id + '/drivers/', { token })
      : [],
    user.apiRole === 'admin' ? list('memberships/', token) : [],
    user.apiRole === 'admin' ? list('invitations/', token) : [],
    user.role === 'staff' ? request('clinics/' + clinic.id + '/dashboard/', {token}) : null,
  ])
  const today = localDay(clinic.timezone)
  const catalogue = serviceRows
    .filter((s) => s.clinic === clinic.id && (s.is_active || user.apiRole === 'admin'))
    .map((s) => {
      const [category, icon] = serviceThemes[s.name] || ['Wellness', '8f7b5']
      return {
        id: s.id,
        name: s.name,
        description: s.description,
        minutes: s.duration_minutes,
        active: s.is_active,
        price: s.price,
        cost: s.price + ' ₸',
        category,
        icon,
      }
    })
  const pets = petRows
    .filter((p) => user.role !== 'staff' || p.clinic === clinic.id)
    .map((p) => {
      const birthday = p.date_of_birth,
        age = birthday
          ? Number(today.slice(0, 4)) -
            Number(birthday.slice(0, 4)) -
            Number(today.slice(5) < birthday.slice(5))
          : null
      return {
        ...p,
        species: titleCase(p.species),
        size: titleCase(p.size),
        age,
      }
    })
  const byVisit = new Map(trips.map((t) => [t.appointment, t]))
  const appointments = visits
    .filter((v) => v.clinic === clinic.id)
    .map((v) => {
      const t = byVisit.get(v.id),
        start = new Date(v.starts_at),
        driver = t?.driver || drivers.find((d) => d.id === t?.assigned_driver)
      return {
        id: String(v.id),
        owner: v.owner,
        ownerName: v.owner_name,
        petId: v.pet,
        petName: v.pet_name,
        service: v.service_name,
        serviceId: v.service,
        minutes: v.service_duration_minutes,
        clinicName: v.clinic_name,
        startsAt: v.starts_at,
        date: localDay(clinic.timezone, start),
        time: new Intl.DateTimeFormat('en-GB', {
          timeZone: clinic.timezone,
          hour: '2-digit',
          minute: '2-digit',
        }).format(start),
        status: statusNames[v.status],
        paymentStatus: v.payment_status,
        paymentProvider: v.payment_provider,
        price: v.price_snapshot,
        transport: t
          ? {
              id: t.id,
              status: statusNames[t.status],
              pickup: t.pickup_address,
              destination: t.return_address,
              phone: t.contact_phone,
              notes: t.handling_notes,
              staffNotes: t.staff_notes,
              history: t.history,
              window: t.pickup_window || t.preferred_pickup,
              preferred: t.preferred_pickup,
              driverId: t.assigned_driver,
              ownerSelected: t.owner_selected,
              driverDetails: t.driver,
              driver: driver
                ? [driver.first_name, driver.last_name].join(' ')
                : '',
              capacity: t.vehicle_capacity,
              returnTime: t.estimated_return,
              reason: t.rejection_reason,
            }
          : null,
      }
    })
  return {
    user,
    clinic,
    today,
    pets,
    catalogue,
    drivers,
    trips: trips.filter(t => t.clinic === clinic.id),
    members: members.filter(m => m.clinic === clinic.id),
    invitations: invitations.filter(row => row.clinic === clinic.id),
    clinicDashboard,
    visits: appointments.sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
  }
}
export function fetchSlots(clinicId, serviceId, date, signal) {
  return request(
    'clinics/' +
      clinicId +
      '/slots/?' +
      new URLSearchParams({ service: serviceId, date }),
    { signal },
  )
}
export async function saveBooking(data, clinic, service) {
  if (data.editId)
    return request('appointments/' + data.editId + '/reschedule/', {
      method: 'POST',
      body: { starts_at: data.startsAt },
    })
  const body = {
    clinic: clinic.id,
    pet: data.petId,
    service: service.id,
    starts_at: data.startsAt,
  }
  if (data.withTransport)
    body.transport = {
      driver_id: data.driverId,
      ...Object.fromEntries(['pickup_latitude','pickup_longitude','return_latitude','return_longitude'].filter(k=>data.trip[k]?.trim()).map(k=>[k,data.trip[k].trim()])),
      pickup_address: data.trip.pickup.trim(),
      return_address: data.trip.destination.trim(),
      contact_phone: data.trip.phone.trim(),
      handling_notes: data.trip.notes,
      preferred_pickup: data.trip.window,
    }
  return request('appointments/', { method: 'POST', body })
}
