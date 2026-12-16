/* Works out what the printed invoice shows. No imports, so the server tests can check it too. */

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']

/** Rupees and paise in words, counted in lakhs and crores */
export function inWords(amount) {
  const n = Math.floor(Math.round(amount * 100) / 100), paise = Math.round(amount * 100) % 100
  const below100 = (x) => (x < 20 ? ONES[x] : `${TENS[Math.floor(x / 10)]} ${ONES[x % 10]}`.trim())
  const words = (x) => {
    for (const [size, name] of [[1e7, 'Crore'], [1e5, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']]) {
      if (x >= size) {
        const rest = x % size
        return `${words(Math.floor(x / size))} ${name}${rest ? ` ${rest < 100 ? 'and ' : ''}${words(rest)}` : ''}`
      }
    }
    return below100(x)
  }
  return `${n ? words(n) : 'Zero'}${paise ? ` and ${words(paise)} Paise` : ''} Only`
}

/** What one box holds ("250 g"), from its size or its name */
export function boxSize(i) {
  if (i.variant) return i.variant
  if (i.kg) return `${i.kg} kg` // typed on invoices made before boxes had a size
  return /\d+(?:\.\d+)?\s*(?:kg|g)\b/i.exec(i.name)?.[0] || '–'
}

/**
 * The amounts in the product table, in paise. Prices include GST unless it was added on top, so it is taken out of every line here:
 * lines, less discount, plus delivery, come to the sub total, and the sub total and GST come to the order total.
 */
export function amounts({ order: o, gst, tax }) {
  const gross = o.items.map((i) => i.unit_price * i.qty * 100)
  if (!tax) return { lines: gross, discount: o.discount * 100, shipping: o.shipping * 100, subtotal: o.total * 100, gst: [] }
  // CGST and SGST are worked out and saved separately, but printed as one line
  const rows = tax.rates.filter((r) => r.rate > 0).map((r) => [`${tax.sameState ? 'GST' : 'IGST'} ${r.rate}%`, r.cgst + r.sgst + r.igst])
  if (tax.onTop) {
    const subtotal = tax.rates.reduce((a, r) => a + r.taxable, 0)
    return { lines: gross, discount: o.discount * 100, shipping: o.shipping * 100, subtotal, gst: rows }
  }
  const lines = gross.map((v, n) => Math.round((v * 100) / (100 + gst[n].rate)))
  const sum = lines.reduce((a, b) => a + b, 0)
  const subtotal = tax.rates.reduce((a, r) => a + r.taxable, 0)
  let discount = 0, shipping = 0
  if (o.shipping && !o.discount) shipping = subtotal - sum
  else if (o.shipping) {
    // both are shared across the items by value, so the same part of each is GST
    shipping = Math.round((o.shipping * 100 * sum) / (o.subtotal * 100))
    discount = sum + shipping - subtotal
  } else if (o.discount) discount = sum - subtotal
  else if (sum !== subtotal) lines[lines.indexOf(Math.max(...lines))] += subtotal - sum // a paisa lost in rounding
  return { lines, discount, shipping, subtotal, gst: rows }
}
