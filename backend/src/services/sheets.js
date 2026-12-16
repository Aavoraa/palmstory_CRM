/*
 * Leads from a Google Sheet, read through its ordinary link (shared as "Anyone with the link: Viewer").
 * A link can only be read, so nothing is ever written to the sheet.
 */
import { createHash } from 'node:crypto'
import { AppError, bad, phone10, isEmail, text, now } from './validate.js'

/** The link's sheet, or null. Only ever becomes a docs.google.com address. */
export function readLink(link) {
  const m = /^https:\/\/docs\.google\.com\/spreadsheets\/(?:u\/\d+\/)?d\/(e\/)?([\w-]{20,})/.exec(link)
  if (!m) return null
  const gid = /[#?&]gid=(\d+)/.exec(link)?.[1]
  const base = `https://docs.google.com/spreadsheets/d/${m[1] || ''}${m[2]}`
  return { id: m[2], list: `${base}/${m[1] ? 'pubhtml' : 'htmlview'}`, csv: `${base}/${m[1] ? 'pub?output' : 'export?format'}=csv`, gid, url: `${base}/${m[1] ? 'pubhtml' : 'edit'}${gid ? `#gid=${gid}` : ''}` }
}

/** Names and ids of the sub-sheets, from Google's web view of a shared sheet */
export function parseTabs(html) {
  const plain = (s) => s.replace(/\\(?:x([\da-f]{2})|u([\da-f]{4})|(.))/gi, (_, x, u, c) => (x || u ? String.fromCharCode(parseInt(x || u, 16)) : c))
  return [...html.matchAll(/items\.push\(\{name: "((?:[^"\\]|\\.)*)", pageUrl: "(?:[^"\\]|\\.)*", gid: "(\d+)"/g)].map((m) => ({ name: plain(m[1]), gid: m[2] }))
}

export function parseCsv(s) {
  const rows = [[]]
  let cell = '', quoted = false
  s = s.replace(/^\ufeff/, '')
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quoted) {
      if (c !== '"') cell += c
      else if (s[i + 1] === '"') { cell += '"'; i++ }
      else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',' || c === '\n') {
      rows.at(-1).push(cell)
      cell = ''
      if (c === '\n') rows.push([])
    } else if (c !== '\r') cell += c
  }
  rows.at(-1).push(cell)
  return rows
}

/* ───────── reading Meta's columns ───────── */
const norm = (h) => String(h ?? '').trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_|_$/g, '')
const KNOWN = {
  id: ['id', 'lead_id'], created: ['created_time', 'created', 'date', 'timestamp', 'submitted_at'],
  name: ['full_name', 'name', 'your_name', 'customer_name'], first: ['first_name'], last: ['last_name'],
  phone: ['phone_number', 'phone', 'mobile', 'mobile_number', 'whatsapp_number', 'contact_number', 'work_phone_number'],
  email: ['email', 'email_address', 'work_email'], city: ['city', 'location', 'town'],
  campaign: ['campaign_name', 'campaign'], ad: ['ad_name'], form: ['form_name'], platform: ['platform'],
}
const IGNORED = new Set(['ad_id', 'adset_id', 'adset_name', 'campaign_id', 'form_id', 'is_organic', 'lead_status', 'inbox_url'])

/** Meta writes 2026-12-10T10:00:00+05:30; a sheet may reformat that as 10/12/2026 (day first, unless that is impossible) */
function readDate(v) {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:,?\s+(\d{1,2}):(\d{2}))?/.exec(v)
  if (!m) return Date.parse(v)
  const [a, b, y, h = 12, min = 0] = m.slice(1).map((x) => x && Number(x))
  const [d, mon] = b > 12 ? [b, a] : [a, b]
  return Date.UTC(y, mon - 1, d, h, min) - 330 * 60e3
}

