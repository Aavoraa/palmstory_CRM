/*
 * Uses a Word file as the layout of an invoice or a quotation.
 *   prepare(docs, paper)  finds where each detail belongs in the owner's sample and puts a mark there, like {number}
 *   fill(docs, values)    replaces the marks with one invoice or quotation
 * "docs" are the XML documents inside the .docx (body, headers, footers). No imports, so the server tests can check it too.
 * Marks typed in Word by hand work as well, and win over what is found here.
 */
export const MARKS = {
  invoice: { number: 'Invoice number', date: 'Date', order_no: 'Order number', name: 'Customer name', company: 'Company', customer: 'Name and company together', address: 'Address', phone: 'Phone', email: 'Email', gstin: 'Customer’s GSTIN', state: 'State' },
  quotation: { number: 'Quotation number', date: 'Date', name: 'Customer name', company: 'Company', customer: 'Name and company together', address: 'Address', phone: 'Phone', contact: 'Your contact number', term: 'One term (repeats)', term_no: 'Number of the term' },
}
const BOTH = {
  item_no: 'Line number', product: 'Product', rate: 'Price per box', size: 'Size of a box', boxes: 'Number of boxes', amount: 'Amount of the line',
  sub_total: 'Subtotal', discount: 'Discount', delivery: 'Delivery', gst_label: 'GST with its %', gst: 'GST amount', extra_label: 'Name of any other amount', extra: 'Any other amount', grand_total: 'Grand total', words: 'Total in words',
}
Object.assign(MARKS.invoice, BOTH, { hsn: 'HSN code', item_gst: 'GST % of the line', paid: 'Paid', balance: 'Left to pay' })
Object.assign(MARKS.quotation, BOTH)
/** Without these a paper would be useless or wrong, so such a sample is refused. One of each group is enough. */
const NEEDED = { invoice: [['number'], ['date'], ['name', 'customer', 'company'], ['product'], ['amount'], ['grand_total']], quotation: [['name', 'customer', 'company'], ['product'], ['amount'], ['grand_total']] }
const ITEM = ['item_no', 'product', 'rate', 'size', 'boxes', 'amount', 'hsn', 'item_gst']
// the marks of one amount under the products; each kind is shown only when there is such an amount
const TOTALS = { sub_total: ['sub_total'], discount: ['discount'], delivery: ['delivery'], gst: ['gst', 'gst_label'], grand_total: ['grand_total'], extra: ['extra', 'extra_label'] }
const MARK = /\{([a-z_]+)\}/g

/* ───────── the Word document as text ───────── */
const kids = (n) => Array.from(n.childNodes)
const all = (n, tag) => Array.from(n.getElementsByTagName(tag))
const child = (n, tag) => kids(n).find((c) => c.nodeName === tag)
const up = (n, ...tags) => { let p = n.parentNode; while (p && !tags.includes(p.nodeName)) p = p.parentNode; return p }
const drop = (n) => n.parentNode?.removeChild(n)
const after = (n, ref) => ref.parentNode.insertBefore(n, ref.nextSibling)
const make = (n, tag, attrs = {}) => { const e = n.ownerDocument.createElementNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', tag); for (const [k, v] of Object.entries(attrs)) e.setAttributeNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', k, v); return e }
/** Only the letters and digits: headings are often typed as "T E R M S" */
const plain = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '')

/** The letters of a paragraph, each with the element it is in; a tab or line break counts as one */
function chars(p) {
  const list = []
  for (const r of all(p, 'w:r')) {
    if (up(r, 'w:p') !== p || up(r, 'w:del')) continue
    for (const c of kids(r)) {
      if (c.nodeName === 'w:t') for (const ch of c.textContent) list.push({ ch, c, r })
      else if (c.nodeName === 'w:tab') list.push({ ch: '\t', c, r })
      else if (c.nodeName === 'w:br') list.push({ ch: '\n', c, r })
    }
  }
  return list
}
const textOf = (p) => chars(p).map((x) => x.ch).join('')
const setText = (t, s) => { t.textContent = s; t.setAttribute('xml:space', 'preserve') }

