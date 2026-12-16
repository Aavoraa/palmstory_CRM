import { useState } from 'react'
import { api, useLoad } from '../api'
import { Alert, Field, Loaded, useToast } from '../ui'

/** Owner only: the business details printed on invoices */
export default function InvoiceSettings() {
  const state = useLoad('/invoice-settings')
  return (
    <section className="panel grid gap-4 p-5">
      <div><h2>Invoice details</h2><p className="mt-1 text-sm text-muted">Printed on new invoices. Invoices already created don’t change.</p></div>
      <Loaded state={state}>{(s) => <Form s={s} />}</Loaded>
    </section>
  )
}

function Form({ s }) {
  const toast = useToast()
  const [f, setF] = useState(s)
  const [err, setErr] = useState(null)
  const [busy, setBusy] = useState(false)
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }), error: err?.fields?.[k] })
  const bindBank = (k) => ({ value: f.bank[k], onChange: (e) => setF({ ...f, bank: { ...f.bank, [k]: e.target.value } }), error: err?.fields?.[`bank:${k}`] })
  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try { await api('PUT', '/invoice-settings', f); setErr(null); toast('Invoice details saved') } catch (x) { setErr(x) }
    setBusy(false)
  }
  return (
    <form className="grid gap-4" onSubmit={submit}>
      {err && <Alert>{err.message}</Alert>}
      <Field label="Business name" {...bind('name')} />
      <Field label="Company it belongs to (optional)" hint="Printed as “A Unit of …”" {...bind('company')} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field as="select" label="State" hint="Not printed. Customers in another state get IGST instead of GST." {...bind('state')}>{s.states.map((x) => <option key={x}>{x}</option>)}</Field>
        <Field label="Phone (optional)" type="tel" {...bind('phone')} />
        <Field label="Email (optional)" type="email" {...bind('email')} />
        <Field label="Website (optional)" autoComplete="off" {...bind('website')} />
        <Field label="FSSAI number (optional)" inputMode="numeric" {...bind('fssai')} />
        <Field label="GSTIN (optional)" autoComplete="off" hint="You enter the GST % on each invoice" {...bind('gstin')} />
      </div>
      <fieldset>
        <legend className="label">Bank account for payments (optional)</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Account name" autoComplete="off" {...bindBank('name')} />
          <Field label="Account number" inputMode="numeric" autoComplete="off" {...bindBank('number')} />
          <Field label="IFSC" autoComplete="off" {...bindBank('ifsc')} />
          <Field label="Branch" autoComplete="off" {...bindBank('branch')} />
        </div>
      </fieldset>
      <Field as="textarea" rows={2} label="Note at the bottom (optional)" {...bind('note')} />
      <button className="btn btn-main justify-self-start" aria-busy={busy}>Save invoice details</button>
    </form>
  )
}
