import { randomBytes } from 'node:crypto'
import { openDb } from './config/db.js'
import { createApp } from './app.js'

const env = process.env
const db = openDb(env.DATABASE_PATH || './data/palmstory.db')
const setupCode = env.SETUP_CODE || randomBytes(4).toString('hex')
const port = Number(env.PORT) || 4000

const app = createApp({
  db, setupCode,
  origins: (env.FRONTEND_URL || 'http://localhost:5173').split(',').map((s) => s.trim().replace(/\/$/, '')),
  production: env.NODE_ENV === 'production',
  trustProxy: Number(env.TRUST_PROXY) || 0,
})

// Leads is switched off: its screens are not in the menu, so the Google Sheet is not read either

app.listen(port, (err) => {
  if (err) throw err
  console.log(`The Palm Story server: http://localhost:${port}`)
  if (!env.SETUP_CODE && !db.prepare('SELECT 1 FROM users').get()) console.log(`First sign-in: setup code is ${setupCode}`)
})
