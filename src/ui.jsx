import React, { createContext, useContext, useEffect, useRef } from 'react'

import { usePreferences } from './Preferences'

export const AppContext = createContext(null)
export const useApp = () => useContext(AppContext)
export function Icon({ id, alt = '', className = '' }) {
  return (
    <img
      className={'icon ' + className}
      src={'/assets/' + id + '.svg'}
      alt={alt}
    />
  )
}
export const Brand = () => (
  <div className="brand">
    <Icon id="4f086" />
    <h2>pet care</h2>
  </div>
)
export const Button = ({ children, tone = '', className = '', ...props }) => (
  <button
    type="button"
    className={['btn', tone, className].join(' ')}
    {...props}
  >
    {children}
  </button>
)
export const Field = ({ label, children, ...props }) => (
  <label className="field">
    <span>{label}</span>
    {children || <input {...props} />}
  </label>
)
export const Title = ({ children, sub }) => (
  <header className="page-title">
    <h1>{children}</h1>
    {sub && <p>{sub}</p>}
  </header>
)
export const Card = ({ children, className = '' }) => (
  <section className={'card ' + className}>{children}</section>
)
export const Badge = ({ children, warn = false }) => (
  <span className={'badge ' + (warn ? 'warm' : '')}>{children}</span>
)
export const Detail = ({ label, children }) => (
  <div className="detail">
    <small>{label}</small>
    <strong>{children}</strong>
  </div>
)
export function ErrorText({ message }) {
  const { errorLabel } = usePreferences()
  return message && (
    <p role="alert" className="error">{errorLabel(message)}</p>
  )
}
export function Modal({ title, onClose, children }) {
  const { tr } = usePreferences()
  const ref = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
    >
      <div className="between">
        <h2>{title}</h2>
        <button aria-label={tr('Close')} onClick={onClose}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function Steps({ active }) {
  const { tr } = usePreferences()
  return (
    <ol className="steps">
      {['Visit details', 'Pickup & return', 'Confirmation'].map((name, i) => (
        <li
          key={name}
          className={i === active ? 'active' : ''}
          aria-current={i === active ? 'step' : undefined}
        >
          <b>0{i + 1}</b>
          {tr(name)}
        </li>
      ))}
    </ol>
  )
}
export const tripLabel = (t) =>
  t?.status === 'Requested'
    ? (t.ownerSelected ? 'Waiting for the driver’s response' : 'Awaiting clinic review')
    : t?.status || 'No transport'
export { isActive } from './data'
