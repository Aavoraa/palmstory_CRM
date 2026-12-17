import { useEffect, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import { day, time, todayIndia, useLoad } from '../api'
import { Alert, Empty, Field, Loaded, Pager } from '../ui'

const ALL = { q: '', person: '', from: '', to: '', page: 1 }

/** Owner only: who changed what, and when */
export default function Activity() {
  const owner = useOutletContext().role === 'owner'
  return (
    <>
      <Link to="/settings" className="mb-4 inline-flex items-center gap-1.5 text-sm text-muted hover:text-espresso"><ArrowLeft size={15} /> Settings</Link>
      <h1 className="mb-5">Activity</h1>
      {owner ? <Body /> : <Alert>Only the owner can see the activity list.</Alert>}
    </>
  )
}

function Body() {
  const [f, setF] = useState(ALL)
  const [q, setQ] = useState('')
  useEffect(() => { const t = setTimeout(() => setF((x) => (x.q === q.trim() ? x : { ...x, q: q.trim(), page: 1 })), 300); return () => clearTimeout(t) }, [q])
  const state = useLoad(`/activity?${new URLSearchParams(f)}`)
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value, page: 1 })
  const clear = () => { setQ(''); setF(ALL) }
  const filtered = f.q || f.person || f.from || f.to
  return (
    <>
      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-[minmax(0,1fr)_12rem_10rem_10rem]">
        <Field label="Search" type="search" placeholder="Order, quotation or invoice number" className="col-span-2 md:col-span-1" value={q} onChange={(e) => setQ(e.target.value)} />
        <Field as="select" label="Person" className="col-span-2 md:col-span-1" value={f.person} onChange={set('person')}>
          <option value="">Everyone</option>
          {state.data?.people.map((u) => <option key={u.id} value={u.id}>{u.name}{u.deleted ? ' (deleted)' : ''}</option>)}
          <option value="website">Website</option>
        </Field>
        <Field label="From" type="date" max={todayIndia()} value={f.from} onChange={set('from')} />
        <Field label="To" type="date" max={todayIndia()} value={f.to} onChange={set('to')} />
      </div>
      <Loaded state={state}>
        {(d) => !d.rows.length
          ? filtered ? <Empty title="Nothing matches"><button className="link" onClick={clear}>Show everything</button></Empty> : <Empty title="Nothing here yet">Changes your team makes appear here.</Empty>
          : (
            <div className={state.stale ? 'opacity-60' : ''}>
              {byDay(d.rows).map(([date, rows]) => (
                <section key={date} className="mb-5">
                  <h2 className="mb-2 text-sm text-muted">{date === day(todayIndia()) ? 'Today' : date}</h2>
                  <ul className="panel divide-y divide-line overflow-hidden">
                    {rows.map((r) => (
                      <li key={`${r.subject}-${r.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 px-4 py-3 md:grid-cols-[10rem_minmax(0,1fr)_5rem]">
                        <b className="truncate">{r.user || 'Website'}</b>
                        <span className="num text-right text-sm text-muted md:order-3">{time(r.created_at)}</span>
                        <span className="col-span-2 min-w-0 break-words whitespace-pre-line md:col-span-1">
                          {r.subject && <><Link className="link" to={r.link}>{r.subject}</Link>: </>}{r.text}
                          {!r.subject && r.link && <> <Link className="link text-sm" to={r.link} aria-label={`Open: ${r.text}`}>Open</Link></>}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
              <Pager page={d.page} pages={d.pages} onPage={(page) => { setF({ ...f, page }); window.scrollTo(0, 0) }} />
            </div>
          )}
      </Loaded>
    </>
  )
}

function byDay(rows) {
  const days = new Map()
  for (const r of rows) { const d = day(r.created_at); days.set(d, [...(days.get(d) || []), r]) }
  return [...days]
}
