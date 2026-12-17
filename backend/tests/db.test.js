import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDb } from '../src/config/db.js'
import { PG_SCHEMA } from '../src/config/postgres.js'
import { orderService } from '../src/services/orders.js'
import { quotationService } from '../src/services/quotations.js'

for (const kind of ['memory', 'file', 'postgres']) {
  test(`${kind}: transactions save everything or nothing, and wait for each other`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tps-'))
    const db = await openDb({ memory: ':memory:', postgres: 'pglite:', file: join(dir, 'a.db') }[kind])
    await assert.rejects(db.tx(async () => { await db.run("INSERT INTO settings VALUES ('a', '1')"); await db.tx(async () => { throw new Error('stop') }) }), /stop/)
    assert.equal(await db.get("SELECT * FROM settings WHERE key = 'a'"), undefined)

    const user = { id: (await db.run("INSERT INTO users (name, email, password_hash, role, created_at) VALUES ('U', 'u', 'x', 'owner', 'x')")).lastInsertRowid }
    const orders = orderService(db), quotes = quotationService(db)
    // the same button pressed five times at once
    const order = { clientKey: crypto.randomUUID(), channel: 'phone', customer_name: 'A', fulfilment: 'pickup', items: [{ name: 'x', unit_price: 5, qty: 1 }] }
    const same = await Promise.all(Array.from({ length: 5 }, () => orders.createOffline(order, user)))
    assert.equal(new Set(same.map((o) => o.id)).size, 1)
    const many = await Promise.all(Array.from({ length: 8 }, (_, i) => quotes.create({ clientKey: crypto.randomUUID(), to: `C${i}`, date: '2026-12-16', items: [{ name: 'x', qty: 1, unit_price: 5 }] }, user)))
    assert.equal(new Set(many.map((q) => q.number)).size, 8)
    // of two people saving the same quotation at once, the second is told
    const edit = { ...many[0], to: 'New' }
    const r = await Promise.allSettled([quotes.update(many[0].id, edit, user), quotes.update(many[0].id, edit, user)])
    assert.deepEqual(r.map((x) => x.status).sort(), ['fulfilled', 'rejected'])
    await db.close()
    try { rmSync(dir, { recursive: true }) } catch { /* Windows can hold on to the file until the test ends */ }
  })
}
test('postgres: a newer version adds what is missing and keeps the data', async () => {
  const db = await openDb('pglite:')
  await db.run("INSERT INTO settings VALUES ('kept', '1')")
  await db.run("INSERT INTO orders (number, channel, customer_name, fulfilment, subtotal, total, placed_at, updated_at) VALUES ('TPS-1', 'phone', 'A', 'pickup', 5, 5, '2026-12-16T20:00:00.000Z', 'x')")
  await db.exec('DROP TABLE activity; DROP INDEX events_time')
  await db.tx(() => db.exec(PG_SCHEMA))
  assert.equal((await db.get("SELECT value FROM settings WHERE key = 'kept'")).value, '1')
  assert.equal((await db.get('SELECT day FROM order_view')).day, '2026-12-17')
  assert.equal((await db.get('SELECT COUNT(*) n FROM activity')).n, 0)
  await db.close()
})
