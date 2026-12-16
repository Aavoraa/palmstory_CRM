import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { api, signOut, useLoad } from '../api'
import InvoiceSettings from './InvoiceSettings'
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
        {user.role === 'owner' && <InvoiceSettings />}
        {user.role === 'owner' && <Team me={user} />}
        <Password />
      </div>
    </>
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
  const setActive = async (u, active) => {
    try { state.setData(await api('PUT', `/users/${u.id}`, { active })); setError(''); toast(active ? `${u.name} can sign in again` : `${u.name} can no longer sign in`) } catch (x) { setError(x.message) }
  }
  return (
    <section className="panel p-5">
      <div className="flex items-center justify-between gap-3"><h2>Team</h2><button className="btn" onClick={() => setDialog('add')}>Add person</button></div>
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