/** Makes sure a run ends at this position */
function splitAt(p, at) {
  const list = chars(p), x = list[at]
  if (!x || at === 0 || list[at - 1].r !== x.r) return
  const second = x.r.cloneNode(false)
  const pr = child(x.r, 'w:rPr')
  if (pr) second.appendChild(pr.cloneNode(true))
  if (x.c.nodeName === 'w:t') {
    const first = list.filter((y, n) => y.c === x.c && n < at).map((y) => y.ch).join('')
    if (first) {
      const rest = x.c.cloneNode(false)
      setText(rest, x.c.textContent.slice(first.length))
      setText(x.c, first)
      after(rest, x.c)
      x.c = rest
    }
  }
  for (let c = x.c, next; c; c = next) { next = c.nextSibling; second.appendChild(c) }
  after(second, x.r)
}

/** Puts text in place of letters from..to, in their own style; where there was nothing, in the style before it but not bold */
function replace(p, from, to, str) {
  splitAt(p, to)
  splitAt(p, from)
  const list = chars(p), inside = list.slice(from, to), solid = inside.find((x) => x.ch.trim())
  const near = solid || inside[0] || list[from - 1] || list[0]
  const run = make(p, 'w:r')
  const pr = near ? child(near.r, 'w:rPr') : child(p, 'w:pPr') && child(child(p, 'w:pPr'), 'w:rPr')
  if (pr) {
    const copy = make(p, 'w:rPr')
    for (const c of kids(pr)) if (solid || !near || !['w:b', 'w:bCs', 'w:spacing'].includes(c.nodeName)) copy.appendChild(c.cloneNode(true))
    run.appendChild(copy)
  }
  const t = make(p, 'w:t')
  setText(t, str)
  run.appendChild(t)
  if (inside[0]) inside[0].r.parentNode.insertBefore(run, inside[0].r)
  else if (list[from - 1]) after(run, list[from - 1].r)
  else p.appendChild(run)
  for (const c of new Set(inside.map((x) => x.c))) drop(c)
}
const setAll = (p, str) => replace(p, 0, chars(p).length, str)

/* ───────── finding where things belong ───────── */
const LABELS = {
  number: ['invoiceno', 'invoicenumber', 'invoice', 'invno', 'billno', 'billnumber', 'taxinvoiceno', 'quotationno', 'quotationnumber', 'quoteno', 'quotation', 'estimateno'],
  date: ['date', 'invoicedate', 'billdate', 'dated', 'quotationdate', 'quotedate', 'estimatedate', 'dateofissue', 'issuedate'],
  order_no: ['orderno', 'ordernumber', 'orderid'],
  customer: ['namecompany', 'nameandcompany', 'companyname2'],
  name: ['name', 'customername', 'customer', 'buyer', 'buyername', 'clientname', 'client', 'partyname', 'to', 'billto', 'billedto', 'billingto', 'ms'],
  company: ['company', 'companyname', 'businessname'],
  address: ['address', 'billingaddress', 'customeraddress', 'deliveryaddress', 'shippingaddress'],
  phone: ['phone', 'phoneno', 'phonenumber', 'contactnumber', 'contactno', 'contact', 'mobile', 'mobileno', 'mobilenumber', 'ph', 'tel', 'cell'],
  email: ['email', 'emailid', 'emailaddress', 'mail'],
  gstin: ['gstin', 'gstno', 'gstinno', 'gstnumber', 'gstinuin', 'customergstin', 'buyergstin'],
  state: ['state', 'statename', 'placeofsupply'],
  words: ['amountinwords', 'totalinwords', 'inwords', 'rupeesinwords', 'amountchargeableinwords', 'totalamountinwords'],
  paid: ['paid', 'amountpaid', 'paidamount', 'advance', 'advancepaid', 'received', 'amountreceived'],
  balance: ['balance', 'balancedue', 'balanceamount', 'amountdue', 'lefttopay', 'due'],
}
const LABEL = new Map(Object.entries(LABELS).flatMap(([k, v]) => v.map((x) => [x, k])))
const SURE = ['number', 'date', 'order_no', 'words', 'paid', 'balance'] // mean the same wherever they stand
const STARTS_CUSTOMER = ['to', 'billto', 'billedto', 'billingto', 'customername', 'customer', 'buyer', 'buyername', 'clientname', 'client', 'partyname']

