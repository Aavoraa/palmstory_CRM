import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { AppError, bad, text, isEmail, oneOf, now } from './validate.js'

const scrypt = promisify(scryptCb)
const DAYS = 14
const sha = (s) => createHash('sha256').update(s).digest('hex')
const same = (a, b) => timingSafeEqual(Buffer.from(sha(a)), Buffer.from(sha(b)))

async function hash(password) {
  const salt = randomBytes(16)
  return `${salt.toString('hex')}:${(await scrypt(password, salt, 64)).toString('hex')}`
}
async function verify(password, stored) {
  const [salt, h] = stored.split(':').map((x) => Buffer.from(x, 'hex'))
  return timingSafeEqual(await scrypt(password, salt, 64), h)
}
const checkPassword = (v) => {
  if (typeof v !== 'string' || v.length < 10 || v.length > 200) throw bad('Use a password of at least 10 characters', { password: 'Use at least 10 characters' })
  return v
}
const publicUser = ({ id, name, email, role, active }) => ({ id, name, email, role, active: !!active })

export function authService(db, setupCode) {
  const get = (sql, ...a) => db.prepare(sql).get(...a)
  const run = (sql, ...a) => db.prepare(sql).run(...a)
  const decoy = hash('not a real password') // keeps timing the same when the email is unknown

  const needsSetup = () => get('SELECT COUNT(*) n FROM users').n === 0
  function startSession(userId) {
    const token = randomBytes(32).toString('hex')
    run('DELETE FROM sessions WHERE expires_at < ?', now())
    run('INSERT INTO sessions VALUES (?,?,?)', sha(token), userId, new Date(Date.now() + DAYS * 864e5).toISOString())
    return token
  }
  async function addUser(b, role, stillAllowed = () => true) {
    const name = text(b.name, 80), email = text(b.email)
    if (!name) throw bad('Enter a name', { name: 'Enter a name' })
    if (!isEmail(email)) throw bad('Enter a valid email', { email: 'Enter a valid email' })
    const h = await hash(checkPassword(b.password))
    if (!stillAllowed()) throw new AppError(409, 'Setup is already done. Please sign in.')
    if (get('SELECT id FROM users WHERE email = ?', email)) throw bad('This email already has a login', { email: 'This email already has a login' })
    return Number(run('INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?,?,?,?,?)', name, email, h, role, now()).lastInsertRowid)
  }
  return {
    needsSetup, days: DAYS, publicUser,
    async setup(b) {
      if (!needsSetup()) throw new AppError(409, 'Setup is already done. Please sign in.')
      if (!same(text(b.code), setupCode)) throw bad('That setup code is not right', { code: 'That setup code is not right' })
      return startSession(await addUser(b, 'owner', needsSetup))
    },
    async login(b) {
      const u = get('SELECT * FROM users WHERE email = ? AND active = 1', text(b.email))
      const ok = await verify(String(b.password ?? '').slice(0, 200), u ? u.password_hash : await decoy)
      if (!u || !ok) throw new AppError(401, 'Email or password is incorrect')
      return startSession(u.id)
    },
    userFor: (token) => token && get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1', sha(token), now()),
    logout: (token) => token && run('DELETE FROM sessions WHERE token_hash = ?', sha(token)),
    listUsers: () => db.prepare('SELECT * FROM users ORDER BY active DESC, name').all().map(publicUser),
    createUser: async (b) => { await addUser(b, oneOf(b.role, ['owner', 'staff'], 'Choose a role')) },
    async updateUser(id, b, me) {
      const u = get('SELECT * FROM users WHERE id = ?', id)
      if (!u) throw new AppError(404, 'Person not found')
      if (u.id === me.id) throw bad('You can’t change your own access')
      if (b.password !== undefined) run('UPDATE users SET password_hash = ? WHERE id = ?', await hash(checkPassword(b.password)), id)
      if (typeof b.active === 'boolean') run('UPDATE users SET active = ? WHERE id = ?', b.active ? 1 : 0, id)
      run('DELETE FROM sessions WHERE user_id = ?', id)
    },
    async changePassword(b, me) {
      if (!(await verify(String(b.current ?? '').slice(0, 200), me.password_hash))) throw bad('Current password is incorrect', { current: 'Current password is incorrect' })
      run('UPDATE users SET password_hash = ? WHERE id = ?', await hash(checkPassword(b.password)), me.id)
      run('DELETE FROM sessions WHERE user_id = ?', me.id)
      return startSession(me.id)
    },
  }
}
