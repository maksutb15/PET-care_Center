import React, { useState } from 'react'
import { usePreferences } from './Preferences'
import { Button, Detail, ErrorText } from './ui'
import { request } from './api'

export default function TripLocation({ id, driver=false }) {
  const { tr } = usePreferences()
  const [point,setPoint] = useState(null), [eta,setEta] = useState(null), [busy,setBusy] = useState(false), [error,setError] = useState('')
  async function update() {
    setBusy(true); setError(''); setEta(null); setPoint(null)
    try {
      const path='transport/'+id+'/'
      if (driver) {
        if(!navigator.geolocation) throw Error(tr('Location unavailable'))
        const pos=await new Promise((resolve,reject)=>navigator.geolocation.getCurrentPosition(resolve,reject,{timeout:15000}))
        setPoint(await request(path+'location/',{method:'POST',body:{lat:pos.coords.latitude.toFixed(6),lng:pos.coords.longitude.toFixed(6),accuracy:pos.coords.accuracy}}))
      } else setPoint(await request(path+'location/'))
      try {setEta(await request(path+'eta/'))} catch (e) {if (![400,404].includes(e.status)) throw e}
    } catch(e) {setError(e.status===404 ? tr('No location shared yet.') : e.message)}
    finally {setBusy(false)}
  }
  return <div><Button disabled={busy} onClick={update}>{tr(driver?'Share current location':'View last shared location')}</Button>
    {point&&<Detail label={tr('Last shared location')}>{point.lat}, {point.lng} · {new Date(point.recorded_at).toLocaleTimeString()}</Detail>}
    {eta&&<Detail label={tr('Estimated travel time')}>{Math.ceil(eta.duration_s/60)} min · {(eta.distance_m/1000).toFixed(1)} km</Detail>}
    <ErrorText message={error}/></div>
}