function heading(text) {
  const s = plain(text)
  if (!s || s.length > 40 || /[:：]\s*\S/.test(text)) return null
  if (/^(amount|total|rupees).*inwords$|^inwords$/.test(s)) return 'words'
  if (/billingto|billto|billedto|customerdetails|customerinformation|buyerdetails|^buyer$|^customer$|shipto|deliverto|^to$|clientdetails/.test(s)) return 'customer'
  if (/^from$|sellerdetails|^seller$|^soldby$|supplier/.test(s)) return 'seller'
  if (/paymentdetails|bankdetails|paymentinformation|accountdetails/.test(s)) return 'bank'
  if (/termsandconditions|termsconditions|^terms$|^conditions$/.test(s)) return 'terms'
  if (/invoicedetails|quotationdetails|productdetails|itemdetails|orderdetails/.test(s)) return 'other'
  if (/^for(the)?[a-z]+$|thankyou|signature|signatory/.test(s)) return 'closing'
  return null
}

function column(text) {
  const s = plain(text)
  if (text.trim() === '#') return 'item_no'
  if (!s || s.length > 40) return null
  if (/^(s|sl|sr|serial|si)?no$|^(s|sl|sr|si)$|^serialnumber$/.test(s)) return 'item_no'
  if (/hsn|sac/.test(s)) return 'hsn'
  if (/rate|price|mrp/.test(s) && !/amount|total/.test(s)) return 'rate'
  if (/amount|total|value/.test(s)) return 'amount'
  if (/gst|tax/.test(s)) return 'item_gst'
  if (/product|description|item|particular|sweet|goods/.test(s)) return 'product'
  if (/kg|gram|weight|size|pack/.test(s)) return 'size'
  if (/qty|quantity|unit|box|nos|pcs|pieces/.test(s)) return 'boxes'
  return null
}
function total(text) {
  const s = plain(text.replace(/\(?\s*\d+(\.\d+)?\s*%\s*\)?/g, ''))
  if (!s || s.length > 30 || /inwords/.test(s)) return null
  if (/^(sub|taxable|net)(total|amount|value)|^taxable|^totalbefore/.test(s)) return 'sub_total'
  if (/discount/.test(s)) return 'discount'
  if (/delivery|shipping|courier|freight|transport/.test(s)) return 'delivery'
  if (/round/.test(s)) return 'round_off'
  if (/^(add|output)?[cisu]{0,2}gst|^(total)?(gst|tax)(amount)?$/.test(s)) return 'gst'
  if (/grandtotal|totalamount|amountpayable|totalpayable|invoicetotal|finaltotal/.test(s)) return 'grand_total'
  if (/^total/.test(s)) return 'total'
  return null
}

const cells = (tr) => kids(tr).flatMap((c) => (c.nodeName === 'w:sdt' ? all(c, 'w:tc') : c.nodeName === 'w:tc' ? [c] : []))
const rowsOf = (tbl) => kids(tbl).flatMap((c) => (c.nodeName === 'w:sdt' ? all(c, 'w:tr') : c.nodeName === 'w:tr' ? [c] : []))
const paras = (n) => all(n, 'w:p')
const cellText = (tc) => paras(tc).map(textOf).join(' ')

/** Leaves one paragraph in a cell, with this text */
function setCell(tc, str, align) {
  const list = paras(tc), p = list.find((x) => textOf(x).trim()) || list[0]
  if (!p) return
  const blank = !textOf(p).replace(/₹|rs\.?|inr/i, '').trim()
  for (const x of list) if (x !== p) { if (x.parentNode === p.parentNode) drop(x); else setAll(x, '') }
  const [, currency = ''] = /^\s*(₹|rs\.?|inr)/i.exec(textOf(p)) || []
  setAll(p, currency + str)
  if (blank && align) alignTo(p, align)
}
/** Unless the sample says how already */
function alignTo(p, align) {
  let pr = child(p, 'w:pPr')
  if (!pr) { pr = make(p, 'w:pPr'); p.insertBefore(pr, p.firstChild) }
  if (!child(pr, 'w:jc')) pr.insertBefore(make(p, 'w:jc', { 'w:val': align }), child(pr, 'w:rPr') || null)
}

