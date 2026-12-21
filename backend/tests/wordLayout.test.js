import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { fill, marksIn, prepare } from '../../app/src/wordLayout.js'

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"'
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')
// "a|b" is two runs, "\t" a tab
const p = (s = '', pr = '') => `<w:p>${pr}${s ? s.split('|').map((r) => `<w:r><w:rPr><w:b/></w:rPr>${r.split(/(\t)/).filter(Boolean).map((t) => (t === '\t' ? '<w:tab/>' : `<w:t xml:space="preserve">${esc(t)}</w:t>`)).join('')}</w:r>`).join('') : ''}</w:p>`
const table = (...rows) => `<w:tbl>${rows.map((r) => `<w:tr>${r.map((c) => `<w:tc>${[c].flat().map((x) => p(x)).join('')}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`
const doc = (...parts) => new DOMParser().parseFromString(`<w:document ${W}><w:body>${parts.join('')}</w:body></w:document>`, 'text/xml')
/** Lines of text, the cells of a row joined with " / " */
function lines(d) {
  const text = (n) => Array.from(n.getElementsByTagName('w:t')).map((t) => t.textContent).join('').replace(/\s+/g, ' ').trim()
  const out = []
  for (const n of Array.from(d.getElementsByTagName('w:body')[0].childNodes)) {
    if (n.nodeName === 'w:p') out.push(text(n))
    else for (const tr of Array.from(n.getElementsByTagName('w:tr'))) out.push(Array.from(tr.getElementsByTagName('w:tc')).map((c) => Array.from(c.getElementsByTagName('w:p')).map(text).filter(Boolean).join(' + ')).join(' / '))
  }
  return out.map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.replace(/[ /]/g, ''))
}
const item = (n, o = {}) => ({ item_no: n, product: `Laddu ${n}`, rate: '100.00', size: '500 g', boxes: n, amount: `${n}00.00`, hsn: '', item_gst: '5', ...o })
const total = (kind, label, amount) => ({ kind, label, amount })
const values = (o = {}) => ({
  number: 'INV/2627/0009', date: '17-12-2026', order_no: '', name: 'Asha', company: 'Asha & Co', customer: 'Asha, Asha & Co', address: '1 Car St, Madurai', phone: '+91 9876543210', email: '', gstin: '', state: 'Tamil Nadu', contact: '+91 90000 00000', words: 'Three Hundred Only', paid: '', balance: '',
  items: [item(1), item(2)], totals: [total('sub_total', 'Subtotal', '300.00'), total('gst', 'GST 5%', '15.00'), total('grand_total', 'GRAND TOTAL', '315.00')], terms: [], ...o,
})

const blank = () => doc(
  p('T A X  I N V O I C E'), table([['FROM', 'The Palm Story', 'GSTIN: 33SELLER'], ['INVOICE DETAILS', 'Invoice |No:  ', 'Invoice Date:  ']]), p('B I L L I N G  T O'),
  table([['Name / Company: ', 'Address: ', 'GSTIN: ']]), p('Contact Number:'), p(),
  table(['SL NO', 'PRODUCT DESCRIPTION', 'UNIT (Boxes)', 'QTY (Kg)', 'AMOUNT (₹)'], ['1', '', '', '', ''], ['2', '', '', '', ''], ['', '', 'Sub Total', '₹'], ['', '', 'GST %', ''], ['', '', 'GRAND TOTAL', '₹']),
  p('AMOUNT IN WORDS'), table([['Rupees ', '']]), p('PAYMENT DETAILS'), table([['Account Name: X', 'A/C No: 123']]),
)
test('an empty invoice form is understood and filled in', () => {
  const d = blank()
  assert.deepEqual(prepare([d], 'invoice').missing, [])
  fill([d], values())
  assert.deepEqual(lines(d), [
    'T A X I N V O I C E', 'FROM + The Palm Story + GSTIN: 33SELLER / INVOICE DETAILS + Invoice No: INV/2627/0009 + Invoice Date: 17-12-2026', 'B I L L I N G T O',
    'Name / Company: Asha, Asha & Co + Address: 1 Car St, Madurai', 'Contact Number: +91 9876543210',
    'SL NO / PRODUCT DESCRIPTION / UNIT (Boxes) / QTY (Kg) / AMOUNT (₹)', '1 / Laddu 1 / 1 / 500 g / 100.00', '2 / Laddu 2 / 2 / 500 g / 200.00', '/ / Sub Total / ₹300.00', '/ / GST 5% / 15.00', '/ / GRAND TOTAL / ₹315.00',
    'AMOUNT IN WORDS', 'Rupees Three Hundred Only', 'PAYMENT DETAILS', 'Account Name: X + A/C No: 123',
  ])
  assert.deepEqual(marksIn([d]), [])
})
test('amounts the form has no row for are added, and rows without an amount go', () => {
  const d = blank()
  prepare([d], 'invoice')
  fill([d], values({ totals: [total('discount', 'Discount', '-20.00'), total('delivery', 'Delivery', '50.00'), total('sub_total', 'Subtotal', '330.00'), total('grand_total', 'GRAND TOTAL', '330.00')] }))
  assert.deepEqual(lines(d).filter((l) => l.startsWith('/ /')), ['/ / Discount / -₹20.00', '/ / Delivery / ₹50.00', '/ / Sub Total / ₹330.00', '/ / GRAND TOTAL / ₹330.00'])
})
test('a sample filled in for somebody else keeps the seller and loses the other customer', () => {
  const d = doc(
    table(['Seller', 'Bill To'], [['My Shop', 'GSTIN: 33SELLER', 'Phone: 111'], ['Ravi Kumar', '9 Old Street', 'Chennai', 'GSTIN: 33OTHER', 'Phone: 222']]),
    p('Invoice No: 77\tDate: 01/01/2025'),
    table(['#', 'Item', 'HSN', 'Rate', 'Qty', 'Total'], ['1', 'Halwa', '1704', '₹500', '3', '₹1,500'], ['2', 'Mysore Pak', '1704', '₹200', '1', '₹200'], ['', '', '', '', 'CGST 2.5%', '42.50'], ['', '', '', '', 'SGST 2.5%', '42.50'], ['', '', '', '', 'Round off', '0'], ['', '', '', '', 'Total', '₹1,785']),
    p('Rupees One Thousand Seven Hundred and Eighty Five Only'), p('Thank you, My Shop'),
  )
  assert.deepEqual(prepare([d], 'invoice').missing, [])
  fill([d], values({ gstin: '33BUYER' }))
  const out = lines(d)
  assert.deepEqual(out.slice(0, 3), ['Seller / Bill To', 'My Shop + GSTIN: 33SELLER + Phone: 111 / Asha, Asha & Co + 1 Car St, Madurai + GSTIN: 33BUYER + Phone: +91 9876543210', 'Invoice No: INV/2627/0009Date: 17-12-2026'])
  assert.deepEqual(out.slice(4), ['1 / Laddu 1 / / ₹100.00 / 1 / ₹100.00', '2 / Laddu 2 / / ₹100.00 / 2 / ₹200.00', '/ / / / Subtotal / ₹300.00', '/ / / / GST 5% / 15.00', '/ / / / Round off / 0', '/ / / / Total / ₹315.00', 'Rupees Three Hundred Only', 'Thank you, My Shop'])
  assert.doesNotMatch(out.join(), /Ravi|Old Street|Chennai|OTHER|222|Halwa|1,785/)
})
test('a label and its value in cells of their own', () => {
  const d = doc(
    table(['Quotation No', ':', 'Q-5'], ['Date', ':', ''], ['Customer Name', ':', 'Ravi'], ['Company', ':', ''], ['Mobile', '', '']),
    table(['S. No.', 'Sweet / Product Name', 'Quantity', 'Unit', 'Amount'], ['1', '', '', '', ''], ['', '', 'GRAND TOTAL', '₹']),
    p('TERMS & CONDITIONS'), p('1. Old one'), p('2. Old two'), p('For The Palm Story'), p('Contact Number : +91 1'),
  )
  assert.deepEqual(prepare([d], 'quotation').missing, [])
  fill([d], values({ number: 'QT-1001', company: '', terms: ['Pay first.', 'Then eat.', 'Enjoy.'] }))
  assert.deepEqual(lines(d), ['Quotation No / : / QT-1001', 'Date / : / 17-12-2026', 'Customer Name / : / Asha', 'Mobile / +91 9876543210 /', 'S. No. / Sweet / Product Name / Quantity / Unit / Amount', '1 / Laddu 1 / 500 g / 1 / 100.00', '2 / Laddu 2 / 500 g / 2 / 200.00',
    '/ / Subtotal / ₹300.00', '/ / GST 5% / ₹15.00', '/ / GRAND TOTAL / ₹315.00', 'TERMS & CONDITIONS', '1. Pay first.', '2. Then eat.', '3. Enjoy.', 'For The Palm Story', 'Contact Number : +91 90000 00000'])
})
test('marks typed in Word win, and what is missing is named', () => {
  const d = doc(p('Bill no {number} of {date}'), p('To: {company}'), table(['{item_no}', '{product} ({size})', '{boxes}', '{amount}']), p('Total {grand_total}'), p('Name: somebody'))
  assert.deepEqual(prepare([d], 'invoice').missing, [])
  fill([d], values({ name: '{date}' })) // text from a customer is never read as a mark of its own
  assert.deepEqual(lines(d).slice(0, 5), ['Bill no INV/2627/0009 of 17-12-2026', 'To: Asha & Co', '1 / Laddu 1 (500 g) / 1 / 100.00', '2 / Laddu 2 (500 g) / 2 / 200.00', 'Total 315.00'])
  assert.deepEqual(prepare([doc(p('Dear Sir, this is only a letter.'))], 'invoice').missing, ['number', 'date', 'name', 'product', 'amount', 'grand_total'])
})
test('text boxes become normal text below their line', () => {
  const box = `<mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:extent cx="5000000" cy="900000"/><wps:wsp><wps:txbx><w:txbxContent>${p('1. Old one')}${p('2. Old two')}</w:txbxContent></wps:txbx></wps:wsp></w:drawing></mc:Choice><mc:Fallback><w:pict>${p('1. Old one')}</w:pict></mc:Fallback></mc:AlternateContent>`
  const d = doc(`<w:p><w:r>${box}</w:r><w:r><w:t>T E R M S &amp; C O N D I T I O N S</w:t></w:r></w:p>`, p('For The Palm Story'))
  prepare([d], 'quotation')
  fill([d], values({ terms: ['New.'] }))
  assert.deepEqual(lines(d), ['T E R M S & C O N D I T I O N S', '1. New.', 'For The Palm Story'])
})
