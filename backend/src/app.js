import express from 'express'
import helmet from 'helmet'
import { rateLimit } from 'express-rate-limit'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { storeRoutes } from './routes/store.js'
import { crmRoutes } from './routes/crm.js'

const CRM_DIST = fileURLToPath(new URL('../../app/dist', import.meta.url))

export function createApp({ db, setupCode, origins = [], production = false, trustProxy = 0, limits = true, sheetFetch }) {
  const app = express()
  app.set('trust proxy', trustProxy)
  app.use(helmet({ contentSecurityPolicy: { directives: { upgradeInsecureRequests: production ? [] : null } }, strictTransportSecurity: production }))
  app.use('/api/crm/paper-layout', express.json({ limit: '2100kb' })) // a Word file
  app.use(express.json({ limit: '200kb' }))
  const limit = (max, message, opts = {}) =>
    limits ? rateLimit({ windowMs: 15 * 60e3, limit: max, message: { error: message }, standardHeaders: true, legacyHeaders: false, ...opts }) : (_q, _s, next) => next()

  app.get('/api/health', (_req, res) => res.json({ ok: true }))
  app.use('/api/store', storeRoutes({ db, origins, limit }))
  const crm = crmRoutes({ db, setupCode, production, limit, sheetFetch })
  app.locals.syncLeads = crm.syncLeads
  app.use('/api/crm', crm)
  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }))

  if (existsSync(CRM_DIST)) {
    app.use(express.static(CRM_DIST))
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: CRM_DIST }))
  }

  app.use((err, _req, res, _next) => {
    const status = err.status >= 400 && err.status < 500 ? err.status : 500
    if (status === 500) console.error(err)
    res.status(status).json({ error: status === 500 ? 'Something went wrong. Please try again.' : err.message, fields: err.fields })
  })
  return app
}
