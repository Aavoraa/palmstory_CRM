import { useCallback, useEffect, useState } from 'react'

export async function api(method, path, body) {
  let res
  try {
    res = await fetch(`/api/crm${path}`, {
      method,
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-CRM': '1' },
      body: body && JSON.stringify(body),
    })
  } catch {
    throw new Error('Can’t reach the server. Check your internet connection and try again.')
  }
  const data = await res.json().catch(() => null)
  if (res.ok) {
    if (method !== 'GET') window.dispatchEvent(new Event('data-changed'))
    return data
  }
  if (res.status === 401 && path !== '/login') window.dispatchEvent(new Event('signed-out'))
  const err = new Error(data?.error || 'Can’t reach the server. Please try again in a moment.')
  err.fields = data?.fields || {}
  err.status = res.status
  throw err
}

export async function signOut() {
  try {
    await api('POST', '/logout')
    window.dispatchEvent(new Event('signed-out'))
    return true
  } catch {
    return false
  }
}

/** Loads a path and reloads it when the path changes (and every `poll` seconds). Old data stays visible meanwhile. */
export function useLoad(path, { poll } = {}) {
  const [s, set] = useState({ path: null, data: null, error: null })
  const load = useCallback(() => {
    let live = true
    api('GET', path).then(
      (data) => live && set({ path, data, error: null }),
      (error) => live && set((p) => ({ path, data: p.path === path ? p.data : null, error })),
    )
    return () => { live = false }
  }, [path])
  useEffect(() => {
    let cancel = load()
    const t = poll && setInterval(() => { if (!document.hidden) { cancel(); cancel = load() } }, poll * 1000)
    return () => { cancel(); clearInterval(t) }
  }, [load, poll])
  return { data: s.data, error: s.error, stale: s.path !== path, reload: load, setData: (data) => set({ path, data, error: null }) }
}

/* ───────── wording and formats ───────── */
export const money = (n) => `${n < 0 ? '−' : ''}₹${Math.abs(n).toLocaleString('en-IN')}`
const fmt = (o) => { const f = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...o }); return (v) => f.format(new Date(v)) }
export const day = fmt({ day: 'numeric', month: 'short', year: 'numeric' })
export const shortDay = fmt({ day: 'numeric', month: 'short' })
export const dayTime = fmt({ day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
export const todayIndia = () => new Date(Date.now() + 330 * 60e3).toISOString().slice(0, 10)

export const CHANNELS = { website: 'Website', 'walk-in': 'Walk-in', phone: 'Phone call', whatsapp: 'WhatsApp', instagram: 'Instagram', corporate: 'Corporate', other: 'Other' }
export const METHODS = { cash: 'Cash', upi: 'UPI', card: 'Card', bank: 'Bank transfer' }
export const PAY_PREF = { upi: 'UPI', card: 'Card', cod: 'Cash on delivery' }
export const STATUS_KEYS = ['new', 'confirmed', 'packed', 'dispatched', 'delivered', 'cancelled']
export function statusLabel(status, fulfilment) {
  const pickup = fulfilment === 'pickup'
  return { new: 'New', confirmed: 'Preparing', packed: pickup ? 'Ready for pickup' : 'Packed', dispatched: 'Dispatched', delivered: pickup ? 'Collected' : 'Delivered', cancelled: 'Cancelled' }[status]
}
export function paymentState(o) {
  if (o.status === 'cancelled') return o.paid > 0 ? 'refund' : 'none'
  if (o.paid > o.total) return 'refund'
  if (o.paid >= o.total) return 'paid'
  return o.paid > 0 ? 'part' : 'due'
}
export const digits = (v) => v.split('.')[0].replace(/\D/g, '').slice(0, 7)
