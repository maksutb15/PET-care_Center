import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const python = path.join(
  root,
  '.venv',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
)
const appUrl = 'http://127.0.0.1:5174/login'
function openBrowser() {
  const command = { win32: 'powershell.exe', darwin: 'open' }[process.platform] || 'xdg-open'
  const args = process.platform === 'win32'
    ? ['-NoProfile', '-NonInteractive', '-Command', `Start-Process '${appUrl}' -ErrorAction Stop`]
    : [appUrl]
  const browser = spawn(command, args, { stdio: 'ignore', windowsHide: true })
  const fallback = () => console.warn(`Open this link in your browser: ${appUrl}`)
  browser.once('error', fallback)
  browser.once('exit', (code) => { if (code) fallback() })
}
async function alreadyRunning(url, name, matches) {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      redirect: 'manual',
    })
    if (response.ok && (await matches(response))) return true
  } catch (error) {
    if (error.cause?.code === 'ECONNREFUSED') return false
  }
  throw new Error(
    `Cannot start ${name}: port ${new URL(url).port} is occupied or unresponsive. Check the process listening on that port.`,
  )
}
const children = []
function launch(command, args, env = {}) {
  const child = spawn(command, args, {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, ...env },
  })
  children.push(child)
  child.once('error', (error) => {
    console.error(error.message)
    stop(1)
  })
  child.once('exit', (code) => stop(code ?? 0))
}
let stopping = false
function stop(code) {
  if (stopping) return
  stopping = true
  for (const child of children) if (child.exitCode === null) child.kill()
  process.exitCode = code
}
process.on('SIGINT', () => stop(0))
process.on('SIGTERM', () => stop(0))
function serviceStatus() {
  return Promise.all([
    alreadyRunning('http://127.0.0.1:8000/health/ready/', 'Django', async (response) => {
      const { status, checks } = await response.json()
      return status === 'ok' && checks?.database && checks.cache && checks.channels
    }),
    alreadyRunning(appUrl, 'Vite', async (response) => {
      const html = await response.text()
      return html.includes('<title>Pet Care Center</title>') && html.includes('/@vite/client')
    }),
  ])
}
try {
  const [apiRunning, uiRunning] = await serviceStatus()
  if (!apiRunning && !existsSync(python)) {
    throw new Error('Create the project Python environment first. See README.md.')
  }
  if (!apiRunning) {
    launch(python, [
      'backend/manage.py', 'runserver', '127.0.0.1:8000', '--noreload', '--settings=settings.local',
    ])
  }
  if (!uiRunning) {
    launch(process.execPath, [
      'node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', '5174', '--strictPort',
    ], { VITE_DEMO_LOGIN: '1' })
  }
  console.log(apiRunning && uiRunning ? 'Pet Care Center is already running.' : 'Starting Pet Care Center.')
  if (!apiRunning || !uiRunning) {
    const deadline = Date.now() + 60000
    while (!stopping && !(await serviceStatus()).every(Boolean)) {
      if (Date.now() >= deadline) throw new Error('Timed out waiting for Pet Care Center to start.')
      await delay(300)
    }
  }
  if (!stopping) {
    console.log(`Opening ${appUrl} in your browser.`)
    openBrowser()
  }
} catch (error) {
  console.error(error.message)
  stop(1)
}
