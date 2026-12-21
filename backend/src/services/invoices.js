/*
 * Invoices. Once created, an invoice is a frozen copy: later edits to the order or the business details
 * never change it. To correct one, cancel it and create another; a cancelled invoice's number can be reused.
 */
import { catalog } from './catalog.js'
import { AppError, bad, text, int, isEmail, isDate, phone10, now, today } from './validate.js'
import { changes, note } from './activity.js'

// name -> code used at the start of a GSTIN
export const STATES = {
  'Andaman and Nicobar Islands': '35', 'Andhra Pradesh': '37', 'Arunachal Pradesh': '12', Assam: '18', Bihar: '10', Chandigarh: '04', Chhattisgarh: '22',
  'Dadra and Nagar Haveli and Daman and Diu': '26', Delhi: '07', Goa: '30', Gujarat: '24', Haryana: '06', 'Himachal Pradesh': '02', 'Jammu and Kashmir': '01',
  Jharkhand: '20', Karnataka: '29', Kerala: '32', Ladakh: '38', Lakshadweep: '31', 'Madhya Pradesh': '23', Maharashtra: '27', Manipur: '14', Meghalaya: '17',
  Mizoram: '15', Nagaland: '13', Odisha: '21', Puducherry: '34', Punjab: '03', Rajasthan: '08', Sikkim: '11', 'Tamil Nadu': '33', Telangana: '36', Tripura: '16',
  'Uttar Pradesh': '09', Uttarakhand: '05', 'West Bengal': '19',
}
const plain = (v) => v.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]/g, '')
const BY_PLAIN = Object.fromEntries(Object.keys(STATES).map((s) => [plain(s), s]))
Object.assign(BY_PLAIN, { tn: 'Tamil Nadu', pondicherry: 'Puducherry', orissa: 'Odisha', newdelhi: 'Delhi' })
const findState = (v) => (Object.hasOwn(BY_PLAIN, plain(v)) ? BY_PLAIN[plain(v)] : '')

const DETAILS = {
  name: 'business name', company: 'company', address: 'address', state: 'state', phone: 'phone', email: 'email', website: 'website', fssai: 'FSSAI number', gstin: 'GSTIN',
  bank: 'bank account', note: 'note', rates: 'GST rates',
}
const isGstin = (v) => /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(v)
const badRate = (v) => !/^\d{1,2}(\.\d{1,2})?$/.test(v) || Number(v) > 40
const badHsn = (v) => !/^(\d{4}|\d{6}|\d{8})$/.test(v)
const gstinText = (v) => text(v, 20).toUpperCase().replace(/\s/g, '')
const NO_BANK = { name: '', number: '', ifsc: '', branch: '' }
const EMPTY = { name: 'The Palm Story', company: '', website: '', bank: NO_BANK, address: '', state: 'Tamil Nadu', phone: '', email: '', gstin: '', rates: {}, fssai: '', note: '' }
// the rate for items typed in by hand, or no longer sold on the website
const OTHER = 'other'
const PAGE = 25
const PRODUCTS = [...catalog.products.map(({ slug, name }) => ({ slug, name })), { slug: OTHER, name: 'Anything not in this list' }]

/**
 * The tax at each rate, in paise. The discount and delivery charge are shared across the items by value,
 * and each share takes its item's rate. Prices normally include GST, so it is taken out of the total and the
 * entries add up to it. With onTop, the total is before GST and the tax is worked out on top of it.
 */
export function taxOn({ items, subtotal, total }, rates, sameState, onTop = false) {
  const paid = new Map()
  let value = 0, given = 0
  items.forEach((i, n) => {
    value += i.unit_price * i.qty
    // sharing out running totals keeps rounding from losing or adding a paisa
    const upTo = subtotal ? Math.round((total * 100 * value) / subtotal) : total * 100
    paid.set(rates[n], (paid.get(rates[n]) || 0) + upTo - given)
    given = upTo
  })
  return [...paid].sort((a, b) => a[0] - b[0]).map(([rate, amount]) => {
    const all = (amount * rate) / (onTop ? 100 : 100 + rate)
    if (!sameState) { const igst = Math.round(all); return { rate, taxable: onTop ? amount : amount - igst, cgst: 0, sgst: 0, igst } }
    // on top, the two halves add up to the same GST as on the quotation, to the paisa
    if (onTop) { const tax = Math.round(all), cgst = Math.floor(tax / 2); return { rate, taxable: amount, cgst, sgst: tax - cgst, igst: 0 } }
    const half = Math.round(all / 2)
    return { rate, taxable: amount - 2 * half, cgst: half, sgst: half, igst: 0 }
  })
}

