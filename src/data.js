// Times are displayed in the clinic's timezone. Slot requests keep the API's full timestamp.
export const stages = [
  'Requested',
  'Confirmed',
  'Picked Up',
  'At Clinic',
  'Returned',
]
export const emptyTrip = {
  pickup: '',
  phone: '',
  window: '',
  destination: '',
  notes: '',
}
export function isActive(visit) {
  return ['Requested', 'Confirmed'].includes(visit.status)
}

export function visitTiming(visit, now = Date.now()) {
  if (!isActive(visit)) return visit.status
  return Date.parse(visit.startsAt) >= now ? 'Upcoming' : 'Scheduled time has passed'
}

export function localDay(zone, value = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(value)
}
export const shiftDay = (value, offset) => {
  const date = new Date(value + 'T12:00:00Z')
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}
