import { AppError, bad, text, oneOf, isDate, now, today } from './validate.js'

export const LEAD_STATUS = { new: 'New', contacted: 'Contacted', interested: 'Interested', won: 'Ordered', lost: 'Not interested' }
const OPEN = "l.status IN ('new','contacted','interested')"
// needs someone's attention: not contacted yet, or the follow-up day has come
const TODO = `(l.status = 'new' OR (${OPEN} AND l.follow_up != '' AND l.follow_up <= ?))`
const PAGE = 25

export function leadService(db) {
  const get = (sql, ...a) => db.prepare(sql).get(...a)
  const all = (sql, ...a) => db.prepare(sql).all(...a)
  const run = (sql, ...a) => db.prepare(sql).run(...a)

  const event = (id, userId, t) => run('INSERT INTO lead_events (lead_id, user_id, text, created_at) VALUES (?,?,?,?)', id, userId, t, now())

  /** Adds leads not seen before; returns how many */
  const importAll = db.transaction((list, sheetId) => {
    let added = 0
    for (const l of list) {
      const r = run(
        `INSERT OR IGNORE INTO leads (external_id, sheet_id, platform, name, phone, phone_text, email, city, campaign, ad, form, answers, created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        l.external_id, sheetId, l.platform, l.name, l.phone, l.phone_text, l.email, l.city, l.campaign, l.ad, l.form, JSON.stringify(l.answers), l.created_at,
      )
      if (!r.changes) continue
      added++
      event(r.lastInsertRowid, null, `Lead received from ${l.platform}`)
    }
    return added
  })

  function list(q) {
    const w = [], p = []
    if (q.view === 'todo') { w.push(TODO); p.push(today()) }
    else if (Object.hasOwn(LEAD_STATUS, q.view ?? '')) { w.push('l.status = ?'); p.push(q.view) }
    if (Number(q.person)) { w.push('l.assigned_to = ?'); p.push(Number(q.person)) }
    const s = text(q.q, 80).replace(/[\\%_]/g, '\\$&')
    if (s) {
      w.push(`(${['name', 'phone', 'phone_text', 'city', 'campaign', 'form'].map((c) => `l.${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`)
      p.push(...Array(6).fill(`%${s}%`))
    }
    const where = w.length ? `WHERE ${w.join(' AND ')}` : ''
    const count = get(`SELECT COUNT(*) n FROM leads l ${where}`, ...p).n
    const page = Math.max(1, parseInt(q.page, 10) || 1)
    return {
      rows: all(
        `SELECT l.*, u.name AS person FROM leads l LEFT JOIN users u ON u.id = l.assigned_to ${where}
         ORDER BY ${q.view === 'todo' ? "CASE WHEN l.follow_up = '' THEN 1 ELSE 0 END, l.follow_up," : ''} l.created_at DESC, l.id DESC LIMIT ? OFFSET ?`,
        ...p, PAGE, (page - 1) * PAGE),
      count, page, pages: Math.max(1, Math.ceil(count / PAGE)), total: get('SELECT COUNT(*) n FROM leads').n, today: today(),
    }
  }

  function detail(id) {
    const l = get('SELECT l.*, u.name AS person, o.number AS order_number FROM leads l LEFT JOIN users u ON u.id = l.assigned_to LEFT JOIN orders o ON o.id = l.order_id WHERE l.id = ?', id)
    if (!l) throw new AppError(404, 'Lead not found')
    return {
      ...l, answers: JSON.parse(l.answers), today: today(),
      events: all('SELECT e.*, u.name AS user FROM lead_events e LEFT JOIN users u ON u.id = e.user_id WHERE lead_id = ? ORDER BY e.id DESC', id),
      customer: l.phone ? get('SELECT id, name FROM customers WHERE phone = ?', l.phone) || null : null,
      others: l.phone ? all('SELECT id, created_at, status FROM leads WHERE phone = ? AND id != ? ORDER BY created_at DESC', l.phone, id) : [],
      people: all('SELECT id, name FROM users WHERE active = 1 ORDER BY name'),
    }
  }

  /** Records one follow-up: any of status, next date, person and a note */
  function update(id, b, user) {
    const l = detail(id)
    if (b.version !== l.version) throw new AppError(409, 'Someone else updated this lead while you were here. Reload the page and try again.')
    const status = oneOf(b.status, Object.keys(LEAD_STATUS), 'Unknown status')
    const open = !['won', 'lost'].includes(status)
    const follow = open ? text(b.follow_up, 10) : ''
    if (follow && !isDate(follow)) throw bad('Enter a valid date', { follow_up: 'Enter a valid date' })
    if (follow && follow !== l.follow_up && follow < today()) throw bad('Choose today or a later date', { follow_up: 'Choose today or a later date' })
    const person = b.assigned_to ? l.people.find((u) => u.id === b.assigned_to) : null
    if (b.assigned_to && !person && b.assigned_to !== l.assigned_to) throw bad('That person is no longer on the team')
    const note = text(b.note, 1000)
    const assigned = b.assigned_to || null

    const changes = []
    if (status !== l.status) changes.push(`Marked as ${LEAD_STATUS[status]}`)
    if (assigned !== l.assigned_to) changes.push(person ? `Assigned to ${person.name}` : 'No longer assigned')
    if (follow !== l.follow_up && open) changes.push(follow ? `Next follow-up on ${follow.split('-').reverse().join('/')}` : 'Follow-up date removed')
    if (!changes.length && !note) throw bad('Change something or write a note first')

    db.transaction(() => {
      run('UPDATE leads SET status = ?, follow_up = ?, assigned_to = ?, note = ?, updated_at = ?, version = version + 1 WHERE id = ?', status, follow, assigned, note || l.note, now(), id)
      if (changes.length) event(id, user.id, changes.join('. '))
      if (note) event(id, user.id, `Note: ${note}`)
    }).immediate()
    return detail(id)
  }

  const todoCount = () => get(`SELECT COUNT(*) n FROM leads l WHERE ${TODO}`, today()).n

  return { importAll, list, detail, update, todoCount }
}
