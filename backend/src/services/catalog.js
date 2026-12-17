/*
 * Products, prices, shipping and promo codes. catalog.json is a copy of the website's own:
 * after changing a price on the website, run `npm run sync-catalog` and restart.
 * crm-products.json holds products sold only through the CRM, not on the website; and website products
 * to hide from the CRM's product lists (website orders for them still work); sync-catalog leaves it alone.
 * What staff choose from starts as this and is then changed on the Products page: see products.js.
 */
// imported, not read from disk, so that hosts which bundle the server include them
import website from '../../catalog.json' with { type: 'json' }
import own from '../../crm-products.json' with { type: 'json' }

const { freeShippingThreshold, shippingFee, promoCodes, ...catalog } = website
// once the website sells a product of the same name (slug), the website's version is used
for (const p of catalog.products) if (own.hidden.includes(p.slug)) p.hidden = true
catalog.products.push(...own.products.filter((p) => !catalog.products.some((x) => x.slug === p.slug)))

export { catalog }
export const COD_LIMIT = 3000

/** Looks up one line among these products; returns null if the product, size or box does not exist. */
export function packed(products, { slug, variantId, packId }) {
  const p = products.find((x) => x.slug === slug)
  const v = p?.variants.find((x) => x.id === variantId)
  const pack = catalog.packaging.find((x) => x.id === (packId || 'basic'))
  if (!p || !v || !pack) return null
  return { slug, variant_id: v.id, pack_id: pack.id, name: p.name, variant: v.label, packaging: pack.name, unit_price: v.price + pack.price }
}

/** One line of a website order, at the website's price */
export const resolveLine = (line) => packed(catalog.products, line)

export function websiteTotals(items, promo) {
  const subtotal = items.reduce((s, i) => s + i.unit_price * i.qty, 0)
  const rate = promo && Object.hasOwn(promoCodes, promo) ? promoCodes[promo] : 0
  const discount = Math.round(subtotal * rate)
  const shipping = subtotal >= freeShippingThreshold ? 0 : shippingFee
  return { subtotal, discount, promo: rate ? promo : '', shipping, total: subtotal - discount + shipping }
}
