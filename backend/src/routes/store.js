/* Public: the only address the website talks to. It can place an order and nothing else. */
import { Router } from 'express'
import { orderService } from '../services/orders.js'

export function storeRoutes({ db, origins, limit }) {
  const r = Router()
  const orders = orderService(db)
  r.use((req, res, next) => {
    const o = req.get('origin')
    res.vary('Origin')
    // helmet's default would stop the website reading the reply
    res.set('Cross-Origin-Resource-Policy', 'cross-origin')
    if (o && origins.includes(o)) {
      res.set({ 'Access-Control-Allow-Origin': o, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'POST' })
    }
    if (req.method === 'OPTIONS') return res.sendStatus(204)
    next()
  })
  r.post('/orders', limit(20, 'Too many orders from this connection. Please try again later.'), async (req, res) => {
    res.status(201).json(await orders.placeWebsiteOrder(req.body || {}))
  })
  return r
}
