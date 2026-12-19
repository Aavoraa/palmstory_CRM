/*
 * The database: a SQLite file on this computer, or Postgres (Neon) when the address starts with postgres://.
 *   get / all / run   one statement
 *   tx(fn)            everything inside is saved together, or not at all. Calls inside fn join it by themselves.
 * The SQL in the services is SQLite's; postgres.js translates the few differences.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('owner','staff')),
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL UNIQUE, email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '', apartment TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '', pin TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT UNIQUE, client_key TEXT UNIQUE,
  channel TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new',
  customer_id INTEGER REFERENCES customers(id),
  customer_name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '',
  fulfilment TEXT NOT NULL CHECK (fulfilment IN ('delivery','pickup')),
  address TEXT NOT NULL DEFAULT '', apartment TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '', pin TEXT NOT NULL DEFAULT '', address_type TEXT NOT NULL DEFAULT '',
  due_date TEXT NOT NULL DEFAULT '', gift INTEGER NOT NULL DEFAULT 0, gift_note TEXT NOT NULL DEFAULT '',
  staff_note TEXT NOT NULL DEFAULT '', courier TEXT NOT NULL DEFAULT '', tracking TEXT NOT NULL DEFAULT '',
  subtotal INTEGER NOT NULL, discount INTEGER NOT NULL DEFAULT 0, promo TEXT NOT NULL DEFAULT '',
  shipping INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, payment_pref TEXT NOT NULL DEFAULT '',
  cancel_reason TEXT NOT NULL DEFAULT '', created_by INTEGER REFERENCES users(id),
  placed_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS orders_placed ON orders(placed_at);
CREATE INDEX IF NOT EXISTS orders_customer ON orders(customer_id);
CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id),
  slug TEXT NOT NULL DEFAULT '', variant_id TEXT NOT NULL DEFAULT '', pack_id TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL, variant TEXT NOT NULL DEFAULT '', packaging TEXT NOT NULL DEFAULT '',
  unit_price INTEGER NOT NULL, qty INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS items_order ON order_items(order_id);
-- amounts are whole rupees; a refund is a negative amount
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), amount INTEGER NOT NULL,
  method TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', user_id INTEGER REFERENCES users(id), created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS payments_order ON payments(order_id);
CREATE TABLE IF NOT EXISTS order_events (
  id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), user_id INTEGER REFERENCES users(id),
  text TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_order ON order_events(order_id);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS leads (
  id INTEGER PRIMARY KEY, external_id TEXT NOT NULL UNIQUE, sheet_id TEXT NOT NULL DEFAULT '', platform TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', phone_text TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '',
  campaign TEXT NOT NULL DEFAULT '', ad TEXT NOT NULL DEFAULT '', form TEXT NOT NULL DEFAULT '', answers TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'new', follow_up TEXT NOT NULL DEFAULT '', assigned_to INTEGER REFERENCES users(id), note TEXT NOT NULL DEFAULT '',
  order_id INTEGER REFERENCES orders(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT '', version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS leads_phone ON leads(phone);
CREATE TABLE IF NOT EXISTS lead_events (
  id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES leads(id), user_id INTEGER REFERENCES users(id),
  text TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS events_lead ON lead_events(lead_id);
-- "data" is the invoice exactly as created (JSON); an order has at most one that is not cancelled.
-- one typed by hand has no order
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY, number TEXT, fy TEXT NOT NULL, serial INTEGER NOT NULL,
  order_id INTEGER REFERENCES orders(id), client_key TEXT UNIQUE, data TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL,
  cancelled_by INTEGER REFERENCES users(id), cancelled_at TEXT NOT NULL DEFAULT '', UNIQUE (fy, serial)
);
CREATE UNIQUE INDEX IF NOT EXISTS invoices_active ON invoices(order_id) WHERE cancelled_at = '';
CREATE UNIQUE INDEX IF NOT EXISTS invoices_number_active ON invoices(number) WHERE number IS NOT NULL AND cancelled_at = '';
-- "data" is the whole quotation (JSON)
CREATE TABLE IF NOT EXISTS quotations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT UNIQUE, client_key TEXT UNIQUE, data TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1
);
-- who changed what, apart from orders, which have order_events; "link" is the page it happened on
CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id), text TEXT NOT NULL, link TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS activity_time ON activity(created_at);
CREATE INDEX IF NOT EXISTS events_time ON order_events(created_at);
-- "day" is the order date in India (UTC+5:30)
CREATE VIEW IF NOT EXISTS order_view AS
  SELECT o.*, CASE WHEN o.channel = 'website' THEN 'website' ELSE 'offline' END AS source,
    date(o.placed_at, '+330 minutes') AS day,
    COALESCE((SELECT SUM(amount) FROM payments p WHERE p.order_id = o.id), 0) AS paid
  FROM orders o;
`

/** Runs one piece of work at a time */
export function queue() {
  let last = Promise.resolve()
  return (fn) => { const p = last.then(fn); last = p.catch(() => {}); return p }
}

