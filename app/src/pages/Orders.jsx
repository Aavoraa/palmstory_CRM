import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Download, Plus } from 'lucide-react'
import { CHANNELS, STATUS_KEYS, dayTime, money, statusLabel, useLoad } from '../api'
import { Choices, Empty, Field, Loaded, Pager, Payment, Source, Status } from '../ui'

const FILTERS = ['q', 'source', 'status', 'payment', 'from', 'to']

export default function Orders() {
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') || '')
  const get = (k) => params.get(k) || ''
  const set = (k, v) => setParams((p) => {
    const n = new URLSearchParams(p)
    if (v) n.set(k, v); else n.delete(k)
    if (k !== 'page') n.delete('page')
    return n
  }, { replace: true })

  // search as you type, once typing pauses
  useEffect(() => {
    if (q.trim() === (params.get('q') || '')) return
    const t = setTimeout(() => set('q', q.trim()), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  const state = useLoad(`/orders?${params}`, { poll: 30 })
  const filtered = FILTERS.some((k) => get(k))
  const clear = () => { setQ(''); setParams({}, { replace: true }) }

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1>Orders</h1>
        <div className="flex gap-2">
          <a className="btn" href={`/api/crm/orders.csv?${params}`} download><Download size={16} /> Download<span className="hidden sm:inline"> for Excel</span></a>
          <Link to="/orders/new" className="btn btn-main"><Plus size={17} /> New order</Link>
        </div>
      </div>

      <div className="mb-5 grid gap-4">
        <Choices label="Source" hideLabel value={get('source')} onChange={(v) => set('source', v)} options={[['', 'All orders'], ['website', 'Website'], ['offline', 'Offline']]} />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-[minmax(0,2fr)_repeat(4,minmax(0,1fr))]">
          <Field label="Search" type="search" placeholder="Name, mobile or order number" className="col-span-2 md:col-span-1" value={q} onChange={(e) => setQ(e.target.value)} />
          <Field as="select" label="Status" value={get('status')} onChange={(e) => set('status', e.target.value)}>
            <option value="">Any</option><option value="open">All open</option>
            {STATUS_KEYS.map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </Field>
          <Field as="select" label="Payment" value={get('payment')} onChange={(e) => set('payment', e.target.value)}>
            <option value="">Any</option><option value="due">Waiting for payment</option><option value="paid">Paid</option><option value="refund">Refund due</option>
          </Field>
          <Field label="From" type="date" value={get('from')} max={get('to') || undefined} onChange={(e) => set('from', e.target.value)} />
          <Field label="To" type="date" value={get('to')} min={get('from') || undefined} onChange={(e) => set('to', e.target.value)} />
        </div>
      </div>

      <Loaded state={state}>
        {(d) => (
          <div className={state.stale ? 'opacity-60' : ''}>
            <p className="mb-3 flex flex-wrap items-center gap-x-4 text-sm text-muted" role="status">
              <span>{d.count} {d.count === 1 ? 'order' : 'orders'}, {money(d.sum)}</span>
              {filtered && <button className="link" onClick={clear}>Clear filters</button>}
            </p>
            {d.rows.length ? <OrderList rows={d.rows} />
              : filtered ? <Empty title="No orders match these filters"><button className="link" onClick={clear}>Clear filters</button></Empty>
              : <Empty title="No orders yet">Website orders appear here by themselves. <Link className="link" to="/orders/new">Enter an offline order</Link></Empty>}
            <Pager page={d.page} pages={d.pages} onPage={(p) => { set('page', String(p)); window.scrollTo(0, 0) }} />
          </div>
        )}
      </Loaded>
    </>
  )
}

export function OrderList({ rows }) {
  const nav = useNavigate()
  const open = (e, id) => { if (!e.target.closest('a')) nav(`/orders/${id}`) }
  return (
    <div className="panel overflow-hidden">
      <table className="hidden w-full text-left md:table">
        <thead className="border-b border-line bg-soft text-sm text-muted">
          <tr>{['Order', 'Customer', 'Source', 'Status', 'Payment'].map((h) => <th key={h} className="px-4 py-2.5 font-medium">{h}</th>)}<th className="px-4 py-2.5 text-right font-medium">Total</th></tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((o) => (
            <tr key={o.id} onClick={(e) => open(e, o.id)} className="cursor-pointer hover:bg-soft/60">
              <td className="px-4 py-3"><Link className="font-semibold hover:underline" to={`/orders/${o.id}`}>{o.number}</Link><span className="block text-sm whitespace-nowrap text-muted">{dayTime(o.placed_at)}</span></td>
              <td className="px-4 py-3">{o.customer_name}<span className="block text-sm text-muted">{[o.phone, o.city].filter(Boolean).join(' · ')}</span></td>
              <td className="px-4 py-3"><Source source={o.source} />{o.source === 'offline' && <span className="block pl-4 text-sm text-muted">{CHANNELS[o.channel]}</span>}</td>
              <td className="px-4 py-3"><Status order={o} /></td>
              <td className="px-4 py-3"><Payment order={o} /></td>
              <td className="num px-4 py-3 text-right font-semibold">{money(o.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="divide-y divide-line md:hidden">
        {rows.map((o) => (
          <li key={o.id}>
            <Link to={`/orders/${o.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 p-4">
              <b className="truncate">{o.customer_name}</b><b className="num text-right">{money(o.total)}</b>
              <span className="text-sm text-muted">{o.number} · {dayTime(o.placed_at)}</span><span className="text-right"><Payment order={o} /></span>
              <span className="mt-1 flex flex-wrap items-center gap-3"><Status order={o} /><Source source={o.source} /></span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
