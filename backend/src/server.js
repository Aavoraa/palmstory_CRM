import { randomBytes } from 'node:crypto'
import { openDb } from './config/db.js'
import { createApp } from './app.js'

const env = process.env
const onVercel = !!env.VERCEL && env.VERCEL_ENV !== 'development'
// Vercel deletes a function's files whenever it stops, so a database file there would lose every order
if (onVercel && !env.TURSO_DATABASE_URL) throw new Error('Not started: TURSO_DATABASE_URL is missing. Connect a Turso database to this Vercel project first (see README.md).')
const db = await openDb(env.TURSO_DATABASE_URL || env.DATABASE_PATH || './data/palmstory.db', env.TURSO_AUTH_TOKEN)
const noUsers = !(await db.get('SELECT 1 FROM users'))
// hosted, a made-up code would differ in every copy of the server
if (onVercel && noUsers && !env.SETUP_CODE) throw new Error('Not started: set SETUP_CODE in the Vercel project settings. It is needed to create the first login.')
const setupCode = env.SETUP_CODE || randomBytes(4).toString('hex')
const port = Number(env.PORT) || 4000

const app = createApp({
  db, setupCode,
  origins: (env.FRONTEND_URL || 'http://localhost:5173').split(',').map((s) => s.trim().replace(/\/$/, '')),
  production: env.NODE_ENV === 'production',
  trustProxy: Number(env.TRUST_PROXY) || (onVercel ? 1 : 0),
})

// Leads is switched off: its screens are not in the menu, so the Google Sheet is not read either

app.listen(port, (err) => {
  if (err) throw err
  console.log(`The Palm Story server: http://localhost:${port}`)
  if (!env.SETUP_CODE && noUsers) console.log(`First sign-in: setup code is ${setupCode}`)
})
