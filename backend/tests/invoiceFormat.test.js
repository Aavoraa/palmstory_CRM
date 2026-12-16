import { test } from 'node:test'
import assert from 'node:assert/strict'
import { amounts, boxSize, inWords } from '../../app/src/invoiceFormat.js'
import { taxOn } from '../src/services/invoices.js'

test('amounts in words', () => {
  for (const [n, s] of [[0, 'Zero'], [720, 'Seven Hundred and Twenty'], [1005, 'One Thousand and Five'], [19400, 'Nineteen Thousand Four Hundred'],
    [125099, 'One Lakh Twenty Five Thousand and Ninety Nine'], [10000000, 'One Crore'], [1230000000, 'One Hundred and Twenty Three Crore']]) assert.equal(inWords(n), `${s} Only`)
})
test('paise in words', () => {
  assert.equal(inWords(2365.65), 'Two Thousand Three Hundred and Sixty Five and Sixty Five Paise Only')
  assert.equal(inWords(1102.5), 'One Thousand One Hundred and Two and Fifty Paise Only')
})
test('the size of a box', () => {
  assert.equal(boxSize({ name: 'Halwa', variant: '250 g' }), '250 g')
  assert.equal(boxSize({ name: 'Halwa, 1 kg', variant: '' }), '1 kg')
  assert.equal(boxSize({ name: 'Laddu', variant: '', kg: 2.5 }), '2.5 kg')
  assert.equal(boxSize({ name: 'Laddu', variant: '' }), '–')
})
test('the printed lines always add up to the total', () => {
  for (const [discount, shipping] of [[0, 0], [33, 0], [0, 80], [33, 80], [1106, 50]]) {
    for (const same of [true, false]) {
      const items = [{ unit_price: 333, qty: 2 }, { unit_price: 100, qty: 1 }, { unit_price: 340, qty: 1 }]
      const gst = [{ rate: 18 }, { rate: 5 }, { rate: 0 }]
      const order = { items, subtotal: 1106, discount, shipping, total: 1106 - discount + shipping }
      const a = amounts({ order, gst, tax: { sameState: same, rates: taxOn(order, gst.map((g) => g.rate), same) } })
      const sum = (x) => x.reduce((s, v) => s + v, 0)
      assert.equal(sum(a.lines) - a.discount + a.shipping, a.subtotal)
      assert.equal(a.subtotal + sum(a.gst.map((r) => r[1])), order.total * 100)
      assert.ok([...a.lines, a.discount, a.shipping].every((v) => v >= 0))
      // discount and delivery are worth what they should be without GST, give or take rounding
      const k = sum(items.map((i, n) => (i.unit_price * i.qty * 100) / (1 + gst[n].rate / 100))) / 1106
      assert.ok(Math.abs(a.discount - discount * k) < 4 && Math.abs(a.shipping - shipping * k) < 4)
    }
  }
})
test('GST on top adds up without rounding', () => {
  const order = { items: [{ unit_price: 901, qty: 1 }, { unit_price: 100, qty: 1 }], subtotal: 1001, discount: 10, shipping: 60, total: 0 }
  for (const same of [true, false]) {
    const rates = taxOn({ ...order, total: 1051 }, [5, 12], same, true)
    order.total = rates.reduce((s, r) => s + r.cgst + r.sgst + r.igst, 105100) / 100
    const a = amounts({ order, gst: [{ rate: 5 }, { rate: 12 }], tax: { sameState: same, onTop: true, rates } })
    assert.equal(a.lines[0] + a.lines[1] - a.discount + a.shipping, a.subtotal)
    assert.equal(a.gst.reduce((s, r) => s + r[1], a.subtotal), Math.round(order.total * 100))
    assert.equal(a.gst.length, 2)
  }
})
test('free items with a paid delivery, and no GST at all', () => {
  const order = { items: [{ unit_price: 0, qty: 1 }], subtotal: 0, discount: 0, shipping: 50, total: 50 }
  const a = amounts({ order, gst: [{ rate: 5 }], tax: { sameState: true, rates: taxOn(order, [5], true) } })
  assert.equal(a.shipping, a.subtotal)
  assert.deepEqual(amounts({ order, gst: null, tax: null }), { lines: [0], discount: 0, shipping: 5000, subtotal: 5000, gst: [] })
})
