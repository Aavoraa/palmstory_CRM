import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus } from 'lucide-react'
import { day, rupees, useLoad } from '../api'
import { Empty, Field, Loaded, Pager } from '../ui'

export default function Quotations() {
  const [q, setQ] = useState('')
  const [find, setFind] = useState({ q: '', page: 1 })
  useEffect(() => { const t = setTimeout(() => setFind({ q: q.trim(), page: 1 }), 300); return () => clearTimeout(t) }, [q])
  const state = useLoad(`/quotations?${new URLSearchParams(find)}`)
  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1>Quotations</h1>
        <Link to="/quotations/new" className="btn btn-main"><Plus size={17} /> New quotation</Link>
      </div>
      <Field label="Search" type="search" placeholder="Name, company, mobile or number" className="mb-5 max-w-md" value={q} onChange={(e) => setQ(e.target.value)} />
      <Loaded state={state}>
        {(d) => !d.rows.length
          ? find.q ? <Empty title="No quotations match your search"><button className="link" onClick={() => setQ('')}>Clear search</button></Empty>
            : <Empty title="No quotations yet"><Link className="link" to="/quotations/new">Make the first one</Link></Empty>
          : (
            <>
              <ul className={`panel divide-y divide-line overflow-hidden ${state.stale ? 'opacity-60' : ''}`}>
                {d.rows.map((r) => (
                  <li key={r.id}>
                    <Link to={`/quotations/${r.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 px-4 py-3 hover:bg-soft/60 md:grid-cols-[10rem_minmax(0,1fr)_9rem]">
                      <span><b className="block">{r.number}</b><span className="text-sm text-muted">{day(r.date)}</span></span>
                      <span className="order-3 col-span-2 min-w-0 md:order-none md:col-span-1"><span className="block truncate">{r.name || r.company}</span><span className="block truncate text-sm text-muted">{[r.name && r.company, r.phone, r.compare && 'Options to compare', r.invoice && `Invoice ${r.invoice}`].filter(Boolean).join(' · ')}</span></span>
                      <b className="num text-right">{rupees(r.total)}</b>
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