/** Turns sheet rows (first row = headings) into leads */
export function parseRows(rows) {
  const heads = (rows[0] || []).map(norm)
  const at = Object.fromEntries(Object.entries(KNOWN).map(([k, names]) => [k, names.map((n) => heads.indexOf(n)).find((i) => i >= 0) ?? -1]))
  if (at.phone < 0 && at.email < 0) throw Object.assign(bad('No phone or email column found in the first row of the sheet'), { noColumns: true })
  const used = new Set(Object.values(at))
  return rows.slice(1).flatMap((row) => {
    const raw = (k) => (at[k] >= 0 ? text(String(row[at[k]] ?? ''), 200) : '')
    const test = row.some((c) => String(c).includes('<test lead'))
    const real = (k) => (raw(k).includes('<test lead') ? '' : raw(k))
    const phoneText = real('phone').replace(/^p:/, '').trim()
    const email = isEmail(real('email')) ? real('email') : ''
    if (!phoneText && !email && !test) return []
    // only Meta's long lead numbers identify a lead; hand-typed 1, 2, 3 repeat in every sub-sheet
    const id = /^(?:l:)?\d+$/.test(raw('id')) && /^l:|\d{10}/.test(raw('id')) ? raw('id').replace(/^l:/, '') : ''
    const when = readDate(raw('created'))
    const answers = heads.flatMap((h, i) => {
      const a = text(String(row[i] ?? ''), 500)
      return h && a && !used.has(i) && !IGNORED.has(h) && !a.includes('<test lead') ? [{ q: text(String(rows[0][i]).replace(/_/g, ' '), 150), a: a.replace(/_/g, ' ') }] : []
    })
    return [{
      external_id: id || `row:${createHash('sha256').update([raw('created'), phoneText, email].join('|')).digest('hex').slice(0, 24)}`,
      name: real('name') || `${real('first')} ${real('last')}`.trim() || (test ? 'Test lead' : 'No name given'),
      phone: phone10(phoneText), phone_text: phoneText, email, city: real('city'),
      campaign: raw('campaign'), ad: raw('ad'), form: raw('form'),
      platform: { fb: 'Facebook', ig: 'Instagram' }[raw('platform').toLowerCase()] || 'Meta',
      answers, created_at: Number.isNaN(when) ? now() : new Date(when).toISOString(),
    }]
  })
}

