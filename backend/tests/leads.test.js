import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { openDb } from '../src/config/db.js'
import { createApp } from '../src/app.js'
import { parseRows, parseCsv, parseTabs, readLink } from '../src/services/sheets.js'

/* a pretend Google Sheet */
const SHEET = 'a'.repeat(30)
const LINK = `https://docs.google.com/spreadsheets/d/${SHEET}/edit?usp=sharing#gid=7`
const HEAD = ['id', 'created_time', 'ad_id', 'ad_name', 'campaign_name', 'form_name', 'platform', 'what_are_you_looking_for?', 'full_name', 'phone_number', 'email', 'city', 'lead_status']
const meta = (id, name, phone, when = '2026-12-10T10:00:00+05:30') => [`l:${id}`, when, 'ag:1', 'Ad A', 'Diwali boxes', 'Gift form', 'ig', 'gift_boxes', name, `p:${phone}`, `${id}@example.com`, 'Madurai', 'CREATED']
let rows, refuse, extra = {}
const csv = (r) => r.map((x) => x.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\r\n')
const fake = async (url) => {
  if (refuse) return new Response('<html>Sign in</html>', { headers: { 'content-type': 'text/html' } })
  if (url.endsWith('/htmlview')) return new Response(['7', ...Object.keys(extra)].map((gid) => `items.push({name: "Tab ${gid}\\x27s", pageUrl: "https:\\/\\/docs.google.com\\/x\\x3dtrue&gid=${gid}", gid: "${gid}",initialSheet: ("${gid}" == gid)});`).join(''), { headers: { 'content-type': 'text/html' } })
  const gid = /&gid=(\d+)/.exec(url)?.[1]
  if (extra[gid] === 'broken') return new Response('', { status: 400 })
  return new Response(csv(extra[gid] || rows), { headers: { 'content-type': 'text/csv' } })
}

let server, base, cookie
const call = async (method, path, body, as = cookie) => {
  const res = await fetch(`${base}/crm${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-CRM': '1', Cookie: as || '' }, body: body && JSON.stringify(body) })
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] }
}
before(async () => {
  rows = [HEAD, meta('1', 'Meena', '+919876543210'), meta('2', '=EVIL()', '+14155550100')]
  const app = createApp({ db: await openDb(process.env.TEST_DB || ':memory:'), setupCode: 'x', limits: false, sheetFetch: fake })
  await new Promise((r) => { server = app.listen(0, r) })
  base = `http://localhost:${server.address().port}/api`
  cookie = (await call('POST', '/setup', { code: 'x', name: 'Owner', email: 'o@example.com', password: 'test-only-password' })).cookie
})
after(() => server.close())

test('Meta columns are understood', () => {
  const [l] = parseRows([HEAD, meta('9', 'A B', '+91 98765 43210')])
  assert.deepEqual([l.external_id, l.name, l.phone, l.platform, l.campaign, l.created_at], ['9', 'A B', '9876543210', 'Instagram', 'Diwali boxes', '2026-12-10T04:30:00.000Z'])
  assert.deepEqual(l.answers, [{ q: 'what are you looking for?', a: 'gift boxes' }])
  const t = parseRows([HEAD, ['l:5', '', '', '', '', '', 'fb', '<test lead: x>', '<test lead: dummy data for full_name>', '<test lead: x>', 'test@meta.com']])[0]
  assert.deepEqual([t.name, t.phone_text, t.answers.length], ['Test lead', '', 0])
  assert.equal(parseRows([HEAD, [], ['', '']]).length, 0)
  assert.throws(() => parseRows([['Colour', 'Size'], ['a', 'b']]), /No phone or email/)
})
test('links: only Google Sheets', () => {
  assert.equal(readLink(LINK).csv, `https://docs.google.com/spreadsheets/d/${SHEET}/export?format=csv`)
  assert.match(readLink(`https://docs.google.com/spreadsheets/u/0/d/${SHEET}/edit`).csv, /export\?format=csv$/)
  assert.match(readLink(`https://docs.google.com/spreadsheets/d/e/2PACX-${SHEET}/pubhtml?gid=3&single=true`).csv, /\/e\/2PACX-a+\/pub\?output=csv$/)
  for (const bad of ['', 'hello', `http://localhost/spreadsheets/d/${SHEET}`, `https://evil.test/?x=https://docs.google.com/spreadsheets/d/${SHEET}`, `https://docs.google.com.evil.test/spreadsheets/d/${SHEET}`]) assert.equal(readLink(bad), null)
})
test('CSV and dates', () => {
  assert.deepEqual(parseCsv('\ufeffa,"b, ""c""\nd"\r\n1,'), [['a', 'b, "c"\nd'], ['1', '']])
  const at = (v) => parseRows([['Date', 'Phone'], [v, '9876543210']])[0].created_at
  assert.equal(at('10/12/2026 10:00:00'), '2026-12-10T04:30:00.000Z')
  assert.equal(at('12/25/2026 10:00'), '2026-12-25T04:30:00.000Z')
})
test('a private sheet or wrong link is explained', async () => {
  assert.ok((await call('PUT', '/leads/sheet', { link: 'hello' })).data.fields.link)
  refuse = true
  assert.match((await call('PUT', '/leads/sheet', { link: LINK })).data.error, /private/)
  refuse = false
  assert.equal((await call('GET', '/leads/sheet')).data.sheet, null)
})
test('leads come in once, and follow-ups are kept', async () => {
  const s = (await call('PUT', '/leads/sheet', { link: LINK })).data
  assert.deepEqual([s.error, s.lastAdded], [null, 2])
  const lead = (await call('GET', '/leads?q=Meena')).data.rows[0]
  const save = { version: lead.version, status: 'interested', follow_up: '2999-01-01', assigned_to: 1, note: 'Wants 50 boxes' }
  assert.equal((await call('PUT', `/leads/${lead.id}`, save)).status, 200)
  assert.equal((await call('PUT', `/leads/${lead.id}`, { version: lead.version, status: 'lost' })).status, 409)
  rows.splice(1, 0, meta('3', 'New one', '+919000000003')) // rows may move
  assert.equal((await call('POST', '/leads/sync')).data.lastAdded, 1)
  assert.equal((await call('GET', '/leads')).data.count, 3)
  const after = (await call('GET', `/leads/${lead.id}`)).data
  assert.deepEqual([after.status, after.follow_up, after.note], ['interested', '2999-01-01', 'Wants 50 boxes'])
})
test('to-do list, past dates and no-op saves', async () => {
  assert.equal((await call('GET', '/leads?view=todo')).data.count, 2)
  const l = (await call('GET', '/leads?view=new')).data.rows[0]
  assert.equal((await call('PUT', `/leads/${l.id}`, { version: 1, status: 'contacted', follow_up: '2020-01-01' })).status, 400)
  assert.equal((await call('PUT', `/leads/${l.id}`, { version: 1, status: 'new', follow_up: '' })).status, 400)
})
test('an order made from a lead marks it as ordered', async () => {
  const l = (await call('GET', '/leads?q=Meena')).data.rows[0]
  const o = (await call('POST', '/orders', { clientKey: crypto.randomUUID(), lead_id: l.id, channel: 'instagram', customer_name: 'Meena', fulfilment: 'pickup', items: [{ name: 'Box', unit_price: 100, qty: 1 }] })).data
  const d = (await call('GET', `/leads/${l.id}`)).data
  assert.deepEqual([d.status, d.order_number, d.follow_up], ['won', o.number, ''])
})
test('a problem is shown, and the sheet settings are owner-only', async () => {
  refuse = true
  assert.match((await call('POST', '/leads/sync')).data.error, /private/)
  refuse = false
  assert.equal((await call('POST', '/leads/sync')).data.error, null)
  await call('POST', '/users', { name: 'S', email: 's@example.com', password: 'test-only-password', role: 'staff' })
  const staff = (await call('POST', '/login', { email: 's@example.com', password: 'test-only-password' })).cookie
  assert.equal((await call('GET', '/leads', null, staff)).status, 200)
  assert.equal((await call('PUT', '/leads/sheet', { link: LINK }, staff)).status, 403)
  assert.equal((await call('DELETE', '/leads/sheet', null, staff)).status, 403)
  assert.equal((await call('GET', '/leads', null, 'none')).status, 401)
})
test('several sub-sheets: the owner chooses, and nothing is imported before that', async () => {
  assert.deepEqual(parseTabs('items.push({name: "A \\x22b\\x22 \\u0ba4", pageUrl: "x", gid: "12",'), [{ name: 'A "b" த', gid: '12' }])
  const total = async () => (await call('GET', '/leads')).data.total
  const start = await total()
  extra = {
    1: [['id', 'Name', 'Phone'], ['1', 'Asha', '9000000011'], ['2', 'Bala', '9000000012']],
    2: [['id', 'Name', 'Phone'], ['1', 'Chitra', '9000000013']], // same row numbers as sub-sheet 1
    3: [['Product', 'Price'], ['Ladoo', '100']],
    4: [['Name', 'Phone'], ['Staff member', '9000000099']],
  }
  const c = (await call('PUT', '/leads/sheet', { link: LINK })).data
  assert.deepEqual(c.choose.map((t) => [t.gid, t.name, t.leads]), [['7', "Tab 7's", 3], ['1', "Tab 1's", 2], ['2', "Tab 2's", 1], ['4', "Tab 4's", 1]])
  assert.equal(await total(), start)
  assert.equal((await call('PUT', '/leads/sheet', { link: LINK, tabs: [] })).status, 400)

  const s = (await call('PUT', '/leads/sheet', { link: LINK, tabs: ['7', '1', '2'] })).data
  assert.deepEqual([s.error, s.lastAdded], [null, 3])
  assert.equal((await call('GET', '/leads?q=Chitra')).data.rows[0].form, "Tab 2's")
  assert.equal((await call('GET', '/leads?q=Staff')).data.count, 0)

  extra[5] = [['Name', 'Phone'], ['From a new sub-sheet', '9000000014']]
  extra[2] = 'broken'
  const again = (await call('POST', '/leads/sync')).data
  assert.equal(again.lastAdded, 1, 'a new sub-sheet joins in, even when another fails')
  assert.match(again.error, /Tab 2/)
  extra[2] = [['Who', 'Number'], ['x', 'y']]
  assert.match((await call('POST', '/leads/sync')).data.error, /Tab 2.*No phone/)
  delete extra[2] // removed on purpose
  assert.equal((await call('POST', '/leads/sync')).data.error, null)
})
