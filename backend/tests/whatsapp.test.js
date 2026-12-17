import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatLink, kindFor, message, messageKinds } from '../../app/src/whatsapp.js'

const o = (x = {}) => ({
  number: 'TPS-1004', customer_name: 'Meena R', fulfilment: 'delivery', status: 'confirmed', total: 19450, paid: 0, due_date: '', courier: '', tracking: '',
  items: [{ name: 'Karupatti Laddu', variant: '500 g', qty: 20 }, { name: 'Loose karupatti', variant: '', qty: 1 }], ...x,
})
test('each message has what the customer needs', () => {
  assert.equal(message('confirmed', o({ paid: 10000, due_date: '2026-12-20' })), `Hello Meena R,

Your order *TPS-1004* is confirmed. Thank you!

• Karupatti Laddu, 500 g × 20
• Loose karupatti × 1

*Total: ₹19,450*
Paid: ₹10,000
Balance to pay: ₹9,450
Needed by: 20-12-2026

We will let you know when it is ready.

– The Palm Story`)
  assert.match(message('dispatched', o({ courier: 'ST Courier', tracking: 'AB12', paid: 19450 })), /on its way\.\n\nCourier: ST Courier\nTracking number: AB12\n\n– The Palm Story$/)
  assert.match(message('dispatched', o()), /on its way\.\n\nBalance to pay: ₹19,450\n\n– /)
  assert.match(message('dispatched', o({ paid: 19450 })), /on its way\.\n\n– /) // no empty gap
  assert.match(message('delivered', o()), /has been delivered/)
  assert.match(message('delivered', o({ fulfilment: 'pickup' })), /for collecting/)
})
test('the message fits the order, and survives the link', () => {
  assert.deepEqual(['new', 'confirmed', 'packed', 'dispatched', 'delivered'].map((status) => kindFor(o({ status }))), ['confirmed', 'confirmed', 'confirmed', 'dispatched', 'delivered'])
  assert.deepEqual(messageKinds(o({ fulfilment: 'pickup' })).map((k) => k[0]), ['confirmed', 'delivered'])
  const text = 'A & B #1 + 50%\n*₹5*'
  assert.equal(new URL(chatLink('9000000001', text)).searchParams.get('text'), text)
  assert.equal(chatLink('9000000001'), 'https://wa.me/919000000001')
})
