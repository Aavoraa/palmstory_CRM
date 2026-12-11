import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const SCHEMA = `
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
-- "day" is the order date in India (UTC+5:30)
CREATE VIEW IF NOT EXISTS order_view AS
  SELECT o.*, CASE WHEN o.channel = 'website' THEN 'website' ELSE 'offline' END AS source,
    date(o.placed_at, '+330 minutes') AS day,
    COALESCE((SELECT SUM(amount) FROM payments p WHERE p.order_id = o.id), 0) AS paid
  FROM orders o;
`

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new Database(path)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.exec(SCHEMA)
  return db
}
