// npm run sync-catalog: copies products, prices, shipping and promo codes from the website project into catalog.json
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const website = process.env.WEBSITE_PATH || fileURLToPath(new URL('../../../thepalmstory_website', import.meta.url))
const load = (file) => import(pathToFileURL(resolve(website, 'frontend/src/data', file)))
const { PRODUCTS, PACKAGING, CATEGORIES } = await load('products.js')
const { FREE_SHIPPING_THRESHOLD, SHIPPING_FEE, PROMO_CODES } = await load('site.js')

const catalog = {
  products: PRODUCTS.map((p) => ({ slug: p.slug, name: p.name, category: p.category, variants: p.variants.map(({ id, label, price }) => ({ id, label, price })) })),
  packaging: PACKAGING.map(({ id, name, price }) => ({ id, name, price })),
  categories: CATEGORIES.map(({ slug, name }) => ({ slug, name })),
  freeShippingThreshold: FREE_SHIPPING_THRESHOLD, shippingFee: SHIPPING_FEE, promoCodes: PROMO_CODES,
}
writeFileSync(new URL('../catalog.json', import.meta.url), JSON.stringify(catalog, null, 2) + '\n')
console.log(`Saved ${catalog.products.length} products from ${website}. Restart the server to use them.`)
