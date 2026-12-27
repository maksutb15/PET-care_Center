import React, { createContext, useContext, useLayoutEffect, useMemo, useState } from 'react'
import ru from './locales/ru.json'
import kk from './locales/kk.json'

const languages = { en: 'English', ru: 'Русский', kk: 'Қазақша' }
const dictionaries = { en: {}, ru, kk }
const locales = { en: 'en-GB', ru: 'ru-RU', kk: 'kk-KZ' }
const fieldLabels = {
  driver_id: 'Assigned driver', phone: 'Driver phone', vehicle_model: 'Vehicle make and model',
  vehicle_color: 'Vehicle color', license_plate: 'License plate',
  pickup_latitude: 'Pickup latitude (optional)', pickup_longitude: 'Pickup longitude (optional)',
  return_latitude: 'Return latitude (optional)', return_longitude: 'Return longitude (optional)',
  email: 'Email', password: 'Password', first_name: 'Full name', last_name: 'Full name',
  name: 'Name', species: 'Species', breed: 'Breed', weight_kg: 'Weight (kg)',
  size: 'Size', notes: 'Handling notes', date_of_birth: 'Date of birth',
  starts_at: 'Date & time', service: 'Service', duration_minutes: 'Duration (minutes)',
  price: 'Estimated cost (₸)', description: 'Description', contact_phone: 'Contact number',
  pickup_address: 'Pickup address', return_address: 'Return address', preferred_pickup: 'Preferred pickup',
  handling_notes: 'Handling notes', rejection_reason: 'Reason', assigned_driver: 'Assigned driver',
  pickup_window: 'Pickup window', estimated_return: 'Estimated return', vehicle_capacity: 'Vehicle capacity',
  status: 'Status',
}
const Preferences = createContext(null)
export const usePreferences = () => useContext(Preferences)

function saved(key, allowed, fallback) {
  try {
    const value = localStorage.getItem('petcare.' + key)
    if (allowed.includes(value)) return value
  } catch { /* Storage can be disabled in private browsing. */ }
  return fallback
}

export function PreferencesProvider({ children }) {
  const [language, setLanguage] = useState(() => saved('language', Object.keys(languages),
    navigator.languages?.map(locale => locale.split('-')[0]).find(lang => Object.hasOwn(languages, lang)) || 'en'))
  const [theme, setTheme] = useState(() => saved('theme', ['light', 'dark'],
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))

  useLayoutEffect(() => {
    document.documentElement.lang = language
    document.documentElement.dataset.theme = theme
    try {
      localStorage.setItem('petcare.language', language)
      localStorage.setItem('petcare.theme', theme)
    } catch { /* The current session still uses the selected settings. */ }
  }, [language, theme])

  const value = useMemo(() => {
    const locale = locales[language]
    function tr(key, values) {
      const dictionary = dictionaries[language]
      const message = Object.hasOwn(dictionary, key) ? dictionary[key] : key
      return values ? message.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '') : message
    }
    function formatDay(date, options = { day: 'numeric', month: 'long', year: 'numeric' }) {
      return new Date(date + 'T12:00:00').toLocaleDateString(locale, options)
    }
    function clock(time) {
      const [hour, minute] = time.split(':')
      return new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit',
        hour12: language === 'en', timeZone: 'UTC' }).format(new Date(Date.UTC(2000, 0, 1, hour, minute)))
    }
    function ageLabel(years) {
      if (years == null) return ''
      if (!years) return tr('Under 1 year')
      if (language === 'kk') return years + ' жас'
      return new Intl.NumberFormat(locale, { style: 'unit', unit: 'year', unitDisplay: 'long' }).format(years)
    }
    function weightLabel(kg) {
      return kg ? tr('{value} kg', { value: new Intl.NumberFormat(locale).format(Number(kg)) }) : ''
    }
    function errorLabel(message) {
      return message.split('\n').map(line => {
        const match = line.match(/^([\w.]+): (.+)$/)
        const detail = match ? match[2] : line
        const count = detail.match(/\d+/)
        const translated = count
          ? tr(detail.replace(count[0], '{count}'), { count: count[0] })
          : detail
        const field = match?.[1].split('.').pop()
        return (field ? tr(fieldLabels[field] || field) + ': ' : '') + tr(translated)
      }).join('\n')
    }
    return { language, setLanguage, theme, setTheme, tr, clock, formatDay, ageLabel, weightLabel, errorLabel }
  }, [language, theme])
  return <Preferences.Provider value={value}>{children}</Preferences.Provider>
}

export function PreferenceControls() {
  const { language, setLanguage, theme, setTheme, tr } = usePreferences()
  return (
    <div className="preferences">
      <label>
        <span>{tr('Language')}</span>
        <select value={language} onChange={event => setLanguage(event.target.value)}>
          {Object.entries(languages).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
        </select>
      </label>
      <label>
        <span>{tr('Theme')}</span>
        <select value={theme} onChange={event => setTheme(event.target.value)}>
          <option value="light">{tr('Light')}</option>
          <option value="dark">{tr('Dark')}</option>
        </select>
      </label>
    </div>
  )
}
