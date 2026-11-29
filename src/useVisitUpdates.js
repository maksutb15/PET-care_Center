import { useEffect } from 'react'
import { session } from './api'

// REST stays authoritative. Socket events contain an ID, so a changed visit is reloaded.
export function useVisitUpdates(appointmentId, transportId, refresh) {
  useEffect(() => {
    const token = session()?.token
    if (!token || !appointmentId) return
    const origin = new URL(
      import.meta.env.VITE_API_BASE_URL || location.origin,
      location.origin,
    )
    origin.protocol = origin.protocol === 'https:' ? 'wss:' : 'ws:'
    let stopped = false
    const timers = new Set(),
      sockets = new Set()
    function later(fn, delay) {
      const id = setTimeout(() => {
        timers.delete(id)
        fn()
      }, delay)
      timers.add(id)
      return id
    }
    function subscribe(resource, id, delay = 1000) {
      if (stopped || session()?.token !== token) return
      const endpoint = new URL(
        '/ws/' + resource + '/' + encodeURIComponent(id) + '/',
        origin,
      )
      const ws = new WebSocket(endpoint)
      sockets.add(ws)
      const renew = later(() => ws.close(), 55 * 60 * 1000)
      ws.onopen = () => ws.send(JSON.stringify({ type: 'authenticate', token }))
      ws.onmessage = (event) => {
        if (stopped) return
        const message = JSON.parse(event.data)
        if (message.type === 'ready' || message.type === 'changed') {
          delay = 1000
          refresh()
        }
      }
      ws.onclose = ({ code }) => {
        sockets.delete(ws)
        clearTimeout(renew)
        timers.delete(renew)
        if (!stopped && ![4400, 4401, 4403].includes(code))
          later(
            () => subscribe(resource, id, Math.min(30000, delay * 2)),
            delay,
          )
      }
    }
    subscribe('appointments', appointmentId)
    if (transportId) subscribe('transport', transportId)
    return () => {
      stopped = true
      timers.forEach(clearTimeout)
      sockets.forEach((ws) => ws.close())
    }
  }, [appointmentId, transportId, refresh])
}
