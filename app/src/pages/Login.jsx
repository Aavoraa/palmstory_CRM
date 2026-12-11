import { useState } from 'react'
import { api } from '../api'
import { Alert, Field } from '../ui'

export default function Login({ setup, onDone }) {
  const [f, setF] = useState({ name: '', email: '', password: '', code: '' })
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }), error: err?.fields?.[k], required: true })
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      await api('POST', setup ? '/setup' : '/login', f)
      await onDone()
    } catch (x) { setErr(x) }
    setBusy(false)
  }
  return (
    <main className="grid min-h-dvh place-items-center bg-espresso p-4">
      <form onSubmit={submit} className="grid w-full max-w-sm gap-4 rounded-xl bg-white p-7">
        <div className="mb-1">
          <p className="text-sm font-semibold text-gold">The Palm Story</p>
          <h1 className="mt-1">{setup ? 'Create the owner login' : 'Sign in'}</h1>
          {setup && <p className="mt-2 text-sm text-muted">The setup code is shown in the window where the server is running.</p>}
        </div>
        {err && !Object.keys(err.fields || {}).length && <Alert>{err.message}</Alert>}
        {setup && <Field label="Setup code" autoComplete="off" {...bind('code')} />}
        {setup && <Field label="Your name" autoComplete="name" {...bind('name')} />}
        <Field label="Email" type="email" autoComplete="username" {...bind('email')} />
        <Field label="Password" type="password" autoComplete={setup ? 'new-password' : 'current-password'} hint={setup ? 'At least 10 characters' : undefined} {...bind('password')} />
        <button className="btn btn-main mt-1" aria-busy={busy}>{setup ? 'Create login' : 'Sign in'}</button>
      </form>
    </main>
  )
}
