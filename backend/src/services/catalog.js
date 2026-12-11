/*
 * Products, prices, shipping and promo codes. catalog.json is a copy of the website's own:
 * after changing a price on the website, run `npm run sync-catalog` and restart.
 */
import { readFileSync } from 'node:fs'

const { freeShippingThreshold, shippingFee, promoCodes, ...catalog } = JSON.parse(readFileSync(new URL('../../catalog.json', import.meta.url), 'utf8'))

export { catalog }
export const COD_LIMIT = 3000

/** Looks up one cart line; returns null if the product, size or box does not exist. */
export function resolveLine({ slug, variantId, packId }) {
  const p = catalog.products.find((x) => x.slug === slug)
  const v = p?.variants.find((x) => x.id === variantId)
  const pack = catalog.packaging.find((x) => x.id === (packId || 'basic'))
  if (!p || !v || !pack) return null
  return { slug, variant_id: v.id, pack_id: pack.id, name: p.name, variant: v.label, packaging: pack.name, unit_price: v.price + pack.price }
}

export function websiteTotals(items, promo) {
  const subtotal = items.reduce((s, i) => s + i.unit_price * i.qty, 0)
  const rate = promo && Object.hasOwn(promoCodes, promo) ? promoCodes[promo] : 0
  const discount = Math.round(subtotal * rate)
  const shipping = subtotal >= freeShippingThreshold ? 0 : shippingFee
  return { subtotal, discount, promo: rate ? promo : '', shipping, total: subtotal - discount + shipping }
}
