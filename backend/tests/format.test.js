import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDb } from '../src/config/db.js'
import { createApp } from '../src/app.js'
import { contrastWithWhite, formatService, STANDARD } from '../src/services/format.js'
import { COLOURS, lighter, paperStyle, wording } from '../../app/src/paperFormat.js'

test('the standard format changes nothing, and every ready-made colour can be read', () => {
  assert.deepEqual(paperStyle(STANDARD), {})
  for (const [name, c] of COLOURS) if (c) assert.ok(contrastWithWhite(c.dark) >= 4.5, name)
  assert.deepEqual([lighter('#000000', 0.5), lighter('#123456', 1), lighter('#123456', 0)], ['#808080', '#123456', '#ffffff'])
  assert.equal(Math.round(contrastWithWhite('#000000')), 21)
})
for (const kind of [':memory:', 'pglite:']) {
  test(`${kind} the format is saved, checked and noted`, async () => {
    const db = await openDb(kind)
    const user = { id: (await db.run("INSERT INTO users (name, email, password_hash, role, created_at) VALUES ('U', 'u', 'x', 'owner', 'x')")).lastInsertRowid }
    const s = formatService(db)
    const f = await s.get()
    assert.deepEqual([wording(f, 'quotation'), wording(f, 'invoice'), f.invoice.show], [STANDARD.quotation.text, STANDARD.invoice.text, STANDARD.invoice.show])

    const logo = `data:image/jpeg;base64,${'A'.repeat(140_000)}`
    const quotation = { text: { ...f.quotation.text, title: ' ESTIMATE ', terms: 'TERMS & CONDITIONS', other: 'x' }, show: { ...f.quotation.show, signature: true, thanks: 'no' } }
    const r = await s.save({ ...f, logo, logo_size: 'large', colours: { dark: '#1F3A5F', accent: '#7c93b2' }, quotation }, user)
    assert.deepEqual([r.logo, r.logo_size, r.colours], [logo, 'large', { dark: '#1f3a5f', accent: '#7c93b2' }])
    assert.deepEqual([wording(r, 'quotation').title, r.quotation.text.terms, r.quotation.text.other, r.quotation.show.signature, r.quotation.show.thanks], ['ESTIMATE', '', undefined, true, true])
    assert.deepEqual(r, await s.get())
    await s.save(r, user) // no change, so nothing is noted
    assert.deepEqual((await db.all('SELECT text FROM activity')).map((x) => x.text), ['Quotation and invoice format changed: logo, logo size, colours, quotation wording or parts'])

    await assert.rejects(s.save({ ...r, colours: { dark: '#ffee00', accent: '#000000' } }, user), (e) => !!e.fields.dark)
    await assert.rejects(s.save({ ...r, colours: { dark: 'red;}', accent: '#000000' } }, user), (e) => !!e.fields.dark)
    for (const bad of ['https://x.test/a.png', 'data:image/svg+xml;base64,AAAA', `${logo}${'A'.repeat(20_000)}`]) await assert.rejects(s.save({ ...r, logo: bad }, user), /logo/)
    await assert.rejects(s.save({}, user), /Reload/)

    const file = `UEsDB${'A'.repeat(1_000_000)}`
    assert.deepEqual((await s.get()).layouts, { quotation: null, invoice: null })
    const own = await s.saveLayout('invoice', { name: 'Mine.docx', file }, user)
    assert.deepEqual([own.layouts.quotation, own.layouts.invoice.name, own.logo, own.file], [null, 'Mine.docx', logo, undefined])
    assert.deepEqual(await s.layout('invoice'), { name: 'Mine.docx', version: own.layouts.invoice.version, file })
    await s.save(r, user) // the rest of the format leaves the layout alone
    assert.equal((await s.get()).layouts.invoice.name, 'Mine.docx')
    for (const bad of ['', 'JVBERi0x', `UEsDB${'A'.repeat(2_000_000)}`]) await assert.rejects(s.saveLayout('invoice', { file: bad }, user), /file/)
    for (const paper of ['x', '__proto__']) await assert.rejects(s.saveLayout(paper, { file }, user), /Unknown/)
    assert.equal((await s.removeLayout('invoice', user)).layouts.invoice, null)
    await assert.rejects(s.layout('invoice'), /no longer/)
    await db.close()
  })
}
test('staff can see the format but only the owner changes it, and a large logo fits the request', async () => {
  const app = createApp({ db: await openDb(':memory:'), setupCode: 'abc123', limits: false })
  const server = await new Promise((r) => { const s = app.listen(0, () => r(s)) })
  const call = async (method, path, body, cookie = '') => {
    const res = await fetch(`http://localhost:${server.address().port}/api/crm${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-CRM': '1', Cookie: cookie }, body: body && JSON.stringify(body) })
    return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] }
  }
  const password = 'test-only-password'
  const owner = (await call('POST', '/setup', { name: 'O', email: 'o@example.com', password, code: 'abc123' })).cookie
  await call('POST', '/users', { name: 'S', email: 's@example.com', password, role: 'staff' }, owner)
  const staff = (await call('POST', '/login', { email: 's@example.com', password })).cookie
  const f = (await call('GET', '/paper-format', null, staff)).data
  assert.equal((await call('GET', '/paper-format')).status, 401)
  assert.equal((await call('PUT', '/paper-format', f, staff)).status, 403)
  const layout = { name: 'a.docx', file: `UEsDB${'A'.repeat(1_900_000)}` }
  assert.equal((await call('PUT', '/paper-layout/invoice', layout, staff)).status, 403)
  assert.equal((await call('PUT', '/paper-layout/invoice', layout)).status, 401)
  assert.equal((await call('PUT', '/paper-layout/invoice', layout, owner)).data.layouts.invoice.name, 'a.docx')
  assert.equal((await call('GET', '/paper-layout/invoice', null, staff)).data.file, layout.file)
  assert.equal((await call('DELETE', '/paper-layout/invoice', null, staff)).status, 403)
  assert.equal((await call('PUT', '/paper-format', { ...f, logo: `data:image/jpeg;base64,${'A'.repeat(140_000)}` }, owner)).status, 200)
  await new Promise((r) => server.close(r))
})
