/*
 * Best sellers and the month so far. Counts orders that are not cancelled, and invoices made without an order
 * (typed, or from a quotation). An invoice made from an order is already counted with its order.
 */
import { catalog } from './catalog.js'
import { productService } from './products.js'
import { today } from './validate.js'

const addDays = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10)
const startOf = (day) => new Date(`${day}T00:00:00+05:30`).toISOString() // midnight in India
// the same product is not always typed the same: "Plum Cake- Egg", "Plum Cake - Egg"
const key = (name) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const CATEGORY = Object.fromEntries(catalog.categories.map((c) => [c.slug, c.name]))
const SIZE = /^(.+), ((?:Tin · )?\d+(?:\.\d+)? ?k?g|Box of \d+)$/i

/** Days are YYYY-MM-DD; "now" and "same" cover equally many days, "last" the whole month before */
export function months(day) {
  const first = `${day.slice(0, 7)}-01`
  const lastFirst = `${addDays(first, -1).slice(0, 7)}-01`
  const sameEnd = addDays(lastFirst, Number(day.slice(8)) - 1)
  return { now: [first, day], same: [lastFirst, sameEnd < first ? sameEnd : addDays(first, -1)], last: [lastFirst, addDays(first, -1)] }
}

export function reportService(db) {
  const products = productService(db)
  async function sales([from, to]) {
    const p = [startOf(from), startOf(addDays(to, 1))]
    const [orders, invoices] = await Promise.all([
      db.get("SELECT COUNT(*) n, COALESCE(SUM(total), 0) amount FROM orders WHERE status != 'cancelled' AND placed_at >= ? AND placed_at < ?", ...p),
      db.get("SELECT COUNT(*) n, COALESCE(SUM(CAST(json_extract(data, '$.order.total') AS NUMERIC)), 0) amount FROM invoices WHERE order_id IS NULL AND cancelled_at = '' AND created_at >= ? AND created_at < ?", ...p),
    ])
    const n = orders.n + invoices.n, amount = Math.round((orders.amount + invoices.amount) * 100) / 100
    return { from, to, orders, invoices, n, amount, average: n ? Math.round(amount / n) : 0 }
  }

  async function bestSellers(range) {
    const p = range ? [startOf(range[0]), startOf(addDays(range[1], 1))] : ['', '9999']
    const [known, ordered, invoices] = await Promise.all([
      products.everything(),
      db.all("SELECT i.name, i.variant, i.unit_price, i.qty FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.status != 'cancelled' AND o.placed_at >= ? AND o.placed_at < ?", ...p),
      db.all("SELECT data FROM invoices WHERE order_id IS NULL AND cancelled_at = '' AND created_at >= ? AND created_at < ?", ...p),
    ])
    const names = new Map(known.map((p) => [key(p.name), p]).reverse()) // the list wins over a website product of the same name
    const found = new Map()
    for (const i of [...ordered, ...invoices.flatMap((r) => JSON.parse(r.data).order.items)]) {
      const [, name = i.name, inName = ''] = (!i.variant && SIZE.exec(i.name)) || [] // older invoices have the size in the name
      const size = (i.variant || inName).toLowerCase().replace(/(\d) ?(k?g)\b/, '$1 $2')
      const k = key(name), product = names.get(k)
      const x = found.get(k) || { name: product?.name || name, category: CATEGORY[product?.category] || '', qty: 0, amount: 0, sizes: {} }
      x.qty += i.qty
      x.amount += i.qty * i.unit_price
      if (size) x.sizes[size] = (x.sizes[size] || 0) + i.qty
      found.set(k, x)
    }
    return [...found.values()].map((x) => ({ ...x, sizes: Object.entries(x.sizes).sort((a, b) => b[1] - a[1]).map(([size, qty]) => ({ size, qty })) }))
  }

  async function report(q) {
    const m = months(today())
    const period = ['last', 'all'].includes(q.period) ? q.period : 'now'
    const [now, same, last, products] = await Promise.all([sales(m.now), sales(m.same), sales(m.last), bestSellers(period === 'all' ? null : m[period])])
    return { now, same, last, period, products }
  }
  return { report }
}
