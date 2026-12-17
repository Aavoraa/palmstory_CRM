import { useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { api, signOut, useLoad } from '../api'
import InvoiceSettings from './InvoiceSettings'
import { chime, setSoundOn, soundOn } from '../orderSound'
import { Alert, Dialog, Field, Loaded, useToast } from '../ui'

export default function Settings() {
  const user = useOutletContext()
  const toast = useToast()
  const leave = async () => { if (!(await signOut())) toast('Couldn’t sign out. Check your connection and try again.') }
  return (
    <>
      <h1 className="mb-6">Settings</h1>
      <div className="grid max-w-3xl gap-6">
        <section className="panel flex flex-wrap items-center justify-between gap-4 p-5">
          <div><b>{user.name}</b><p className="text-sm text-muted">{user.email}</p></div>
          <button className="btn lg:hidden" onClick={leave}>Sign out</button>
        </section>
        <OrderSound />
        {user.role === 'owner' && (
          <section className="panel flex flex-wrap items-center justify-between gap-4 p-5">
            <div className="min-w-0 flex-1 basis-64"><h2>Quotation and invoice format</h2><p className="mt-1 text-sm text-muted">Logo, colours, wording and which parts are shown.</p></div>
            <Link className="btn" to="/format">Change format</Link>
          </section>
        )}
        {user.role === 'owner' && <InvoiceSettings />}
        {user.role === 'owner' && <Team me={user} />}
        <Password />
      </div>
    </>
  )
}

function OrderSound() {
  const toast = useToast()
  const [on, setOn] = useState(soundOn)
  const toggle = () => { setSoundOn(!on); setOn(!on) }
  const test = async () => { if (!(await chime())) toast('This browser didn’t allow the sound. Check that the tab and the device aren’t muted.') }
  return (
    <section className="panel flex flex-wrap items-center justify-between gap-4 p-5">
      <div className="min-w-0 flex-1 basis-64">
        <h2>New order sound {!on && <span className="font-normal text-muted">(off)</span>}</h2>
        <p className="mt-1 text-sm text-muted">Rings when a website order arrives while the CRM is open on this device. In a background tab it works from 9 am to 9 pm.</p>
      </div>
      <div className="flex gap-2">
        <button className="btn" onClick={test}>Play it</button>
        <button className="btn" onClick={toggle}>{on ? 'Turn off' : 'Turn on'}</button>
      </div>
    </section>
  )
}

/** Small form helper: values, field errors, submit */
function useForm(initial, send) {
  const [f, setF] = useState(initial)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  return {
    err: err && !Object.keys(err.fields || {}).length ? err.message : '', busy,
    bind: (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }), error: err?.fields?.[k], required: true }),
    submit: async (e) => {
      e.preventDefault()
      if (busy) return
      setBusy(true)
      try { await send(f); setF(initial); setErr(null) } catch (x) { setErr(x) }
      setBusy(false)
    },
  }
}