/** The Indian financial year (April to March) of a YYYY-MM-DD date, as 2627 */
export function financialYear(day) {
  const y = Number(day.slice(0, 4)) - (Number(day.slice(5, 7)) < 4 ? 1 : 0)
  return `${String(y).slice(2)}${String(y + 1).slice(2)}`
}

export function invoiceService(db, orders) {
  const { get, all, run, tx } = db
  const event = (orderId, userId, t) => run('INSERT INTO order_events (order_id, user_id, text, created_at) VALUES (?,?,?,?)', orderId, userId, t, now())

  async function settings() {
    const r = await get("SELECT value FROM settings WHERE key = 'invoice'")
    const s = { ...EMPTY, ...(r && JSON.parse(r.value)) }
    return { ...s, states: Object.keys(STATES), products: PRODUCTS }
  }
  async function saveSettings(b, user) {
    const s = {
      name: text(b.name, 120), address: text(b.address, 400) /* kept, but not printed */, state: text(b.state, 60), phone: text(b.phone, 40), email: text(b.email),
      gstin: gstinText(b.gstin), rates: {}, fssai: text(b.fssai, 20), note: text(b.note, 400), company: text(b.company, 120), website: text(b.website, 80),
      bank: { name: text(b.bank?.name, 120), number: text(b.bank?.number, 30).replace(/[\s-]/g, ''), ifsc: text(b.bank?.ifsc, 20).toUpperCase().replace(/\s/g, ''), branch: text(b.bank?.branch, 80) },
    }
    const fields = {}
    if (!s.name) fields.name = 'Enter your business name'
    if (!Object.hasOwn(STATES, s.state)) fields.state = 'Choose your state'
    if (s.fssai && !/^\d{14}$/.test(s.fssai)) fields.fssai = 'An FSSAI number has 14 digits'
    if (Object.values(s.bank).some(Boolean)) {
      if (!s.bank.name) fields['bank:name'] = 'Enter the account name'
      if (!/^\d{9,18}$/.test(s.bank.number)) fields['bank:number'] = 'An account number has 9 to 18 digits'
      if (!/^[A-Z]{4}0[A-Z\d]{6}$/.test(s.bank.ifsc)) fields['bank:ifsc'] = 'Enter a valid 11-character IFSC'
    }
    if (s.gstin) {
      if (!isGstin(s.gstin)) fields.gstin = 'Enter a valid 15-character GSTIN'
      else if (!fields.state && !s.gstin.startsWith(STATES[s.state])) fields.gstin = `A GSTIN from ${s.state} starts with ${STATES[s.state]}`
    }
    for (const { slug } of PRODUCTS) {
      const rate = text(String(b.rates?.[slug]?.rate ?? ''), 10), hsn = text(b.rates?.[slug]?.hsn, 10)
      if (rate && badRate(rate)) fields[`rate:${slug}`] = 'Enter a rate from 0 to 40'
      if (hsn && badHsn(hsn)) fields[`hsn:${slug}`] = 'Enter 4, 6 or 8 digits'
      if (rate || hsn) s.rates[slug] = { rate: rate ? Number(rate) : null, hsn }
    }
    if (Object.keys(fields).length) throw bad('Please check the highlighted fields', fields)
    const before = await settings()
    await run("INSERT INTO settings VALUES ('invoice', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(s))
    // which details, never the values: the list is read by every owner
    const what = changes(before, s, DETAILS)
    if (what) await note(db, user, `Invoice details changed: ${what}`, '/settings')
    return settings()
  }

  const sellerNow = async () => {
    const { states: _states, products: _products, rates, ...seller } = await settings()
    return { seller, rates }
  }

  /** Everything on the invoice that comes from the order */
  const orderPart = (o) => ({
    number: o.number, placed_at: o.placed_at, customer: o.customer_name, phone: o.phone, email: o.email, fulfilment: o.fulfilment,
    address: [o.address, o.apartment, o.city, [o.state, o.pin].filter(Boolean).join(' ')].filter(Boolean), state: o.state,
    items: o.items.map(({ name, variant, packaging, unit_price, qty }) => ({ name, variant, packaging, unit_price, qty })),
    subtotal: o.subtotal, discount: o.discount, promo: o.promo, shipping: o.shipping, total: o.total,
  })

  /** gstRate, typed when creating the invoice, is used for products without a rate in Settings */
  async function build(o, gstRate) {
    const { seller, rates } = await sellerNow()
    const order = orderPart(o)
    if (!seller.gstin) return { seller, order, gst: null, tax: null }
    const rows = o.items.map((i) => PRODUCTS.find((p) => p.slug === i.slug) || PRODUCTS.at(-1))
    const typed = text(gstRate, 10)
    const gst = rows.map((p) => ({ hsn: '', ...rates[p.slug], rate: rates[p.slug]?.rate ?? (badRate(typed) ? null : Number(typed)) }))
    const missing = [...new Set(o.items.filter((_, n) => (rates[rows[n].slug]?.rate ?? null) === null).map((i) => `“${i.name}”`))]
    const noRate = missing.length > 0
    // GST is optional: with no rate anywhere, the invoice simply has none
    if (gst.every((g) => g.rate === null)) return { seller, order, gst: null, tax: null, noRate, problem: typed ? 'Enter a GST % from 0 to 40, or leave it empty.' : '' }
    if (gst.some((g) => g.rate === null)) return { seller, order, gst, tax: null, noRate, problem: `Other products in this order have GST. Enter the GST % for ${missing.join(', ')}, or 0 for none.` }
    if (gst.every((g) => g.rate === 0)) return { seller, order, gst, tax: null, noRate }
    const place = o.fulfilment === 'pickup' ? seller.state : findState(o.state)
    if (!place) return { seller, order, gst, tax: null, noRate, problem: 'The state in the delivery address is missing or not recognised. Edit the order and correct it, because GST depends on it.' }
    const sameState = place === seller.state
    return { seller, order, gst, noRate, tax: { place, sameState, rates: taxOn(o, gst.map((g) => g.rate), sameState) } }
  }

  const active = (orderId) => get("SELECT * FROM invoices WHERE order_id = ? AND cancelled_at = ''", orderId)

  async function forOrder(orderId, gstRate) {
    const o = await orders.detail(orderId)
    const row = await active(orderId)
    const cancelled = (await all("SELECT number FROM invoices WHERE order_id = ? AND cancelled_at != '' ORDER BY id", orderId)).map((r) => r.number || 'without a number')
    const base = { order_id: o.id, order_number: o.number, status: o.status, paid: o.paid, cancelled }
    if (row) {
      const data = JSON.parse(row.data)
      return { ...base, invoice: { number: row.number, created_at: row.created_at, ...data }, changed: JSON.stringify(data.order) !== JSON.stringify(orderPart(o)) }
    }
    const { problem, noRate = false, ...preview } = await build(o, gstRate)
    const block = o.status === 'cancelled' ? 'This order is cancelled, so it can’t be invoiced.' : problem || ''
    return { ...base, invoice: null, preview, block, noRate, next_number: await nextNumber() }
  }

  /** Carries on from the last invoice this financial year, in whatever style its number was: PS-101 is followed by PS-102 */
  async function nextNumber() {
    const fy = financialYear(today())
    const used = (await all("SELECT number FROM invoices WHERE fy = ? AND cancelled_at = '' ORDER BY id DESC", fy)).map((r) => /^(.*?)(\d+)$/.exec(r.number)).filter(Boolean)
    const [, prefix, digits] = used[0] || [null, `INV/${fy}/`, '0000']
    let n = used.reduce((max, [, p, d]) => (p === prefix ? Math.max(max, Number(d)) : max), 0)
    let number
    // a number from an earlier year could still be in the way
    do number = prefix + String(++n).padStart(digits.length, '0'); while (await taken(number))
    return number
  }
  const taken = async (number) => !!(await get("SELECT 1 FROM invoices WHERE number = ? AND cancelled_at = ''", number))

  /** A number typed by staff, '' to use the next one, or null for no number. */
  async function chosenNumber(v, fields) {
    if (v === null) return null
    const number = text(v, 40).toUpperCase()
    // GST rules: up to 16 letters, digits, dashes and slashes; active invoices need distinct numbers
    if (number && !/^[A-Z\d/-]{1,16}$/.test(number)) fields.number = 'Use up to 16 letters, numbers, - or /'
    else if (number && !/[1-9A-Z]/.test(number)) fields.number = 'Enter a proper invoice number'
    else if (number && await taken(number)) fields.number = `${number} is already used`
    return number
  }

  /** Call inside a transaction. "serial" only counts the invoices of the year. */
  async function save(data, { number: chosen, orderId = null, clientKey = null }, user) {
    const fy = financialYear(today())
    const serial = (await get('SELECT COALESCE(MAX(serial), 0) + 1 n FROM invoices WHERE fy = ?', fy)).n
    const number = chosen === null ? null : chosen || await nextNumber()
    const { lastInsertRowid: id } = await run('INSERT INTO invoices (number, fy, serial, order_id, client_key, data, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)',
      number, fy, serial, orderId, clientKey, JSON.stringify(data), user.id, now())
    return { id, number }
  }

  async function create(orderId, b, user) {
    return tx(async () => {
      const v = await forOrder(orderId, b.gst_rate)
      if (v.invoice) return v // pressed twice, or someone else just created it
      if (v.block) throw new AppError(409, v.block)
      if (b.total !== v.preview.order.total) throw new AppError(409, 'This order has changed. Reload the page and check it again.')
      const gstin = gstinText(b.buyer_gstin)
      const fields = {}
      const chosen = await chosenNumber(b.number, fields)
      const invoiceDate = text(b.invoice_date, 10) || today()
      if (!isDate(invoiceDate)) fields.invoice_date = 'Enter a valid invoice date'
      if (gstin && !isGstin(gstin)) fields.buyer_gstin = 'Enter a valid 15-character GSTIN'
      if (Object.keys(fields).length) throw bad('Please check the highlighted fields', fields)
      const buyer = { name: text(b.buyer_name, 120) || v.preview.order.customer, company: text(b.buyer_company, 120), gstin }
      const { number } = await save({ ...v.preview, buyer, invoice_date: invoiceDate }, { number: chosen, orderId }, user)
      await event(orderId, user.id, number ? `Invoice ${number} created` : 'Invoice created without a number')
      return forOrder(orderId)
    })
  }

  async function cancel(orderId, b, user) {
    return tx(async () => {
      await orders.detail(orderId)
      const row = await active(orderId)
      if (!row || row.number !== b.number) throw new AppError(409, 'This invoice was already cancelled. Reload the page.')
      await run('UPDATE invoices SET cancelled_at = ?, cancelled_by = ? WHERE id = ?', now(), user.id, row.id)
      await event(orderId, user.id, row.number ? `Invoice ${row.number} cancelled` : 'Invoice without a number cancelled')
      return forOrder(orderId)
    })
  }

  /* ───────── typed by hand, without an order ───────── */
  async function manual(b) {
    const { seller } = await sellerNow()
    const fields = {}
    const number = await chosenNumber(b.number, fields)
    const invoiceDate = text(b.invoice_date, 10) || today()
    if (!isDate(invoiceDate)) fields.invoice_date = 'Enter a valid invoice date'
    const buyer = { name: text(b.name, 120), company: text(b.company, 120), gstin: gstinText(b.gstin) }
    const phone = phone10(b.phone), email = text(b.email), state = text(b.state, 60)
    if (!buyer.name && !buyer.company) fields.name = 'Enter a name or a company'
    if (buyer.gstin && !isGstin(buyer.gstin)) fields.gstin = 'Enter a valid 15-character GSTIN'
    if (text(b.phone) && !phone) fields.phone = 'Enter a 10-digit mobile number'
    if (email && !isEmail(email)) fields.email = 'Enter a valid email'
    if (!Object.hasOwn(STATES, state)) fields.state = 'Choose the state'

    // one rate for the whole invoice; an item can have its own
    const common = text(b.gst_rate, 10), onTop = !!seller.gstin && b.gst_on_top === true
    if (seller.gstin && common && badRate(common)) fields.gst_rate = 'Enter 0 to 40'
    const gst = []
    const items = (Array.isArray(b.items) ? b.items.slice(0, 200) : []).map((i, n) => {
      const item = { name: text(i?.name, 160), variant: text(i?.size, 30), packaging: '', unit_price: int(i?.unit_price), qty: int(i?.qty) }
      if (!item.name) fields[`name:${n}`] = 'Enter what was sold'
      if (!(item.unit_price >= 0 && item.unit_price <= 1e6)) fields[`unit_price:${n}`] = 'Enter a price'
      if (!(item.qty >= 1 && item.qty <= 10000)) fields[`qty:${n}`] = 'Enter a whole number, 1 or more'
      if (seller.gstin) {
        const own = text(i?.rate, 10), rate = own || common, hsn = text(i?.hsn, 10)
        if (own && badRate(own)) fields[`rate:${n}`] = 'Enter 0 to 40'
        if (hsn && badHsn(hsn)) fields[`hsn:${n}`] = '4, 6 or 8 digits'
        gst.push({ rate: Number(rate), hsn })
      }
      return item
    })
    if (!items.length) fields.items = 'Add at least one item'
    const subtotal = items.reduce((s, i) => s + i.unit_price * i.qty, 0)
    const discount = int(b.discount ?? 0), shipping = int(b.shipping ?? 0), paid = Math.round(Number(b.paid ?? 0) * 100) / 100
    const base = subtotal - discount + shipping
    // GST is optional: with every rate left empty, the invoice has none
    const hasGst = !!seller.gstin && (!!common || items.some((_, n) => text(b.items[n]?.rate, 10)))
    const taxed = gst.some((g) => g.rate > 0)
    const sameState = state === seller.state
    const rates = taxed ? taxOn({ items, subtotal, total: base }, gst.map((g) => g.rate), sameState, onTop) : []
    // not rounded, so with GST on top this can have paise
    const beforeRoundOff = onTop ? rates.reduce((s, r) => s + r.cgst + r.sgst + r.igst, base * 100) / 100 : base
    const total = Math.round(beforeRoundOff)
    if (Number.isFinite(subtotal)) {
      if (!(discount >= 0 && discount <= subtotal)) fields.discount = 'Discount can’t be more than the items cost'
      if (!(shipping >= 0 && shipping <= 1e6)) fields.shipping = 'Enter a delivery charge in whole rupees'
      if (!fields.discount && !fields.shipping && !(paid >= 0 && paid <= total)) fields.paid = 'This is more than the total'
    }
    if (Object.keys(fields).length) throw bad('Please check the highlighted fields', fields)

    const address = text(b.address, 400).split('\n').map((l) => l.trim()).filter(Boolean)
    const order = {
      number: '', placed_at: '', customer: buyer.name || buyer.company, phone, email, fulfilment: 'manual',
      address: address.some((l) => plain(l).includes(plain(state))) ? address : [...address, state], state, items, subtotal, discount, promo: '', shipping, total,
    }
    const data = { seller, order, gst: hasGst ? gst : null, tax: taxed ? { place: state, sameState, rates, ...(onTop && { onTop }) } : null, buyer, paid, invoice_date: invoiceDate }
    return { data, number }
  }
  /** The quotation an invoice is made from. Each can have one active invoice. */
  async function fromQuotation(id) {
    const q = await get('SELECT id, number FROM quotations WHERE id = ?', int(id))
    if (!q) throw new AppError(409, 'This quotation was deleted. Reload the page.')
    const made = await get("SELECT number FROM invoices WHERE cancelled_at = '' AND CAST(json_extract(data, '$.quotation.id') AS INTEGER) = ?", q.id)
    if (made) throw new AppError(409, `Quotation ${q.number} already has invoice ${made.number}`)
    return q
  }
  async function preview(b) {
    const { data: { paid, ...invoice }, number } = await manual(b)
    if (b.quotation_id) await fromQuotation(b.quotation_id)
    return { invoice: { ...invoice, number: number === null ? null : number || await nextNumber() }, paid }
  }

  async function createManual(b, user) {
    const clientKey = text(b.clientKey, 64)
    if (clientKey.length < 16) throw bad('Missing invoice key')
    return tx(async () => {
      const repeat = await get('SELECT id FROM invoices WHERE client_key = ?', clientKey) // pressed twice, or retried
      if (repeat) return one(repeat.id)
      const { data, number } = await manual(b)
      if (b.quotation_id) data.quotation = await fromQuotation(b.quotation_id)
      const made = await save(data, { number, clientKey }, user)
      await orders.customerFromInvoice(data)
      const total = `₹${data.order.total.toLocaleString('en-IN')}`
      await note(db, user, `${made.number ? `Invoice ${made.number}` : 'Invoice without a number'} created (${data.order.customer}, ${total})${data.quotation ? ` from quotation ${data.quotation.number}` : ''}`, `/invoices/${made.id}`)
      return one(made.id)
    })
  }

  /** Any invoice by its own id, cancelled ones too */
  async function one(id) {
    const row = await get('SELECT * FROM invoices WHERE id = ?', id)
    if (!row) throw new AppError(404, 'Invoice not found')
    const { paid = 0, quotation, ...data } = JSON.parse(row.data)
    return {
      id: row.id, order_id: row.order_id, quotation: quotation && await get('SELECT id, number FROM quotations WHERE id = ?', quotation.id), cancelled_at: row.cancelled_at, paid: row.order_id ? (await orders.detail(row.order_id)).paid : paid,
      invoice: { number: row.number, created_at: row.created_at, ...data },
    }
  }
  async function cancelOne(id, user) {
    return tx(async () => {
      const v = await one(id)
      if (v.order_id) throw new AppError(409, 'Cancel this invoice from its order')
      if (v.cancelled_at) throw new AppError(409, 'This invoice was already cancelled. Reload the page.')
      await run('UPDATE invoices SET cancelled_at = ?, cancelled_by = ? WHERE id = ?', now(), user.id, id)
      await note(db, user, `${v.invoice.number ? `Invoice ${v.invoice.number}` : 'Invoice without a number'} cancelled`, `/invoices/${id}`)
      return one(id)
    })
  }

  /** view "created": every invoice, cancelled ones too. "todo": orders still without one. Otherwise both. */
  async function list(q) {
    const view = ['created', 'todo'].includes(q.view) ? q.view : 'all'
    const created = `SELECT i.id AS key, i.order_id, o.number AS order_number, i.number, 1 AS is_invoice, COALESCE(NULLIF(json_extract(i.data, '$.invoice_date'), ''), i.created_at) AS date, COALESCE(NULLIF(json_extract(i.data, '$.buyer.name'), ''), json_extract(i.data, '$.buyer.company')) AS name, json_extract(i.data, '$.buyer.company') AS company, json_extract(i.data, '$.order.phone') AS phone,
          CAST(json_extract(i.data, '$.order.total') AS NUMERIC) AS total, CASE WHEN i.cancelled_at != '' THEN 1 ELSE 0 END AS cancelled FROM invoices i LEFT JOIN orders o ON o.id = i.order_id`
    const todo = `SELECT id AS key, id AS order_id, number AS order_number, NULL AS number, 0 AS is_invoice, placed_at AS date, customer_name AS name, '' AS company, phone, total, 0 AS cancelled FROM orders o
          WHERE status != 'cancelled' AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.order_id = o.id AND i.cancelled_at = '')`
    const from = `(${{ created, todo }[view] || `${created} UNION ALL ${todo}`})`
    const s = `%${text(q.q, 80).replace(/[\\%_]/g, '\\$&')}%`
    const where = ["COALESCE(order_number, '')", "COALESCE(number, '')", 'name', "COALESCE(company, '')", 'phone'].map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')
    const p = [s, s, s, s, s]
    const count = (await get(`SELECT COUNT(*) n FROM ${from} WHERE ${where}`, ...p)).n
    const page = Math.max(1, parseInt(q.page, 10) || 1)
    const rows = await all(`SELECT * FROM ${from} WHERE ${where} ORDER BY date DESC, COALESCE(number, '') DESC, key DESC LIMIT ? OFFSET ?`, ...p, PAGE, (page - 1) * PAGE)
    return { view, rows, count, page, pages: Math.max(1, Math.ceil(count / PAGE)) }
  }

  return { settings, saveSettings, nextNumber, list, forOrder, create, cancel, preview, createManual, one, cancelOne }
}