export function sheetService(db, leads, { fetch = globalThis.fetch } = {}) {
  const getSetting = async (k) => { const r = await db.get('SELECT value FROM settings WHERE key = ?', k); return r ? JSON.parse(r.value) : null }
  const setSetting = (k, v) => db.run('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, JSON.stringify(v))

  async function download(url) {
    let res, body
    try {
      res = await fetch(url, { signal: AbortSignal.timeout(20000) })
      body = await res.text()
    } catch { throw bad('Can’t reach Google. Check the internet connection.') }
    if (res.status === 429 || res.status >= 500) throw bad('Google is busy. The CRM will try again shortly.')
    return { res, body }
  }
  async function readTab(link, gid) {
    const { res, body } = await download(`${link.csv}${gid ? `&gid=${gid}` : ''}`)
    if (res.status === 404) throw bad('Google can’t find that sheet. Check the link.')
    if (res.status === 400) throw bad('That sub-sheet can’t be found. Copy the link again.')
    // a private sheet answers with a sign-in page instead of the data
    if (!res.ok || !/text\/csv/.test(res.headers.get('content-type') || '')) throw bad('The sheet is private. In Google Sheets choose Share, then General access: Anyone with the link, Viewer.')
    return parseRows(parseCsv(body))
  }

  /**
   * Reads every sub-sheet that has leads. `skip` holds the ids the owner left out; new sub-sheets are included by themselves.
   * Answers with { tabs: [{ gid, name, leads, on }], rows, error }
   */
  async function readAll(link, skip = [], before = []) {
    let listed = parseTabs((await download(link.list)).body)
    if (!listed.length) listed = before.length ? before : [{ gid: link.gid, name: '' }]
    const tabs = [], rows = []
    let error = null
    for (const { gid, name } of listed) {
      try {
        const found = await readTab(link, gid)
        const on = !skip.includes(gid)
        tabs.push({ gid, name, leads: found.length, on })
        // without a form column, the sub-sheet's name says where the lead came from
        if (on) rows.push(...found.map((l) => ({ ...l, form: l.form || name })))
      } catch (e) {
        if (!(e instanceof AppError)) throw e
        const known = before.find((t) => t.gid === gid)
        // sub-sheets that never had leads are simply not lead lists
        if (e.noColumns && !known) continue
        if (known) tabs.push(known)
        if (!known || known.on) error ??= name ? `“${name}”: ${e.message}` : e.message
      }
    }
    return { tabs, rows, error }
  }

  async function status() {
    const s = await getSetting('sheet')
    return { sheet: s && { url: s.url }, ...(s ? (await getSetting('sheet_sync')) || {} : {}) }
  }
  /** Without `tabs`, a sheet with several lists answers with the choice and imports nothing yet */
  async function connect(b) {
    const link = readLink(text(b.link, 500))
    if (!link) throw bad('Paste the full Google Sheets link from your browser', { link: 'Paste the full Google Sheets link from your browser' })
    const picked = Array.isArray(b.tabs) ? b.tabs.map(String) : null
    const all = await readAll(link)
    if (!all.tabs.length) throw bad(all.error || 'No sub-sheet has a phone or email column in its first row')
    if (!picked && all.tabs.length > 1) return { choose: all.tabs.map(({ gid, name, leads: n }) => ({ gid, name, leads: n })) }
    const skip = picked ? all.tabs.map((t) => t.gid).filter((gid) => !picked.includes(gid)) : []
    if (skip.length === all.tabs.length) throw bad('Choose at least one sub-sheet')
    await setSetting('sheet', { id: link.id, url: link.url, skip })
    await setSetting('sheet_sync', { tabs: all.tabs.map((t) => ({ ...t, on: !skip.includes(t.gid) })) })
    return sync()
  }
  async function disconnect() {
    await db.run("DELETE FROM settings WHERE key IN ('sheet', 'sheet_sync')")
    return status()
  }

  async function run() {
    const s = await getSetting('sheet')
    if (!s) return status()
    // connected before sub-sheets could be chosen: keep to the one already used until the owner picks more
    if (!s.skip) {
      try {
        const link = readLink(s.url)
        const listed = parseTabs((await download(link.list)).body)
        if (!listed.length) return status()
        const current = link.gid ?? listed[0].gid
        const saved = await getSetting('sheet')
        if (saved?.url !== s.url || saved.skip) return status()
        s.skip = listed.map((t) => t.gid).filter((gid) => gid !== current)
        await setSetting('sheet', s)
      } catch (e) {
        if (!(e instanceof AppError)) throw e
        return status()
      }
    }
    const before = (await getSetting('sheet_sync')) || {}
    const unchanged = async () => JSON.stringify(await getSetting('sheet')) === JSON.stringify(s) // someone may change the sheet meanwhile
    try {
      const { tabs, rows, error } = await readAll(readLink(s.url), s.skip, before.tabs)
      if (await unchanged()) {
        const added = await leads.importAll(rows, s.id)
        await setSetting('sheet_sync', { tabs, lastAdded: added, lastSync: error ? before.lastSync : now(), error: error || (tabs.length ? null : 'No sub-sheet has a phone or email column in its first row') })
      }
    } catch (e) {
      if (!(e instanceof AppError)) console.error(e)
      if (await unchanged()) await setSetting('sheet_sync', { ...before, error: e instanceof AppError ? e.message : 'Something went wrong while reading the sheet' })
    }
    return status()
  }
  let running = Promise.resolve()
  const sync = () => (running = running.then(run, run))

  return { status, connect, disconnect, sync }
}
