import React, { useEffect, useState, useRef, useCallback } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/manrope'
import './styles.css'
import { PreferencesProvider, PreferenceControls, usePreferences } from './Preferences'
import { loadWorkspace, request, session, setSession } from './api'
import { notifyUpdates, openUpdates } from './browserSession'
import {
  AppContext,
  Brand,
  Icon,
  Badge,
  ErrorText,
  Modal,
  Button,
  isActive,
  useApp,
  tripLabel,
} from './ui'
import Auth from './Auth'
import Pharmacy from './Pharmacy'
import { HalykResult } from './CardPay'
import Driver from './Driver'
import { Team, Join, Profile } from './Team'
import { Overview, Catalogue, PetPage, VisitList } from './Owner'
import { Booking, Status } from './Booking'
import { Clinic, Review, StaffPets } from './Clinic'

const navIcons = {
  Pharmacy: ['511e3', 'd8153'],
  'My trips': ['67277', 'ba4fd'],
  'Team': ['6b9f9', 'cf3c9'],
  'My account': ['6b9f9', 'cf3c9'],
  Overview: ['3640c', '58d2c'],
  'My pets': ['6b9f9', 'cf3c9'],
  Services: ['511e3', 'd8153'],
  Appointments: ['db6fa', 'b5283'],
  Transport: ['67277', 'ba4fd'],
  'Pet records': ['6b9f9', 'cf3c9'],
}
function OwnerReminders({ openVisit }) {
  const { tr, language } = usePreferences()
  const { clinic } = useApp()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [hours, setHours] = useState('72')
  useEffect(() => {
    const controller = new AbortController()
    setError(''); setRows(null)
    request('reminders/?hours=' + hours, { signal: controller.signal })
      .then(result=>{ if (!controller.signal.aborted) setRows(result) })
      .catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [attempt, hours])
  if (error) return <><ErrorText message={error}/><Button onClick={() => setAttempt(attempt + 1)}>{tr('Retry')}</Button></>
  const time = new Intl.DateTimeFormat(language, { dateStyle:'medium', timeStyle:'short', timeZone:clinic.timezone })
  return <><label className="field"><span>{tr('Reminder window')}</span><select value={hours} onChange={e=>setHours(e.target.value)}>
    {[[24,'Next 24 hours'],[72,'Next 3 days'],[168,'Next 7 days']].map(([value,label])=><option key={value} value={value}>{tr(label)}</option>)}
  </select></label>
  {!rows && <p role="status">{tr('Loading…')}</p>}
  {rows?.length===0 && <p>{tr('No upcoming reminders.')}</p>}
  {rows?.map(row => <button key={row.type + row.appointment} className="list-link" onClick={() => openVisit(row.appointment)}>
    <strong>{row.pet_name} · {tr(row.type === 'pickup' ? 'Pickup' : row.service_name)}</strong>
    <small>{time.format(new Date(row.starts_at))}{row.type === 'pickup' && row.pickup_address && ' · ' + row.pickup_address}</small>
    {row.type === 'pickup' && row.driver_name && <small>{tr('Driver')} · {row.driver_name}</small>}
  </button>)}</>
}
function Shell({ children, section }) {
  const { tr, formatDay, clock } = usePreferences()
  const { user, go, logout, visits, petFor, today } = useApp(),
    staff = user.role === 'staff',
    driver = user.role === 'driver'
  const [menu, setMenu] = useState(''),
    [mobile, setMobile] = useState(false)
  const links = driver ? [['My trips', '/driver'], ['My account', '/account']] : staff
    ? [
        ['Overview', '/admin'],
        ['Appointments', '/admin/appointments'],
        ['Transport', '/admin/transport'],
        ['Pet records', '/admin/pets'],
        ['Services', '/admin/services'],
        ['Pharmacy', '/admin/pharmacy'],
        ...(user.apiRole === 'admin' ? [['Team', '/admin/team']] : []),
        ['My account', '/account'],
      ]
    : [
        ['Overview', '/dashboard'],
        ['My pets', '/pets'],
        ['Services', '/services'],
        ['Pharmacy', '/pharmacy'],
        ['Appointments', '/appointments'],
        ['Transport', '/transport'],
        ['My account', '/account'],
      ]
  const notifications = visits.filter(
    (v) =>
      isActive(v) &&
      (staff ? v.transport?.status === 'Requested' && !v.transport.ownerSelected : v.date >= today),
  )
  return (
    <div className="shell">
      <aside className={'sidebar ' + (mobile ? 'expanded' : '')}>
        <div className="side-head">
          <Brand />
          <button
            className="mobile-menu"
            aria-expanded={mobile}
            onClick={() => setMobile(!mobile)}
          >
            {tr('Menu')}
          </button>
        </div>
        <small className="workspace">
          {tr(driver ? 'Driver workspace' : staff ? 'Clinic workspace' : 'Owner workspace')}
        </small>
        <nav>
          {links.map(([title, path]) => (
            <a
              key={path}
              href={path}
              className={section === title ? 'active' : ''}
              aria-current={section === title ? 'page' : undefined}
              onClick={(e) => {
                if (e.ctrlKey || e.metaKey) return
                e.preventDefault()
                go(path)
                setMobile(false)
              }}
            >
              <Icon id={navIcons[title][section === title ? 1 : 0]} />
              {tr(title)}
            </a>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <section className="help">
            <Icon id="ebb21" />
            <strong>
              {staff ? tr('Care, coordinated.') : tr('Here for your pet.')}
            </strong>
            <small>
              {staff
                ? tr('One clinic. One connected workflow.')
                : tr('Questions about your visit? Contact our clinic.')}
            </small>
          </section>
          <button className="account" onClick={() => setMenu('account')}>
            <Icon id="f1719" />
            {user.name}
          </button>
        </div>
      </aside>
      <main className="content">
        <div className="topbar">
          <small>Pet Care Center / {tr(staff ? 'Clinic' : section)}</small>
          <div className="row toolbar-actions">
            <PreferenceControls />
            <button
              className="icon-button"
              aria-label={tr('Notifications')}
              onClick={() => setMenu('alerts')}
            >
              <Icon id="7509f" />
            </button>
            <button className="portal" onClick={() => setMenu('account')}>
              <Badge>{tr(driver ? 'Driver workspace' : staff ? 'Clinic workspace' : 'Owner workspace')}</Badge>
            </button>
          </div>
        </div>
        {user.role === 'owner' && <HalykResult reference={new URLSearchParams(location.search).get('halyk')}/>}
        {children}
      </main>
      {menu && (
        <Modal
          title={menu === 'account' ? user.name : tr('Notifications')}
          onClose={() => setMenu('')}
        >
          {menu === 'account' ? (
            <>
              <p>{tr(driver ? 'Driver workspace' : staff ? 'Clinic workspace' : 'Owner workspace')}</p>
              <Button onClick={() => { setMenu(''); go('/account') }}>{tr('My account')}</Button>
              <Button onClick={logout}>{tr('Sign out')}</Button>
            </>
          ) : user.role === 'owner' ? (
            <OwnerReminders openVisit={id => {setMenu(''); go('/appointments/' + id)}}/>
          ) : (
            <>
              {notifications.length ? (
                notifications.map((v) => (
                  <button
                    key={v.id}
                    className="list-link"
                    onClick={() => {
                      setMenu('')
                      go((staff ? '/admin/review/' : '/appointments/') + v.id)
                    }}
                  >
                    <strong>
                      {petFor(v)?.name} · {tr(v.service)}
                    </strong>
                    <small>
                      {formatDay(v.date)} · {clock(v.time)} ·{' '}
                      {tr(tripLabel(v.transport))}
                      {v.transport?.status === 'Confirmed' &&
                        ' · ' + v.transport.window}
                    </small>
                  </button>
                ))
              ) : (
                <p>{tr('No upcoming reminders.')}</p>
              )}
            </>
          )}
        </Modal>
      )}
    </div>
  )
}
function App() {
  const { tr, errorLabel } = usePreferences()
  const [path, setPath] = useState(location.pathname),
    [authSession, setAuthSession] = useState(session),
    [db, setDb] = useState(null),
    [draft, setDraft] = useState(null)
  const [loadError, setLoadError] = useState('')
  const version = useRef(0)
  const [acceptedVisit, setAcceptedVisit] = useState(null)
  const previous = useRef(null)
  const user = db?.user || authSession?.user
  const refresh = useCallback(async () => {
    const current = session()
    if (!current) return
    const seq = ++version.current
    try {
      const data = await loadWorkspace(current)
      if (seq === version.current && session()?.token === current.token) {
        if (data.user.role === 'owner' && previous.current?.user.id === data.user.id) {
          const pending = new Set(previous.current.trips.filter(t => t.status === 'requested').map(t => t.id))
          const accepted = data.trips.find(t => pending.has(t.id) &&
            ['confirmed', 'picked_up', 'at_clinic', 'returned'].includes(t.status))
          if (accepted) setAcceptedVisit(accepted.appointment)
        }
        previous.current = data
        setDb(data)
        setLoadError('')
      }
    } catch (e) {
      if (seq !== version.current || session()?.token !== current.token) return
      if (e.status === 401) {
        setSession(null)
        setAuthSession(null)
        setDb(null)
        go('/login', true)
      } else setLoadError(e.message)
    }
  }, [])
  function go(to, replace = false) {
    if (location.pathname !== to)
      history[replace ? 'replaceState' : 'pushState']({}, '', to)
    setPath(to)
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    const pop = () => setPath(location.pathname)
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  useEffect(() => {
    if (!authSession) return
    refresh()
    const sync = () => {
      if (!document.hidden) refresh()
    }
    const timer = setInterval(sync, 20000)
    // Poll only pending requests between full refreshes when sockets are unavailable.
    let checking = false
    const inbox = setInterval(async () => {
      const last = previous.current
      const role = last?.user.role
      if (role !== 'driver' && role !== 'owner') return
      const known = last.trips.filter(t => t.status === 'requested').length
      if (role === 'owner' && !known) return
      if (checking || document.hidden) return
      checking = true
      try {
        const page = await request('transport/?status=requested&page_size=1&clinic=' + last.clinic.id, {
          token: authSession.token,
        })
        if (session()?.token === authSession.token && page.count !== known) sync()
      } catch { /* The regular refresh handles connectivity and expired sessions. */ }
      finally { checking = false }
    }, 4000)
    window.addEventListener('focus', sync)
    const channel = openUpdates()
    if (channel) channel.onmessage = sync
    return () => {
      clearInterval(timer)
      clearInterval(inbox)
      channel?.close()
      window.removeEventListener('focus', sync)
    }
  }, [authSession, refresh])
  const staff = user?.role === 'staff'
  const driver = user?.role === 'driver'
  const auth = ['/login', '/clinic/login', '/driver/login', '/driver/register', '/clinic/register', '/register', '/join', '/forgot-password'].includes(path)
  const fallback = !user ? '/login' : driver ? '/driver' : staff ? '/admin' : '/dashboard'
  const redirect =
    (!user && !auth) ||
    path === '/' ||
    (user && !auth && path !== '/account' && (driver ? !path.startsWith('/driver') : path.startsWith('/driver') || path.startsWith('/admin') !== staff)) ||
    (path === '/admin/team' && user && user.apiRole !== 'admin')
  useEffect(() => {
    if (redirect) go(fallback, true)
  }, [redirect, fallback, path])
  const {
    visits = [],
    pets = [],
    catalogue = [],
    today = '',
    drivers = [],
    trips = [],
    members = [],
    invitations = [],
    clinicDashboard,
    clinic,
  } = db || {}
  const petFor = (v) => pets.find((p) => p.id === v?.petId)
  const accountFor = (v) =>
    v?.ownerName ||
    visits.find((a) => a.owner === v?.owner)?.ownerName ||
    (v?.owner === user?.id ? user.name : tr('Owner') + ' #' + v?.owner)
  async function mutate(fn) {
    const result = await fn()
    notifyUpdates()
    await refresh()
    return result
  }
  function login(next) {
    previous.current = null
    setAcceptedVisit(null)
    setSession(next)
    setDb(null)
    setLoadError('')
    setAuthSession(next)
    setDraft(null)
    go(next.user.role === 'driver' ? '/driver' : next.user.role === 'staff' ? '/admin' : '/dashboard')
  }
  async function logout() {
    try {
      await request('auth/logout/', { method: 'POST' })
    } catch (e) {
      if (e.status !== 401) {
        setLoadError(e.message)
        return
      }
    }
    ++version.current
    previous.current = null
    setAcceptedVisit(null)
    setSession(null)
    setAuthSession(null)
    setDb(null)
    setLoadError('')
    setDraft(null)
    go('/login')
  }
  function book(options = {}) {
    setDraft(options)
    go('/book')
  }
  let screen,
    section = 'Overview'
  const parts = path.split('/').filter(Boolean),
    id = parts.at(-1)
  if (redirect) screen = null
  else if (path === '/join') screen = <Join />
  else if (auth) screen = <Auth key={path} recovery={path === '/forgot-password'} register={path.endsWith('/register')} clinic={path.startsWith('/clinic/')} driver={path.startsWith('/driver/')} />
  else if (!db || loadError)
    screen = (
      <main className="content">
        <Brand />
        <PreferenceControls />
        <h2>
          {loadError
            ? tr('Clinic connection interrupted')
            : tr('Loading your workspace…')}
        </h2>
        {loadError && (
          <>
            <p role="alert">{errorLabel(loadError)}</p>
            <Button onClick={refresh}>{tr('Retry')}</Button>
            <Button onClick={logout}>{tr('Sign out')}</Button>
          </>
        )}
      </main>
    )
  else {
    if (path === '/account') { section = 'My account'; screen = <Profile /> }
    else if (path === '/driver') { section = 'My trips'; screen = <Driver /> }
    else if (path === '/admin/team') { section = 'Team'; screen = <Team /> }
    else if (!driver && ['/pharmacy','/admin/pharmacy'].includes(path)) { section='Pharmacy'; screen=<Pharmacy /> }
    else if (path === '/dashboard') screen = <Overview />
    else if (path === '/pets' || path.startsWith('/pets/')) {
      section = 'My pets'
      screen = <PetPage id={parts[1]} />
    } else if (path.endsWith('/services')) {
      section = 'Services'
      screen = <Catalogue />
    } else if (path === '/book' || path === '/book/transport') {
      section = path === '/book' ? 'Appointments' : 'Transport'
      screen = <Booking transport={path !== '/book'} />
    } else if (!staff && parts[0] === 'appointments' && parts[1]) {
      section = 'Appointments'
      screen = <Status visit={visits.find((v) => v.id === id)} />
    } else if (path === '/admin') {
      screen = <Clinic />
    } else if (staff && parts[1] === 'review') {
      section = 'Transport'
      screen = <Review key={id} visit={visits.find((v) => v.id === id)} />
    } else if (path === '/admin/pets') {
      section = 'Pet records'
      screen = <StaffPets />
    } else if (['appointments', 'transport'].includes(id)) {
      section = id === 'transport' ? 'Transport' : 'Appointments'
      screen = <VisitList key={path} transport={id === 'transport'} />
    } else
      screen = (
        <>
          <h1>{tr('Page unavailable')}</h1>
          <Button onClick={() => go(fallback)}>{tr('Back to overview')}</Button>
        </>
      )
    screen = <Shell section={section}>
      {!staff && !driver && acceptedVisit && <section role="status" className="card mint between trip-notification">
        <Button onClick={() => { go('/appointments/' + acceptedVisit); setAcceptedVisit(null) }}>
          {tr('Transport request accepted')}
        </Button>
        <Button aria-label={tr('Close')} onClick={() => setAcceptedVisit(null)}>×</Button>
      </section>}
      {screen}
    </Shell>
  }
  return (
    <AppContext.Provider
      value={{
        user,
        go,
        login,
        logout,
        visits,
        pets,
        petFor,
        accountFor,
        catalogue,
        today,
        drivers,
        trips,
        members,
        invitations,
        clinicDashboard,
        clinic,
        mutate,
        refresh,
        book,
        draft,
        setDraft,
      }}
    >
      {screen}
    </AppContext.Provider>
  )
}
createRoot(document.getElementById('root')).render(<PreferencesProvider><App /></PreferencesProvider>)
