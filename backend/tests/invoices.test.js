import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import Database from 'libsql'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb } from '../src/config/db.js'
import { createApp } from '../src/app.js'
import { financialYear, taxOn } from '../src/services/invoices.js'

let server, base, cookie = ''
const PW = 'test-only-password'
const call = async (method, path, body, as = cookie) => {
  const res = await fetch(base + path, { method, headers: { 'Content-Type': 'application/json', 'X-CRM': '1', Cookie: as }, body: body && JSON.stringify(body) })
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] }
}
const order = async (o = {}) => (await call('POST', '/orders', {
  clientKey: crypto.randomUUID(), channel: 'phone', customer_name: 'Arun', phone: '9000000001', fulfilment: 'delivery', address: '1 Car St', city: 'Madurai', state: 'tamilnadu', pin: '625001',
  discount: 0, shipping: 50, items: [{ name: 'Karupatti', unit_price: 500, qty: 2 }], ...o,
})).data
const details = { name: 'The Palm Story', address: '2 Main Rd, Chennai', state: 'Tamil Nadu', gstin: '', rates: {}, fssai: '' }
const GSTIN = '33ABCDE1234F1Z5'

before(async () => {
  const app = createApp({ db: await openDb(process.env.TEST_DB || ':memory:'), setupCode: 'abc123', limits: false })
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://localhost:${server.address().port}/api/crm`
  cookie = (await call('POST', '/setup', { name: 'Owner', email: 'owner@example.com', password: PW, code: 'abc123' })).cookie
})
after(() => server.close())

