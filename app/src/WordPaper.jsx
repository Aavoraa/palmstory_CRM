/* eslint-disable react/only-export-components */
import { useEffect, useRef, useState } from 'react'
import { api, day, rupees, todayIndia } from './api'
import { Alert } from './ui'
import { amounts, boxSize, inWords } from './invoiceFormat'
import { fill, prepare } from './wordLayout'

/* Draws an invoice or quotation in the owner's own Word layout. The two libraries are loaded only when one is used. */
const PARTS = /^word\/(document|header\d*|footer\d*)\.xml$/
const open = async (file) => (await import('jszip')).default.loadAsync(file, { base64: typeof file === 'string' })
async function change(file, work, type) {
  const zip = await open(file)
  const names = Object.keys(zip.files).filter((n) => PARTS.test(n)).sort()
  if (!names.includes('word/document.xml')) throw new Error('Not a Word file')
  const docs = await Promise.all(names.map(async (n) => new DOMParser().parseFromString(await zip.file(n).async('string'), 'text/xml')))
  if (docs.some((d) => d.getElementsByTagName('parsererror').length)) throw new Error('Not a Word file')
  const result = work(docs)
  names.forEach((n, i) => zip.file(n, new XMLSerializer().serializeToString(docs[i])))
  return { result, file: await zip.generateAsync({ type, compression: 'DEFLATE' }) }
}

/** Reads a sample chosen by the owner: { file (base64, with marks), found, missing } */
export async function readSample(picked, paper) {
  const { result, file } = await change(await picked.arrayBuffer(), (docs) => prepare(docs, paper), 'base64')
  return { ...result, file }
}

const files = new Map() // the saved layouts, by version
function saved(paper, version) {
  const key = `${paper} ${version}`
  if (!files.has(key)) files.set(key, api('GET', `/paper-layout/${paper}`).then((r) => r.file, (e) => { files.delete(key); throw e }))
  return files.get(key)
}

/** layout: { version } for a saved one, or { file } for one being tried */
export function WordPaper({ paper, layout, values }) {
  const box = useRef()
  const [error, setError] = useState('')
  const key = JSON.stringify(values)
  useEffect(() => {
    let live = true
    const draw = async () => {
      const { file } = await change(layout.file || await saved(paper, layout.version), (docs) => fill(docs, JSON.parse(key)), 'blob')
      const { renderAsync } = await import('docx-preview')
      const page = document.createElement('div')
      await renderAsync(file, page, page, { inWrapper: false, useBase64URL: true, renderAltChunks: false, renderComments: false, ignoreLastRenderedPageBreak: true })
      for (const a of page.querySelectorAll('a[href]')) if (!/^(https?:|mailto:|tel:|#)/i.test(a.getAttribute('href'))) a.removeAttribute('href')
      if (!live) return
      box.current.replaceChildren(page)
      setError('')
    }
    draw().catch((e) => live && setError(e.status ? e.message : 'The Word layout couldn’t be shown. Reload the page and try again.'))
    return () => { live = false }
  }, [paper, layout.file, layout.version, key])
  // a page is wider than a phone or the preview: it shrinks to fit, but not below what can be read
  useEffect(() => {
    const el = box.current
    const fit = () => { const page = el.querySelector('section'), room = el.parentNode.clientWidth; if (page && room) el.style.zoom = Math.max(0.6, Math.min(1, room / parseFloat(getComputedStyle(page).width))) }
    const watch = new ResizeObserver(fit), drawn = new MutationObserver(fit)
    watch.observe(el.parentNode)
    drawn.observe(el, { childList: true })
    return () => { watch.disconnect(); drawn.disconnect() }
  }, [])
  return <>{error && <Alert>{error}</Alert>}<div ref={box} className="word" /></>
}

const paise = (n) => (n / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const number = (n) => n.toLocaleString('en-IN', { maximumFractionDigits: 3 })

/** The same amounts as on the standard invoice */
export function invoiceValues({ inv, paid }) {
  const { buyer, order: o, gst } = inv, a = amounts(inv)
  const more = a.discount > 0 || a.shipping > 0
  return {
    number: inv.number, date: day(inv.invoice_date || inv.created_at || todayIndia()), order_no: o.number, name: buyer.name, company: buyer.company, customer: [buyer.name, buyer.company].filter(Boolean).join(', '),
    address: o.address.join(', '), phone: o.phone && `+91 ${o.phone}`, email: o.email, gstin: buyer.gstin, state: o.state || '', words: inWords(o.total),
    paid: paid > 0 ? rupees(Math.round(paid * 100)) : '', balance: paid > 0 && o.total > paid ? rupees(Math.round((o.total - paid) * 100)) : '',
    items: o.items.map((i, n) => ({ item_no: n + 1, product: [i.name, i.packaging].filter(Boolean).join(', '), rate: paise(a.lines[n] / i.qty), size: boxSize(i), boxes: number(i.qty), amount: paise(a.lines[n]), hsn: gst?.[n].hsn || '', item_gst: gst ? String(gst[n].rate ?? '') : '' })),
    totals: [
      a.discount > 0 && { kind: 'discount', label: `Discount${o.promo ? ` (${o.promo})` : ''}`, amount: `-${paise(a.discount)}` },
      a.shipping > 0 && { kind: 'delivery', label: 'Delivery', amount: paise(a.shipping) },
      (o.items.length > 1 || more) && { kind: 'sub_total', label: 'Sub Total', amount: paise(a.subtotal) },
      ...a.gst.map(([label, v]) => ({ kind: 'gst', label, amount: paise(v) })),
      { kind: 'grand_total', label: 'GRAND TOTAL', amount: paise(o.total * 100) },
    ].filter(Boolean),
    terms: [],
  }
}

export function quoteValues(q) {
  const plain = (v) => rupees(v).slice(1) // without the ₹
  return {
    number: q.number || '', date: day(q.date), name: q.to, company: q.company, customer: [q.to, q.company].filter(Boolean).join(', '), address: q.address.replace(/\s*\n\s*/g, ', '), phone: q.phone && `+91 ${q.phone}`, contact: q.contact, words: inWords(q.total / 100),
    items: q.items.map((i, n) => ({ item_no: n + 1, product: i.name, rate: number(i.unit_price), size: i.unit, boxes: number(i.qty), amount: number(i.amount) })),
    totals: [
      q.items.length > 1 && { kind: 'sub_total', label: 'Subtotal', amount: plain(q.subtotal * 100) },
      q.gst_rate > 0 && { kind: 'gst', label: `GST (${q.gst_rate}%)`, amount: plain(q.gst) },
      { kind: 'round_off', label: 'Round off', amount: plain(q.round_off) },
      { kind: 'grand_total', label: 'GRAND TOTAL', amount: plain(q.total) },
    ].filter(Boolean),
    terms: q.terms,
  }
}
