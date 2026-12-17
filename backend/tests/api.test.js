import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { openDb } from '../src/config/db.js'
import { createApp } from '../src/app.js'
import { catalog, resolveLine } from '../src/services/catalog.js'

let server, base, cookie, staffCookie
const PW = 'test-only-password'
const call = async (method, path, body, { as = cookie, headers = {} } = {}) => {
  const res = await fetch(base + path, {
    method, headers: { 'Content-Type': 'application/json', 'X-CRM': '1', ...(as ? { Cookie: as } : {}), ...headers }, body: body && JSON.stringify(body),
  })
  const t = await res.text()
  let data
  try { data = JSON.parse(t) } catch { data = t }
  return { status: res.status, data, res, cookie: res.headers.get('set-cookie')?.split(';')[0] }
}
const key = () => crypto.randomUUID()
const web = (o = {}) => ({
  clientKey: key(), payment: 'upi', promo: null, expectedTotal: 660, items: [{ slug: 'karupatti-mysore-pak', variantId: '250g', packId: 'basic', qty: 1 }],
  customer: { firstName: 'Meena', lastName: 'R', phone: '+91 98765 43210', email: 'meena@example.com', address: '1 Car St', city: 'Madurai', state: 'Tamil Nadu', pin: '625001' }, ...o,
})
const shop = (o = {}) => ({
  clientKey: key(), channel: 'walk-in', customer_name: 'Arun', phone: '', fulfilment: 'pickup', discount: 0, shipping: 0,
  items: [{ slug: 'thattai', variant_id: '200g', pack_id: 'basic', unit_price: 180, qty: 2 }, { name: 'Loose karupatti 1 kg', unit_price: 400, qty: 1 }], ...o,
})

before(async () => {
  const app = createApp({ db: await openDb(process.env.TEST_DB || ':memory:'), setupCode: 'abc123', origins: ['http://shop.test'], limits: false })
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://localhost:${server.address().port}/api`
})
after(() => server.close())

