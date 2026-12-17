import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, X } from 'lucide-react'
import { money } from './api'
import { chime, soundOn } from './orderSound'

/** Says so, with a sound, when a website order arrives while the CRM is open. "newest" comes from /new-count. */
export default function OrderAlert({ newest }) {
  const [seen, setSeen] = useState(null) // the last order there was when the CRM was opened, or that was dismissed
  const last = newest ? (newest[0]?.id ?? 0) : null
  if (seen === null && last !== null) setSeen(last)
  const fresh = seen === null || !newest ? [] : newest.filter((o) => o.id > seen)
  const id = fresh[0]?.id

  useEffect(() => {
    if (!id || !soundOn()) return
    // with the CRM open in several tabs, only the first one rings
    if (Number(localStorage.getItem('rang-for')) >= id) return
    localStorage.setItem('rang-for', id)
    chime()
  }, [id])

  return (
    <div role="alert" className="screen pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4">
      {id && (
        <div className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-xl border-2 border-[#F3C77B] bg-white p-4 shadow-xl">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#F3C77B] text-espresso"><Bell size={20} /></span>
          <div className="min-w-0 flex-1">
            <b className="block">{fresh.length === 1 ? 'New website order' : `${fresh.length}${fresh.length === newest.length ? ' or more' : ''} new website orders`}</b>
            <span className="block truncate text-sm text-muted">{fresh[0].number} · {fresh[0].customer_name} · {money(fresh[0].total)}</span>
          </div>
          <Link className="btn btn-main" to={fresh.length === 1 ? `/orders/${id}` : '/orders?status=new'} onClick={() => setSeen(id)}>Open</Link>
          <button type="button" aria-label="Dismiss" className="-m-1 p-2 text-muted hover:text-espresso" onClick={() => setSeen(id)}><X size={18} /></button>
        </div>
      )}
    </div>
  )
}
