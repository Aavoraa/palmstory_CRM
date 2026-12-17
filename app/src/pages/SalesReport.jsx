import { useState } from 'react'
import { day, rupees, useLoad } from '../api'
import { Choices, Loaded } from '../ui'

const TOP = 8
const amount = (n) => rupees(Math.round(n * 100))
const boxes = (n) => `${n.toLocaleString('en-IN')} ${n === 1 ? 'box' : 'boxes'}`

/** This month against last month, and what sells most. Part of the Overview. */
export default function SalesReport() {
  const [period, setPeriod] = useState('now')
  const state = useLoad(`/sales-report?period=${period}`)
  return (
    <Loaded state={state}>
      {(r) => (
        <div className="grid items-start gap-6 xl:grid-cols-2">
          <Months r={r} />
          <BestSellers products={r.products} period={period} setPeriod={setPeriod} stale={state.stale} />
        </div>
      )}
    </Loaded>
  )
}

function Months({ r }) {
  const { now, same, last } = r
  const diff = now.amount - same.amount
  const percent = same.amount ? Math.round((Math.abs(diff) / same.amount) * 100) : null
  const cols = [['This month', now], ['Same days last month', same], ['All of last month', last]]
  const rows = [['Sales', (x) => amount(x.amount)], ['Number of sales', (x) => x.n], ['Average sale', (x) => (x.n ? amount(x.average) : '–')]]
  return (
    <section className="panel p-5">
      <h2>This month and last month</h2>
      <p className="mt-3 text-3xl font-semibold">{amount(now.amount)}</p>
      <p className={`mt-1 text-sm font-semibold ${diff < 0 ? 'text-bad' : diff > 0 ? 'text-good' : 'text-muted'}`}>
        {diff === 0 ? 'The same as' : `${amount(Math.abs(diff))}${percent === null ? '' : ` (${percent}%)`} ${diff > 0 ? 'more' : 'less'} than`} the same days last month
      </p>
      <table className="num mt-4 w-full text-right text-sm">
        <thead>
          <tr className="align-bottom">
            <td />
            {cols.map(([label, x]) => <th key={label} scope="col" className="pb-2 pl-3 font-semibold">{label}<span className="block text-xs font-normal text-muted"><span className="whitespace-nowrap">{day(x.from).slice(0, 5)} to</span> <span className="whitespace-nowrap">{day(x.to).slice(0, 5)}</span></span></th>)}
          </tr>
        </thead>
        <tbody>{rows.map(([label, show]) => <tr key={label} className="border-t border-line"><th scope="row" className="py-2 text-left font-normal text-muted">{label}</th>{cols.map(([c, x]) => <td key={c} className="py-2 pl-3">{show(x)}</td>)}</tr>)}</tbody>
      </table>
      <p className="mt-3 text-sm text-muted">This month: orders {amount(now.orders.amount)}, and invoices made without an order {amount(now.invoices.amount)}.</p>
    </section>
  )
}

function BestSellers({ products, period, setPeriod, stale }) {
  const [by, setBy] = useState('amount')
  const [all, setAll] = useState(false)
  const sorted = [...products].sort((a, b) => b[by] - a[by] || b.amount - a.amount)
  return (
    <section className="panel p-5">
      <h2>Best sellers</h2>
      <div className="mt-3 flex flex-wrap gap-3">
        <Choices label="Period" hideLabel value={period} onChange={(v) => { setPeriod(v); setAll(false) }} options={[['now', 'This month'], ['last', 'Last month'], ['all', 'All time']]} />
        <Choices label="Sort by" hideLabel value={by} onChange={setBy} options={[['amount', 'By amount'], ['qty', 'By boxes']]} />
      </div>
      {sorted.length === 0 ? <p className="py-8 text-center text-muted">Nothing sold {period === 'now' ? 'this month yet' : period === 'last' ? 'last month' : 'yet'}.</p> : (
        <ol className={`mt-3 divide-y divide-line ${stale ? 'opacity-60' : ''}`}>
          {(all ? sorted : sorted.slice(0, TOP)).map((p, n) => (
            <li key={p.name} className="flex items-start gap-3 py-2.5">
              <span className="num w-6 shrink-0 text-right text-muted">{n + 1}.</span>
              <span className="min-w-0 flex-1"><b className="block">{p.name}</b><span className="block text-sm text-muted">{[p.category, ...p.sizes.map((s) => `${s.size} × ${s.qty}`)].filter(Boolean).join(' · ')}</span></span>
              <span className="num shrink-0 text-right">
                <b className="block">{by === 'amount' ? amount(p.amount) : boxes(p.qty)}</b><span className="block text-sm text-muted">{by === 'amount' ? boxes(p.qty) : amount(p.amount)}</span>
              </span>
            </li>
          ))}
        </ol>
      )}
      {sorted.length > TOP && <button className="link mt-2 text-sm" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${sorted.length}`}</button>}
      {sorted.length > 0 && <p className="mt-3 text-sm text-muted">Amounts are before discount, delivery and GST added on top.</p>}
    </section>
  )
}
