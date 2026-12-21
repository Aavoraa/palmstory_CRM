import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { openDb } from '../src/config/db.js'
import { createApp } from '../src/app.js'
import { DEFAULTS } from '../src/services/quotations.js'

let server, base, cookie = ''
const call = async (method, path, body, as = cookie) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-CRM': '1', Cookie: as }, body: body && JSON.stringify(body) })
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] }
}
const quote = (o = {}) => ({
  clientKey: crypto.randomUUID(), to: 'Arun', company: 'Arun Stores', address: '1 Car St', phone: '9000000001', date: '2026-12-20', gst_rate: '5', contact: '+91 90039 81546',
  terms: [DEFAULTS.terms[1], '  ', ' My own  term '], items: [{ name: 'Karupatti Laddu', unit: 'kg', qty: 2.5, unit_price: 901 }], ...o,
})

before(async () => {
  const app = createApp({ db: await openDb(process.env.TEST_DB || ':memory:'), setupCode: 'abc123', limits: false })
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://localhost:${server.address().port}/api/crm`
  cookie = (await call('POST', '/setup', { name: 'Owner', email: 'owner@example.com', password: 'test-only-password', code: 'abc123' })).cookie
})
after(() => server.close())

test('a quotation adds GST on top and is saved once', async () => {
  assert.equal((await call('GET', '/quotations/defaults')).data.terms.length, 5)
  assert.equal((await call('GET', '/quotations', null, '')).status, 401)
  const b = quote()
  const a = await call('POST', '/quotations', b)
  assert.equal(a.status, 201)
  assert.equal(a.data.number, 'QT-1001')
  // 2.5 x 901 = 2252.5, rounded to 2253; 5% is 112.65
  assert.deepEqual([a.data.subtotal, a.data.gst, a.data.round_off, a.data.total], [2253, 11265, 35, 236600])
  assert.deepEqual(a.data.terms, [DEFAULTS.terms[1], 'My own term'])
  assert.deepEqual((await call('POST', '/quotations', quote({ company: '', terms: [] }))).data.terms, [])
  assert.equal((await call('POST', '/quotations', b)).data.id, a.data.id)
  assert.equal((await call('GET', '/quotations?q=Arun Stores')).data.count, 1)
  assert.equal((await call('GET', '/quotations?q=%25')).data.count, 0)
})
test('mistakes are pointed out', async () => {
  const f = (await call('POST', '/quotations', quote({ to: '', company: '', phone: '12', date: 'x', gst_rate: '90', items: [{ name: '', qty: 0, unit_price: null }] }))).data.fields
  assert.deepEqual(Object.keys(f).sort(), ['date', 'gst_rate', 'name:0', 'phone', 'qty:0', 'to', 'unit_price:0'])
  assert.ok((await call('POST', '/quotations', quote({ items: [] }))).data.fields.items)
  const none = (await call('POST', '/quotations', quote({ to: '', gst_rate: '' }))).data
  assert.deepEqual([none.gst_rate, none.gst, none.round_off, none.total], [0, 0, 0, 225300])
})
test('a quotation becomes one invoice, and a cancelled one can be made again', async () => {
  await call('PUT', '/invoice-settings', { name: 'The Palm Story', address: '2 Main Rd', state: 'Tamil Nadu', gstin: '33ABCDE1234F1Z5' })
  const q = (await call('POST', '/quotations', quote())).data
  assert.equal(q.invoice, null)
  const body = () => ({ clientKey: crypto.randomUUID(), quotation_id: q.id, name: q.to, address: 'Madurai, Tamil Nadu 625001', state: 'Tamil Nadu', gst_rate: '5', gst_on_top: true, items: [{ name: 'Laddu', size: '1 kg', qty: 2, unit_price: 900 }] })
  const a = (await call('POST', '/invoices', body())).data
  assert.deepEqual(a.quotation, { id: q.id, number: q.number })
  assert.deepEqual(a.invoice.order.address, ['Madurai, Tamil Nadu 625001']) // the state is not repeated
  assert.equal(a.invoice.order.total, 1890)
  assert.equal((await call('GET', `/quotations/${q.id}`)).data.invoice.number, a.invoice.number)
  assert.equal((await call('GET', `/quotations?q=${q.number}`)).data.rows[0].invoice, a.invoice.number)
  assert.equal((await call('POST', '/invoices/preview', body())).status, 409)
  assert.equal((await call('POST', '/invoices', body())).status, 409)
  await call('POST', `/invoices/${a.id}/cancel`)
  assert.equal((await call('GET', `/quotations/${q.id}`)).data.invoice, null)
  const again = (await call('POST', '/invoices', body())).data
  await call('DELETE', `/quotations/${q.id}`)
  assert.ok(!(await call('GET', `/invoices/${again.id}`)).data.quotation)
  assert.equal((await call('POST', '/invoices', body())).status, 409)
})
test('a quotation can be edited and deleted, and its number is not reused', async () => {
  const a = (await call('POST', '/quotations', quote())).data
  const edit = { ...quote({ to: 'Meena' }), version: a.version }
  assert.equal((await call('PUT', `/quotations/${a.id}`, edit)).data.to, 'Meena')
  assert.equal((await call('PUT', `/quotations/${a.id}`, edit)).status, 409)
  assert.equal((await call('DELETE', `/quotations/${a.id}`)).status, 200)
  assert.equal((await call('GET', `/quotations/${a.id}`)).status, 404)
  assert.notEqual((await call('POST', '/quotations', quote())).data.number, a.number)
})

test('options to compare each get their own grand total', async () => {
  const items = [
    { name: 'Plum Cake Eggless', unit: '500 g', qty: 100, unit_price: 800, option: 7 },
    { name: 'Plum Cake Egg', unit: '500 g', qty: 100, unit_price: 600, option: 3 },
  ]
  const a = await call('POST', '/quotations', quote({ compare: true, gst_rate: '', items }))
  assert.equal(a.status, 201)
  assert.deepEqual(a.data.items.map((i) => [i.name, i.option]), [['Plum Cake Eggless', 1], ['Plum Cake Egg', 2]])
  assert.deepEqual(a.data.options.map((o) => o.total), [8000000, 6000000])
  assert.equal(a.data.total, 8000000)
  const row = (await call('GET', '/quotations?q=QT-' + (1000 + a.data.id))).data.rows[0]
  assert.ok(row.compare)
  // without compare, the option numbers are dropped
  const b = await call('POST', '/quotations', quote({ items }))
  assert.equal(b.data.options, undefined)
  assert.equal(b.data.items[0].option, undefined)
})
