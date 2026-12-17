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
/** poll: ask again every so many seconds while the page is in view, or while background() is true */
export function useLoad(path, { poll, background } = {}) {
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
    const t = poll && setInterval(() => { if (!document.hidden || background?.()) { cancel(); cancel = load() } }, poll * 1000)
    return () => { cancel(); clearInterval(t) }
  }, [load, poll, background])
  return { data: s.data, error: s.error, stale: s.path !== path, reload: load, setData: (data) => set({ path, data, error: null }) }
}

/** A tab left open keeps running the old CRM after an update, so check on every page change and reload when there is a new one */
export function useLatestVersion(pathname) {
  useEffect(() => {
    if (!import.meta.env.PROD) return
    const script = (doc) => doc.querySelector('script[type="module"][src]')?.getAttribute('src')
    let live = true
    fetch('/index.html', { cache: 'no-store' }).then((r) => (r.ok ? r.text() : '')).then((html) => {
      const latest = script(new DOMParser().parseFromString(html, 'text/html'))
      if (!live || !latest || latest === script(document) || sessionStorage.getItem('reloaded-for') === latest) return
      sessionStorage.setItem('reloaded-for', latest) // once per version, so it can never loop
      window.location.reload()
    }).catch(() => {})
    return () => { live = false }
  }, [pathname])
}

/** Browsers suggest the page title as the PDF's file name, so change it while printing */
export function usePrintTitle(name) {
  useEffect(() => {
    let old = document.title
    const before = () => { old = document.title; document.title = name.replace(/[\\/:*?"<>|]/g, '-') }
    const after = () => { document.title = old }
    window.addEventListener('beforeprint', before)
    window.addEventListener('afterprint', after)
    return () => { window.removeEventListener('beforeprint', before); window.removeEventListener('afterprint', after) }
  }, [name])
}

/* ───────── wording and formats ───────── */
export const money = (n) => `${n < 0 ? '−' : ''}₹${Math.abs(n).toLocaleString('en-IN')}`
/** An amount in paise; shows paise only when there are any */
export const rupees = (p) => `₹${(p / 100).toLocaleString('en-IN', { minimumFractionDigits: p % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
const fmt = (o) => { const f = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', ...o }); return (v) => f.format(new Date(v)) }
export const time = fmt({ hour: 'numeric', minute: '2-digit' })
const dashed = (f) => (v) => f(v).replace(/\D+/g, '-')
/** DD-MM-YYYY, the same everywhere in the CRM and on paper */
export const day = dashed(fmt({ day: '2-digit', month: '2-digit', year: 'numeric' }))
/** DD-MM, for the narrow labels under the chart */
export const shortDay = dashed(fmt({ day: '2-digit', month: '2-digit' }))
export const dayTime = (v) => `${day(v)}, ${time(v)}`
export const todayIndia = () => new Date(Date.now() + 330 * 60e3).toISOString().slice(0, 10)

export const CHANNELS = { website: 'Website', 'walk-in': 'Walk-in', phone: 'Phone call', whatsapp: 'WhatsApp', instagram: 'Instagram', corporate: 'Corporate', other: 'Other' }
export const LEAD_STATUS = { new: 'New', contacted: 'Contacted', interested: 'Interested', won: 'Ordered', lost: 'Not interested' }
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
