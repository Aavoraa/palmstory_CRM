import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { FileText, Plus } from 'lucide-react'
import { day, rupees, useLoad } from '../api'
import { Choices, Empty, Field, Loaded, Pager } from '../ui'

export default function Invoices() {
  const [params, setParams] = useSearchParams()
  const view = ['todo', 'created'].includes(params.get('view')) ? params.get('view') : 'all'
  const page = params.get('page') || '1'
  const [q, setQ] = useState(params.get('q') || '')
  const set = (change) => setParams((p) => {
    const n = new URLSearchParams(p)
    if (!('page' in change)) n.delete('page')
    for (const [k, v] of Object.entries(change)) if (v) n.set(k, v); else n.delete(k)
    return n
  }, { replace: true })

  // search as you type, once typing pauses
  useEffect(() => {
    if (q.trim() === (params.get('q') || '')) return
    const t = setTimeout(() => set({ q: q.trim() }), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  const find = params.get('q') || ''
  const state = useLoad(`/invoices?${new URLSearchParams({ view, q: find, page })}`)
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1>Invoices</h1>
        <Link to="/invoices/new" className="btn btn-main"><Plus size={17} /> New invoice</Link>
      </div>
      <div className="mb-5 grid gap-4">
        <Choices label="Show" hideLabel value={view} onChange={(v) => set({ view: v === 'all' ? '' : v })} options={[['all', 'All'], ['todo', 'Orders to invoice'], ['created', 'Created invoices']]} />
        <Field label="Search" type="search" placeholder="Name, mobile, order or invoice number" className="max-w-md" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <Loaded state={state}>
        {(d) => (
          <div className={state.stale ? 'opacity-60' : ''}>
            {d.rows.length ? <List rows={d.rows} />
              : find ? <Empty title="Nothing matches your search"><button className="link" onClick={() => { setQ(''); set({ q: '' }) }}>Clear search</button></Empty>
              : d.view === 'created' ? <Empty title="No invoices yet">Choose <button className="link" onClick={() => set({ view: 'todo' })}>Orders to invoice</button>, or <Link className="link" to="/invoices/new">type one by hand</Link>.</Empty>
              : <Empty title={d.view === 'todo' ? 'Every order has an invoice' : 'No orders or invoices yet'}>New orders appear here. <Link className="link" to="/orders/new">Enter an offline order</Link></Empty>}
            <Pager page={d.page} pages={d.pages} onPage={(p) => { set({ page: String(p) }); window.scrollTo(0, 0) }} />
          </div>
        )}
      </Loaded>
    </>
  )
}

function List({ rows }) {
  return (
    <ul className="panel divide-y divide-line overflow-hidden">
      {rows.map((r) => (
        <li key={`${r.number}-${r.key}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_7rem_10rem]">
          <div className="min-w-0">
            <b className={`block truncate ${r.cancelled ? 'text-muted line-through' : ''}`}>{r.number || (r.is_invoice ? 'Invoice without a number' : r.order_number)}</b>
            <span className="text-sm text-muted">{r.is_invoice && `${r.order_number || 'Without an order'} · `}{day(r.date)}</span>
          </div>
          <b className="num text-right md:order-3">{rupees(Math.round(r.total * 100))}</b>
          <div className="min-w-0 md:order-2"><span className="block truncate">{r.name}</span><span className="text-sm text-muted">{r.phone}</span></div>
          <div className="text-right md:order-4">
            {r.cancelled ? <span className="mr-3 text-sm text-muted">Cancelled</span> : null}
            {r.is_invoice ? (r.order_id
              ? <Link className="btn" to={`/orders/${r.order_id}/invoice`} aria-label={`View invoice${r.number ? ` ${r.number}` : ''}`}>View</Link>
              : <Link className="btn" to={`/invoices/${r.key}`} aria-label={`View invoice${r.number ? ` ${r.number}` : ''}`}>View</Link>)
              : <Link className="btn" to={`/orders/${r.order_id}/invoice`} aria-label={`Create invoice for ${r.order_number}`}><FileText size={16} /> Create invoice</Link>}
          </div>
        </li>
      ))}
    </ul>
  )
}
