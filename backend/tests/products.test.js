import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDb } from '../src/config/db.js'
import { createApp } from '../src/app.js'

for (const kind of [':memory:', 'pglite:']) {
  test(`${kind} the owner changes products and prices; website orders and saved orders stay as they were`, async () => {
    const db = await openDb(kind)
    const app = createApp({ db, setupCode: 'abc123', limits: false })
    const server = await new Promise((r) => { const s = app.listen(0, () => r(s)) })
    let cookie = ''
    const call = async (method, path, body, as = cookie) => {
      const res = await fetch(`http://localhost:${server.address().port}/api${path}`, { method, headers: { 'Content-Type': 'application/json', 'X-CRM': '1', Cookie: as }, body: body && JSON.stringify(body) })
      return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] }
    }
    const password = 'test-only-password'
    cookie = (await call('POST', '/crm/setup', { name: 'O', email: 'o@example.com', password, code: 'abc123' })).cookie
    await call('POST', '/crm/users', { name: 'S', email: 's@example.com', password, role: 'staff' })
    const staff = (await call('POST', '/crm/login', { email: 's@example.com', password }, '')).cookie

    const start = (await call('GET', '/crm/products')).data
    assert.ok(start.length && start.every((p) => !p.hidden))
    const laddu = start.find((p) => p.slug === 'karupatti-laddu')
    for (const [m, p] of [['GET', ''], ['POST', ''], ['PUT', '/karupatti-laddu'], ['DELETE', '/karupatti-laddu']]) assert.equal((await call(m, `/crm/products${p}`, m === 'GET' ? null : {}, staff)).status, 403)

    const order = (items, o) => call('POST', '/crm/orders', { clientKey: crypto.randomUUID(), channel: 'phone', customer_name: 'A', fulfilment: 'pickup', items, ...o })
    const size = laddu.variants[0]
    const line = { slug: laddu.slug, variant_id: size.id, pack_id: 'basic', unit_price: size.price, qty: 1 }
    const saved = (await order([line])).data

    // a new price, one size renamed, the others dropped
    const changed = await call('PUT', `/crm/products/${laddu.slug}`, { name: laddu.name, category: 'sweets', variants: [{ label: size.label, price: size.price + 30 }, { label: '1.5 kg', price: 3000 }] })
    assert.deepEqual(changed.data.find((p) => p.slug === laddu.slug).variants, [{ ...size, price: size.price + 30 }, { id: '1-5kg', label: '1.5 kg', price: 3000 }])
    assert.equal((await call('GET', '/crm/catalog', null, staff)).data.products.find((p) => p.slug === laddu.slug).variants[0].price, size.price + 30)
    assert.equal((await call('GET', `/crm/orders/${saved.id}`)).data.total, size.price)
    // the website's own price still counts for website orders
    const shop = (total) => call('POST', '/store/orders', { clientKey: crypto.randomUUID(), payment: 'upi', expectedTotal: total, items: [{ slug: laddu.slug, variantId: size.id, packId: 'basic', qty: 1 }], customer: { firstName: 'M', phone: '9876543210', email: 'm@example.com', address: '1 St', city: 'Madurai', pin: '625001' } }, '')
    const shipping = size.price >= 1499 ? 0 : 80
    assert.equal((await shop(size.price + shipping)).status, 201)

    const added = await call('POST', '/crm/products', { name: 'Ellu Urundai', category: 'sweets', variants: [{ label: '250 g', price: 200 }, { label: '500 g', price: 390 }] })
    assert.deepEqual([added.status, added.data.at(-1)], [201, { slug: 'ellu-urundai', name: 'Ellu Urundai', category: 'sweets', variants: [{ id: '250g', label: '250 g', price: 200 }, { id: '500g', label: '500 g', price: 390 }] }])
    const sold = (await order([{ slug: 'ellu-urundai', variant_id: '250g', pack_id: 'premium', unit_price: 320, qty: 2 }])).data
    assert.deepEqual([sold.items[0].name, sold.items[0].variant, sold.items[0].packaging, sold.total], ['Ellu Urundai', '250 g', 'Premium Box', 640])
    assert.equal((await call('GET', '/crm/sales-report')).data.products.find((p) => p.name === 'Ellu Urundai').category, 'Sweets')

    const good = { name: 'X', category: 'cakes', variants: [{ label: '1 kg', price: 10 }] }
    const errors = async (o) => { const r = await call('POST', '/crm/products', { ...good, ...o }); assert.equal(r.status, 400); return Object.keys(r.data.fields || {}) }
    assert.deepEqual(await errors({ name: ' ' }), ['name'])
    assert.deepEqual(await errors({ name: 'ellu  urundai' }), ['name'])
    assert.deepEqual(await errors({ variants: [{ label: '1 kg', price: 10 }, { label: '1KG', price: 0 }, { label: '', price: 1.5 }] }), ['label:1', 'price:1', 'label:2', 'price:2'])
    await errors({ category: 'x' }); await errors({ variants: [] })

    // removed: gone from the list, but a saved order can still be edited and keeps its line
    const left = await call('DELETE', '/crm/products/ellu-urundai')
    assert.equal(left.data.some((p) => p.slug === 'ellu-urundai'), false)
    assert.equal((await call('DELETE', '/crm/products/ellu-urundai')).status, 404)
    const again = (await call('PUT', `/crm/orders/${sold.id}`, { ...sold, staff_note: 'x' })).data
    assert.deepEqual([again.items[0].name, again.items[0].variant, again.total], ['Ellu Urundai', '250 g', 640])
    await call('DELETE', `/crm/products/${laddu.slug}`)
    assert.equal((await call('GET', '/crm/catalog')).data.products.find((p) => p.slug === laddu.slug).hidden, true)

    const tamil = (await call('POST', '/crm/products', { name: 'எள்ளு உருண்டை', category: 'sweets', variants: [{ label: '250 g', price: 200 }] })).data.at(-1)
    assert.equal((await call('PUT', `/crm/products/${encodeURIComponent(tamil.slug)}`, { ...tamil, variants: [{ label: '250 g', price: 210 }] })).data.at(-1).variants[0].price, 210)
    const texts = (await call('GET', '/crm/activity')).data.rows.map((r) => r.text)
    assert.ok(texts.includes('Product added: Ellu Urundai (250 g ₹200, 500 g ₹390)') && texts.includes('Product removed: Ellu Urundai'), texts.join('\n'))
    await new Promise((r) => server.close(r))
    await db.close()
  })
}
