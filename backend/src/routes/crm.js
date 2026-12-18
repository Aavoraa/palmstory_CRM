/* Staff only: everything the CRM app uses. */
import { Router } from 'express'
import { orderService, OFFLINE_CHANNELS } from '../services/orders.js'
import { invoiceService } from '../services/invoices.js'
import { quotationService } from '../services/quotations.js'
import { reportService } from '../services/report.js'
import { activityService } from '../services/activity.js'
import { formatService } from '../services/format.js'
import { authService } from '../services/auth.js'
import { leadService } from '../services/leads.js'
import { sheetService } from '../services/sheets.js'
import { catalog } from '../services/catalog.js'
import { productService } from '../services/products.js'
import { AppError } from '../services/validate.js'

const COOKIE = 'tps_crm'
const readToken = (req) => /(?:^|;\s*)tps_crm=([a-f0-9]{64})(?:;|$)/.exec(req.get('cookie') || '')?.[1]

export function crmRoutes({ db, setupCode, production, limit, sheetFetch }) {
  const r = Router()
  const auth = authService(db, setupCode)
  const orders = orderService(db)
  const invoices = invoiceService(db, orders)
  orders.customersFromInvoices().catch((e) => console.error('Adding customers from invoices failed:', e))
  const quotations = quotationService(db)
  const leads = leadService(db)
  const sheet = sheetService(db, leads, { fetch: sheetFetch })
  r.syncLeads = sheet.sync
  const cookie = { httpOnly: true, sameSite: 'lax', secure: production, path: '/api/crm' }
  const signIn = (res, token) => res.cookie(COOKIE, token, { ...cookie, maxAge: auth.days * 864e5 }).json({ ok: true })
  const loginLimit = limit(10, 'Too many attempts. Please wait 15 minutes and try again.', { skipSuccessfulRequests: true })
  const id = (req) => Number(req.params.id) || 0

  r.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    // other sites cannot send this header without permission, which they never get
    if (req.method !== 'GET' && req.get('x-crm') !== '1') throw new AppError(403, 'Request blocked')
    req.body ??= {}
    req.token = readToken(req)
    req.user = await auth.userFor(req.token)
    next()
  })

  r.get('/session', async (req, res) => res.json({ user: req.user ? auth.publicUser(req.user) : null, needsSetup: await auth.needsSetup() }))
  r.post('/setup', loginLimit, async (req, res) => signIn(res, await auth.setup(req.body)))
  r.post('/login', loginLimit, async (req, res) => signIn(res, await auth.login(req.body)))
  r.post('/logout', async (req, res) => { await auth.logout(req.token); res.clearCookie(COOKIE, cookie).json({ ok: true }) })

  r.use((req, _res, next) => { if (!req.user) throw new AppError(401, 'Please sign in'); next() })

  r.post('/password', loginLimit, async (req, res) => signIn(res, await auth.changePassword(req.body, req.user)))
  const products = productService(db)
  r.get('/catalog', async (_req, res) => res.json({ ...catalog, products: await products.everything(), channels: OFFLINE_CHANNELS }))
  r.get('/dashboard', async (_req, res) => res.json(await orders.dashboard()))
  const reports = reportService(db)
  r.get('/sales-report', async (req, res) => res.json(await reports.report(req.query)))
  r.get('/new-count', async (_req, res) => {
    const [count, newest] = await Promise.all([orders.newCount(), orders.newest()])
    res.json({ count, newest })
  })

  r.get('/orders', async (req, res) => res.json(await orders.list(req.query)))
  r.get('/orders.csv', async (req, res) => res.attachment('palm-story-orders.csv').type('text/csv').send(await orders.csv(req.query)))
  r.post('/orders', async (req, res) => res.status(201).json(await orders.createOffline(req.body, req.user)))
  r.get('/orders/:id', async (req, res) => res.json(await orders.detail(id(req))))
  r.put('/orders/:id', async (req, res) => res.json(await orders.update(id(req), req.body, req.user)))
  r.post('/orders/:id/status', async (req, res) => res.json(await orders.setStatus(id(req), req.body, req.user)))
  r.post('/orders/:id/payments', async (req, res) => res.json(await orders.addPayment(id(req), req.body, req.user)))
  r.post('/orders/:id/notes', async (req, res) => res.json(await orders.addNote(id(req), req.body, req.user)))

  r.get('/orders/:id/invoice', async (req, res) => res.json(await invoices.forOrder(id(req), req.query.gst)))
  r.post('/orders/:id/invoice', async (req, res) => res.status(201).json(await invoices.create(id(req), req.body, req.user)))
  r.post('/orders/:id/invoice/cancel', async (req, res) => res.json(await invoices.cancel(id(req), req.body, req.user)))

  r.get('/customers', async (req, res) => res.json(await orders.customers(req.query)))
  r.get('/customers/:id', async (req, res) => res.json(await orders.customer(id(req))))
  r.put('/customers/:id/notes', async (req, res) => res.json(await orders.saveCustomerNotes(id(req), req.body, req.user)))

  const ownerOnly = (message) => (req, _res, next) => { if (req.user.role !== 'owner') throw new AppError(403, message); next() }
  r.use('/products', ownerOnly('Only the owner can change products and prices'))
  r.get('/products', async (_req, res) => res.json(await products.list()))
  r.post('/products', async (req, res) => res.status(201).json(await products.create(req.body, req.user)))
  r.put('/products/:slug', async (req, res) => res.json(await products.update(req.params.slug, req.body, req.user)))
  r.delete('/products/:slug', async (req, res) => res.json(await products.remove(req.params.slug, req.user)))

  const sheetOwner = ownerOnly('Only the owner can connect a sheet')
  r.get('/leads', async (req, res) => res.json(await leads.list(req.query)))
  r.post('/leads/sync', async (_req, res) => res.json(await sheet.sync()))
  r.get('/leads/sheet', async (_req, res) => res.json(await sheet.status()))
  r.put('/leads/sheet', sheetOwner, async (req, res) => res.json(await sheet.connect(req.body)))
  r.delete('/leads/sheet', sheetOwner, async (_req, res) => res.json(await sheet.disconnect()))
  r.get('/leads/:id', async (req, res) => res.json(await leads.detail(id(req))))
  r.put('/leads/:id', async (req, res) => res.json(await leads.update(id(req), req.body, req.user)))

  r.get('/invoices', async (req, res) => res.json(await invoices.list(req.query)))
  r.post('/invoices/preview', async (req, res) => res.json(await invoices.preview(req.body)))
  r.post('/invoices', async (req, res) => res.status(201).json(await invoices.createManual(req.body, req.user)))
  r.get('/invoices/:id', async (req, res) => res.json(await invoices.one(id(req))))
  r.post('/invoices/:id/cancel', async (req, res) => res.json(await invoices.cancelOne(id(req), req.user)))
  r.get('/invoice-settings', async (_req, res) => res.json({ ...(await invoices.settings()), next_number: await invoices.nextNumber() }))
  r.put('/invoice-settings', ownerOnly('Only the owner can change invoice details'), async (req, res) => res.json(await invoices.saveSettings(req.body, req.user)))

  const format = formatService(db)
  r.get('/paper-format', async (_req, res) => res.json(await format.get()))
  r.put('/paper-format', ownerOnly('Only the owner can change the format'), async (req, res) => res.json(await format.save(req.body, req.user)))
  r.get('/paper-layout/:paper', async (req, res) => res.json(await format.layout(req.params.paper)))
  r.use('/paper-layout', ownerOnly('Only the owner can change the layout'))
  r.put('/paper-layout/:paper', async (req, res) => res.json(await format.saveLayout(req.params.paper, req.body, req.user)))
  r.delete('/paper-layout/:paper', async (req, res) => res.json(await format.removeLayout(req.params.paper, req.user)))

  r.get('/quotations', async (req, res) => res.json(await quotations.list(req.query)))
  r.post('/quotations', async (req, res) => res.status(201).json(await quotations.create(req.body, req.user)))
  r.get('/quotations/defaults', (_req, res) => res.json(quotations.defaults()))
  r.get('/quotations/:id', async (req, res) => res.json(await quotations.detail(id(req))))
  r.put('/quotations/:id', async (req, res) => res.json(await quotations.update(id(req), req.body, req.user)))
  r.delete('/quotations/:id', async (req, res) => res.json(await quotations.remove(id(req), req.user)))

  const activity = activityService(db)
  r.get('/activity', ownerOnly('Only the owner can see the activity list'), async (req, res) => res.json(await activity.list(req.query)))

  r.use('/users', ownerOnly('Only the owner can manage the team'))
  r.get('/users', async (_req, res) => res.json(await auth.listUsers()))
  r.post('/users', async (req, res) => { await auth.createUser(req.body, req.user); res.status(201).json(await auth.listUsers()) })
  r.put('/users/:id', async (req, res) => { await auth.updateUser(id(req), req.body, req.user); res.json(await auth.listUsers()) })
  r.delete('/users/:id', async (req, res) => { await auth.deleteUser(id(req), req.user); res.json(await auth.listUsers()) })
  return r
}
