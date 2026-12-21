/* Price quotations. Unlike an invoice, a quotation can be edited or deleted, and GST is added on top of its prices. */
import { AppError, bad, text, int, isDate, phone10, now } from './validate.js'
import { changes, note } from './activity.js'

const PAGE = 25
// The wording of The Palm Story's own quotation form. A new quotation starts with these terms; each can be removed, and others added.
export const DEFAULTS = {
  gst_rate: 5,
  contact: '+91 90039 81546',
  terms: [
    'Please verify all product prices, quantities and packaging details before confirming the order.',
    '70% advance payment is required to confirm the order.',
    'The remaining 30% must be paid one day before dispatch.',
    '5% GST will be applicable.',
    'Delivery charges will be extra.',
  ],
}

const PARTS = { to: 'name', company: 'company', address: 'address', phone: 'mobile number', date: 'date', items: 'products', gst_rate: 'GST', terms: 'terms', contact: 'contact number' }
const rupees = (paise) => `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0 })}`
const about = (q) => `${q.to || q.company}, ${rupees(q.total)}`

/** Line amounts are whole rupees; GST, round-off and the grand total are in paise */
export function quoteTotals(items, rate) {
  const subtotal = items.reduce((s, i) => s + i.amount, 0)
  const gst = Math.round(subtotal * rate)
  const beforeRoundOff = subtotal * 100 + gst
  const total = Math.round(beforeRoundOff / 100) * 100
  const round_off = total - beforeRoundOff
  return { subtotal, gst, round_off, total }
}

