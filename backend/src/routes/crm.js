/* Staff only: everything the CRM app uses. */
import { Router } from 'express'
import { orderService, OFFLINE_CHANNELS } from '../services/orders.js'
import { invoiceService } from '../services/invoices.js'
import { quotationService } from '../services/quotations.js'
import { authService } from '../services/auth.js'
import { leadService } from '../services/leads.js'
import { sheetService } from '../services/sheets.js'
import { catalog } from '../services/catalog.js'
import { AppError } from '../services/validate.js'

const COOKIE = 'tps_crm'
const readToken = (req) => /(?:^|;\s*)tps_crm=([a-f0-9]{64})(?:;|$)/.exec(req.get('cookie') || '')?.[1]

export function crmRoutes({ db, setupCode, production, limit, sheetFetch }) {
  const r = Router()
  const auth = authService(db, setupCode)
  const orders = orderService(db)
  const invoices = invoiceService(db, orders)
  const quotations = quotationService(db)
  const leads = leadService(db)
  const sheet = sheetService(db, leads, { fetch: sheetFetch })
  r.syncLeads = sheet.sync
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
  r.get('/new-count', (_req, res) => res.json({ count: orders.newCount(), leads: leads.todoCount() }))

  r.get('/orders', (req, res) => res.json(orders.list(req.query)))
  r.get('/orders.csv', (req, res) => res.attachment('palm-story-orders.csv').type('text/csv').send(orders.csv(req.query)))
  r.post('/orders', (req, res) => res.status(201).json(orders.createOffline(req.body, req.user)))
  r.get('/orders/:id', (req, res) => res.json(orders.detail(id(req))))
  r.put('/orders/:id', (req, res) => res.json(orders.update(id(req), req.body, req.user)))
  r.post('/orders/:id/status', (req, res) => res.json(orders.setStatus(id(req), req.body, req.user)))
  r.post('/orders/:id/payments', (req, res) => res.json(orders.addPayment(id(req), req.body, req.user)))
  r.post('/orders/:id/notes', (req, res) => res.json(orders.addNote(id(req), req.body, req.user)))

  r.get('/orders/:id/invoice', (req, res) => res.json(invoices.forOrder(id(req), req.query.gst)))
  r.post('/orders/:id/invoice', (req, res) => res.status(201).json(invoices.create(id(req), req.body, req.user)))
  r.post('/orders/:id/invoice/cancel', (req, res) => res.json(invoices.cancel(id(req), req.body, req.user)))

  r.get('/customers', (req, res) => res.json(orders.customers(req.query)))
  r.get('/customers/:id', (req, res) => res.json(orders.customer(id(req))))
  r.put('/customers/:id/notes', (req, res) => res.json(orders.saveCustomerNotes(id(req), req.body)))

  const ownerOnly = (message) => (req, _res, next) => { if (req.user.role !== 'owner') throw new AppError(403, message); next() }
  const sheetOwner = ownerOnly('Only the owner can connect a sheet')
  r.get('/leads', (req, res) => res.json(leads.list(req.query)))
  r.post('/leads/sync', async (_req, res) => res.json(await sheet.sync()))
  r.get('/leads/sheet', (_req, res) => res.json(sheet.status()))
  r.put('/leads/sheet', sheetOwner, async (req, res) => res.json(await sheet.connect(req.body)))
  r.delete('/leads/sheet', sheetOwner, (_req, res) => res.json(sheet.disconnect()))
  r.get('/leads/:id', (req, res) => res.json(leads.detail(id(req))))
  r.put('/leads/:id', (req, res) => res.json(leads.update(id(req), req.body, req.user)))

  r.get('/invoices', (req, res) => res.json(invoices.list(req.query)))
  r.post('/invoices/preview', (req, res) => res.json(invoices.preview(req.body)))
  r.post('/invoices', (req, res) => res.status(201).json(invoices.createManual(req.body, req.user)))
  r.get('/invoices/:id', (req, res) => res.json(invoices.one(id(req))))
  r.post('/invoices/:id/cancel', (req, res) => res.json(invoices.cancelOne(id(req), req.user)))
  r.get('/invoice-settings', (_req, res) => res.json({ ...invoices.settings(), next_number: invoices.nextNumber() }))
  r.put('/invoice-settings', ownerOnly('Only the owner can change invoice details'), (req, res) => res.json(invoices.saveSettings(req.body)))

  r.get('/quotations', (req, res) => res.json(quotations.list(req.query)))
  r.post('/quotations', (req, res) => res.status(201).json(quotations.create(req.body, req.user)))
  r.get('/quotations/defaults', (_req, res) => res.json(quotations.defaults()))
  r.get('/quotations/:id', (req, res) => res.json(quotations.detail(id(req))))
  r.put('/quotations/:id', (req, res) => res.json(quotations.update(id(req), req.body)))
  r.delete('/quotations/:id', (req, res) => res.json(quotations.remove(id(req))))

  r.use('/users', ownerOnly('Only the owner can manage the team'))
  r.get('/users', (_req, res) => res.json(auth.listUsers()))
  r.post('/users', async (req, res) => { await auth.createUser(req.body); res.status(201).json(auth.listUsers()) })
  r.put('/users/:id', async (req, res) => { await auth.updateUser(id(req), req.body, req.user); res.json(auth.listUsers()) })
  return r
}
