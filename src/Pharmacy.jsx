import React, { useCallback, useEffect, useState } from 'react'
import { list, request } from './api'
import { usePreferences } from './Preferences'
import { Button, Badge, Card, Detail, ErrorText, Field, Title, useApp } from './ui'
import { money } from './Payment'
import CardPay, { HalykDemo } from './CardPay'

const steps = { pending: ['confirm','Confirm order'], confirmed: ['ready','Ready for pickup'], ready: ['pickup','Confirm collection'] }

export default function Pharmacy() {
  const { clinic, pets, user } = useApp()
  const { tr } = usePreferences()
  const staff = user.role === 'staff', admin = user.apiRole === 'admin'
  const [data, setData] = useState(null), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const [tab, setTab] = useState(() => ({ orders: 'Orders', payments: 'Payments' })[new URLSearchParams(location.search).get('tab')] || 'Products'), [cart, setCart] = useState({}), [pet, setPet] = useState('')
  const reload = useCallback(async () => {
    const [products, orders, rx, payments, categories, stock] = await Promise.all([
      list('products/?clinic='+clinic.id), list('orders/'), list('prescriptions/'), list('payments/'), list('product-categories/'), admin ? list('stock/') : []
    ])
    setData({ products, orders: orders.filter(x=>x.clinic===clinic.id), rx:rx.filter(x=>x.clinic===clinic.id), payments, categories:categories.filter(x=>x.clinic===clinic.id), stock })
  }, [clinic.id, admin])
  useEffect(()=>{reload().catch(e=>setError(e.message))},[reload])
  async function act(fn) {
    setBusy(true); setError('')
    try { await fn(); await reload() } catch(e) { setError(e.message) } finally { setBusy(false) }
  }
  const send=(path,body,method='POST')=>request(path,{method,body})
  function form(fn) { return e=>{e.preventDefault(); const form=e.currentTarget; const values=Object.fromEntries(new FormData(form)); act(async()=>{await fn(values); form.reset()})} }
  const tabs=['Products','Orders','Prescriptions','Payments',...(admin?['Inventory']:[])]
  if(!data) return <Card><Title>{tr('Pharmacy')}</Title><ErrorText message={error}/><Button onClick={()=>act(reload)}>{tr('Refresh')}</Button></Card>
  const { products, orders, rx, payments, categories, stock } = data
  const selection = products.filter(p=>Number(cart[p.id])>0)
  const options=products.map(p=><option key={p.id} value={p.id}>{p.name}</option>)
  const petOptions=pets.map(p=><option key={p.id} value={p.id}>{p.name}</option>)
  return <><Title sub={clinic.name}>{tr('Pharmacy')}</Title><div className="row filters">{tabs.map(t=><Button key={t} aria-pressed={tab===t} onClick={()=>setTab(t)}>{tr(t)}</Button>)}<Button disabled={busy} onClick={()=>act(reload)}>{tr('Refresh')}</Button></div>
    <ErrorText message={error}/><fieldset disabled={busy} className="shop-panel">
    {tab==='Products' && <><div className="service-grid">{products.filter(p=>p.is_active).map(p=><Card key={p.id}><h2>{p.name}</h2><p>{p.description}</p><Detail label={tr('Price')}>{money(p.price)}</Detail><Detail label={tr('In stock')}>{p.quantity}</Detail>{p.requires_prescription&&<Badge>{tr('Prescription required')}</Badge>}{!staff&&<Field label={tr('Quantity')} type="number" min="0" max={p.quantity} step="1" value={cart[p.id]??0} onChange={e=>setCart({...cart,[p.id]:e.target.value})}/>}</Card>)}</div>
    {!products.some(p=>p.is_active)&&<Card>{tr('No products in the catalogue yet.')}</Card>}
    {!staff&&selection.length>0&&<Card><h2>{tr('Order for clinic pickup')}</h2><Field label={tr('Pet')}><select value={pet} onChange={e=>setPet(e.target.value)}><option value="">—</option>{petOptions}</select></Field><Detail label={tr('Total')}>{money(selection.reduce((s,p)=>s+Number(cart[p.id])*Number(p.price),0))}</Detail><Button tone="primary" onClick={()=>act(async()=>{await send('orders/',{clinic:clinic.id,...(pet?{pet}:{}),items:selection.map(p=>({product:p.id,quantity:Number(cart[p.id])}))});setCart({});setTab('Orders')})}>{tr('Place order')}</Button></Card>}</>}
    {tab==='Orders'&&<>{!orders.length&&<Card>{tr('No orders yet.')}</Card>}{orders.map(o=>{
      const pay=payments.find(p=>p.order===o.id), step=steps[o.status]
      return <Card key={o.id}><h2>{o.items.map(i=>i.product_name+' × '+i.quantity).join(', ')}</h2><Badge>{tr(o.status)}</Badge><Detail label={tr('Total')}>{money(o.total_amount)}</Detail>
      {staff&&step&&<Button onClick={()=>act(()=>send('orders/'+o.id+'/'+step[0]+'/'))}>{tr(step[1])}</Button>}
      {['pending','confirmed','ready'].includes(o.status)&&<Button onClick={()=>act(()=>send('orders/'+o.id+'/cancel/'))}>{tr('Cancel order')}</Button>}
      {!staff && o.status!=='cancelled' && Number(o.total_amount)>0 && (!pay || (pay.status === 'pending' && (pay.method === 'on_site' || pay.provider === 'stripe'))) && <CardPay target={{order:o.id}} pending={pay?.provider === 'stripe' && pay.method === 'online'} onPaid={reload} />}
      {pay&&<Detail label={tr('Payment')}>{tr(pay.status)}</Detail>}
      {!staff&&!pay&&o.status!=='cancelled'&&<Button onClick={()=>act(()=>request('payments/',{method:'POST',extraHeaders:{'Idempotency-Key':'order-'+o.id},body:{order:o.id,method:'on_site'}}))}>{tr('Pay at the clinic')}</Button>}</Card>})}</>}
    {tab==='Prescriptions'&&<>{staff&&<Card><h2>{tr('Issue prescription')}</h2><form className="stack" onSubmit={form(v=>send('prescriptions/',{clinic:clinic.id,pet:v.pet,product:Number(v.product),note:v.note,expires_at:new Date(v.expiry).toISOString()}))}>
      <Field label={tr('Pet')}><select name="pet" required>{petOptions}</select></Field><Field label={tr('Product')}><select name="product" required>{options}</select></Field><Field label={tr('Notes')} name="note"/><Field label={tr('Expires')} name="expiry" type="datetime-local" required/><Button type="submit">{tr('Issue prescription')}</Button></form></Card>}
      {!rx.length&&<Card>{tr('No prescriptions yet.')}</Card>}{rx.map(r=><Card key={r.id}><h2>{products.find(p=>p.id===r.product)?.name||tr('Prescription')}</h2><Detail label={tr('Pet')}>{pets.find(p=>p.id===r.pet)?.name||'—'}</Detail><p>{r.note}</p><small>{tr('Expires')} · {new Date(r.expires_at).toLocaleDateString()}</small></Card>)}</>}
    {tab==='Payments'&&<>{!staff && !clinic.card_checkout_enabled && <Card><HalykDemo/></Card>}{!payments.length&&<Card>{tr('No payments yet.')}</Card>}{payments.map(p=><Card key={p.id}><h2>{money(p.amount)}</h2><Detail label={tr('Status')}>{tr(p.status)}</Detail><small>{p.order?tr('Order'):tr('Appointment')} · {p.order||p.appointment}</small>
      {staff&&p.method==='on_site'&&p.status==='pending'&&<Button onClick={()=>act(()=>send('payments/'+p.id+'/mark-paid/'))}>{tr('Confirm payment received')}</Button>}
      {admin&&p.status==='paid'&&!p.refunds.some(r=>r.status==='pending')&&<form className="row" onSubmit={form(v=>request('payments/'+p.id+'/refund/', {
        method:'POST', extraHeaders:{'Idempotency-Key':'refund-'+p.id+'-'+p.refunds.length+'-'+Number(v.amount).toFixed(2)},body:{amount:v.amount}
      }))}><Field name="amount" label={tr('Refund amount')} type="number" min=".01" step=".01" max={(Number(p.amount) - p.refunds.filter(r=>r.status==='succeeded').reduce((total,r)=>total+Number(r.amount),0)).toFixed(2)} required/><Button type="submit">{tr('Record refund')}</Button></form>}
      {p.refunds.map(r=><div key={r.id}><small>{tr('Refund')} · {money(r.amount)} · {tr(r.status || 'succeeded')}</small>
        {admin && r.status === 'pending' && <Button onClick={()=>act(()=>send('payments/'+p.id+'/refunds/'+r.id+'/sync/'))}>{tr('Check refund status')}</Button>}</div>)}</Card>)}</>}
    {tab==='Inventory'&&admin&&<div className="halves"><Card><h2>{tr('Add category')}</h2><form className="stack" onSubmit={form(v=>send('product-categories/',{clinic:clinic.id,name:v.name}))}><Field name="name" label={tr('Name')} required/><Button type="submit">{tr('Add category')}</Button></form></Card>
      <Card><h2>{tr('Add product')}</h2><form className="stack" onSubmit={form(v=>send('products/',{clinic:clinic.id,name:v.name,sku:v.sku,price:v.price,description:v.description,category:v.category||null,requires_prescription:v.rx==='on'}))}><Field name="name" label={tr('Name')} required/><Field name="sku" label="SKU" required/><Field name="price" label={tr('Price')} type="number" min="0" step=".01" required/><Field name="description" label={tr('Description')}/><Field label={tr('Category')}><select name="category"><option value="">—</option>{categories.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field><label><input type="checkbox" name="rx"/> {tr('Prescription required')}</label><Button type="submit">{tr('Add product')}</Button></form></Card>
      {products.map(p=><Card key={p.id}><h2>{p.name}</h2><form className="stack" onSubmit={form(v=>{const row=stock.find(s=>s.product===p.id);return send(row?'stock/'+row.id+'/':'stock/',{product:p.id,quantity:Number(v.quantity)},row?'PATCH':'POST')})}><Field name="quantity" label={tr('In stock')} type="number" min="0" defaultValue={p.quantity} required/><Button type="submit">{tr('Save stock')}</Button></form><form className="stack" onSubmit={form(v=>send('products/'+p.id+'/',{price:v.price,is_active:v.active==='on'},'PATCH'))}><Field name="price" label={tr('Price')} defaultValue={p.price} type="number" min="0" step=".01" required/><label><input name="active" type="checkbox" defaultChecked={p.is_active}/> {tr('Available')}</label><Button type="submit">{tr('Save product')}</Button></form></Card>)}</div>}
    </fieldset></>
}
