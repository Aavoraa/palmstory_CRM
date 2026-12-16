import { useState } from 'react'
import { api, dayTime, useLoad } from '../api'
import { Alert, Dialog, Field, Loaded, useToast } from '../ui'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Owner only: connects the Google Sheet that Meta fills with leads */
export default function SheetSettings() {
  const state = useLoad('/leads/sheet')
  return (
    <section className="panel grid gap-4 p-5">
      <h2>Leads from Google Sheets</h2>
      <Loaded state={state}>{(s) => s.sheet ? <Connected s={s} onChange={state.setData} /> : <Connect onChange={state.setData} />}</Loaded>
    </section>
  )
}

function Connect({ onChange }) {
  const toast = useToast()
  const [link, setLink] = useState('')
  const [tabs, setTabs] = useState(null)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const r = await api('PUT', '/leads/sheet', { link })
      setErr(null)
      if (r.choose) { setTabs(r.choose.map((t) => ({ ...t, on: true }))); setBusy(false) }
      else { onChange(r); toast(`Sheet connected, ${plural(r.lastAdded, 'lead')} added`) }
    } catch (x) { setErr(x); setBusy(false) }
  }
  if (tabs) return <SubSheets link={link} tabs={tabs} save="Connect sheet" onCancel={() => setTabs(null)} onDone={(r) => { onChange(r); toast(`Sheet connected, ${plural(r.lastAdded, 'lead')} added`) }} />
  return (
    <form className="grid gap-4" onSubmit={submit}>
      <ol className="grid list-decimal gap-2 pl-5">
        <li>In your sheet choose <b>Share</b>. Under General access pick <b>Anyone with the link</b>, <b>Viewer</b>.</li>
        <li>Copy the link from the top of your browser. One link covers all its sub-sheets.</li>
        <li>Paste it here.</li>
      </ol>
      <Field label="Sheet link" type="url" placeholder="https://docs.google.com/spreadsheets/d/…" value={link} onChange={(e) => setLink(e.target.value)} error={err?.fields?.link} hint="Anyone who gets this link can read your leads, so keep it private" />
      {err && !err.fields?.link && <Alert>{err.message}</Alert>}
      <button className="btn btn-main justify-self-start" aria-busy={busy}>Connect sheet</button>
    </form>
  )
}

/** Tick the sub-sheets whose leads should come in */
function SubSheets({ link, tabs, save, onDone, onCancel }) {
  const [on, setOn] = useState(() => new Set(tabs.filter((t) => t.on).map((t) => t.gid)))
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const toggle = (gid, yes) => setOn((s) => { const n = new Set(s); if (yes) n.add(gid); else n.delete(gid); return n })
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    if (!on.size) return setErr('Choose at least one sub-sheet')
    setBusy(true)
    try { onDone(await api('PUT', '/leads/sheet', { link, tabs: [...on] })) } catch (x) { setErr(x.message); setBusy(false) }
  }
  return (
    <form className="grid gap-4" onSubmit={submit}>
      <fieldset>
        <legend className="label">Bring in leads from</legend>
        <div className="grid">
          {tabs.map((t) => (
            <label key={t.gid} className="flex min-h-11 items-center gap-3">
              <input type="checkbox" className="h-5 w-5 shrink-0 accent-cocoa" checked={on.has(t.gid)} onChange={(e) => toggle(t.gid, e.target.checked)} />
              <span className="min-w-0 break-words">{t.name || 'First sub-sheet'} <span className="text-muted">({plural(t.leads, 'lead')})</span></span>
            </label>
          ))}
        </div>
        <p className="mt-1 text-sm text-muted">Sub-sheets you add later are included by themselves. Unticking one doesn’t remove leads already in the CRM.</p>
      </fieldset>
      {err && <Alert>{err}</Alert>}
      <div className="flex flex-wrap gap-2"><button className="btn btn-main" aria-busy={busy}>{save}</button><button type="button" className="btn" onClick={onCancel}>Cancel</button></div>
    </form>
  )
}

function Connected({ s, onChange }) {
  const toast = useToast()
  const [ask, setAsk] = useState(false)
  const [pick, setPick] = useState(false)
  const [busy, setBusy] = useState(false)
  const act = async (method, path, done) => {
    if (busy) return
    setBusy(true)
    try { const r = await api(method, path); onChange(r); if (!r.error) toast(done); setAsk(false) } catch (x) { toast(x.message) }
    setBusy(false)
  }
  if (pick) return <SubSheets link={s.sheet.url} tabs={s.tabs} save="Save sub-sheets" onCancel={() => setPick(false)} onDone={(r) => { onChange(r); setPick(false); toast(`Saved, ${plural(r.lastAdded, 'new lead')}`) }} />
  const used = (s.tabs || []).filter((t) => t.on && t.name), unused = (s.tabs || []).filter((t) => !t.on)
  return (
    <>
      {s.error && <Alert>{s.error}</Alert>}
      <div>
        <a className="link" href={s.sheet.url} target="_blank" rel="noopener noreferrer">Open your sheet</a>
        {used.length > 0 && <p className="mt-2 break-words">Leads from {used.map((t) => `${t.name} (${t.leads})`).join(', ')}</p>}
        {unused.length > 0 && <p className="mt-1 break-words text-muted">Not included: {unused.map((t) => `${t.name} (${t.leads})`).join(', ')}</p>}
        <p className="mt-1 text-sm text-muted">{s.lastSync && `Last checked ${dayTime(s.lastSync)}. `}Checked every two minutes. Follow-ups stay in the CRM; your sheet isn’t changed.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn" aria-busy={busy} onClick={() => act('POST', '/leads/sync', 'Sheet checked')}>Check now</button>
        {s.tabs?.length > 1 && <button className="btn" onClick={() => setPick(true)}>Choose sub-sheets</button>}
        <button className="btn" onClick={() => setAsk(true)}>Disconnect</button>
      </div>
      {ask && (
        <Dialog title="Disconnect this sheet?" onClose={() => setAsk(false)}>
          <p className="mb-4 text-muted">New leads stop coming in. Leads already in the CRM stay.</p>
          <div className="grid grid-cols-2 gap-2"><button className="btn" onClick={() => setAsk(false)}>Keep connected</button><button className="btn btn-main" aria-busy={busy} onClick={() => act('DELETE', '/leads/sheet', 'Sheet disconnected')}>Disconnect</button></div>
        </Dialog>
      )}
    </>
  )
}