/** Text boxes and drawn lines can't be shown as Word does: the text goes below its line, a drawn line becomes a border */
function flatten(doc) {
  for (const alt of all(doc, 'mc:AlternateContent')) {
    if (!alt.parentNode || up(alt, 'mc:AlternateContent')) continue
    const p = up(alt, 'w:p'), choice = child(alt, 'mc:Choice')
    if (!p || !choice) continue
    const boxes = all(choice, 'w:txbxContent').filter((b) => !up(b, 'mc:Fallback')), fill = all(choice, 'a:srgbClr')[0]?.getAttribute('val')
    const size = all(choice, 'wp:extent')[0]
    if (!boxes.length && !all(choice, 'wps:wsp').length) continue // a picture
    let pr = child(p, 'w:pPr')
    if (!pr) { pr = make(p, 'w:pPr'); p.insertBefore(pr, p.firstChild) }
    if (!boxes.length && size && Number(size.getAttribute('cy')) < 40000 && Number(size.getAttribute('cx')) > 1e6) {
      if (!child(pr, 'w:pBdr')) {
        const line = make(p, 'w:pBdr')
        line.appendChild(make(p, 'w:bottom', { 'w:val': 'single', 'w:sz': '12', 'w:space': '4', 'w:color': fill || '000000' }))
        const later = kids(pr).find((c) => !['w:pStyle', 'w:keepNext', 'w:keepLines', 'w:pageBreakBefore', 'w:framePr', 'w:widowControl', 'w:numPr', 'w:suppressLineNumbers'].includes(c.nodeName))
        pr.insertBefore(line, later || null)
      }
    }
    let last = p
    for (const box of boxes) {
      for (const x of kids(box)) {
        if (x.nodeName === 'w:p' && !textOf(x).trim()) continue
        after(x, last)
        last = x
      }
    }
    drop(alt)
  }
}

