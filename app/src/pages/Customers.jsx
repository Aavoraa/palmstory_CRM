import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { day, rupees, useLoad } from '../api'
import { Empty, Field, Loaded, Pager } from '../ui'

export default function Customers() {
  const [q, setQ] = useState('')
  const [find, setFind] = useState({ q: '', page: 1 })
  useEffect(() => { const t = setTimeout(() => setFind({ q: q.trim(), page: 1 }), 300); return () => clearTimeout(t) }, [q])
  const state = useLoad(`/customers?${new URLSearchParams(find)}`)
  return (
    <>
      <h1 className="mb-5">Customers</h1>
      <Field label="Search" type="search" placeholder="Name, mobile or city" className="mb-5 max-w-md" value={q} onChange={(e) => setQ(e.target.value)} />
      <Loaded state={state}>
        {(d) => !d.rows.length
          ? find.q ? <Empty title="No customers match your search"><button className="link" onClick={() => setQ('')}>Clear search</button></Empty>
            : <Empty title="No customers yet">Anyone who orders, or gets an invoice, with a mobile number is added here.</Empty>
          : (
            <>
              <ul className={`panel divide-y divide-line overflow-hidden ${state.stale ? 'opacity-60' : ''}`}>
                {d.rows.map((c) => (
                  <li key={c.id}>
                    <Link to={`/customers/${c.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-3 hover:bg-soft/60 md:grid-cols-[minmax(0,2fr)_1fr_1fr_8rem]">
                      <span className="min-w-0"><b className="block truncate">{c.name}</b><span className="text-sm text-muted">{[c.phone, c.city].filter(Boolean).join(' · ')}</span></span>
                      <span className="hidden text-sm md:block">{[c.orders && `${c.orders} ${c.orders === 1 ? 'order' : 'orders'}`, c.invoices && `${c.invoices} ${c.invoices === 1 ? 'invoice' : 'invoices'}`].filter(Boolean).join(', ') || 'No orders yet'}</span>
                      <span className="hidden text-sm text-muted md:block">{c.last_seen ? `Last on ${day(c.last_seen)}` : ''}</span>
                      <b className="num text-right">{rupees(Math.round(c.spent * 100))}</b>
                    </Link>
                  </li>
                ))}
              </ul>
              <Pager page={d.page} pages={d.pages} onPage={(page) => setFind({ ...find, page })} />
            </>
          )}
      </Loaded>
    </>
  )
}
