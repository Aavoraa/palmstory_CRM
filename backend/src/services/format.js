/*
 * How quotations and invoices look: logo, colours, lettering, wording and which parts are shown. The owner changes it
 * on the Format page. It applies to old papers too: what an invoice says (names, items, amounts) is saved with the invoice, its look is not.
 */
import { AppError, bad, now, oneOf, text } from './validate.js'
import { changes, note } from './activity.js'

const THANKS = 'THANK YOU FOR CHOOSING US', SIGNATURE = 'Authorised signature'
/** The Palm Story's own forms. An empty wording means this one. */
export const STANDARD = {
  logo: '', logo_size: 'normal', colours: null, font: 'standard',
  quotation: {
    text: {
      title: 'PRICE QUOTATION', customer: 'CUSTOMER DETAILS', products: 'PRODUCT DETAILS', terms: 'TERMS & CONDITIONS', closing: 'FOR THE PALM STORY', thanks: THANKS, signature: SIGNATURE,
      col_no: 'S. No.', col_name: 'Sweet / Product Name', col_rate: 'Rate Per Box', col_size: 'Quantity (kg)', col_qty: 'Unit (Boxes)', col_amount: 'Amount (₹)',
    },
    show: { logo: true, terms: true, closing: true, contact: true, signature: false, thanks: true },
  },
  invoice: {
    text: {
      title: 'TAX INVOICE', from: 'FROM', details: 'INVOICE DETAILS', customer: 'BILLING TO', products: 'PRODUCT DETAILS', words: 'AMOUNT IN WORDS', payment: 'PAYMENT DETAILS', thanks: THANKS, signature: SIGNATURE,
      col_no: 'SL NO', col_name: 'PRODUCT DESCRIPTION', col_rate: 'RATE PER BOX', col_size: 'QUANTITY (Kg)', col_qty: 'UNIT (Boxes)', col_amount: 'AMOUNT (₹)',
    },
    show: { logo: true, order_number: true, words: true, payment: true, signature: false, footer: true },
  },
}
const PAPERS = ['quotation', 'invoice']
const SIZES = ['small', 'normal', 'large'], FONTS = ['standard', 'classic', 'modern']
const MAX_LAYOUT = 2_000_000 // characters, about 1.5 MB
const MAX_LOGO = 150_000 // characters; the request as a whole may have 200 kB
const LABELS = { logo: 'logo', logo_size: 'logo size', colours: 'colours', font: 'lettering', quotation: 'quotation wording or parts', invoice: 'invoice wording or parts' }

/** How well white can be read on a #RRGGBB colour, from 1 to 21 (WCAG contrast) */
export function contrastWithWhite(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}

export function formatService(db) {
  async function saved() {
    const r = await db.get("SELECT value FROM settings WHERE key = 'format'")
    const f = r ? JSON.parse(r.value) : {}
    const paper = (p) => ({ text: { ...Object.fromEntries(Object.keys(STANDARD[p].text).map((k) => [k, ''])), ...f[p]?.text }, show: { ...STANDARD[p].show, ...f[p]?.show } })
    return { ...STANDARD, ...f, quotation: paper('quotation'), invoice: paper('invoice') }
  }
  /** The owner's own Word layouts: their names here, the files only when one is needed */
  async function layouts() {
    const rows = await db.all("SELECT key, json_extract(value, '$.name') AS name, json_extract(value, '$.version') AS version FROM settings WHERE key IN ('layout_quotation', 'layout_invoice')")
    const of = (p) => { const r = rows.find((x) => x.key === `layout_${p}`); return r ? { name: r.name, version: r.version } : null }
    return { quotation: of('quotation'), invoice: of('invoice') }
  }
  const get = async () => {
    const [f, own] = await Promise.all([saved(), layouts()])
    return { ...f, standard: STANDARD, layouts: own }
  }
  const paperOf = (p) => oneOf(p, PAPERS, 'Unknown paper')

  async function layout(paper) {
    const r = await db.get('SELECT value FROM settings WHERE key = ?', `layout_${paperOf(paper)}`)
    if (!r) throw new AppError(404, 'This layout is no longer used. Reload the page.')
    return JSON.parse(r.value)
  }
  async function saveLayout(paper, b, user) {
    paperOf(paper)
    const file = typeof b.file === 'string' ? b.file : '', name = text(b.name, 120) || 'layout.docx'
    if (file.length > MAX_LAYOUT) throw bad('This file is too large. Use smaller pictures in it and try again.')
    if (!/^UEsDB[A-Za-z0-9+/]+=*$/.test(file)) throw bad('Choose a Word file that ends in .docx') // a .docx is a zip file
    return db.tx(async () => {
      await db.run('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', `layout_${paper}`, JSON.stringify({ name, version: now(), file }))
      await note(db, user, `Own Word layout set for the ${paper}: ${name}`, '/format')
      return get()
    })
  }
  async function removeLayout(paper, user) {
    paperOf(paper)
    return db.tx(async () => {
      if ((await db.run('DELETE FROM settings WHERE key = ?', `layout_${paper}`)).changes) await note(db, user, `Own Word layout removed from the ${paper}`, '/format')
      return get()
    })
  }

  async function save(b, user) {
    const fields = {}
    const logo = typeof b.logo === 'string' ? b.logo : ''
    if (logo.length > MAX_LOGO) throw bad('This logo is too large. Choose a smaller picture.')
    if (logo && !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(logo)) throw bad('Choose a PNG or JPG picture for the logo')
    if (!SIZES.includes(b.logo_size) || !FONTS.includes(b.font)) throw new AppError(400, 'Reload the page and try again')
    let colours = null
    if (b.colours) {
      colours = { dark: text(b.colours.dark, 7).toLowerCase(), accent: text(b.colours.accent, 7).toLowerCase() }
      for (const k of ['dark', 'accent']) if (!/^#[0-9a-f]{6}$/.test(colours[k])) fields[k] = 'Choose a colour'
      if (!fields.dark && contrastWithWhite(colours.dark) < 4.5) fields.dark = 'Too light to read. Choose a darker colour.'
    }
    if (Object.keys(fields).length) throw bad('Please check the highlighted fields', fields)
    const next = { logo, logo_size: b.logo_size, colours, font: b.font }
    for (const p of PAPERS) {
      const { text: words, show } = STANDARD[p]
      next[p] = {
        // the standard wording is saved as empty
        text: Object.fromEntries(Object.keys(words).map((k) => { const t = text(b[p]?.text?.[k], k.startsWith('col_') ? 24 : 40); return [k, t === words[k] ? '' : t] })),
        show: Object.fromEntries(Object.keys(show).map((k) => [k, typeof b[p]?.show?.[k] === 'boolean' ? b[p].show[k] : show[k]])),
      }
    }
    return db.tx(async () => {
      const what = changes(await saved(), next, LABELS)
      await db.run("INSERT INTO settings VALUES ('format', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(next))
      if (what) await note(db, user, `Quotation and invoice format changed: ${what}`, '/format')
      return get()
    })
  }
  return { get, save, layout, saveLayout, removeLayout }
}
