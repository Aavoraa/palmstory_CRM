/* Who changed what, and when. Orders keep their own history (order_events); everything else is noted here. */
import { isDate, now, text } from './validate.js'

const PAGE = 50

export const note = (db, user, t, link = '') => db.run('INSERT INTO activity (user_id, text, link, created_at) VALUES (?,?,?,?)', user.id, t, link, now())

/** Names of the parts that differ, for "…changed: GST, products" */
export const changes = (before, after, labels) =>
  [...new Set(Object.entries(labels).filter(([k]) => JSON.stringify(before[k] ?? '') !== JSON.stringify(after[k] ?? '')).map(([, label]) => label))].join(', ')

export function activityService(db) {
  async function list(q) {
    const from = `(SELECT e.id, e.user_id, e.text, o.number AS subject, '/orders/' || o.id AS link, e.created_at FROM order_events e JOIN orders o ON o.id = e.order_id
      UNION ALL SELECT id, user_id, text, '' AS subject, link, created_at FROM activity) a`
    const w = [], p = []
    if (q.person === 'website') w.push('a.user_id IS NULL')
    else if (Number(q.person)) { w.push('a.user_id = ?'); p.push(Number(q.person)) }
    const at = (day, plus = 0) => new Date(Date.parse(`${day}T00:00:00+05:30`) + plus).toISOString()
    if (isDate(q.from ?? '')) { w.push('a.created_at >= ?'); p.push(at(q.from)) }
    if (isDate(q.to ?? '')) { w.push('a.created_at < ?'); p.push(at(q.to, 864e5)) }
    const s = text(q.q, 80).replace(/[\\%_]/g, '\\$&')
    if (s) { w.push("(a.text LIKE ? ESCAPE '\\' OR a.subject LIKE ? ESCAPE '\\')"); p.push(`%${s}%`, `%${s}%`) }
    const where = w.length ? `WHERE ${w.join(' AND ')}` : ''
    const page = Math.max(1, parseInt(q.page, 10) || 1)
    const [{ n }, rows, people] = await Promise.all([
      db.get(`SELECT COUNT(*) n FROM ${from} ${where}`, ...p),
      db.all(`SELECT a.*, u.name AS user FROM ${from} LEFT JOIN users u ON u.id = a.user_id ${where} ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`, ...p, PAGE, (page - 1) * PAGE),
      db.all('SELECT id, name, active FROM users ORDER BY name'), // deleted people too: what they did is still listed
    ])
    return { rows, people: people.map((u) => ({ id: u.id, name: u.name, deleted: u.active < 0 })), count: n, page, pages: Math.max(1, Math.ceil(n / PAGE)) }
  }
  return { list }
}
