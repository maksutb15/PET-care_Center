import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { session, setSession, openUpdates, notifyUpdates } from '../src/browserSession.js'
import { shiftDay, localDay, visitTiming } from '../src/data.js'
import { petChoices } from '../src/petChoices.js'

test('Storage unavailable: login and logout still work in memory', () => {
  const account = {token:'test',user:{id:1}}
  setSession(account)
  assert.deepEqual(session(),account)
  setSession(null)
  assert.equal(session(),null)
})
test('Broken stored session does not crash login', () => {
  globalThis.sessionStorage = {removeItem(){},getItem(){return '{'}}
  try {
    setSession(null)
    assert.equal(session(),null)
  } finally {delete globalThis.sessionStorage}
})
test('Blocked notifications cannot invalidate a saved booking', () => {
  const original = globalThis.BroadcastChannel
  try {
    globalThis.BroadcastChannel = class {constructor(){throw Error('blocked')}}
    assert.equal(openUpdates(),null)
    assert.doesNotThrow(notifyUpdates)
    globalThis.BroadcastChannel = class {postMessage(){throw Error('blocked')} close(){}}
    assert.doesNotThrow(notifyUpdates)
  } finally {globalThis.BroadcastChannel = original}
})
test('Calendar respects clinic midnight and leap day',()=>{
  assert.equal(localDay('Asia/Almaty', new Date('2026-12-31T19:30:00Z')),'2027-01-01')
  assert.equal(shiftDay('2028-02-28',1),'2028-02-29')
  assert.equal(visitTiming({status:'Confirmed',startsAt:'2024-01-01T00:00:00Z'},Date.UTC(2026,0,1)),'Scheduled time has passed')
})
test('Pets with the same name and short ID have distinct labels',()=>{
  const pets=['12345678a','12345678b'].map(id=>({id,name:'Milo'}))
  const labels=petChoices(pets,x=>x,x=>x)
  assert.notEqual(...pets.map(p=>labels.get(p.id).label))
})

const server=await createServer({server:{middlewareMode:true,hmr:false,watch:null},appType:'custom',optimizeDeps:{noDiscovery:true}})
after(()=>server.close())
const {Status,Booking}=await server.ssrLoadModule('/src/Booking.jsx')
const {AppContext}=await server.ssrLoadModule('/src/ui.jsx')
const {PreferencesProvider}=await server.ssrLoadModule('/src/Preferences.jsx')
globalThis.window={matchMedia:()=>({matches:false})}
globalThis.localStorage={getItem:key=>key==='petcare.language'?'en':null}
after(()=>{delete globalThis.window;delete globalThis.localStorage})
const h=React.createElement
const pet={id:'p1',name:'Milo',species:'Dog'}
const clinic={id:1,timezone:'Asia/Almaty'}
const state={user:{role:'owner'},today:'2027-01-04',clinic,pets:[pet],petFor:()=>pet,catalogue:[{id:1,name:'Exam',price:'0',minutes:30}]}
const draw=(view,changes={})=>renderToStaticMarkup(h(PreferencesProvider,null,h(AppContext.Provider,{value:{...state,...changes}},view)))
for(const future of [false,true]) test('Owner pickup button, future='+future,()=>{
  const visit={id:'1',petId:'p1',date:'2027-01-04',time:'10:00',service:'Exam',price:'0',status:'Confirmed',startsAt:new Date(Date.now()+(future?1:-1)*86400000).toISOString()}
  assert.equal(draw(h(Status,{visit})).includes('Request pickup &amp; return'),future)
})
test('Booking screen handles missing pets and services',()=>{
  assert.match(draw(h(Booking),{pets:[]}),/Add pet/)
  assert.match(draw(h(Booking),{catalogue:[]}),/Booking unavailable/)
  assert.match(draw(h(Booking)),/Milo/)
})


test('Owner sees a direct request and the accepted vehicle on the same visit', () => {
  const visit = {id:'1',petId:'p1',date:'2027-01-04',time:'10:00',service:'Exam',price:'0',
    status:'Confirmed', startsAt:'2027-01-04T05:00:00Z'}
  const transport = {id:3, status:'Requested', ownerSelected:true, driverId:2, driver:'Jordan Demo',
    pickup:'Demo Street', driverDetails:{vehicle_model:'Demo car',vehicle_color:'Blue'}}
  const render = () => draw(h(Status,{visit:{...visit,transport}}))
  assert.match(render(),/Waiting for the driver’s response/)
  assert.doesNotMatch(render(),/Driver phone|License plate|Awaiting clinic review/)
  transport.status = 'Confirmed'
  Object.assign(transport.driverDetails,{phone:'0000000000',license_plate:'TEST101'})
  assert.match(render(),/TEST101/)
  assert.match(render(),/0000000000/)
  assert.match(render(),/Demo car/)
  transport.status = 'Rejected'
  transport.reason = 'Vehicle unavailable'
  assert.match(render(),/Vehicle unavailable/)
})

test('Booking offers a driver picker with transport enabled', () => {
  const draft = {startsAt:'2027-01-04T05:00:00Z',time:'10:00'}
  const form = draw(h(Booking,{transport:true}),{draft})
  assert.match(form,/Which driver would you like to choose/)
  assert.match(form,/name="driver_id"/)
  assert.doesNotMatch(draw(h(Booking,{transport:true}),{draft:{...draft,withTransport:false}}),/name="driver_id"/)
})