function Password() {
  const toast = useToast()
  const { bind, submit, err, busy } = useForm({ current: '', password: '' }, async (f) => { await api('POST', '/password', f); toast('Password changed') })
  return (
    <form className="panel grid gap-4 p-5" onSubmit={submit}>
      <h2>Change your password</h2>
      {err && <Alert>{err}</Alert>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Current password" type="password" autoComplete="current-password" {...bind('current')} />
        <Field label="New password" type="password" autoComplete="new-password" hint="At least 10 characters" {...bind('password')} />
      </div>
      <button className="btn justify-self-start" aria-busy={busy}>Change password</button>
    </form>
  )
}

function Team({ me }) {
  const toast = useToast()
  const state = useLoad('/users')
  const [dialog, setDialog] = useState(null) // 'add' or a person whose password is being reset
  const [error, setError] = useState('')
  const [gone, setGone] = useState(null) // the person about to be deleted
  const [role, setRole] = useState(null) // the person whose role is about to change
  const setActive = async (u, active) => {
    try { state.setData(await api('PUT', `/users/${u.id}`, { active })); setError(''); toast(active ? `${u.name} can sign in again` : `${u.name} can no longer sign in`) } catch (x) { setError(x.message) }
  }
  return (
    <section className="panel p-5">
      <div className="flex flex-wrap items-center justify-between gap-3"><h2>Team</h2><div className="flex gap-2"><Link className="btn" to="/activity">Activity list</Link><button className="btn" onClick={() => setDialog('add')}>Add person</button></div></div>
      {error && <div className="mt-3"><Alert>{error}</Alert></div>}
      <Loaded state={state}>
        {(users) => (
          <ul className="mt-3 divide-y divide-line">
            {users.map((u) => (
              <li key={u.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className={u.active ? '' : 'text-muted'}><b>{u.name}</b> <span className="text-sm text-muted">{u.role === 'owner' ? 'Owner' : 'Staff'}{!u.active && ', access off'}</span><p className="text-sm text-muted">{u.email}</p></div>
                {u.id !== me.id && (
                  <div className="flex flex-wrap gap-2">
                    {u.active && <button className="btn" onClick={() => setDialog(u)}>Set new password</button>}
                    {u.active && <button className="btn" onClick={() => setRole(u)}>{u.role === 'owner' ? 'Make Staff' : 'Make Owner'}</button>}
                    <button className="btn" onClick={() => setActive(u, !u.active)}>{u.active ? 'Turn off access' : 'Turn on access'}</button>
                    <button className="btn text-bad" onClick={() => setGone(u)}>Delete</button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Loaded>
      {dialog === 'add' && <AddPerson onClose={() => setDialog(null)} onDone={(l) => { state.setData(l); setDialog(null); toast('Login created') }} />}
      {dialog && dialog !== 'add' && <ResetPassword user={dialog} onClose={() => setDialog(null)} onDone={() => { setDialog(null); toast(`New password set for ${dialog.name}`) }} />}
      {role && <ChangeRole user={role} onClose={() => setRole(null)} onDone={(l) => { state.setData(l); setRole(null); setError(''); toast(`${role.name} is now ${role.role === 'owner' ? 'Staff' : 'an Owner'}`) }} />}
      {gone && <DeletePerson user={gone} onClose={() => setGone(null)} onDone={(l) => { state.setData(l); setGone(null); setError(''); toast(`${gone.name} deleted`) }} />}
    </section>
  )
}
function AddPerson({ onClose, onDone }) {
  const { bind, submit, err, busy } = useForm({ name: '', email: '', password: '', role: 'staff' }, async (f) => onDone(await api('POST', '/users', f)))
  return (
    <Dialog title="Add person" onClose={onClose}>
      <form className="grid gap-4" onSubmit={submit}>
        {err && <Alert>{err}</Alert>}
        <Field label="Name" {...bind('name')} />
        <Field label="Email" type="email" autoComplete="off" {...bind('email')} />
        <Field label="Password" type="password" autoComplete="new-password" hint="At least 10 characters. They can change it later." {...bind('password')} />
        <Field as="select" label="Role" {...bind('role')}><option value="staff">Staff: orders and customers</option><option value="owner">Owner: also manages the team</option></Field>
        <button className="btn btn-main" aria-busy={busy}>Create login</button>
      </form>
    </Dialog>
  )
}
function ChangeRole({ user, onClose, onDone }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const toStaff = user.role === 'owner'
  const save = async () => {
    if (busy) return
    setBusy(true)
    try { onDone(await api('PUT', `/users/${user.id}`, { role: toStaff ? 'staff' : 'owner' })) } catch (x) { setError(x.message); setBusy(false) }
  }
  return (
    <Dialog title={toStaff ? `Make ${user.name} Staff?` : `Make ${user.name} an Owner?`} onClose={onClose}>
      <p className="mb-1">{user.email}</p>
      <p className="mb-4 text-muted">
        {toStaff ? 'They can still work with orders, quotations, invoices and customers, but can’t manage the team or change invoice details.' : 'They can manage the team, including you, and change invoice details.'}
        {' '}They are signed out and need to sign in again.
      </p>
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <div className="grid grid-cols-2 gap-2"><button className="btn" onClick={onClose}>Cancel</button><button className="btn btn-main" aria-busy={busy} onClick={save}>{toStaff ? 'Make Staff' : 'Make Owner'}</button></div>
    </Dialog>
  )
}
function DeletePerson({ user, onClose, onDone }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const remove = async () => {
    if (busy) return
    setBusy(true)
    try { onDone(await api('DELETE', `/users/${user.id}`)) } catch (x) { setError(x.message); setBusy(false) }
  }
  return (
    <Dialog title={`Delete ${user.name}?`} onClose={onClose}>
      <p className="mb-1">{user.email}</p>
      <p className="mb-4 text-muted">They are signed out at once and can’t sign in again. This can’t be undone. Their name stays on past orders and invoices.</p>
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      <div className="grid grid-cols-2 gap-2"><button className="btn" onClick={onClose}>Keep</button><button className="btn btn-bad" aria-busy={busy} onClick={remove}>Delete</button></div>
    </Dialog>
  )
}
function ResetPassword({ user, onClose, onDone }) {
  const { bind, submit, err, busy } = useForm({ password: '' }, async (f) => { await api('PUT', `/users/${user.id}`, f); onDone() })
  return (
    <Dialog title={`New password for ${user.name}`} onClose={onClose}>
      <form className="grid gap-4" onSubmit={submit}>
        {err && <Alert>{err}</Alert>}
        <Field label="Password" type="password" autoComplete="new-password" hint="At least 10 characters. They are signed out everywhere." {...bind('password')} />
        <button className="btn btn-main" aria-busy={busy}>Set password</button>
      </form>
    </Dialog>
  )
}