/** Puts marks into the sample. Returns which were found, and which needed ones were not. */
export function prepare(docs, paper) {
  for (const doc of docs) flatten(doc)
  const typed = new Set(marksIn(docs))
  const known = Object.keys(MARKS[paper])
  const can = (k) => known.includes(k) && !typed.has(k)
  const loose = [] // lines about the customer without a label
  let items = false, totalRow = null, subRow = null, gstRow = null, amountAlign = 'right'

  /** Labels with their values in one paragraph: "Invoice No: 12    Date: 1/1/26" */
  function labels(p, ctx, cell) {
    const s = textOf(p)
    if (MARK.test(s)) { MARK.lastIndex = 0; return { ctx, used: true } }
    MARK.lastIndex = 0
    const found = []
    for (const m of s.matchAll(/(^|[\t\n,|]| {2,}|(?<=\S) )([A-Za-z][A-Za-z./&()' ]{0,34}?)\s*(?:#|no\.)?\s*[:：]/gi)) {
      // "Customer Contact Number:" – the longest ending that is a label
      const words = m[2].trim()
      const key = LABEL.get(plain(words)) || LABEL.get(`${plain(words)}no`)
      if (key) found.push({ key, word: plain(words), start: m.index + m[1].length, from: m.index + m[0].length })
    }
    if (!found.length) {
      // a label alone in its cell, with the value in the next one
      const key = LABEL.get(plain(s))
      if (!key || !cell) return { ctx, used: false }
      const row = cells(up(cell, 'w:tr')), others = row.slice(row.indexOf(cell) + 1)
      const next = others.find((c) => !/^[\s:：-]+$/.test(cellText(c)) || !cellText(c).trim())
      const target = others.find((c) => cellText(c).trim() && !/^[\s:：-]+$/.test(cellText(c))) || next
      if (!target || LABEL.has(plain(cellText(target).split(/[:：]/)[0]))) return { ctx, used: false }
      const c2 = STARTS_CUSTOMER.includes(plain(s)) ? 'customer' : ctx
      const k = meaning(key, c2)
      if (k) setCell(target, `{${k}}`)
      return { ctx: c2, used: !!k }
    }
    let now = ctx
    const edits = []
    found.forEach((f, n) => {
      if (STARTS_CUSTOMER.includes(f.word)) now = 'customer'
      const k = meaning(f.key, now)
      if (!k) return
      let from = f.from, to = found[n + 1]?.start ?? s.length
      while (to > from && /\s/.test(s[to - 1])) to--
      while (from < to && /\s/.test(s[from])) from++
      if (to === from) { from = f.from; to = f.from }
      edits.push([from, to, `${/\s/.test(s[from - 1]) ? '' : ' '}{${k}}`])
    })
    for (const e of edits.reverse()) replace(p, ...e)
    // pushed to the right with spaces, there would be no room left for the value
    const [spaces] = /^ {6,}/.exec(textOf(p)) || []
    if (spaces && edits.length && cell && paras(cell).filter((x) => textOf(x).trim()).length === 1) { replace(p, 0, spaces.length, ''); alignTo(p, 'right') }
    return { ctx: now, used: true }
  }
  function meaning(key, ctx) {
    if (key === 'words') return can('words') && 'words_rupees'
    if (SURE.includes(key)) return can(key) && key
    if (key === 'phone' && ctx === 'closing') return can('contact') && 'contact'
    return ctx === 'customer' && can(key) && key
  }

  function itemTable(tbl) {
    const rows = rowsOf(tbl)
    const at = rows.findIndex((r) => { const c = cells(r).map((x) => column(cellText(x))); return c.includes('product') && c.filter(Boolean).length >= 3 })
    if (at < 0) return false
    const cols = cells(rows[at]).map((x) => column(cellText(x)))
    // "Quantity" and "Unit" side by side: what a box holds, and the number of boxes
    const counts = cols.flatMap((c, n) => (c === 'boxes' ? [n] : []))
    if (counts.length > 1 && !cols.includes('size')) cols[counts[0]] = 'size'
    const seen = new Set()
    cols.forEach((c, n) => { if (seen.has(c)) cols[n] = null; seen.add(c) })
    const isTotal = (r) => cells(r).some((c, n, list) => n < list.length - 1 && total(cellText(c)))
    const body = rows.slice(at + 1)
    let end = body.findIndex(isTotal)
    if (end < 0) end = body.length
    const row = body[0] && end > 0 ? body[0] : null
    if (!row) return false
    for (const r of body.slice(1, end)) drop(r)
    const align = { product: 'left', amount: 'right' }
    cells(row).forEach((tc, n) => { if (cols[n]) setCell(tc, can(cols[n]) ? `{${cols[n]}}` : '', align[cols[n]] || 'center') })
    amountAlign = all(cells(row)[cols.indexOf('amount')] || row, 'w:jc')[0]?.getAttribute('w:val') || 'right'
    items = true
    totals(body.slice(end))
    return true
  }

  function totals(rows) {
    const hasGrand = rows.some((r) => cells(r).some((c) => total(cellText(c)) === 'grand_total'))
    let gst = false
    for (const r of rows) {
      const list = cells(r)
      const at = list.findIndex((c, n) => n < list.length - 1 && total(cellText(c)))
      if (at < 0) continue
      let kind = total(cellText(list[at]))
      if (kind === 'total') kind = hasGrand ? 'sub_total' : 'grand_total'
      if (kind === 'none' || (kind === 'gst' && gst)) { drop(r); continue } // GST is one line, and nothing is rounded
      if (!can(kind)) continue
      if (kind === 'gst') { gst = true; gstRow = r; setCell(list[at], '{gst_label}') }
      setCell(list.at(-1), `{${kind}}`, amountAlign) // in line with the amounts above
      if (kind === 'grand_total') totalRow = r
      if (kind === 'sub_total') subRow = r
    }
  }

  function walk(node, start, cell) {
    let ctx = start, head = false
    for (const n of kids(node)) {
      if (n.nodeName === 'w:sdt') { const c = child(n, 'w:sdtContent'); if (c) { const r = walk(c, ctx, cell); ctx = r.ctx; head ||= r.head } } else if (n.nodeName === 'w:p') {
        const s = textOf(n)
        if (!s.trim()) { if (ctx === 'words' && cell && can('words') && !cellText(cell).trim()) { setAll(n, '{words_rupees}'); ctx = null } continue }
        const h = heading(s)
        const r = labels(n, ctx, cell)
        if (r.used) { ctx = r.ctx; continue }
        if (h) { ctx = h; head = true; continue }
        if (ctx === 'words') { if (can('words')) setAll(n, '{words_rupees}'); ctx = null } else if (/^\s*(rupees|inr)\b.*\bonly\W*$/i.test(s) && can('words')) setAll(n, '{words_rupees}')
        else if (ctx === 'customer') loose.push(n)
      } else if (n.nodeName === 'w:tbl') {
        if (!items && itemTable(n)) { ctx = null; continue }
        if (items && !totalRow && rowsOf(n).some((r) => cells(r).some((c, i, l) => i < l.length - 1 && total(cellText(c))))) totals(rowsOf(n))
        const columns = {}
        for (const tr of rowsOf(n)) {
          let found = null
          cells(tr).forEach((tc, i) => {
            const r = walk(tc, columns[i] ?? ctx, tc)
            if (r.head || (r.ctx !== (columns[i] ?? ctx) && r.ctx === 'customer')) { columns[i] = r.ctx; found = r.ctx } else if (columns[i] === undefined && r.ctx !== ctx) columns[i] = r.ctx
          })
          if (found) ctx = found
        }
        if (new Set(Object.values(columns).filter(Boolean)).size > 1) ctx = null // what stood side by side ends here
      }
    }
    return { ctx, head }
  }
  for (const doc of docs) { const body = all(doc, 'w:body')[0] || doc.documentElement; walk(body, null, null) }

  const has = (k) => marksIn(docs).includes(k)
  if (!['name', 'customer', 'company'].some(has) && loose.length) {
    // the sample customer without labels: name first, the rest is the address
    loose.forEach((p, n) => setAll(p, n === 0 ? '{customer}' : n === 1 && !has('address') ? '{address}' : ''))
  } else if (has('name') && !has('company')) {
    for (const doc of docs) for (const p of paras(doc)) { const i = textOf(p).indexOf('{name}'); if (i >= 0 && !typed.has('name')) replace(p, i, i + 6, '{customer}') }
  }
  // amounts the sample has no row for, such as a discount, must still be shown, or the total would look wrong
  if (totalRow) {
    const add = (label, amount, before) => {
      const row = (subRow || totalRow).cloneNode(true), list = cells(row)
      const at = list.findIndex((c, n) => n < list.length - 1 && total(cellText(c)))
      setCell(list[at], label)
      setCell(list.at(-1), amount)
      before.parentNode.insertBefore(row, before)
      return row
    }
    const gst = has('gst') ? gstRow : add('{gst_label}', '{gst}', totalRow)
    if (!has('extra')) add('{extra_label}', '{extra}', subRow || gst || totalRow)
  }
  if (paper === 'quotation' && can('term')) terms(docs)

  const found = [...new Set(marksIn(docs))].map((k) => (k === 'words_rupees' ? 'words' : k)).filter((k) => known.includes(k))
  return { found, missing: NEEDED[paper].filter((group) => !group.some((k) => found.includes(k))).map((group) => group[0]) }
}

const isListed = (p) => all(p, 'w:numPr').length > 0 || /^\s*(\d{1,2}[.)]|[•▪●*-])\s/.test(textOf(p))
/** The numbered sentences under "Terms & conditions" become one that repeats */
function terms(docs) {
  for (const doc of docs) {
    const list = paras(doc)
    const at = list.findIndex((p) => heading(textOf(p)) === 'terms')
    if (at < 0) continue
    const group = []
    for (const p of list.slice(at + 1)) {
      if (p.parentNode !== (group[0] || p).parentNode) break
      if (isListed(p)) group.push(p)
      else if (group.length && textOf(p).trim()) break
      else if (!group.length && heading(textOf(p))) break
    }
    if (!group.length) continue
    const [, number = ''] = /^\s*(\d{1,2}[.)])\s/.exec(textOf(group[0])) || []
    const [bullet = ''] = /^\s*[•▪●*-]\s+/.exec(textOf(group[0])) || []
    setAll(group[0], `${number ? `{term_no}${number.at(-1)} ` : bullet}{term}`)
    for (const p of group.slice(1)) drop(p)
    return
  }
}

export function marksIn(docs) {
  return docs.flatMap((doc) => paras(doc).flatMap((p) => [...textOf(p).matchAll(MARK)].map((m) => m[1])))
}

/* ───────── filling it in ───────── */
function put(p, values) {
  for (const m of [...textOf(p).matchAll(MARK)].reverse()) if (m[1] in values) replace(p, m.index, m.index + m[0].length, String(values[m[1]] ?? ''))
}
const holds = (n, keys) => paras(n).concat(n.nodeName === 'w:p' ? [n] : []).some((p) => [...textOf(p).matchAll(MARK)].some((m) => keys.includes(m[1])))
/** Paragraphs or table rows with these marks, outermost only once */
function places(doc, keys) {
  return [...new Set(paras(doc).filter((p) => holds(p, keys)).map((p) => up(p, 'w:tr') || p))]
}
function repeat(place, list) {
  for (const values of list) {
    const copy = place.cloneNode(true)
    place.parentNode.insertBefore(copy, place)
    for (const p of copy.nodeName === 'w:p' ? [copy] : paras(copy)) {
      put(p, values)
      const [minus] = /^\s*(₹|rs\.?|inr)\s*-/i.exec(textOf(p)) || []
      if (minus) replace(p, 0, minus.length, `-${minus.slice(0, -1).trim()}`)
    }
  }
  remove(place)
}
/** A table cell must keep a paragraph */
function remove(n) {
  if (n.nodeName === 'w:p' && n.parentNode.nodeName === 'w:tc' && kids(n.parentNode).filter((c) => c.nodeName === 'w:p').length === 1) setAll(n, '')
  else drop(n)
}

/**
 * values: { items: [{item_no, product, …}], totals: [{kind, label, amount}], terms: [text], and one text for each other mark }
 * What is empty disappears with its label, so there is no "GSTIN:" without a GSTIN.
 */
export function fill(docs, { items, totals, terms: termList = [], ...values }) {
  const present = new Set(marksIn(docs))
  const own = (t) => Object.hasOwn(TOTALS, t.kind) && present.has(t.kind)
  values = { ...values, words_rupees: values.words && `Rupees ${values.words}` }
  for (const doc of docs) {
    for (const place of places(doc, ITEM)) repeat(place, items)
    for (const [kind, keys] of Object.entries(TOTALS)) {
      const list = kind === 'extra' ? totals.filter((t) => !own(t)) : totals.filter((t) => t.kind === kind)
      for (const place of places(doc, keys)) repeat(place, list.map((t) => ({ [keys[0]]: t.amount, ...(keys[1] && { [keys[1]]: t.label }) })))
    }
    for (const p of paras(doc).filter((x) => holds(x, ['term']))) repeat(p, termList.map((term, n) => ({ term, term_no: n + 1 })))

    for (const tr of all(doc, 'w:tr')) {
      const list = cells(tr), marked = list.filter((c) => holds(c, Object.keys(values)))
      const empty = marked.length > 0 && marked.every((c) => /^\s*\{/.test(cellText(c)) && marksIn([c]).every((k) => k in values && !values[k]))
      // a row that was only a label and an empty value
      if (empty && list.filter((c) => !marked.includes(c)).every((c) => !plain(cellText(c)) || LABEL.has(plain(cellText(c)))) && rowsOf(tr.parentNode).length > 1) drop(tr)
    }
    for (const p of paras(doc)) {
      const keys = [...textOf(p).matchAll(MARK)].map((m) => m[1]).filter((k) => k in values)
      if (!keys.length) continue
      if (keys.every((k) => !values[k])) remove(p)
      else put(p, values)
    }
  }
}
