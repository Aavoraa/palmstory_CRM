import { resolveLine, websiteTotals, COD_LIMIT } from './catalog.js'
import { AppError, bad, text, int, oneOf, phone10, isEmail, isDate, now, today } from './validate.js'
import { note } from './activity.js'
import { productService } from './products.js'

export const OFFLINE_CHANNELS = ['walk-in', 'phone', 'whatsapp', 'instagram', 'corporate', 'other']
export const STATUSES = ['new', 'confirmed', 'packed', 'dispatched', 'delivered', 'cancelled']
export const METHODS = ['cash', 'upi', 'card', 'bank']
const METHOD_LABEL = { cash: 'cash', upi: 'UPI', card: 'card', bank: 'bank transfer' }
const PAGE = 25
const rupees = (n) => `₹${n.toLocaleString('en-IN')}`
const addDays = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10)
const likeText = (v) => text(v, 80).replace(/[\\%_]/g, '\\$&')

const PAYMENT_SQL = {
  due: "status != 'cancelled' AND paid < total",
  paid: "status != 'cancelled' AND paid >= total",
  refund: "(status = 'cancelled' AND paid > 0) OR (status != 'cancelled' AND paid > total)",
}

export function orderService(db) {
  const { get, all, run, tx } = db
  const products = productService(db)

  const event = (orderId, userId, t) =>
    run('INSERT INTO order_events (order_id, user_id, text, created_at) VALUES (?,?,?,?)', orderId, userId, t, now())
  const need = async (id) => {
    const o = await get('SELECT * FROM order_view WHERE id = ?', id)
    if (!o) throw new AppError(404, 'Order not found')
    return o
  }
  const touch = (id) => run('UPDATE orders SET updated_at = ?, version = version + 1 WHERE id = ?', now(), id)

  async function detail(id) {
    const [o, invoice, items, payments, events] = await Promise.all([
      need(id),
      get("SELECT number FROM invoices WHERE order_id = ? AND cancelled_at = ''", id),
      all('SELECT * FROM order_items WHERE order_id = ? ORDER BY id', id),
      all('SELECT p.*, u.name AS user FROM payments p LEFT JOIN users u ON u.id = p.user_id WHERE order_id = ? ORDER BY p.id', id),
      all('SELECT e.*, u.name AS user FROM order_events e LEFT JOIN users u ON u.id = e.user_id WHERE order_id = ? ORDER BY e.id DESC', id),
    ])
    return { ...o, invoice: invoice?.number ?? null, items, payments, events }
  }

  /** Finds the customer by mobile number or adds them. Website orders only fill in blanks: anyone can type a phone number there. */
  async function linkCustomer(o, { overwrite }) {
    if (!o.phone) return null
    const c = await get('SELECT * FROM customers WHERE phone = ?', o.phone)
    const keys = ['email', 'address', 'apartment', 'city', 'state', 'pin']
    if (!c) {
      return (await run(
        'INSERT INTO customers (name, phone, email, address, apartment, city, state, pin, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
        o.customer_name, o.phone, ...keys.map((k) => o[k]), now(),
      )).lastInsertRowid
    }
    // an address is replaced or kept as a whole, never mixed from two places
    const takeAddress = o.address && (overwrite || !c.address)
    const next = keys.map((k) => (k === 'email' ? (overwrite && o.email) || c.email || o.email : takeAddress ? o[k] : c[k]))
    await run('UPDATE customers SET name = ?, email=?, address=?, apartment=?, city=?, state=?, pin=? WHERE id = ?', overwrite ? o.customer_name : c.name, ...next, c.id)
    return c.id
  }

  const FIELDS = ['channel', 'customer_id', 'customer_name', 'phone', 'email', 'fulfilment', 'address', 'apartment', 'city', 'state', 'pin',
    'address_type', 'due_date', 'gift', 'gift_note', 'staff_note', 'subtotal', 'discount', 'promo', 'shipping', 'total', 'payment_pref', 'placed_at']

  async function insertItems(id, items) {
    for (const i of items)
      await run('INSERT INTO order_items (order_id, slug, variant_id, pack_id, name, variant, packaging, unit_price, qty) VALUES (?,?,?,?,?,?,?,?,?)',
        id, i.slug, i.variant_id, i.pack_id, i.name, i.variant, i.packaging, i.unit_price, i.qty)
  }
  async function insert(o, items, clientKey, userId) {
    const cols = [...FIELDS, 'client_key', 'created_by', 'updated_at']
    const id = (await run(
      `INSERT INTO orders (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
      ...FIELDS.map((f) => o[f]), clientKey, userId, now(),
    )).lastInsertRowid
    await run('UPDATE orders SET number = ? WHERE id = ?', `TPS-${1000 + id}`, id)
    await insertItems(id, items)
    return id
  }
  const key = (v) => {
    const k = text(v, 64)
    if (k.length < 16) throw bad('Missing order key')
    return k
  }
  const quantity = (v, max) => {
    const q = int(v)
    if (!(q >= 1 && q <= max)) throw bad(`Quantity must be between 1 and ${max}`)
    return q
  }

  /* ───────── website ───────── */
  async function placeWebsiteOrder(b) {
    const clientKey = key(b.clientKey)
    const done = (o) => ({ number: o.number, total: o.total })
    const find = () => get('SELECT number, total FROM orders WHERE client_key = ?', clientKey)
    const repeat = await find()
    if (repeat) return done(repeat) // the shopper pressed "Place order" twice, or retried

    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 100) throw bad('Your bag is empty')
    const items = b.items.map((i) => {
      const line = resolveLine(i || {})
      if (!line) throw bad('An item in your bag is no longer available. Please refresh your bag.')
      return { ...line, qty: quantity(i.qty, 100) }
    })
    const totals = websiteTotals(items, text(b.promo, 30).toUpperCase())
    if (b.expectedTotal !== totals.total) throw new AppError(409, 'Prices have changed. Please refresh the page and check your bag.')

    const f = b.customer || {}
    const o = {
      channel: 'website', customer_name: `${text(f.firstName, 60)} ${text(f.lastName, 60)}`.trim(), phone: phone10(f.phone), email: text(f.email),
      fulfilment: 'delivery', address: text(f.address, 300), apartment: text(f.apartment), city: text(f.city, 80), state: text(f.state, 60), pin: text(f.pin, 6),
      address_type: f.addressType === 'work' ? 'work' : 'home', due_date: '', gift: f.gift ? 1 : 0, gift_note: f.gift ? text(f.giftNote) : '', staff_note: '',
      ...totals, payment_pref: oneOf(b.payment, ['upi', 'card', 'cod'], 'Choose a payment method'), placed_at: now(),
    }
    if (!o.customer_name || !o.phone || !isEmail(o.email) || !o.address || !o.city || !/^\d{6}$/.test(o.pin)) throw bad('Please check your delivery details')
    if (o.payment_pref === 'cod' && o.total >= COD_LIMIT) throw bad('Cash on delivery is available for orders under ₹3,000')

    return tx(async () => {
      const same = await find() // the first press may still have been saving
      if (same) return done(same)
      o.customer_id = await linkCustomer(o, { overwrite: false })
      const id = await insert(o, items, clientKey, null)
      await event(id, null, 'Order placed on the website')
      return done(await need(id))
    })
  }

  /* ───────── entered or edited by staff ───────── */
  function parseStaffOrder(b, findLine, existing) {
    const fields = {}
    const o = {
      channel: existing?.channel === 'website' ? 'website' : oneOf(b.channel, OFFLINE_CHANNELS, 'Choose where the order came from'),
      customer_name: text(b.customer_name, 120), phone: phone10(b.phone), email: text(b.email),
      fulfilment: oneOf(b.fulfilment, ['delivery', 'pickup'], 'Choose delivery or pickup'),
      address: '', apartment: '', city: '', state: '', pin: '', address_type: existing?.address_type ?? '',
      due_date: text(b.due_date, 10), gift: b.gift ? 1 : 0, gift_note: b.gift ? text(b.gift_note, 400) : '', staff_note: text(b.staff_note, 1000),
      promo: existing?.promo ?? '', payment_pref: existing?.payment_pref ?? '',
    }
    if (!o.customer_name) fields.customer_name = 'Enter the customer’s name'
    if (text(b.phone) && !o.phone) fields.phone = 'Enter a 10-digit mobile number'
    if (o.email && !isEmail(o.email)) fields.email = 'Enter a valid email'
    if (o.due_date && !isDate(o.due_date)) fields.due_date = 'Enter a valid date'
    if (o.fulfilment === 'delivery') {
      Object.assign(o, { address: text(b.address, 300), apartment: text(b.apartment), city: text(b.city, 80), state: text(b.state, 60), pin: text(b.pin, 6) })
      if (!o.phone) fields.phone = 'A 10-digit mobile number is needed for delivery'
      if (!o.address) fields.address = 'Enter the delivery address'
      if (!o.city) fields.city = 'Enter the city'
      if (o.pin && !/^\d{6}$/.test(o.pin)) fields.pin = 'Enter a 6-digit PIN code'
    }

    const date = text(b.order_date, 10)
    if (existing && (!date || date === existing.day)) o.placed_at = existing.placed_at
    else if (!date || date === today()) o.placed_at = now()
    else if (!isDate(date) || date > today()) fields.order_date = 'Choose today or an earlier date'
    else o.placed_at = `${date}T06:30:00.000Z` // noon in India

    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 200) fields.items = 'Add at least one item'
    const items = fields.items ? [] : b.items.map((i) => {
      const qty = quantity(i?.qty, 10000)
      const price = int(i.unit_price)
      if (!(price >= 0 && price <= 1e6)) throw bad('Each item needs a price in whole rupees')
      const line = i.slug ? findLine({ slug: i.slug, variantId: i.variant_id, packId: i.pack_id }) : null
      if (line) return { ...line, unit_price: price, qty }
      // a custom item, or one since removed from the list, keeps the name it was sold under
      const name = text(i.name, 120)
      if (!name) throw bad('Each item needs a name')
      return { slug: '', variant_id: '', pack_id: '', name, variant: text(i.variant, 60), packaging: text(i.packaging, 60), unit_price: price, qty }
    })
    o.subtotal = items.reduce((s, i) => s + i.unit_price * i.qty, 0)
    o.discount = int(b.discount ?? 0)
    o.shipping = int(b.shipping ?? 0)
    if (!(o.discount >= 0 && o.discount <= o.subtotal)) fields.discount = 'Discount can’t be more than the items cost'
    if (!(o.shipping >= 0 && o.shipping <= 1e6)) fields.shipping = 'Enter a delivery charge in whole rupees'
    if (Object.keys(fields).length) throw bad('Please check the highlighted fields', fields)
    o.total = o.subtotal - o.discount + o.shipping
    return { o, items }
  }

  async function createOffline(b, user) {
    const clientKey = key(b.clientKey)
    const find = () => get('SELECT id FROM orders WHERE client_key = ?', clientKey)
    const repeat = await find()
    if (repeat) return detail(repeat.id)
    const { o, items } = parseStaffOrder(b, await products.finder())
    return tx(async () => {
      const same = await find()
      if (same) return detail(same.id)
      o.customer_id = await linkCustomer(o, { overwrite: true })
      const id = await insert(o, items, clientKey, user.id)
      await event(id, user.id, 'Order entered')
      const lead = Number.isSafeInteger(b.lead_id) && await get("SELECT id FROM leads WHERE id = ?", b.lead_id)
      if (lead) {
        await run("UPDATE leads SET status = 'won', order_id = ?, follow_up = '', updated_at = ?, version = version + 1 WHERE id = ?", id, now(), lead.id)
        await run('INSERT INTO lead_events (lead_id, user_id, text, created_at) VALUES (?,?,?,?)', lead.id, user.id, `Order TPS-${1000 + id} created`, now())
      }
      await setStatus(id, { status: b.status === 'delivered' ? 'delivered' : 'confirmed' }, user)
      if (b.paid_amount) {
        try {
          await addPayment(id, { amount: b.paid_amount, method: b.paid_method }, user)
        } catch (e) {
          if (e.fields?.amount) e.fields = { paid_amount: e.fields.amount }
          throw e
        }
      }
      return detail(id)
    })
  }

  const update = (id, b, user) => tx(async () => {
    const old = await need(id)
    if (['delivered', 'cancelled'].includes(old.status)) throw new AppError(409, 'This order is closed. Move it back to an open status to edit it.')
    if (b.version !== old.version) throw new AppError(409, 'Someone else changed this order while you were editing. Reload it and try again.')
    const { o, items } = parseStaffOrder(b, await products.finder(), old)
    if (o.fulfilment === 'pickup' && old.status === 'dispatched') throw bad('This order is already dispatched, so it can’t become a pickup')
    o.customer_id = await linkCustomer(o, { overwrite: true })
    await run(`UPDATE orders SET ${FIELDS.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`, ...FIELDS.map((f) => o[f]), id)
    await run('DELETE FROM order_items WHERE order_id = ?', id)
    await insertItems(id, items)
    await touch(id)
    await event(id, user.id, o.total === old.total ? 'Order edited' : `Order edited: total changed from ${rupees(old.total)} to ${rupees(o.total)}`)
    return detail(id)
  })

  const setStatus = (id, b, user) => tx(async () => {
    const o = await need(id)
    const status = oneOf(b.status, STATUSES, 'Unknown status')
    if (status === o.status) return detail(id)
    const pickup = o.fulfilment === 'pickup'
    if (pickup && status === 'dispatched') throw bad('Pickup orders are not dispatched')
    const reason = status === 'cancelled' ? text(b.reason, 300) : ''
    await run('UPDATE orders SET status = ?, cancel_reason = ? WHERE id = ?', status, reason, id)
    if (status === 'dispatched') await run('UPDATE orders SET courier = ?, tracking = ? WHERE id = ?', text(b.courier, 80) || o.courier, text(b.tracking, 80) || o.tracking, id)
    await touch(id)
    const label = {
      new: 'New', confirmed: 'Preparing', packed: pickup ? 'Ready for pickup' : 'Packed', dispatched: 'Dispatched',
      delivered: pickup ? 'Collected' : 'Delivered', cancelled: 'Cancelled',
    }[status]
    await event(id, user.id, `Marked as ${label}${reason ? `: ${reason}` : ''}`)
    return detail(id)
  })

  async function addPayment(id, b, user) {
    const amount = int(b.amount)
    const fail = (m) => { throw bad(m, { amount: m }) }
    if (!amount) fail('Enter an amount in whole rupees')
    const method = oneOf(b.method, METHODS, 'Choose how it was paid')
    return tx(async () => {
      const o = await need(id)
      const balance = o.total - o.paid
      if (amount > 0 && o.status === 'cancelled') fail('This order is cancelled')
      if (amount > 0 && amount > balance) fail(balance > 0 ? `Only ${rupees(balance)} is left to pay` : 'This order is already fully paid')
      if (amount < 0 && -amount > o.paid) fail(`Only ${rupees(o.paid)} has been paid`)
      await run('INSERT INTO payments (order_id, amount, method, note, user_id, created_at) VALUES (?,?,?,?,?,?)', id, amount, method, text(b.note), user.id, now())
      await touch(id)
      await event(id, user.id, `${amount > 0 ? 'Payment received' : 'Refund recorded'}: ${rupees(Math.abs(amount))} (${METHOD_LABEL[method]})`)
      return detail(id)
    })
  }

  async function addNote(id, b, user) {
    await need(id)
    const t = text(b.text, 1000)
    if (!t) throw bad('Write a note first')
    await event(id, user.id, `Note: ${t}`)
    return detail(id)
  }

  /* ───────── lists ───────── */
  function where(q) {
    const w = [], p = []
    if (['website', 'offline'].includes(q.source)) { w.push('source = ?'); p.push(q.source) }
    if (q.status === 'open') w.push("status NOT IN ('delivered','cancelled')")
    else if (STATUSES.includes(q.status)) { w.push('status = ?'); p.push(q.status) }
    if (Object.hasOwn(PAYMENT_SQL, q.payment ?? '')) w.push(`(${PAYMENT_SQL[q.payment]})`)
    if (isDate(q.from ?? '')) { w.push('day >= ?'); p.push(q.from) }
    if (isDate(q.to ?? '')) { w.push('day <= ?'); p.push(q.to) }
    const s = likeText(q.q)
    if (s) {
      w.push("(number LIKE ? ESCAPE '\\' OR customer_name LIKE ? ESCAPE '\\' OR phone LIKE ? ESCAPE '\\')")
      p.push(`%${s}%`, `%${s}%`, `%${s}%`)
    }
    return { sql: w.length ? `WHERE ${w.join(' AND ')}` : '', p }
  }
  async function list(q) {
    const { sql, p } = where(q)
    const { count, sum } = await get(`SELECT COUNT(*) count, COALESCE(SUM(CASE WHEN status != 'cancelled' THEN total END), 0) sum FROM order_view ${sql}`, ...p)
    const page = Math.max(1, parseInt(q.page, 10) || 1)
    const rows = await all(
      `SELECT v.*, (SELECT SUM(qty) FROM order_items i WHERE i.order_id = v.id) AS pieces FROM order_view v ${sql} ORDER BY placed_at DESC, id DESC LIMIT ? OFFSET ?`,
      ...p, PAGE, (page - 1) * PAGE,
    )
    return { rows, count, sum, page, pages: Math.max(1, Math.ceil(count / PAGE)) }
  }
  async function csv(q) {
    const { sql, p } = where(q)
    const rows = await all(
      `SELECT v.*, (SELECT GROUP_CONCAT(qty || ' x ' || name || CASE WHEN variant != '' THEN ' (' || variant || ')' ELSE '' END, '; ') FROM order_items i WHERE i.order_id = v.id) AS items
       FROM order_view v ${sql} ORDER BY placed_at DESC, id DESC`, ...p)
    const cols = [['Order', 'number'], ['Date', 'day'], ['Source', 'source'], ['Channel', 'channel'], ['Status', 'status'], ['Customer', 'customer_name'], ['Phone', 'phone'], ['Email', 'email'],
      ['Delivery or pickup', 'fulfilment'], ['Address', 'address'], ['Apartment', 'apartment'], ['City', 'city'], ['State', 'state'], ['PIN', 'pin'], ['Needed by', 'due_date'], ['Items', 'items'],
      ['Subtotal', 'subtotal'], ['Discount', 'discount'], ['Delivery charge', 'shipping'], ['Total', 'total'], ['Paid', 'paid']]
    const cell = (v) => {
      let s = String(v ?? '')
      if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}` // stop spreadsheets running it as a formula
      return `"${s.replace(/"/g, '""')}"`
    }
    return '﻿' + [cols.map((c) => c[0]), ...rows.map((r) => cols.map((c) => r[c[1]]))].map((r) => r.map(cell).join(',')).join('\r\n')
  }

  async function dashboard() {
    const t = today()
    const start = addDays(t, -13)
    const sales = async (from) => {
      const r = { website: { orders: 0, sales: 0 }, offline: { orders: 0, sales: 0 } }
      for (const x of await all("SELECT source, COUNT(*) orders, SUM(total) sales FROM order_view WHERE status != 'cancelled' AND day >= ? GROUP BY source", from)) r[x.source] = { orders: x.orders, sales: x.sales }
      return r
    }
    const days = Array.from({ length: 14 }, (_, i) => ({ day: addDays(start, i), website: 0, offline: 0 }))
    for (const x of await all("SELECT day, source, SUM(total) sales FROM order_view WHERE status != 'cancelled' AND day >= ? GROUP BY day, source", start)) {
      const d = days.find((y) => y.day === x.day)
      if (d) d[x.source] = x.sales
    }
    return {
      todayDate: t, today: await sales(t), month: await sales(`${t.slice(0, 7)}-01`), days,
      statuses: Object.fromEntries((await all('SELECT status, COUNT(*) n FROM orders GROUP BY status')).map((r) => [r.status, r.n])),
      due: await get(`SELECT COUNT(*) n, COALESCE(SUM(total - paid), 0) amount FROM order_view WHERE ${PAYMENT_SQL.due}`),
      soon: await all("SELECT id, number, customer_name, due_date, status, fulfilment FROM orders WHERE due_date != '' AND due_date <= ? AND status NOT IN ('delivered','cancelled') ORDER BY due_date LIMIT 8", addDays(t, 2)),
      recent: await all('SELECT * FROM order_view ORDER BY placed_at DESC, id DESC LIMIT 6'),
    }
  }
  const newCount = async () => (await get("SELECT COUNT(*) n FROM orders WHERE status = 'new'")).n

  /** The latest website orders, for the new order sound */
  const newest = () => all("SELECT id, number, customer_name, total FROM orders WHERE channel = 'website' ORDER BY id DESC LIMIT 5")

  /* ───────── customers ───────── */
  // invoices made without an order (typed, or from a quotation) belong to the customer with their mobile number
  const OWN_INVOICES = "FROM invoices i WHERE i.order_id IS NULL AND i.cancelled_at = '' AND json_extract(i.data, '$.order.phone') = c.phone"
  const CUSTOMER_STATS = `SELECT c.*, COUNT(o.id) orders, (SELECT COUNT(*) ${OWN_INVOICES}) invoices,
      COALESCE(SUM(o.total), 0) + (SELECT COALESCE(SUM(CAST(json_extract(i.data, '$.order.total') AS NUMERIC)), 0) ${OWN_INVOICES}) spent,
      MAX(COALESCE(NULLIF((SELECT MAX(i.created_at) ${OWN_INVOICES}), '') , o.placed_at)) last_seen, MAX(o.placed_at) last_order
    FROM customers c LEFT JOIN orders o ON o.customer_id = c.id AND o.status != 'cancelled'`
  async function customers(q) {
    const s = likeText(q.q)
    const w = s ? "WHERE c.name LIKE ? ESCAPE '\\' OR c.phone LIKE ? ESCAPE '\\' OR c.city LIKE ? ESCAPE '\\'" : ''
    const p = s ? Array(3).fill(`%${s}%`) : []
    const count = (await get(`SELECT COUNT(*) n FROM customers c ${w}`, ...p)).n
    const page = Math.max(1, parseInt(q.page, 10) || 1)
    return {
      rows: await all(`${CUSTOMER_STATS} ${w} GROUP BY c.id ORDER BY COALESCE(MAX(o.placed_at), MAX(c.created_at)) DESC, c.id DESC LIMIT ? OFFSET ?`, ...p, PAGE, (page - 1) * PAGE),
      count, page, pages: Math.max(1, Math.ceil(count / PAGE)),
    }
  }
  async function customer(id) {
    const c = await get(`${CUSTOMER_STATS} WHERE c.id = ? GROUP BY c.id`, id)
    if (!c) throw new AppError(404, 'Customer not found')
    const [history, invoices] = await Promise.all([
      all('SELECT * FROM order_view WHERE customer_id = ? ORDER BY placed_at DESC', id),
      all(`SELECT i.id, i.number, COALESCE(NULLIF(json_extract(i.data, '$.invoice_date'), ''), i.created_at) AS date, CAST(json_extract(i.data, '$.order.total') AS NUMERIC) total ${OWN_INVOICES.replace('= c.phone', '= ?')} ORDER BY i.id DESC`, c.phone),
    ])
    return { ...c, spent: Number(c.spent), history, invoices: invoices.map((r) => ({ ...r, total: Number(r.total) })) }
  }
  async function saveCustomerNotes(id, b, user) {
    const c = await customer(id), notes = text(b.notes, 2000)
    if (notes !== c.notes) {
      await run('UPDATE customers SET notes = ? WHERE id = ?', notes, id)
      await note(db, user, `Notes changed for customer ${c.name}`, `/customers/${id}`)
    }
    return customer(id)
  }

  /** The customer of an invoice made without an order. Only blanks are filled in: the invoice may be for a company. */
  async function customerFromInvoice({ order: o, buyer }) {
    if (!phone10(o.phone)) return
    const address = o.address.filter((l) => l !== o.state).join(', ')
    await linkCustomer({ customer_name: buyer.name || buyer.company || o.customer, phone: o.phone, email: o.email || '', address, apartment: '', city: '', state: address ? o.state : '', pin: '' }, { overwrite: false })
  }
  /** Invoices made before they added their customer */
  async function customersFromInvoices() {
    const rows = await all("SELECT data FROM invoices WHERE order_id IS NULL AND cancelled_at = '' ORDER BY id")
    for (const r of rows) { const d = JSON.parse(r.data); if (!(await get('SELECT 1 FROM customers WHERE phone = ?', d.order.phone))) await customerFromInvoice(d) }
  }

  return { customerFromInvoice, customersFromInvoices, placeWebsiteOrder, createOffline, update, setStatus, addPayment, addNote, detail, list, csv, dashboard, newCount, newest, customers, customer, saveCustomerNotes }
}
