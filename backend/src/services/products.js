/*
 * The products and prices staff choose from in orders, quotations and invoices. The owner changes them on the Products page.
 * Until the first change the list comes from catalog.json and crm-products.json. Website orders never use it: they are
 * checked against the website's own prices in catalog.json, so a change here can't make the CRM refuse them.
 */
import { catalog, packed } from './catalog.js'
import { AppError, bad, int, oneOf, text } from './validate.js'
import { note } from './activity.js'

const MAX_SIZES = 20
const rupees = (n) => `₹${n.toLocaleString('en-IN')}`
const same = (a) => a.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '')
const id = (s) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '')
const sizeId = (s) => id(s.replace(/\s/g, ''))

export function productService(db) {
  async function list() {
    const r = await db.get("SELECT value FROM settings WHERE key = 'products'")
    return r ? JSON.parse(r.value) : catalog.products.filter((p) => !p.hidden)
  }
  const save = (products) =>
    db.run("INSERT INTO settings VALUES ('products', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(products))

  /** The list, and the website products that are not on it marked hidden: older orders still need them */
  async function everything() {
    const products = await list()
    return [...products, ...catalog.products.filter((p) => !products.some((x) => x.slug === p.slug)).map((p) => ({ ...p, hidden: true }))]
  }

  function parse(b, products, old) {
    const fields = {}
    const name = text(b.name, 120)
    if (!same(name)) fields.name = 'Enter the product name'
    else if (products.some((p) => p !== old && same(p.name) === same(name))) fields.name = 'This product is already in the list'
    const category = oneOf(b.category, catalog.categories.map((c) => c.slug), 'Choose a category')
    if (!Array.isArray(b.variants) || !b.variants.length) throw bad('Add at least one size')
    if (b.variants.length > MAX_SIZES) throw bad(`A product can have up to ${MAX_SIZES} sizes`)
    const seen = new Set()
    const variants = b.variants.map((v, n) => {
      const label = text(v?.label, 60), price = int(v?.price)
      // a size with another name is another size, so that an older order never turns into it
      const key = old?.variants.find((x) => x.label === label)?.id ?? sizeId(label)
      if (!key) fields[`label:${n}`] = 'Enter a size'
      else if (seen.has(key)) fields[`label:${n}`] = 'This size is there twice'
      if (!(price >= 1 && price <= 1e6)) fields[`price:${n}`] = 'Enter a price'
      seen.add(key)
      return { id: key, label, price }
    })
    if (Object.keys(fields).length) throw bad('Please check the highlighted fields', fields)
    return { name, category, variants }
  }
  const find = (products, slug) => {
    const p = products.find((x) => x.slug === slug)
    if (!p) throw new AppError(404, 'This product is no longer in the list')
    return p
  }

  const create = (b, user) => db.tx(async () => {
    const products = await list()
    const p = parse(b, products)
    let slug = id(p.name)
    for (let n = 2; products.some((x) => x.slug === slug); n++) slug = `${id(p.name)}-${n}`
    await save([...products, { slug, ...p }])
    await note(db, user, `Product added: ${p.name} (${p.variants.map((v) => `${v.label} ${rupees(v.price)}`).join(', ')})`, '/products')
    return list()
  })

  const update = (slug, b, user) => db.tx(async () => {
    const products = await list()
    const old = find(products, slug)
    const p = parse(b, products, old)
    const what = []
    if (p.name !== old.name) what.push(`renamed from ${old.name}`)
    if (p.category !== old.category) what.push('category')
    for (const v of p.variants) {
      const was = old.variants.find((x) => x.id === v.id)
      if (!was) what.push(`${v.label} added at ${rupees(v.price)}`)
      else if (was.price !== v.price) what.push(`${v.label} from ${rupees(was.price)} to ${rupees(v.price)}`)
    }
    for (const v of old.variants) if (!p.variants.some((x) => x.id === v.id)) what.push(`${v.label} removed`)
    await save(products.map((x) => (x === old ? { slug, ...p } : x)))
    if (what.length) await note(db, user, `Product changed: ${p.name} (${what.join(', ')})`, '/products')
    return list()
  })

  const remove = (slug, user) => db.tx(async () => {
    const products = await list()
    const old = find(products, slug)
    await save(products.filter((p) => p !== old))
    await note(db, user, `Product removed: ${old.name}`, '/products')
    return list()
  })

  /** Finds order lines in the list; null when the product, size or box is not there */
  async function finder() {
    const products = await everything()
    return (line) => packed(products, line)
  }
  return { list, everything, create, update, remove, finder }
}
