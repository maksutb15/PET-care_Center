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
export const formatDay = (
  date,
  options = { day: 'numeric', month: 'long', year: 'numeric' },
) => new Date(date + 'T12:00:00').toLocaleDateString('en-GB', options)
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
export function clock(time) {
  const [h, m] = time.split(':')
  return (Number(h) % 12 || 12) + ':' + m + (Number(h) < 12 ? ' AM' : ' PM')
}