export function quotationService(db) {
  const { get, all, run, tx } = db

  function parse(b) {
    const fields = {}
    const q = {
      to: text(b.to, 120), company: text(b.company, 120), address: text(b.address, 400), phone: phone10(b.phone), date: text(b.date, 10),
      contact: text(b.contact, 60),
      // not called "terms": quotations made earlier have a copy under that name which was changed by the GST rate
      term_list: (Array.isArray(b.terms) ? b.terms : DEFAULTS.terms).map((t) => text(t, 400).replace(/\s+/g, ' ')).filter(Boolean).slice(0, 40),
    }
    if (!q.to && !q.company) fields.to = 'Enter a name or a company'
    if (text(b.phone) && !q.phone) fields.phone = 'Enter a 10-digit mobile number'
    if (!isDate(q.date)) fields.date = 'Choose a date'
    const rate = text(String(b.gst_rate ?? ''), 10) || '0' // empty means no GST
    if (!/^\d{1,2}(\.\d{1,2})?$/.test(rate) || Number(rate) > 40) fields.gst_rate = 'Enter 0 to 40'
    q.gst_rate = Number(rate)
    q.items = (Array.isArray(b.items) ? b.items.slice(0, 200) : []).map((i, n) => {
      const item = { name: text(i?.name, 160), unit: text(i?.unit, 30), qty: typeof i?.qty === 'number' ? i.qty : NaN, unit_price: int(i?.unit_price) }
      if (!item.name) fields[`name:${n}`] = 'Enter the product'
      if (!(item.qty > 0 && item.qty <= 1e5) || Math.round(item.qty * 1000) / 1000 !== item.qty) fields[`qty:${n}`] = 'Enter a quantity'
      if (!(item.unit_price >= 0 && item.unit_price <= 1e6)) fields[`unit_price:${n}`] = 'Enter a price'
      if (b.compare === true) item.option = Math.min(10, Math.max(1, int(i?.option) || 1))
      return { ...item, amount: Math.round(item.qty * item.unit_price) }
    })
    if (!q.items.length) fields.items = 'Add at least one product'
    if (Object.keys(fields).length) throw bad('Please check the highlighted fields', fields)
    if (b.compare !== true) return { ...q, ...quoteTotals(q.items, q.gst_rate) }
    // Options to compare: each gets its own table and grand total. Numbered 1, 2, 3 in the order they come, with the products of each option together.
    const order = [...new Set(q.items.map((i) => i.option))]
    q.items = order.flatMap((o, n) => q.items.filter((i) => i.option === o).map((i) => ({ ...i, option: n + 1 })))
    const options = order.map((_, n) => quoteTotals(q.items.filter((i) => i.option === n + 1), q.gst_rate))
    return { ...q, compare: true, options, ...options[0] } // the list of quotations shows the first option's total
  }

  async function detail(id) {
    const r = await get('SELECT q.*, u.name AS user FROM quotations q LEFT JOIN users u ON u.id = q.created_by WHERE q.id = ?', id)
    if (!r) throw new AppError(404, 'Quotation not found')
    const invoice = await get("SELECT id, number FROM invoices WHERE cancelled_at = '' AND CAST(json_extract(data, '$.quotation.id') AS INTEGER) = ?", id) || null
    const { term_list, extra_terms = [], ...stored } = JSON.parse(r.data)
    const data = stored.compare
      ? (() => {
          const order = [...new Set(stored.items.map((i) => i.option))]
          const options = order.map((option) => quoteTotals(stored.items.filter((i) => i.option === option), stored.gst_rate))
          return { ...stored, options, ...options[0] }
        })()
      : { ...stored, ...quoteTotals(stored.items, stored.gst_rate) }
    return { ...data, invoice, terms: term_list || [...DEFAULTS.terms, ...extra_terms], standard_terms: DEFAULTS.terms, id: r.id, number: r.number, version: r.version, created_at: r.created_at, updated_at: r.updated_at, user: r.user }
  }

  async function create(b, user) {
    const clientKey = text(b.clientKey, 64)
    if (clientKey.length < 16) throw bad('Missing quotation key')
    return tx(async () => {
      const repeat = await get('SELECT id FROM quotations WHERE client_key = ?', clientKey) // pressed twice, or retried
      if (repeat) return detail(repeat.id)
      const { lastInsertRowid: id } = await run('INSERT INTO quotations (client_key, data, created_by, created_at, updated_at) VALUES (?,?,?,?,?)', clientKey, JSON.stringify(parse(b)), user.id, now(), now())
      await run('UPDATE quotations SET number = ? WHERE id = ?', `QT-${1000 + id}`, id)
      const q = await detail(id)
      await note(db, user, `Quotation ${q.number} created (${about(q)})`, `/quotations/${id}`)
      return q
    })
  }

  const update = (id, b, user) => tx(async () => {
    const old = await detail(id)
    if (b.version !== old.version) throw new AppError(409, 'Someone else changed this quotation while you were editing. Reload it and try again.')
    await run('UPDATE quotations SET data = ?, updated_at = ?, version = version + 1 WHERE id = ?', JSON.stringify(parse(b)), now(), id)
    const q = await detail(id)
    const what = changes(old, q, PARTS)
    const total = q.total === old.total ? '' : `. Total changed from ${rupees(old.total)} to ${rupees(q.total)}`
    if (what) await note(db, user, `Quotation ${q.number} edited: ${what}${total}`, `/quotations/${id}`)
    return q
  })

  const remove = (id, user) => tx(async () => {
    const q = await detail(id)
    await run('DELETE FROM quotations WHERE id = ?', id)
    await note(db, user, `Quotation ${q.number} deleted (${about(q)})`)
    return { ok: true }
  })

  async function list(q) {
    const s = `%${text(q.q, 80).replace(/[\\%_]/g, '\\$&')}%`
    const from = `(SELECT id, number, json_extract(data, '$.to') AS name, json_extract(data, '$.company') AS company, json_extract(data, '$.phone') AS phone,
      json_extract(data, '$.date') AS date, json_extract(data, '$.compare') AS compare, CAST(json_extract(data, '$.total') AS NUMERIC) AS total,
      (SELECT i.number FROM invoices i WHERE i.cancelled_at = '' AND CAST(json_extract(i.data, '$.quotation.id') AS INTEGER) = quotations.id) AS invoice FROM quotations)`
    const where = ['number', 'name', 'company', 'phone'].map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')
    const count = (await get(`SELECT COUNT(*) n FROM ${from} WHERE ${where}`, s, s, s, s)).n
    const page = Math.max(1, parseInt(q.page, 10) || 1)
    const rows = await all(`SELECT * FROM ${from} WHERE ${where} ORDER BY id DESC LIMIT ? OFFSET ?`, s, s, s, s, PAGE, (page - 1) * PAGE)
    return { rows, count, page, pages: Math.max(1, Math.ceil(count / PAGE)) }
  }

  return { create, update, remove, detail, list, defaults: () => ({ ...DEFAULTS, standard_terms: DEFAULTS.terms }) }
}
