import { useState } from 'react'
import { Link } from 'react-router-dom'
import { day, money, shortDay, statusLabel, useLoad } from '../api'
import { Empty, Loaded, Source } from '../ui'
import { OrderList } from './Orders'
import SalesReport from './SalesReport'

export default function Dashboard() {
  const state = useLoad('/dashboard', { poll: 30 })
  return (
    <>
      <h1 className="mb-6">Overview</h1>
      <div className="grid gap-6">
        <Loaded state={state}>{(d) => <Body d={d} />}</Loaded>
        <SalesReport />
        {state.data?.recent.length > 0 && <Latest rows={state.data.recent} />}
      </div>
    </>
  )
}

function Body({ d }) {
  const s = (k) => d.statuses[k] || 0
  const work = [
    ['New', s('new'), '/orders?status=new'], ['Preparing', s('confirmed'), '/orders?status=confirmed'],
    ['Packed or ready', s('packed'), '/orders?status=packed'], ['Dispatched', s('dispatched'), '/orders?status=dispatched'],
  ]
  const total = (x) => x.website.sales + x.offline.sales
  if (!d.recent.length)
    return <Empty title="No orders yet">Website orders appear here by themselves. <Link className="link" to="/orders/new">Enter an offline order</Link></Empty>
  return (
    <div className="grid gap-6">
      <section aria-label="Orders to work on" className="panel grid grid-cols-2 sm:grid-cols-4">
        {work.map(([label, n, to], i) => (
          <Link key={label} to={to} className={`p-5 hover:bg-soft ${i % 2 ? 'border-l border-line' : ''} ${i > 1 ? 'border-t border-line sm:border-t-0' : ''} ${i === 2 ? 'sm:border-l' : ''}`}>
            <span className="text-sm text-muted">{label}</span>
            <span className={`mt-1 block text-3xl font-semibold ${label === 'New' && n ? 'text-web' : ''}`}>{n}</span>
          </Link>
        ))}
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <Chart days={d.days} />
        <section className="panel divide-y divide-line">
          <Sales title="Today" x={d.today} total={total(d.today)} />
          <Sales title="This month" x={d.month} total={total(d.month)} />
          <Link to="/orders?payment=due" className="block p-5 hover:bg-soft">
            <span className="text-sm text-muted">Waiting for payment</span>
            <span className="mt-1 block text-2xl font-semibold">{money(d.due.amount)}</span>
            <span className="text-sm text-muted">{d.due.n} {d.due.n === 1 ? 'order' : 'orders'}</span>
          </Link>
        </section>
      </div>

      {d.soon.length > 0 && (
        <section className="panel p-5">
          <h2>Needed soon</h2>
          <ul className="mt-3 divide-y divide-line">
            {d.soon.map((o) => (
              <li key={o.id}>
                <Link to={`/orders/${o.id}`} className="flex flex-wrap justify-between gap-x-4 gap-y-1 py-2.5 hover:text-cocoa">
                  <span><b>{o.customer_name}</b> <span className="text-muted">{o.number} · {statusLabel(o.status, o.fulfilment)}</span></span>
                  <span className={`font-semibold ${o.due_date < d.todayDate ? 'text-bad' : ''}`}>{o.due_date < d.todayDate ? `Late, was due ${day(o.due_date)}` : o.due_date === d.todayDate ? 'Today' : day(o.due_date)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

function Latest({ rows }) {
  return (
    <section>
      <div className="mb-3 flex items-baseline justify-between"><h2>Latest orders</h2><Link className="link text-sm" to="/orders">See all</Link></div>
      <OrderList rows={rows} />
    </section>
  )
}

function Sales({ title, x, total }) {
  return (
    <div className="p-5">
      <p className="text-sm text-muted">{title}</p>
      <p className="mt-1 text-2xl font-semibold">{money(total)}</p>
      <dl className="mt-2 grid gap-1 text-sm">
        {['website', 'offline'].map((k) => (
          <div key={k} className="flex justify-between"><dt><Source source={k} /></dt><dd className="num">{money(x[k].sales)} <span className="text-muted">({x[k].orders})</span></dd></div>
        ))}
      </dl>
    </div>
  )
}

function niceMax(n) {
  const p = 10 ** Math.floor(Math.log10(Math.max(n, 100)))
  return [1, 2, 4, 5, 10].map((m) => m * p).find((m) => m >= n)
}
const axis = (n, max) => (n && max >= 10000 ? `₹${n / 1000}K` : money(n))

function Chart({ days }) {
  const [hover, setHover] = useState(null)
  const max = niceMax(Math.max(...days.map((d) => d.website + d.offline)))
  const h = (v) => `${(v / max) * 100}%`
  return (
    <section className="panel flex flex-col p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2>Sales, last 14 days</h2>
        <div className="flex gap-4"><Source source="website" /><Source source="offline" /></div>
      </div>
      <div className="relative mt-6 ml-12 min-h-52 flex-1">
        {[1, 0.5, 0].map((f) => (
          <div key={f} className="absolute inset-x-0 border-t border-line" style={{ bottom: `${f * 100}%` }}>
            <span className="num absolute right-full -translate-y-1/2 pr-2 text-xs text-muted">{axis(max * f, max)}</span>
          </div>
        ))}
        <div className="absolute inset-0 flex">
          {days.map((d, i) => (
            <button
              key={d.day} type="button" aria-label={`${day(d.day)}: website ${money(d.website)}, offline ${money(d.offline)}`}
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
              className="relative flex h-full flex-1 cursor-default flex-col items-center justify-end gap-[2px] hover:bg-soft/60"
            >
              {d.offline > 0 && <span className="w-[60%] max-w-6 rounded-t bg-offline" style={{ height: h(d.offline) }} />}
              {d.website > 0 && <span className={`w-[60%] max-w-6 bg-web ${d.offline ? '' : 'rounded-t'}`} style={{ height: h(d.website) }} />}
              {hover === i && (
                <span className={`pointer-events-none absolute top-0 z-10 w-44 rounded-lg border border-line bg-white p-3 text-left text-sm shadow-md ${i > 6 ? 'right-full' : 'left-full'}`}>
                  <b>{day(d.day)}</b>
                  {['website', 'offline'].map((k) => <span key={k} className="mt-1 flex justify-between"><Source source={k} /><span className="num">{money(d[k])}</span></span>)}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2 ml-12 flex text-xs text-muted" aria-hidden>
        {days.map((d, i) => <span key={d.day} className="flex-1 text-center whitespace-nowrap">{(days.length - 1 - i) % 3 === 0 ? shortDay(d.day) : ''}</span>)}
      </div>
      <details className="mt-3 text-sm">
        <summary className="text-muted">Show as a table</summary>
        <table className="num mt-2 w-full text-left">
          <thead><tr><th>Day</th><th className="text-right">Website</th><th className="text-right">Offline</th></tr></thead>
          <tbody>{days.map((d) => <tr key={d.day} className="border-t border-line"><td className="py-1">{day(d.day)}</td><td className="text-right">{money(d.website)}</td><td className="text-right">{money(d.offline)}</td></tr>)}</tbody>
        </table>
      </details>
    </section>
  )
}
