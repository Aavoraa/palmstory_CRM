/* Staff only: everything the CRM app uses. */
import { Router } from 'express'
import { orderService, OFFLINE_CHANNELS } from '../services/orders.js'
import { authService } from '../services/auth.js'
import { catalog } from '../services/catalog.js'
import { AppError } from '../services/validate.js'

const COOKIE = 'tps_crm'
const readToken = (req) => /(?:^|;\s*)tps_crm=([a-f0-9]{64})(?:;|$)/.exec(req.get('cookie') || '')?.[1]

export function crmRoutes({ db, setupCode, production, limit }) {
  const r = Router()
  const auth = authService(db, setupCode)
  const orders = orderService(db)
  const cookie = { httpOnly: true, sameSite: 'lax', secure: production, path: '/api/crm' }
  const signIn = (res, token) => res.cookie(COOKIE, token, { ...cookie, maxAge: auth.days * 864e5 }).json({ ok: true })
  const loginLimit = limit(10, 'Too many attempts. Please wait 15 minutes and try again.', { skipSuccessfulRequests: true })
  const id = (req) => Number(req.params.id) || 0

  r.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    // other sites cannot send this header without permission, which they never get
    if (req.method !== 'GET' && req.get('x-crm') !== '1') throw new AppError(403, 'Request blocked')
    req.body ??= {}
    req.token = readToken(req)
    req.user = auth.userFor(req.token)
    next()
  })

  r.get('/session', (req, res) => res.json({ user: req.user ? auth.publicUser(req.user) : null, needsSetup: auth.needsSetup() }))
  r.post('/setup', loginLimit, async (req, res) => signIn(res, await auth.setup(req.body)))
  r.post('/login', loginLimit, async (req, res) => signIn(res, await auth.login(req.body)))
  r.post('/logout', (req, res) => { auth.logout(req.token); res.clearCookie(COOKIE, cookie).json({ ok: true }) })

  r.use((req, _res, next) => { if (!req.user) throw new AppError(401, 'Please sign in'); next() })

  r.post('/password', loginLimit, async (req, res) => signIn(res, await auth.changePassword(req.body, req.user)))
  r.get('/catalog', (_req, res) => res.json({ ...catalog, channels: OFFLINE_CHANNELS }))
  r.get('/dashboard', (_req, res) => res.json(orders.dashboard()))
  r.get('/new-count', (_req, res) => res.json({ count: orders.newCount() }))

  r.get('/orders', (req, res) => res.json(orders.list(req.query)))
  r.get('/orders.csv', (req, res) => res.attachment('palm-story-orders.csv').type('text/csv').send(orders.csv(req.query)))
  r.post('/orders', (req, res) => res.status(201).json(orders.createOffline(req.body, req.user)))
  r.get('/orders/:id', (req, res) => res.json(orders.detail(id(req))))
  r.put('/orders/:id', (req, res) => res.json(orders.update(id(req), req.body, req.user)))
  r.post('/orders/:id/status', (req, res) => res.json(orders.setStatus(id(req), req.body, req.user)))
  r.post('/orders/:id/payments', (req, res) => res.json(orders.addPayment(id(req), req.body, req.user)))
  r.post('/orders/:id/notes', (req, res) => res.json(orders.addNote(id(req), req.body, req.user)))

  r.get('/customers', (req, res) => res.json(orders.customers(req.query)))
  r.get('/customers/:id', (req, res) => res.json(orders.customer(id(req))))
  r.put('/customers/:id/notes', (req, res) => res.json(orders.saveCustomerNotes(id(req), req.body)))

  r.use('/users', (req, _res, next) => { if (req.user.role !== 'owner') throw new AppError(403, 'Only the owner can manage the team'); next() })
  r.get('/users', (_req, res) => res.json(auth.listUsers()))
  r.post('/users', async (req, res) => { await auth.createUser(req.body); res.status(201).json(auth.listUsers()) })
  r.put('/users/:id', async (req, res) => { await auth.updateUser(id(req), req.body, req.user); res.json(auth.listUsers()) })
  return r
}
