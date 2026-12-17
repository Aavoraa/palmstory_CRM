import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react'
import { useBlocker } from 'react-router-dom'
import { X } from 'lucide-react'
import { LEAD_STATUS, paymentState, statusLabel } from './api'

/* ───────── toast (also read out by screen readers) ───────── */
const ToastContext = createContext(() => {})
// eslint-disable-next-line react/only-export-components
export const useToast = () => useContext(ToastContext)
export function ToastProvider({ children }) {
  const [msg, setMsg] = useState('')
  const timer = useRef()
  const show = useCallback((m) => { clearTimeout(timer.current); setMsg(m); timer.current = setTimeout(() => setMsg(''), 4000) }, [])
  return (
    <ToastContext.Provider value={show}>
      {children}
      <div role="status" className="screen pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4 lg:bottom-6">
        {msg && <p className="rounded-lg bg-espresso px-4 py-3 text-sm font-medium text-white shadow-lg">{msg}</p>}
      </div>
    </ToastContext.Provider>
  )
}

export function Field({ label, error, hint, className = '', as: As = 'input', children, ...rest }) {
  const id = useId()
  return (
    <div className={className}>
      <label className="label" htmlFor={id}>{label}</label>
      <As id={id} className="input" aria-invalid={!!error} aria-describedby={error || hint ? `${id}-d` : undefined} {...rest}>{children}</As>
      {(error || hint) && <p id={`${id}-d`} className={`mt-1 text-[13px] ${error ? 'text-bad' : 'text-muted'}`}>{error || hint}</p>}
    </div>
  )
}

/** Row of choices where one is picked */
export function Choices({ label, value, onChange, options, hideLabel }) {
  const name = useId()
  return (
    <fieldset>
      <legend className={hideLabel ? 'sr-only' : 'label'}>{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, text]) => (
          <label key={v} className={`btn cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-gold ${value === v ? 'border-cocoa! bg-soft! text-cocoa' : 'font-medium'}`}>
            <input type="radio" className="sr-only" name={name} checked={value === v} onChange={() => onChange(v)} />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Dialog({ title, onClose, children }) {
  const ref = useRef()
  const id = useId()
  useEffect(() => { const d = ref.current; d.showModal(); return () => d.close() }, [])
  return (
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { e.preventDefault(); onClose() }} className="screen w-[min(28rem,calc(100vw-2rem))] rounded-xl p-6 text-espresso">
      <div className="mb-4 flex items-start justify-between gap-4">
        <h2 id={id}>{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="-m-2 p-2"><X size={18} /></button>
      </div>
      {children}
    </dialog>
  )
}

/** Asks before leaving a half-filled form. Set leaving.current to true once it is saved. */
export function LeaveGuard({ dirty, leaving, title }) {
  const blocker = useBlocker(() => dirty && !leaving.current)
  useEffect(() => {
    if (!dirty) return
    // closing the tab or reloading: browsers only allow their own message here
    const warn = (e) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  if (blocker.state !== 'blocked') return null
  return (
    <Dialog title={title} onClose={() => blocker.reset()}>
      <p className="mb-4 text-muted">What you typed here will be lost.</p>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="btn" onClick={() => blocker.reset()}>Stay here</button>
        <button type="button" className="btn btn-bad" onClick={() => blocker.proceed()}>Leave</button>
      </div>
    </Dialog>
  )
}

export function Alert({ children, action }) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-bad/30 bg-[#FCF0EE] px-4 py-3 text-sm text-bad">
      <span>{children}</span>{action}
    </div>
  )
}
export function Loading() {
  return <div role="status" className="panel grid min-h-40 place-items-center text-muted">Loading…</div>
}
export function Empty({ title, children }) {
  return (
    <div className="panel px-6 py-14 text-center">
      <p className="font-semibold">{title}</p>
      <div className="mt-2 text-muted">{children}</div>
    </div>
  )
}
/** Shows loading / error / content for a useLoad result */
export function Loaded({ state, children }) {
  const { data, error, reload } = state
  return (
    <>
      {error && <div className="mb-4"><Alert action={<button className="btn" onClick={reload}>Try again</button>}>{error.message}</Alert></div>}
      {data ? children(data) : !error && <Loading />}
    </>
  )
}

const STATUS_STYLE = {
  new: 'bg-[#FBE9E6] text-[#8A2318]', confirmed: 'bg-[#FBF0DA] text-[#74500F]', packed: 'bg-[#E8EEF7] text-[#2A4A78]',
  dispatched: 'bg-[#EDE8F5] text-[#553A82]', delivered: 'bg-[#E6F1E4] text-[#2C5A22]', cancelled: 'bg-[#EEEAE6] text-[#5D534C]',
}
export function Status({ order }) {
  return <span className={`inline-block rounded-md px-2 py-0.5 text-[13px] font-semibold whitespace-nowrap ${STATUS_STYLE[order.status]}`}>{statusLabel(order.status, order.fulfilment)}</span>
}
const LEAD_STYLE = { new: 'bg-[#FBE9E6] text-[#8A2318]', contacted: 'bg-[#FBF0DA] text-[#74500F]', interested: 'bg-[#E8EEF7] text-[#2A4A78]', won: 'bg-[#E6F1E4] text-[#2C5A22]', lost: 'bg-[#EEEAE6] text-[#5D534C]' }
export function LeadStatus({ status }) {
  return <span className={`inline-block rounded-md px-2 py-0.5 text-[13px] font-semibold whitespace-nowrap ${LEAD_STYLE[status]}`}>{LEAD_STATUS[status]}</span>
}
export function Source({ source }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm whitespace-nowrap">
      <span aria-hidden className={`h-2.5 w-2.5 rounded-sm ${source === 'website' ? 'bg-web' : 'bg-offline'}`} />{source === 'website' ? 'Website' : 'Offline'}
    </span>
  )
}
export function Payment({ order }) {
  const s = paymentState(order)
  const [text, cls] = { paid: ['Paid', 'text-[#2C5A22]'], part: ['Part paid', 'text-[#74500F]'], due: ['Unpaid', 'text-bad'], refund: ['Refund due', 'text-bad'], none: ['–', 'text-muted'] }[s]
  return <span className={`text-sm font-semibold whitespace-nowrap ${cls}`}>{text}</span>
}

export function Pager({ page, pages, onPage }) {
  if (pages < 2) return null
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3">
      <button className="btn disabled:invisible" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span className="text-sm text-muted">Page {page} of {pages}</span>
      <button className="btn disabled:invisible" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  )
}
