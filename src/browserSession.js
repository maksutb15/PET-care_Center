const key = 'petcare.api.session'
let memory

export function session() {
  if (memory !== undefined) return memory
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null')
    return saved?.token && saved.user ? saved : null
  } catch {
    return null
  }
}

export function setSession(value) {
  // Keep the current tab usable when the browser disables session storage.
  memory = value
  try {
    if (value) sessionStorage.setItem(key, JSON.stringify(value))
    else sessionStorage.removeItem(key)
    memory = undefined
  } catch {
    // Fall back to memory until this page closes or reloads.
  }
}

export function openUpdates() {
  try {
    return new BroadcastChannel('petcare-updates')
  } catch {
    return null
  }
}

export function notifyUpdates() {
  const channel = openUpdates()
  try {
    channel?.postMessage('changed')
  } catch {
    // Other tabs still refresh on focus and every 20 seconds.
  } finally {
    channel?.close()
  }
}
