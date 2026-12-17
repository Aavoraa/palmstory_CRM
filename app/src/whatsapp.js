/* The ready-made WhatsApp messages. No imports, so the server tests can check them too. */
const rs = (n) => `₹${n.toLocaleString('en-IN')}`
const ddmm = (d) => d.split('-').reverse().join('-')

export const chatLink = (phone, text = '') => `https://wa.me/91${phone}${text ? `?text=${encodeURIComponent(text)}` : ''}`

/** [key, button] for the messages that suit this order */
export const messageKinds = (o) => [['confirmed', 'Confirmed'], ...(o.fulfilment === 'pickup' ? [] : [['dispatched', 'Dispatched']]), ['delivered', o.fulfilment === 'pickup' ? 'Collected' : 'Delivered']]

/** The message that fits where the order is now */
export const kindFor = (o) => ({ dispatched: 'dispatched', delivered: 'delivered' }[o.status] || 'confirmed')

export function message(kind, o) {
  const due = o.total - o.paid
  const left = due > 0 ? `Balance to pay: ${rs(due)}` : ''
  const body = {
    confirmed: [
      `Your order *${o.number}* is confirmed. Thank you!`,
      o.items.map((i) => `• ${i.name}${i.variant ? `, ${i.variant}` : ''} × ${i.qty}`).join('\n'),
      [`*Total: ${rs(o.total)}*`, o.paid > 0 && `Paid: ${rs(o.paid)}`, o.paid > 0 && left, o.due_date && `Needed by: ${ddmm(o.due_date)}`].filter(Boolean).join('\n'),
      'We will let you know when it is ready.',
    ],
    dispatched: [
      `Good news! Your order *${o.number}* is on its way.`,
      [o.courier && `Courier: ${o.courier}`, o.tracking && `Tracking number: ${o.tracking}`, left].filter(Boolean).join('\n'),
    ],
    delivered: o.fulfilment === 'pickup'
      ? [`Thank you for collecting your order *${o.number}*.`, 'We hope you enjoy every bite. We would love to hear what you think!']
      : [`Your order *${o.number}* has been delivered.`, 'We hope you enjoy every bite. We would love to hear what you think!'],
  }[kind]
  return [`Hello ${o.customer_name},`, ...body, '– The Palm Story'].filter(Boolean).join('\n\n')
}