export async function openDb(path) {
  // "pglite:" is a real Postgres inside Node, used by the tests
  if (/^(postgres(ql)?|pglite):/.test(path)) return (await import('./postgres.js')).openPostgres(path)

  const { createClient } = await import('@libsql/client')
  const memory = path === ':memory:'
  if (!memory) mkdirSync(dirname(path), { recursive: true })
  const client = createClient({ url: memory ? path : `file:${path.replaceAll('\\', '/')}` })
  const current = new AsyncLocalStorage()
  const plain = (r) => r.rows.map((row) => Object.fromEntries(r.columns.map((c, n) => [c, row[n]])))

  const alone = queue() // one writer at a time: a second one would otherwise fail with "database is locked"
  const read = memory ? alone : (fn) => fn() // in memory there is only a single connection
  const ask = (wait, sql, args) => { const t = current.getStore(); return t ? t.execute({ sql, args }) : wait(() => client.execute({ sql, args })) }

  const db = {
    all: async (sql, ...args) => plain(await ask(read, sql, args)),
    get: async (sql, ...args) => plain(await ask(read, sql, args))[0],
    run: async (sql, ...args) => { const r = await ask(alone, sql, args); return { changes: r.rowsAffected, lastInsertRowid: Number(r.lastInsertRowid ?? 0) } },
    /** Several statements without values */
    exec: (sql) => { const t = current.getStore(); return t ? t.executeMultiple(sql) : alone(() => client.executeMultiple(sql)) },
    tx: (fn) => (current.getStore() ? fn() : alone(async () => {
      const t = await client.transaction('write')
      try {
        const result = await current.run(t, fn)
        await t.commit()
        return result
      } finally { t.close() } // undoes everything that was not committed
    })),
    /** The last order and quotation given out, deleted ones too */
    lastIds: () => db.all('SELECT name, seq FROM sqlite_sequence'),
    close: () => client.close(),
  }

  if (!memory) await db.exec('PRAGMA journal_mode = WAL')
  // the first version of this table needed an order for every invoice
  const old = await db.all("SELECT name, \"notnull\" AS required FROM pragma_table_info('invoices')")
  const uniqueIndexes = await db.all("SELECT name FROM pragma_index_list('invoices') WHERE \"unique\" = 1 AND origin = 'u'")
  const hasUniqueNumber = (await Promise.all(uniqueIndexes.map(async ({ name }) => {
    const columns = await db.all(`SELECT name FROM pragma_index_info('${name}') ORDER BY seqno`)
    return columns.length === 1 && columns[0].name === 'number'
  }))).some(Boolean)
  if (old.length && (!old.some((c) => c.name === 'client_key') || old.some((c) => c.name === 'number' && c.required) || hasUniqueNumber)) {
    await db.tx(async () => {
      await db.exec('DROP INDEX IF EXISTS invoices_active; DROP INDEX IF EXISTS invoices_number_active; ALTER TABLE invoices RENAME TO invoices_old')
      await db.exec(SCHEMA)
      const cols = old.map((c) => c.name).join(', ')
      await db.exec(`INSERT INTO invoices (${cols}) SELECT ${cols} FROM invoices_old; DROP TABLE invoices_old`)
    })
  } else await db.exec(SCHEMA)
  return db
}