test('tax is worked out per rate and always adds back up', () => {
  const o = (total, ...values) => ({ items: values.map((v) => ({ unit_price: v, qty: 1 })), subtotal: values.reduce((a, b) => a + b, 0), total })
  assert.deepEqual(taxOn(o(1050, 1000), [5], true), [{ rate: 5, taxable: 100000, cgst: 2500, sgst: 2500, igst: 0 }])
  assert.deepEqual(taxOn(o(1050, 1000), [5], false), [{ rate: 5, taxable: 100000, cgst: 0, sgst: 0, igst: 5000 }])
  // two items share one rate; delivery of 230 is split 1050 : 1180
  assert.deepEqual(taxOn(o(2230, 500, 1180, 550), [5, 18, 5], true), [
    { rate: 5, taxable: 100000, cgst: 2500, sgst: 2500, igst: 0 }, { rate: 18, taxable: 100000, cgst: 9000, sgst: 9000, igst: 0 }])
  for (const total of [1, 33, 661, 99999]) {
    for (const same of [true, false]) {
      const sum = taxOn(o(total, 333, 100, 7), [18, 5, 0], same).reduce((s, x) => s + x.taxable + x.cgst + x.sgst + x.igst, 0)
      assert.equal(sum, total * 100)
    }
  }
  assert.equal(taxOn(o(50, 0, 0), [5, 18], false).reduce((s, x) => s + x.taxable + x.igst, 0), 5000) // free items, paid delivery
})
test('the financial year starts in April', () => {
  assert.equal(financialYear('2027-03-31'), '2627')
  assert.equal(financialYear('2027-04-01'), '2728')
})
test('an address is not needed, and only the owner may change them', async () => {
  const o = await order()
  assert.equal((await call('GET', `/orders/${o.id}/invoice`)).data.block, '')
  assert.ok(!(await call('PUT', '/invoice-settings', { ...details, address: '' })).data.address)
  await call('POST', '/users', { name: 'S', email: 's@example.com', password: PW, role: 'staff' })
  const staff = (await call('POST', '/login', { email: 's@example.com', password: PW }, '')).cookie
  assert.equal((await call('PUT', '/invoice-settings', details, staff)).status, 403)
  assert.ok((await call('PUT', '/invoice-settings', { ...details, gstin: '29ABCDE1234F1Z5' })).data.fields.gstin)
  const bank = { name: 'Arun', number: '1234 5678 901', ifsc: 'hdfc0001234', branch: '' }
  assert.deepEqual(Object.keys((await call('PUT', '/invoice-settings', { ...details, bank: { ...bank, name: '', ifsc: 'x' } })).data.fields), ['bank:name', 'bank:ifsc'])
  assert.deepEqual((await call('PUT', '/invoice-settings', { ...details, bank })).data.bank, { ...bank, number: '12345678901', ifsc: 'HDFC0001234' })
  const wrong = (await call('PUT', '/invoice-settings', { ...details, gstin: GSTIN, rates: { thattai: { rate: '50', hsn: '12' } } })).data.fields
  assert.ok(wrong['rate:thattai'] && wrong['hsn:thattai'])
  assert.equal((await call('PUT', '/invoice-settings', details)).status, 200)
  assert.equal((await call('POST', `/orders/${o.id}/invoice`, { total: o.total }, '')).status, 401)
})
test('an invoice is created once, stays frozen, and a cancelled number can be reused', async () => {
  const o = await order()
  const path = `/orders/${o.id}/invoice`
  assert.equal((await call('POST', path, { total: 1 })).status, 409)
  const a = await call('POST', path, { total: o.total, buyer_name: 'Arun Traders' })
  assert.equal(a.status, 201)
  assert.match(a.data.invoice.number, /^INV\/\d{4}\/0001$/)
  assert.equal(a.data.invoice.buyer.name, 'Arun Traders')
  assert.equal(a.data.invoice.tax, null)
  assert.equal((await call('POST', path, { total: o.total })).data.invoice.number, a.data.invoice.number)
  await call('POST', `/orders/${o.id}/payments`, { amount: 100, method: 'cash' })
  assert.equal((await call('GET', path)).data.changed, false)

  const cur = (await call('GET', `/orders/${o.id}`)).data
  assert.equal(cur.invoice, a.data.invoice.number)
  assert.equal((await call('PUT', `/orders/${o.id}`, { ...cur, shipping: 80 })).status, 200)
  const later = (await call('GET', path)).data
  assert.equal(later.changed, true)
  assert.equal(later.invoice.order.total, 1050)

  assert.equal((await call('POST', `${path}/cancel`, { number: 'other' })).status, 409)
  assert.equal((await call('POST', `${path}/cancel`, { number: a.data.invoice.number })).data.invoice, null)
  const b = (await call('POST', path, { total: 1080 })).data
  assert.equal(b.invoice.number, a.data.invoice.number)
  assert.deepEqual(b.cancelled, [a.data.invoice.number])

  const made = (await call('GET', '/invoices?view=created&q=INV/')).data
  assert.deepEqual(made.rows.map((r) => [r.number, r.total, r.cancelled]), [[b.invoice.number, 1080, 0], [a.data.invoice.number, 1050, 1]])
  assert.equal((await call('GET', '/invoices?view=created&q=Traders')).data.count, 1)
  const todo = (await call('GET', '/invoices?view=todo')).data.rows
  const all = (await call('GET', '/invoices')).data
  assert.equal(all.count, todo.length + made.count)
  assert.ok(all.rows.some((r) => r.number === b.invoice.number) && all.rows.some((r) => !r.number))
  assert.ok(todo.length > 0 && todo.every((r) => r.order_id !== o.id))
  assert.equal((await call('GET', '/invoices?q=%25')).data.count, 0)
})
test('invoice lists return order dates in the date column', async () => {
  const o = await order()
  const detail = (await call('GET', `/orders/${o.id}`)).data
  for (const path of ['/invoices?view=todo', '/invoices']) {
    const rows = (await call('GET', path)).data.rows
    const row = rows.find((r) => r.order_id === o.id)
    assert.ok(row)
    assert.equal(row.is_invoice, 0)
    assert.equal(row.date, detail.placed_at)
    assert.equal(row.name, detail.customer_name)
    assert.equal(row.phone, detail.phone)
  }
})
test('GST uses each product’s rate and where the order goes', async () => {
  const thattai = { slug: 'thattai', variant_id: '200g', pack_id: 'basic', unit_price: 180, qty: 1 }
  await call('PUT', '/invoice-settings', { ...details, gstin: GSTIN, rates: { other: { rate: '5', hsn: '1702' } } })
  const make = async (o) => { const x = await order(o); return call('POST', `/orders/${x.id}/invoice`, { total: x.total }) }
  assert.equal((await make({ items: [thattai] })).data.invoice.gst, null) // no rate anywhere: no GST
  const refused = await make({ items: [thattai, { name: 'Karupatti', unit_price: 500, qty: 1 }] })
  assert.equal(refused.status, 409)
  assert.match(refused.data.error, /Thattai/)

  await call('PUT', '/invoice-settings', { ...details, gstin: GSTIN, rates: { other: { rate: '5', hsn: '1702' }, thattai: { rate: 12, hsn: '' } } })
  const mixed = (await make({ items: [thattai, { name: 'Karupatti', unit_price: 500, qty: 1 }] })).data.invoice
  assert.deepEqual(mixed.gst, [{ rate: 12, hsn: '' }, { rate: 5, hsn: '1702' }])
  assert.deepEqual(mixed.tax.rates.map((r) => r.rate), [5, 12])

  assert.equal((await make()).data.invoice.tax.rates[0].cgst, 2500)
  assert.equal((await make({ state: 'Kerala' })).data.invoice.tax.rates[0].igst, 5000)
  assert.equal((await make({ state: 'Kerla' })).status, 409)
  assert.equal((await make({ fulfilment: 'pickup' })).data.invoice.tax.place, 'Tamil Nadu')
  const x = await order()
  assert.ok((await call('POST', `/orders/${x.id}/invoice`, { total: x.total, buyer_gstin: 'nope' })).data.fields.buyer_gstin)
  await call('POST', `/orders/${x.id}/status`, { status: 'cancelled' })
  assert.equal((await call('POST', `/orders/${x.id}/invoice`, { total: x.total })).status, 409)
})
test('an invoice can be typed by hand, without an order', async () => {
  await call('PUT', '/invoice-settings', { ...details, gstin: GSTIN, rates: {} })
  const b = {
    clientKey: crypto.randomUUID(), name: 'Arun Stores', phone: '9000000002', gstin: '', address: '5 Hill Rd\nMunnar', state: 'Kerala', discount: 0, shipping: 50, paid: 100,
    items: [{ name: 'Karupatti block', size: '500 g', unit_price: 1000, qty: 1, rate: '5', hsn: '1702' }],
  }
  const wrong = (await call('POST', '/invoices/preview', { ...b, name: '', paid: 9999, items: [{ name: '', unit_price: null, qty: 0, rate: '', hsn: '1' }] })).data.fields
  assert.deepEqual(Object.keys(wrong).sort(), ['hsn:0', 'name', 'name:0', 'paid', 'qty:0', 'unit_price:0'].filter((k) => k in wrong).sort())
  for (const k of ['name', 'name:0', 'qty:0', 'hsn:0', 'unit_price:0']) assert.ok(wrong[k], k)
  assert.ok((await call('POST', '/invoices/preview', { ...b, items: [] })).data.fields.items)
  assert.ok((await call('POST', '/invoices/preview', { ...b, paid: 2000 })).data.fields.paid)

  // The GST calculation is 1102.50; the invoice total rounds to the nearest rupee.
  const top = { ...b, gst_rate: '5', gst_on_top: true, items: [{ ...b.items[0], rate: '' }] }
  const t = (await call('POST', '/invoices/preview', top)).data.invoice
  assert.equal(t.order.total, 1103)
  assert.equal((await call('POST', '/invoices/preview', { ...top, paid: 1102.5 })).data.paid, 1102.5)
  assert.equal((await call('POST', '/invoices/preview', { ...top, paid: 1103 })).data.paid, 1103)
  assert.ok((await call('POST', '/invoices/preview', { ...top, paid: 1103.01 })).data.fields.paid)
  assert.equal((await call('POST', '/invoices/preview', { ...top, gst_rate: '4.8' })).data.invoice.order.total, 1100)
  assert.equal((await call('POST', '/invoices/preview', { ...top, gst_rate: '4.9' })).data.invoice.order.total, 1101)
  assert.deepEqual(t.tax, { place: 'Kerala', sameState: false, onTop: true, rates: [{ rate: 5, taxable: 105000, cgst: 0, sgst: 0, igst: 5250 }] })
  const none = (await call('POST', '/invoices/preview', { ...top, gst_rate: '' })).data.invoice
  assert.deepEqual([none.order.total, none.gst, none.tax], [1050, null, null])
  assert.ok((await call('POST', '/invoices/preview', { ...top, gst_rate: '99' })).data.fields.gst_rate)
  assert.equal((await call('POST', '/invoices/preview', { ...top, gst_rate: '0' })).data.invoice.order.total, 1050)

  // an order whose product has no rate in Settings can be given one when it is invoiced
  const o = await order()
  assert.equal((await call('GET', `/orders/${o.id}/invoice`)).data.noRate, true)
  assert.equal((await call('GET', `/orders/${o.id}/invoice?gst=5`)).data.preview.tax.rates[0].cgst, 2500)
  assert.equal((await call('GET', `/orders/${o.id}/invoice`)).data.block, '')
  assert.equal((await call('POST', `/orders/${o.id}/invoice`, { total: o.total, gst_rate: '99' })).status, 409)
  assert.equal((await call('POST', `/orders/${o.id}/invoice`, { total: o.total, gst_rate: '5' })).data.invoice.tax.rates[0].cgst, 2500)

  const orders = (await call('GET', '/orders')).data.count
  const before_ = (await call('GET', '/invoices?view=created')).data.count
  const seen = await call('POST', '/invoices/preview', b)
  assert.equal(seen.status, 200)
  assert.equal((await call('GET', '/invoices?view=created')).data.count, before_)
  const a = await call('POST', '/invoices', b)
  assert.equal(a.status, 201)
  assert.equal(a.data.paid, 100)
  assert.equal(a.data.invoice.order.items[0].variant, '500 g')
  assert.deepEqual(a.data.invoice.tax, { place: 'Kerala', sameState: false, rates: [{ rate: 5, taxable: 100000, cgst: 0, sgst: 0, igst: 5000 }] })
  assert.equal((await call('POST', '/invoices', b)).data.id, a.data.id)
  assert.equal((await call('GET', '/invoices?view=created')).data.count, before_ + 1)
  assert.equal((await call('GET', '/orders')).data.count, orders)
  assert.equal((await call('GET', '/invoices?view=created&q=Arun Stores')).data.rows[0].order_id, null)
  // its customer is added, with the invoice on their page
  const [found] = (await call('GET', '/customers?q=9000000002')).data.rows
  assert.deepEqual([found.name, found.address, found.state, found.orders, found.invoices, Number(found.spent)], ['Arun Stores', '5 Hill Rd, Munnar', 'Kerala', 0, 1, 1050])
  const page = (await call('GET', `/customers/${found.id}`)).data
  assert.deepEqual([page.invoices.map((i) => [i.id, i.total]), page.spent], [[[a.data.id, 1050]], 1050])
  // another invoice for the same mobile adds no second customer and keeps the name
  await call('POST', '/invoices', { ...b, clientKey: crypto.randomUUID(), name: 'Someone', company: '', address: '' })
  assert.deepEqual((await call('GET', '/customers?q=9000000002')).data.rows.map((c) => [c.name, c.invoices]), [['Arun Stores', 2]])

  assert.ok((await call('POST', `/invoices/${a.data.id}/cancel`)).data.cancelled_at)
  assert.equal((await call('POST', `/invoices/${a.data.id}/cancel`)).status, 409)
  assert.equal((await call('GET', '/invoices/99999')).status, 404)
})
test('name and company are kept apart, and either is enough', async () => {
  const b = (o) => ({ clientKey: crypto.randomUUID(), state: 'Tamil Nadu', items: [{ name: 'Laddu', unit_price: 10, qty: 1 }], ...o })
  const a = (await call('POST', '/invoices', b({ name: 'Ravi', company: 'Ravi Stores Madurai' }))).data.invoice
  assert.deepEqual([a.buyer.name, a.buyer.company], ['Ravi', 'Ravi Stores Madurai'])
  assert.equal((await call('GET', '/invoices?q=Stores Madurai')).data.rows[0].name, 'Ravi')
  const c = (await call('POST', '/invoices', b({ company: 'Only Company Ltd' }))).data.invoice
  assert.equal((await call('GET', '/invoices?q=Only Company')).data.rows[0].name, 'Only Company Ltd')
  await call('POST', `/invoices/${(await call('GET', `/invoices?q=${c.number}`)).data.rows[0].key}/cancel`)
  assert.ok((await call('POST', '/invoices', b({}))).data.fields.name)
  const o = await order()
  assert.equal((await call('POST', `/orders/${o.id}/invoice`, { total: o.total, buyer_company: 'Arun Traders' })).data.invoice.buyer.company, 'Arun Traders')
})
test('an invoice number can be typed in, and the next one carries on from it', async () => {
  await call('PUT', '/invoice-settings', details)
  const make = (number) => call('POST', '/invoices', { clientKey: crypto.randomUUID(), name: 'Arun', state: 'Tamil Nadu', number, items: [{ name: 'Karupatti', unit_price: 10, qty: 1 }] })
  const next = async () => (await call('GET', '/invoice-settings')).data.next_number
  assert.equal((await make(await next())).status, 201)
  assert.equal((await make('ps-099')).data.invoice.number, 'PS-099')
  assert.equal(await next(), 'PS-100')
  assert.equal((await make('')).data.invoice.number, 'PS-100')
  for (const n of ['PS-099', 'ps-100', 'INV/2627/00012345', 'A B', '000']) assert.ok((await make(n)).data.fields.number, n)
  await make('PS-007') // filling in an old one does not send the numbers backwards
  assert.equal(await next(), 'PS-101')
  await make('SPECIAL')
  assert.equal(await next(), 'PS-101')

  const o = await order()
  const path = `/orders/${o.id}/invoice`
  assert.equal((await call('GET', path)).data.next_number, 'PS-101')
  assert.ok((await call('POST', path, { total: o.total, number: 'PS-007' })).data.fields.number)
  assert.equal((await call('POST', path, { total: o.total, number: 'WEB/1' })).data.invoice.number, 'WEB/1')
  assert.equal(await next(), 'WEB/2')
  const canceled = await make('REUSE-1')
  assert.equal(canceled.status, 201)
  assert.ok((await call('POST', `/invoices/${canceled.data.id}/cancel`)).data.cancelled_at)
  assert.equal((await make('REUSE-1')).data.invoice.number, 'REUSE-1')
})
test('an invoice can have no number and a chosen date', async () => {
  const manual = {
    clientKey: crypto.randomUUID(), name: 'No Number Stores', state: 'Tamil Nadu', number: null, invoice_date: '2026-12-10',
    items: [{ name: 'Karupatti', unit_price: 10, qty: 1 }],
  }
  assert.equal((await call('POST', '/invoices/preview', { ...manual, invoice_date: '2026-02-31' })).data.fields.invoice_date, 'Enter a valid invoice date')
  const preview = await call('POST', '/invoices/preview', manual)
  assert.equal(preview.data.invoice.number, null)
  assert.equal(preview.data.invoice.invoice_date, '2026-12-10')
  const made = await call('POST', '/invoices', manual)
  assert.equal(made.status, 201)
  assert.equal(made.data.invoice.number, null)
  assert.equal(made.data.invoice.invoice_date, '2026-12-10')

  const row = (await call('GET', '/invoices?view=created&q=No Number Stores')).data.rows[0]
  assert.equal(row.is_invoice, 1)
  assert.equal(row.number, null)
  assert.equal(row.date, '2026-12-10')
  assert.ok((await call('POST', `/invoices/${made.data.id}/cancel`)).data.cancelled_at)

  const o = await order()
  const ordered = await call('POST', `/orders/${o.id}/invoice`, { total: o.total, number: null, invoice_date: '2026-12-11' })
  assert.equal(ordered.data.invoice.number, null)
  assert.equal(ordered.data.invoice.invoice_date, '2026-12-11')
})
test('an older database keeps its invoices', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'tps-'))
  const file = join(dir, 'old.db')
  const old = new Database(file)
  old.exec(`CREATE TABLE invoices (id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, fy TEXT NOT NULL, serial INTEGER NOT NULL, order_id INTEGER NOT NULL, data TEXT NOT NULL,
    created_by INTEGER, created_at TEXT NOT NULL, cancelled_by INTEGER, cancelled_at TEXT NOT NULL DEFAULT '', UNIQUE (fy, serial));
    CREATE UNIQUE INDEX invoices_active ON invoices(order_id) WHERE cancelled_at = '';
    CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT, placed_at TEXT, customer_id INTEGER);
    INSERT INTO orders VALUES (1, 'TPS-1001', '', NULL);
    INSERT INTO invoices VALUES (7, 'INV/2627/0001', '2627', 1, 1, '{}', NULL, 'x', NULL, '')`)
  old.close()
  for (let i = 0; i < 2; i++) {
    const db = await openDb(file)
    assert.deepEqual(await db.all('SELECT id, number, order_id FROM invoices'), [{ id: 7, number: 'INV/2627/0001', order_id: 1 }])
    assert.equal((await db.get("SELECT \"notnull\" AS required FROM pragma_table_info('invoices') WHERE name = 'number'")).required, 0)
    assert.ok(await db.get("SELECT 1 FROM sqlite_master WHERE name = 'invoices_number_active'"))
    await db.run("INSERT INTO invoices (number, fy, serial, data, created_at) VALUES (?, '2627', ?, '{}', 'x')", `n${i}`, 10 + i)
    await db.run("INSERT INTO invoices (number, fy, serial, data, created_at) VALUES (NULL, '2627', ?, '{}', 'x')", 20 + i)
    await db.run("INSERT INTO invoices (number, fy, serial, data, created_at, cancelled_at) VALUES (?, '2627', ?, '{}', 'x', 'x')", 'INV/2627/0001', 30 + i)
    await db.run('DELETE FROM invoices WHERE id != 7')
    assert.ok(await db.get("SELECT 1 FROM sqlite_master WHERE name = 'invoices_active'"))
    db.close()
  }
  try { rmSync(dir, { recursive: true }) } catch { /* Windows can hold on to the file until the test ends */ }
})
