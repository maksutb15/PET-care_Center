import React, { useCallback, useEffect, useRef, useState } from 'react'
import { list, request } from './api'
import { usePreferences } from './Preferences'
import { Badge, Button, Card, Detail, ErrorText, Field, Title, useApp } from './ui'
import { money } from './Payment'
import CardPay from './CardPay'
import PharmacyInventory from './PharmacyInventory'
import PharmacyPayments from './PharmacyPayments'
import { petChoices } from './petChoices'

const steps = { pending: ['confirm','Confirm order'], confirmed: ['ready','Ready for pickup'], ready: ['pickup','Confirm collection'] }

export default function Pharmacy() {
  const { clinic, pets, visits, user } = useApp()
  const { tr, language, formatDay } = usePreferences()
  const staff = user.role === 'staff'
  const admin = user.apiRole === 'admin'
  const [data,setData] = useState(null)
  const [error,setError] = useState('')
  const [busy,setBusy] = useState(false)
  const [tab,setTab] = useState(() => ({orders:'Orders', payments:'Payments'})[new URLSearchParams(location.search).get('tab')] || 'Products')
  const [cart,setCart] = useState({})
  const [pet,setPet] = useState('')
  const [visit,setVisit] = useState('')
  const readVersion = useRef(0)

  const reload = useCallback(async () => {
    const version = ++readVersion.current
    const [products, orders, rx, payments, categories, stock] = await Promise.all([
      list('products/?clinic='+clinic.id), list('orders/'), list('prescriptions/'), list('payments/'), list('product-categories/'), admin ? list('stock/') : []
    ])
    if (readVersion.current !== version) return
    setData({
      products:products.map(p => ({...p, quantity:p.quantity ?? 0})),
      orders:orders.filter(o => o.clinic===clinic.id), rx:rx.filter(r => r.clinic===clinic.id),
      payments, categories:categories.filter(c => c.clinic===clinic.id), stock,
    })
  }, [clinic.id,admin])
  useEffect(() => {reload().catch(e => setError(e.message))}, [reload])
  useEffect(() => {
    if (busy || !['Payments','Orders','Prescriptions'].includes(tab)) return
    const sync = () => { if (!document.hidden) reload().catch(err => setError(err.message)) }
    window.addEventListener('focus', sync)
    const timer = window.setInterval(sync, 20000)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', sync) }
  }, [busy,tab,reload])
  async function run(operation) {
    setBusy(true)
    setError('')
    try {
      await operation?.()
      await reload()
    } catch (err) {setError(err.message)} finally {setBusy(false)}
  }
  const send = (path,body) => request(path,{method:'POST',body})
  if (!data) return <Card><Title>{tr('Pharmacy')}</Title><ErrorText message={error}/><Button disabled={busy} onClick={()=>run()}>{tr('Refresh')}</Button></Card>
  const {products,orders,rx,payments,categories,stock} = data
  const orderIds = new Set(orders.map(o => o.id))
  const visitIds = new Set(visits.map(v => String(v.id)))
  const receipts = payments.filter(p => orderIds.has(p.order) || visitIds.has(String(p.appointment)))
  const activeProducts = products.filter(p => p.is_active)
  const selected = activeProducts.filter(p => Number(cart[p.id])>0)
  const invalidQuantity = selected.some(p => !Number.isInteger(Number(cart[p.id])) || Number(cart[p.id])>Math.min(p.quantity,10000))
  const missingRx = selected.some(p => p.requires_prescription && !rx.some(r =>
    r.product === p.id && r.pet === pet && new Date(r.expires_at).getTime() > Date.now()
  ))
  const choices = petChoices(pets, tr, formatDay)
  const petOptions = pets.map(p => <option key={p.id} value={p.id}>{choices.get(p.id).label}</option>)
  const tabNames = ['Products','Orders','Prescriptions','Payments',...(admin?['Inventory']:[])]
  function order() {
    run(async () => {
      await send('orders/', {clinic:clinic.id, ...(pet?{pet}:{}), ...(visit?{appointment:Number(visit)}:{}),
        items:selected.map(p=>({product:p.id,quantity:Number(cart[p.id])}))})
      setCart({})
      setVisit('')
      setTab('Orders')
    })
  }
  function prescribe(event) {
    event.preventDefault()
    const form = event.currentTarget
    const v = Object.fromEntries(new FormData(form))
    if (!v.product && !v.note.trim()) {setError('Specify a product or staff-authored note.');return}
    run(async () => {
      await send('prescriptions/',{clinic:clinic.id,pet:v.pet,product:v.product?Number(v.product):null,note:v.note.trim(),expires_at:new Date(v.expiry).toISOString()})
      form.reset()
    })
  }
  return <>
    <Title sub={clinic.name}>{tr('Pharmacy')}</Title>
    <nav className="row filters" aria-label={tr('Pharmacy')}>
      {tabNames.map(name=><Button key={name} aria-pressed={tab===name} onClick={()=>{setTab(name);setError('')}}>{tr(name)}</Button>)}
      <Button disabled={busy} onClick={()=>run()}>{tr('Refresh')}</Button>
    </nav>
    <ErrorText message={error}/>
    <fieldset disabled={busy} className="shop-panel">
      {tab==='Products' && <>
        <div className="service-grid">{activeProducts.map(p => <Card key={p.id}>
          <h2>{p.name}</h2><p>{p.description}</p>
          {p.category && <Detail label={tr('Category')}>{categories.find(c=>c.id===p.category)?.name}</Detail>}
          <Detail label={tr('Price')}>{money(p.price)}</Detail><Detail label={tr('In stock')}>{p.quantity}</Detail>
          {p.requires_prescription && <Badge>{tr('Prescription required')}</Badge>}
          {!staff && <Field label={tr('Quantity')} type="number" min="0" max={Math.min(p.quantity,10000)} step="1"
            disabled={p.quantity===0} value={cart[p.id]??0} onChange={e=>setCart({...cart,[p.id]:e.target.value})}/>}
        </Card>)}</div>
        {!activeProducts.length && <Card>{tr('No products in the catalogue yet.')}</Card>}
        {!staff && selected.length>0 && <Card>
          <h2>{tr('Order for clinic pickup')}</h2>
          <Field label={tr('Pet')}><select value={pet} onChange={e=>{setPet(e.target.value);setVisit('')}}><option value="">—</option>{petOptions}</select></Field>
          <Field label={tr('Appointment (optional)')}><select value={visit} onChange={e=>{
            const id = e.target.value
            setVisit(id)
            if (id) setPet(visits.find(v=>String(v.id)===id).petId)
          }}><option value="">—</option>{visits.filter(v=>v.status!=='Cancelled' && (!pet || v.petId===pet)).map(v=>
            <option key={v.id} value={v.id}>{v.petName} · {v.date} · {tr(v.service)}</option>)}</select></Field>
          <Detail label={tr('Total')}>{money(selected.reduce((total,p)=>total+Math.round(Number(p.price)*100)*Number(cart[p.id]),0)/100)}</Detail>
          {missingRx && <p role="status">{tr('Select a pet with a valid prescription for each prescription product.')}</p>}
          {invalidQuantity && <p role="status">{tr('Requested quantity is not available.')}</p>}
          <Button tone="primary" disabled={missingRx||invalidQuantity} onClick={order}>{tr('Place order')}</Button>
        </Card>}
      </>}
      {tab==='Orders' && <>
        {!orders.length && <Card>{tr('No orders yet.')}</Card>}
        {orders.map(o=>{
          const pay = receipts.find(p=>p.order===o.id)
          const step = steps[o.status]
          const pendingOnline = pay?.method==='online' && pay.status==='pending' && ['stripe','halyk'].includes(pay.provider)
          return <Card key={o.id}>
            <h2>{o.items.map(i=>i.product_name+' × '+i.quantity).join(', ')}</h2><Badge>{tr(o.status)}</Badge>
            {o.pet && <Detail label={tr('Pet')}>{pets.find(p=>p.id===o.pet)?.name || o.pet}</Detail>}
            {o.appointment && <Detail label={tr('Appointment')}>#{o.appointment}</Detail>}
            <Detail label={tr('Total')}>{money(o.total_amount)}</Detail>
            {staff && step && <Button onClick={()=>run(()=>send('orders/'+o.id+'/'+step[0]+'/'))}>{tr(step[1])}</Button>}
            {step && <Button onClick={()=>run(()=>send('orders/'+o.id+'/cancel/'))}>{tr('Cancel order')}</Button>}
            {!staff && o.status!=='cancelled' && Number(o.total_amount)>0 && (!pay || pendingOnline || (pay.status==='pending' && pay.method==='on_site')) &&
              <CardPay target={{order:o.id}} pending={pendingOnline} provider={pay?.provider} onPaid={reload}/>}
            {pay && <Detail label={tr('Payment')}>{tr(pay.status)}</Detail>}
            {!staff && !pay && o.status!=='cancelled' && Number(o.total_amount)>0 && <Button onClick={()=>run(()=>request('payments/',{
              method:'POST',extraHeaders:{'Idempotency-Key':'order-'+o.id},body:{order:o.id,method:'on_site'}
            }))}>{tr('Pay at the clinic')}</Button>}
          </Card>
        })}
      </>}
      {tab==='Prescriptions' && <>
        {staff && <Card><h2>{tr('Issue prescription')}</h2><form className="stack" onSubmit={prescribe}>
          <Field label={tr('Pet')}><select name="pet" required>{petOptions}</select></Field>
          <Field label={tr('Product')}><select name="product" defaultValue=""><option value="">—</option>{activeProducts.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
          <Field label={tr('Notes')} name="note"/><Field label={tr('Expires')} type="datetime-local" name="expiry" required/>
          <Button type="submit" disabled={!pets.length}>{tr('Issue prescription')}</Button>
        </form></Card>}
        {!rx.length && <Card>{tr('No prescriptions yet.')}</Card>}
        {rx.map(r=><Card key={r.id}>
          <h2>{products.find(p=>p.id===r.product)?.name || tr('Prescription')}</h2>
          <Detail label={tr('Pet')}>{pets.find(p=>p.id===r.pet)?.name}</Detail><p>{r.note}</p>
          <small>{tr('Expires')} · {new Date(r.expires_at).toLocaleString(language)}</small>
        </Card>)}
      </>}
      {tab==='Payments' && <PharmacyPayments payments={receipts} staff={staff} admin={admin} clinic={clinic} run={run}/>}
      {tab==='Inventory' && admin && <PharmacyInventory clinic={clinic} products={products} categories={categories} stock={stock} run={run} busy={busy}/>}
    </fieldset>
  </>
}
