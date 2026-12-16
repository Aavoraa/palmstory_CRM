import { useEffect, useState } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router-dom'
import { RefreshCw } from 'lucide-react'
import { api, LEAD_STATUS, dayTime, day, useLoad } from '../api'
import { Alert, Choices, Empty, Field, LeadStatus, Loaded, Pager, useToast } from '../ui'

export default function Leads() {
  const user = useOutletContext()
  const toast = useToast()
  const [params, setParams] = useSearchParams()
  const [q, setQ] = useState(params.get('q') || '')
  const [busy, setBusy] = useState(false)
  const view = params.get('view') || 'todo'
  const mine = params.get('person') === String(user.id)
  const set = (k, v) => setParams((p) => {
    const n = new URLSearchParams(p)
    if (v) n.set(k, v); else n.delete(k)
    if (k !== 'page') n.delete('page')
    return n
  }, { replace: true })

  useEffect(() => {
    if (q.trim() === (params.get('q') || '')) return
    const t = setTimeout(() => set('q', q.trim()), 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])

  const query = new URLSearchParams(params)
  query.set('view', view)
  const state = useLoad(`/leads?${query}`, { poll: 30 })
  const sheet = useLoad('/leads/sheet', { poll: 60 })
  const sync = async () => {
    if (busy) return
    setBusy(true)
    try {
      const s = await api('POST', '/leads/sync')
      sheet.setData(s)
      state.reload()
      if (!s.error) toast(s.lastAdded ? `${s.lastAdded} new ${s.lastAdded === 1 ? 'lead' : 'leads'}` : 'No new leads')
    } catch (x) { toast(x.message) }
    setBusy(false)
  }
  const s = sheet.data
  const narrowed = q || mine

  return (
    <>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1>Leads</h1>
          {s?.sheet && s.lastSync && <p className="mt-1 text-sm text-muted">Sheet last checked {dayTime(s.lastSync)}</p>}
        </div>
        {s?.sheet && <button className="btn" aria-busy={busy} onClick={sync}><RefreshCw size={16} className={busy ? 'animate-spin' : ''} /> Check for new leads</button>}
      </div>

      {s?.error && <div className="mb-4"><Alert action={user.role === 'owner' && <Link className="btn" to="/settings">Open settings</Link>}>New leads aren’t coming in. {s.error}</Alert></div>}

      <div className="mb-5 grid gap-4">
        <Choices label="Show" hideLabel value={view} onChange={(v) => set('view', v)} options={[['todo', 'To do'], ...Object.entries(LEAD_STATUS), ['all', 'All']]} />
        <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
          <Field label="Search" type="search" placeholder="Name, mobile, city, campaign or form" className="w-full max-w-md" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="flex min-h-[42px] items-center gap-2.5"><input type="checkbox" className="h-5 w-5 accent-cocoa" checked={mine} onChange={(e) => set('person', e.target.checked ? String(user.id) : '')} /> Assigned to me</label>
        </div>
      </div>

      <Loaded state={state}>
        {(d) => (
          <div className={state.stale ? 'opacity-60' : ''}>
            {!d.rows.length ? <Nothing d={d} view={view} narrowed={narrowed} connected={!!s?.sheet} owner={user.role === 'owner'} onClear={() => { setQ(''); setParams({ view }, { replace: true }) }} onAll={() => set('view', 'all')} /> : (
              <ul className="panel divide-y divide-line overflow-hidden">
                {d.rows.map((l) => (
                  <li key={l.id}>
                    <Link to={`/leads/${l.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-soft/60 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_9rem_9rem]">
                      <span className="min-w-0"><b className="block truncate">{l.name}</b><span className="block truncate text-sm text-muted">{[l.phone || l.phone_text, l.city].filter(Boolean).join(' · ')}</span></span>
                      <span className="hidden min-w-0 text-sm md:block"><span className="block truncate">{l.note || l.campaign || l.form}</span><span className="text-muted">{l.platform}, {dayTime(l.created_at)}</span></span>
                      <span className="justify-self-end md:justify-self-start"><LeadStatus status={l.status} /></span>
                      <span className="col-span-2 flex flex-wrap gap-x-3 text-sm md:col-span-1 md:block md:text-right">
                        {l.follow_up && <Due date={l.follow_up} today={d.today} />}
                        {l.person && <span className="block text-muted">{l.person}</span>}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Pager page={d.page} pages={d.pages} onPage={(p) => { set('page', String(p)); window.scrollTo(0, 0) }} />
          </div>
        )}
      </Loaded>
    </>
  )
}

function Due({ date, today }) {
  const late = date < today
  return <span className={`block font-semibold ${late ? 'text-bad' : ''}`}>{date === today ? 'Follow up today' : late ? `Late, ${day(date)}` : `Follow up ${day(date)}`}</span>
}

function Nothing({ d, view, narrowed, connected, owner, onClear, onAll }) {
  if (narrowed) return <Empty title="No leads match"><button className="link" onClick={onClear}>Clear search</button></Empty>
  if (!d.total) return (
    <Empty title="No leads yet">
      {connected ? 'New rows in your Google Sheet appear here within two minutes.'
        : owner ? <Link className="link" to="/settings">Connect your Google Sheet</Link> : 'The owner can connect a Google Sheet in Settings.'}
    </Empty>
  )
  return <Empty title={view === 'todo' ? 'All caught up' : 'No leads here'}><button className="link" onClick={onAll}>See all leads</button></Empty>
}
