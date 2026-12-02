import React, {useState} from 'react'
import { Button, ErrorText, useApp } from './ui'
import { usePreferences } from './Preferences'
import { request } from './api'

export default function CardPay({ target, pending, onPaid }) {
  const { tr }=usePreferences(), { refresh }=useApp()
  const [busy,setBusy]=useState(false),[error,setError]=useState('')
  async function open() {
    setBusy(true);setError('')
    try {
      const result=await request('payments/card-checkout/',{method:'POST',body:target})
      if(result.paid) await (onPaid || refresh)()
      else window.location.assign(result.url)
    } catch(e){setError(tr(e.message))} finally{setBusy(false)}
  }
  return <div><Button onClick={open} disabled={busy}>{tr(pending?'Resume card payment':'Pay by card')}</Button><ErrorText message={error}/></div>
}
