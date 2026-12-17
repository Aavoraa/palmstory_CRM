import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openDb } from '../src/config/db.js'
import { orderService } from '../src/services/orders.js'
import { invoiceService } from '../src/services/invoices.js'
import { months, reportService } from '../src/services/report.js'
import { today } from '../src/services/validate.js'

test('equal days are compared, also when last month is shorter or was last year', () => {
  assert.deepEqual(months('2026-12-17'), { now: ['2026-12-01', '2026-12-17'], same: ['2026-11-01', '2026-11-17'], last: ['2026-11-01', '2026-11-30'] })
  assert.deepEqual(months('2026-03-31').same, ['2026-02-01', '2026-02-28'])
  assert.deepEqual(months('2027-01-05'), { now: ['2027-01-01', '2027-01-05'], same: ['2026-12-01', '2026-12-05'], last: ['2026-12-01', '2026-12-31'] })
})
for (const kind of [':memory:', 'pglite:']) {
  test(`${kind} sales come from orders and from invoices without one, each counted once`, async () => {
    const db = await openDb(kind)
    const user = { id: (await db.run("INSERT INTO users (name, email, password_hash, role, created_at) VALUES ('U', 'u', 'x', 'owner', 'x')")).lastInsertRowid }
    const orders = orderService(db), invoices = invoiceService(db, orders), { report } = reportService(db)
    const empty = await report({})
    assert.deepEqual([empty.now.amount, empty.now.n, empty.now.average, empty.products], [0, 0, 0, []])

    await invoices.saveSettings({ name: 'The Palm Story', state: 'Tamil Nadu', gstin: '33ABCDE1234F1Z5' }, user)
    const order = (items) => orders.createOffline({ clientKey: crypto.randomUUID(), channel: 'phone', customer_name: 'A', fulfilment: 'pickup', items }, user)
    const invoice = (items, o) => invoices.createManual({ clientKey: crypto.randomUUID(), name: 'B', state: 'Tamil Nadu', items, ...o }, user)
    const a = await order([{ slug: 'karupatti-laddu', variant_id: '500g', pack_id: 'basic', unit_price: 970, qty: 2 }])
    await invoices.create(a.id, { total: a.total }, user) // the order's own invoice is not a second sale
    const gone = await order([{ name: 'Gone', unit_price: 999, qty: 9 }])
    await orders.setStatus(gone.id, { status: 'cancelled' }, user)
    await invoice([{ name: 'Palm Jaggery Plum Cake-Eggless', size: '250g', unit_price: 399, qty: 10 }, { name: 'karupatti laddu', size: '250 G', unit_price: 520, qty: 1 }], { gst_rate: '5', gst_on_top: true })
    await invoice([{ name: 'Karupatti Laddu, 500 g', unit_price: 970, qty: 1 }])
    const cancelled = await invoice([{ name: 'Gone', unit_price: 999, qty: 9 }])
    await invoices.cancelOne(cancelled.id, user)

    const r = await report({})
    assert.deepEqual([r.now.orders, r.now.invoices], [{ n: 1, amount: 1940 }, { n: 2, amount: 5705.5 }]) // (3990 + 520) + 5% GST, and 970
    assert.deepEqual(r.products.sort((x, y) => y.amount - x.amount), [
      { name: 'Palm Jaggery Plum Cake - Eggless', category: 'Cakes', qty: 10, amount: 3990, sizes: [{ size: '250 g', qty: 10 }] },
      { name: 'Karupatti Laddu', category: 'Sweets', qty: 4, amount: 3430, sizes: [{ size: '500 g', qty: 3 }, { size: '250 g', qty: 1 }] },
    ])
    assert.deepEqual((await report({ period: 'last' })).products, [])
    // moved to the first day of last month
    await db.run('UPDATE orders SET placed_at = ? WHERE id = ?', `${months(today()).last[0]}T06:30:00.000Z`, a.id)
    const moved = await report({ period: 'last' })
    assert.deepEqual([moved.now.orders.n, moved.same.amount, moved.last.amount, moved.products[0].qty], [0, 1940, 1940, 2])
    assert.equal((await report({ period: 'all' })).products.reduce((s, p) => s + p.qty, 0), 14)
    await db.close()
  })
}
