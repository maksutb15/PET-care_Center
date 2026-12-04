import React, { useEffect, useRef } from 'react'
import { usePreferences } from './Preferences'
import { Field } from './ui'

export default function PetPhoto({ value, onChange, onBusy, onError, label = 'Pet photo' }) {
  const { tr } = usePreferences()
  const version = useRef(0)
  useEffect(() => () => { version.current++ }, [])
  async function choose(e) {
    const file = e.target.files[0]
    if (!file) return
    const seq = ++version.current
    const url = URL.createObjectURL(file)
    onBusy(true)
    try {
      if (file.size > 20 * 1024 * 1024) throw Error('Choose a photo smaller than 20 MB.')
      const image = new Image()
      image.src = url
      await image.decode()
      const scale = Math.min(1, 500 / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
      if (seq === version.current) { onChange(canvas.toDataURL('image/jpeg', 0.78)); onError('') }
    } catch { if (seq === version.current) onError(tr('Choose a supported image smaller than 20 MB.')) }
    finally { URL.revokeObjectURL(url); if (seq === version.current) onBusy(false) }
  }
  return <fieldset className="stack"><legend>{tr(label)}</legend>
    {value && <img className="pet-portrait" src={value} alt={tr(label)} />}
    <Field label={tr('Take a photo')} type="file" accept="image/*" capture="environment" onChange={choose} />
    <Field label={tr('Choose from gallery')} type="file" accept="image/*" onChange={choose} />
  </fieldset>
}