test('setup needs the code and only works once', async () => {
  const b = { name: 'Owner', email: 'owner@example.com', password: PW }
  assert.equal((await call('POST', '/crm/setup', { ...b, code: 'wrong' })).status, 400)
  const r = await call('POST', '/crm/setup', { ...b, code: 'abc123' })
  assert.equal(r.status, 200)
  cookie = r.cookie
  assert.equal((await call('POST', '/crm/setup', { ...b, code: 'abc123' })).status, 409)
})
test('nothing is readable without signing in, and cross-site writes are blocked', async () => {
  for (const p of ['/crm/orders', '/crm/orders.csv', '/crm/customers', '/crm/dashboard', '/crm/users', '/crm/catalog']) assert.equal((await call('GET', p, null, { as: '' })).status, 401, p)
  assert.equal((await call('POST', '/crm/orders', shop(), { headers: { 'X-CRM': '' } })).status, 403)
  assert.equal((await call('POST', '/crm/login', { email: 'owner@example.com', password: 'nope' }, { as: '' })).status, 401)
})
test('website order: saved once, priced by the server', async () => {
  const o = web()
  const a = await call('POST', '/store/orders', o, { as: '' })
  assert.equal(a.status, 201)
  assert.equal(a.data.total, 660)
  assert.equal((await call('POST', '/store/orders', o, { as: '' })).data.number, a.data.number)
  assert.equal((await call('GET', '/crm/orders?source=website')).data.count, 1)
  const [n] = (await call('GET', '/crm/new-count')).data.newest
  assert.deepEqual([n.number, n.customer_name, n.total], [a.data.number, 'Meena R', 660])
  assert.equal((await call('POST', '/store/orders', web({ expectedTotal: 1 }), { as: '' })).status, 409)
  assert.equal((await call('POST', '/store/orders', web({ items: [{ slug: 'nope', variantId: 'x', qty: 1 }] }), { as: '' })).status, 400)
  for (const qty of [0, -1, 1.5, '2']) assert.equal((await call('POST', '/store/orders', web({ items: [{ ...web().items[0], qty }] }), { as: '' })).status, 400)
})
test('website order: promo, free shipping and the cash-on-delivery limit', async () => {
  const items = [{ slug: 'signature-hamper', variantId: 'std', packId: 'premium', qty: 2 }] // (1850+120)*2
  assert.equal((await call('POST', '/store/orders', web({ items, promo: 'PALM10', expectedTotal: 3546 }), { as: '' })).status, 201)
  assert.equal((await call('POST', '/store/orders', web({ items, expectedTotal: 3940, payment: 'cod' }), { as: '' })).status, 400)
  assert.equal((await call('POST', '/store/orders', web({ promo: 'constructor' }), { as: '' })).status, 201)
})
test('only the website may call the store address from a browser', async () => {
  const h = async (o) => (await call('POST', '/store/orders', web(), { as: '', headers: { Origin: o } })).res.headers.get('access-control-allow-origin')
  assert.equal(await h('http://shop.test'), 'http://shop.test')
  assert.equal(await h('http://evil.test'), null)
})
test('a website order cannot overwrite a saved customer', async () => {
  await call('POST', '/crm/orders', shop({ customer_name: 'Lakshmi', phone: '9000000001' }))
  await call('POST', '/store/orders', web({ customer: { ...web().customer, firstName: 'Fake', phone: '9000000001' } }), { as: '' })
  const c = (await call('GET', '/crm/customers?q=9000000001')).data.rows
  assert.equal(c.length, 1)
  assert.equal(c[0].name, 'Lakshmi')
  assert.equal(c[0].orders, 2)
  assert.equal(c[0].pin, '625001')
})
test('offline order: create, pay in parts, refund limits', async () => {
  const { status, data: o } = await call('POST', '/crm/orders', shop({ discount: 60, paid_amount: 200, paid_method: 'cash' }))
  assert.equal(status, 201)
  assert.deepEqual([o.total, o.paid, o.source, o.status], [700, 200, 'offline', 'confirmed'])
  assert.ok((await call('GET', '/crm/new-count')).data.newest.every((x) => x.id !== o.id)) // no sound for what staff enter themselves
  const pay = (amount) => call('POST', `/crm/orders/${o.id}/payments`, { amount, method: 'upi' })
  assert.equal((await pay(501)).status, 400)
  assert.equal((await pay(500)).data.paid, 700)
  assert.equal((await pay(1)).status, 400)
  assert.equal((await pay(-701)).status, 400)
  assert.equal((await pay(-100)).data.paid, 600)
})
test('offline order: a bad payment saves nothing', async () => {
  const n = (await call('GET', '/crm/orders')).data.count
  assert.equal((await call('POST', '/crm/orders', shop({ paid_amount: 99999, paid_method: 'cash' }))).status, 400)
  assert.equal((await call('GET', '/crm/orders')).data.count, n)
})
test('offline order: validation', async () => {
  assert.ok((await call('POST', '/crm/orders', shop({ fulfilment: 'delivery' }))).data.fields.address)
  assert.ok((await call('POST', '/crm/orders', shop({ order_date: '2999-01-01' }))).data.fields.order_date)
  assert.ok((await call('POST', '/crm/orders', shop({ discount: 9999 }))).data.fields.discount)
  assert.ok((await call('POST', '/crm/orders', shop({ items: [] }))).data.fields.items)
  assert.equal((await call('POST', '/crm/orders', shop({ order_date: '2026-01-15' }))).data.day, '2026-01-15')
})
test('status, editing and edit conflicts', async () => {
  const { data: o } = await call('POST', '/crm/orders', shop())
  const edit = { ...shop(), version: o.version, customer_name: 'Arun K' }
  assert.equal((await call('PUT', `/crm/orders/${o.id}`, edit)).data.customer_name, 'Arun K')
  assert.equal((await call('PUT', `/crm/orders/${o.id}`, edit)).status, 409)
  assert.equal((await call('POST', `/crm/orders/${o.id}/status`, { status: 'dispatched' })).status, 400)
  const c = (await call('POST', `/crm/orders/${o.id}/status`, { status: 'cancelled', reason: 'Changed mind' })).data
  assert.equal(c.cancel_reason, 'Changed mind')
  assert.equal((await call('PUT', `/crm/orders/${o.id}`, { ...edit, version: c.version })).status, 409)
  assert.equal((await call('POST', `/crm/orders/${o.id}/status`, { status: 'confirmed' })).data.cancel_reason, '')
})
test('editing a website order keeps its source and date', async () => {
  const o = (await call('GET', '/crm/orders?source=website')).data.rows[0]
  const full = (await call('GET', `/crm/orders/${o.id}`)).data
  const e = (await call('PUT', `/crm/orders/${o.id}`, { ...full, staff_note: 'Call first' })).data
  assert.deepEqual([e.source, e.placed_at, e.total, e.items.length], ['website', full.placed_at, full.total, full.items.length])
})
test('a cake hidden in the CRM can still be ordered on the website', () => {
  assert.equal(catalog.products.find((p) => p.slug === 'karupatti-plum-cake').hidden, true)
  assert.equal(resolveLine({ slug: 'karupatti-plum-cake', variantId: '500g' }).unit_price, 650)
  assert.equal(resolveLine({ slug: 'palm-jaggery-plum-cake-egg', variantId: '250g' }).unit_price, 299)
})
test('lists, csv and dashboard agree', async () => {
  const a = (await call('GET', '/crm/orders')).data
  const w = (await call('GET', '/crm/orders?source=website')).data
  const o = (await call('GET', '/crm/orders?source=offline')).data
  assert.equal(a.count, w.count + o.count)
  assert.equal((await call('GET', '/crm/orders?q=%25')).data.count, 0)
  assert.equal((await call('GET', '/crm/orders?q=TPS-1001')).data.count, 1)
  await call('POST', '/crm/orders', shop({ customer_name: '=HYPERLINK("x")' }))
  const csv = (await call('GET', '/crm/orders.csv')).data
  assert.match(csv, /"'=HYPERLINK/)
  const d = (await call('GET', '/crm/dashboard')).data
  assert.equal(d.today.website.sales, w.sum)
  assert.equal(d.days.length, 14)
})
test('staff cannot manage the team; a switched-off login stops at once', async () => {
  await call('POST', '/crm/users', { name: 'Staff', email: 'staff@example.com', password: PW, role: 'staff' })
  staffCookie = (await call('POST', '/crm/login', { email: 'STAFF@example.com', password: PW }, { as: '' })).cookie
  assert.equal((await call('GET', '/crm/orders', null, { as: staffCookie })).status, 200)
  assert.equal((await call('GET', '/crm/users', null, { as: staffCookie })).status, 403)
  assert.equal((await call('PUT', '/crm/users/1', { active: false }, { as: staffCookie })).status, 403)
  assert.equal((await call('PUT', '/crm/users/1', { active: false })).status, 400)
  const list = (await call('PUT', '/crm/users/2', { active: false })).data
  assert.ok(list.every((u) => !('password_hash' in u)))
  assert.equal((await call('GET', '/crm/orders', null, { as: staffCookie })).status, 401)
})
test('an owner can delete a person; their name stays on past work and the email is free again', async () => {
  const person = { name: 'Rohoni', email: 'rohoni@example.com', password: PW, role: 'owner' }
  const added = (await call('POST', '/crm/users', person)).data.find((u) => u.email === person.email)
  const theirs = (await call('POST', '/crm/login', { email: person.email, password: PW }, { as: '' })).cookie
  const o = (await call('POST', '/crm/orders', shop(), { as: theirs })).data
  await call('POST', '/crm/users', { ...person, email: 'helper@example.com', role: 'staff' })
  const helper = (await call('POST', '/crm/login', { email: 'helper@example.com', password: PW }, { as: '' })).cookie
  assert.equal((await call('DELETE', `/crm/users/${added.id}`, null, { as: helper })).status, 403)
  assert.equal((await call('DELETE', '/crm/users/1')).status, 400) // not yourself

  const left = await call('DELETE', `/crm/users/${added.id}`)
  assert.equal(left.status, 200)
  assert.ok(left.data.every((u) => u.id !== added.id))
  assert.equal((await call('GET', '/crm/orders', null, { as: theirs })).status, 401)
  assert.equal((await call('POST', '/crm/login', { email: person.email, password: PW }, { as: '' })).status, 401)
  assert.equal((await call('PUT', `/crm/users/${added.id}`, { active: true })).status, 404)
  assert.equal((await call('DELETE', `/crm/users/${added.id}`)).status, 404)
  assert.ok((await call('GET', `/crm/orders/${o.id}`)).data.events.some((e) => e.user === 'Rohoni'))
  assert.equal((await call('POST', '/crm/users', person)).status, 201)
})
test('a role can be changed, and the activity list shows who did what', async () => {
  const list = async (q = '', as = cookie) => call('GET', `/crm/activity${q}`, null, { as })
  const add = async (name, role) => (await call('POST', '/crm/users', { name, email: `${name}@example.com`, password: PW, role })).data.find((u) => u.name === name)
  const login = async (name) => (await call('POST', '/crm/login', { email: `${name}@example.com`, password: PW }, { as: '' })).cookie
  const asha = await add('Asha', 'owner')
  const first = await login('Asha')
  assert.equal((await call('PUT', '/crm/users/1', { role: 'staff' })).status, 400) // not yourself
  assert.equal((await call('PUT', `/crm/users/${asha.id}`, { role: 'boss' })).status, 400)
  assert.equal((await call('PUT', `/crm/users/${asha.id}`, { role: 'staff' })).data.find((u) => u.id === asha.id).role, 'staff')
  assert.equal((await call('GET', '/crm/session', null, { as: first })).data.user, null) // signed out
  const staff = await login('Asha')
  assert.equal((await call('PUT', '/crm/users/1', { role: 'staff' }, { as: staff })).status, 403)
  assert.equal((await list('', staff)).status, 403)

  const o = (await call('POST', '/crm/orders', shop(), { as: staff })).data
  const quote = { clientKey: key(), to: 'Meena', date: '2026-12-20', gst_rate: '5', items: [{ name: 'Laddu', qty: 1, unit_price: 100 }] }
  const q = (await call('POST', '/crm/quotations', quote, { as: staff })).data
  const e = (await call('PUT', `/crm/quotations/${q.id}`, { ...q, gst_rate: '', version: q.version }, { as: staff })).data
  await call('PUT', `/crm/quotations/${q.id}`, { ...e, gst_rate: '' }, { as: staff }) // nothing changed, so nothing to list
  const i = (await call('POST', '/crm/invoices', { clientKey: key(), name: 'Meena', state: 'Tamil Nadu', quotation_id: q.id, items: [{ name: 'Laddu', qty: 1, unit_price: 100 }] }, { as: staff })).data
  await call('POST', `/crm/invoices/${i.id}/cancel`, null, { as: staff })
  await call('DELETE', `/crm/quotations/${q.id}`, null, { as: staff })
  const mine = (await list(`?person=${asha.id}`)).data
  assert.deepEqual(mine.rows.map((r) => [r.subject, r.text, r.link, r.user]), [
    ['', `Quotation ${q.number} deleted (Meena, ₹100)`, '', 'Asha'],
    ['', `Invoice ${i.invoice.number} cancelled`, `/invoices/${i.id}`, 'Asha'],
    ['', `Invoice ${i.invoice.number} created (Meena, ₹100) from quotation ${q.number}`, `/invoices/${i.id}`, 'Asha'],
    ['', `Quotation ${q.number} edited: GST. Total changed from ₹105 to ₹100`, `/quotations/${q.id}`, 'Asha'],
    ['', `Quotation ${q.number} created (Meena, ₹105)`, `/quotations/${q.id}`, 'Asha'],
    [o.number, 'Marked as Preparing', `/orders/${o.id}`, 'Asha'], [o.number, 'Order entered', `/orders/${o.id}`, 'Asha'],
  ])

  await call('PUT', '/crm/invoice-settings', { name: 'The Palm Story', state: 'Tamil Nadu', bank: { name: 'A', number: '123456789012', ifsc: 'HDFC0001234' } })
  const changed = (await list('?q=details changed')).data.rows[0].text
  assert.equal(changed, 'Invoice details changed: bank account') // not the number itself
  await call('DELETE', `/crm/users/${asha.id}`)
  const all = (await list()).data
  assert.deepEqual(all.rows.slice(0, 1).map((r) => r.text), ['Asha deleted from the team'])
  assert.ok(all.people.find((u) => u.name === 'Asha').deleted)
  assert.equal((await list(`?person=${asha.id}`)).data.count, 7)
  assert.ok((await list('?person=website')).data.rows.every((r) => r.user === null && r.subject))
  assert.ok((await list('?q=from Owner to Staff')).data.count === 1)
  assert.equal((await list('?from=2999-01-01')).data.count, 0)
  assert.equal((await list('?to=2020-01-01')).data.count, 0)
})
