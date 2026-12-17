import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { AppError, bad, text, isEmail, oneOf, now } from './validate.js'
import { note } from './activity.js'

const scrypt = promisify(scryptCb)
const DAYS = 14
const DELETED = -1 // in "active": the row stays only so that past orders and invoices still show the name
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
const ROLES = { owner: 'Owner', staff: 'Staff' }
const publicUser = ({ id, name, email, role, active }) => ({ id, name, email, role, active: !!active })

export function authService(db, setupCode) {
  const { get, all, run, tx } = db
  const decoy = hash('not a real password') // keeps timing the same when the email is unknown

  const needsSetup = async () => (await get('SELECT COUNT(*) n FROM users')).n === 0
  async function startSession(userId) {
    const token = randomBytes(32).toString('hex')
    await run('DELETE FROM sessions WHERE expires_at < ?', now())
    await run('INSERT INTO sessions VALUES (?,?,?)', sha(token), userId, new Date(Date.now() + DAYS * 864e5).toISOString())
    return token
  }
  async function addUser(b, role, stillAllowed = () => true) {
    const name = text(b.name, 80), email = text(b.email)
    if (!name) throw bad('Enter a name', { name: 'Enter a name' })
    if (!isEmail(email)) throw bad('Enter a valid email', { email: 'Enter a valid email' })
    const h = await hash(checkPassword(b.password))
    return tx(async () => {
      if (!(await stillAllowed())) throw new AppError(409, 'Setup is already done. Please sign in.')
      if (await get('SELECT id FROM users WHERE lower(email) = lower(?)', email)) throw bad('This email already has a login', { email: 'This email already has a login' })
      return (await run('INSERT INTO users (name, email, password_hash, role, created_at) VALUES (?,?,?,?,?)', name, email, h, role, now())).lastInsertRowid
    })
  }
  /** Inside a transaction: two owners removing each other at once must not leave nobody */
  const stillOwner = async (me) => {
    if (!(await get("SELECT id FROM users WHERE id = ? AND active = 1 AND role = 'owner'", me.id))) throw new AppError(403, 'Only the owner can manage the team')
  }
  return {
    needsSetup, days: DAYS, publicUser,
    async setup(b) {
      if (!(await needsSetup())) throw new AppError(409, 'Setup is already done. Please sign in.')
      if (!same(text(b.code), setupCode)) throw bad('That setup code is not right', { code: 'That setup code is not right' })
      return startSession(await addUser(b, 'owner', needsSetup))
    },
    async login(b) {
      const u = await get('SELECT * FROM users WHERE lower(email) = lower(?) AND active = 1', text(b.email))
      const ok = await verify(String(b.password ?? '').slice(0, 200), u ? u.password_hash : await decoy)
      if (!u || !ok) throw new AppError(401, 'Email or password is incorrect')
      return startSession(u.id)
    },
    userFor: async (token) => token && get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? AND u.active = 1', sha(token), now()),
    logout: async (token) => token && run('DELETE FROM sessions WHERE token_hash = ?', sha(token)),
    listUsers: async () => (await all('SELECT * FROM users WHERE active != ? ORDER BY active DESC, name', DELETED)).map(publicUser),
    async createUser(b, me) {
      const role = oneOf(b.role, Object.keys(ROLES), 'Choose a role')
      await addUser(b, role)
      await note(db, me, `${text(b.name, 80)} added to the team as ${ROLES[role]}`, '/settings')
    },
    async updateUser(id, b, me) {
      const password = b.password === undefined ? null : await hash(checkPassword(b.password))
      const role = b.role === undefined ? null : oneOf(b.role, Object.keys(ROLES), 'Choose a role')
      await tx(async () => {
        const u = await get('SELECT * FROM users WHERE id = ? AND active != ?', id, DELETED)
        if (!u) throw new AppError(404, 'Person not found')
        if (u.id === me.id) throw bad('You can’t change your own access')
        await stillOwner(me)
        if (password) {
          await run('UPDATE users SET password_hash = ? WHERE id = ?', password, id)
          await note(db, me, `New password set for ${u.name}`, '/settings')
        }
        if (typeof b.active === 'boolean' && b.active !== !!u.active) {
          await run('UPDATE users SET active = ? WHERE id = ?', b.active ? 1 : 0, id)
          await note(db, me, `Access turned ${b.active ? 'on' : 'off'} for ${u.name}`, '/settings')
        }
        if (role && role !== u.role) {
          await run('UPDATE users SET role = ? WHERE id = ?', role, id)
          await note(db, me, `${u.name} changed from ${ROLES[u.role]} to ${ROLES[role]}`, '/settings')
        }
        await run('DELETE FROM sessions WHERE user_id = ?', id) // they sign in again, with the new password or role
      })
    },
    deleteUser: (id, me) => tx(async () => {
      const u = await get('SELECT id, name FROM users WHERE id = ? AND active != ?', id, DELETED)
      if (!u) throw new AppError(404, 'This person was already deleted')
      if (u.id === me.id) throw bad('You can’t delete your own login')
      await stillOwner(me)
      // the email becomes free to use again
      await run("UPDATE users SET active = ?, email = ?, password_hash = '' WHERE id = ?", DELETED, `deleted-${id}`, id)
      await note(db, me, `${u.name} deleted from the team`, '/settings')
      await run('DELETE FROM sessions WHERE user_id = ?', id)
    }),
    async changePassword(b, me) {
      if (!(await verify(String(b.current ?? '').slice(0, 200), me.password_hash))) throw bad('Current password is incorrect', { current: 'Current password is incorrect' })
      await run('UPDATE users SET password_hash = ? WHERE id = ?', await hash(checkPassword(b.password)), me.id)
      await run('DELETE FROM sessions WHERE user_id = ?', me.id)
      await note(db, me, 'Changed their own password', '/settings')
      return startSession(me.id)
    },
  }
}
