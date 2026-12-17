import { useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation, Link, ScrollRestoration } from 'react-router-dom'
import { LayoutDashboard, Package, ShoppingBag, Users, Settings as Cog, FileText, ScrollText, Plus, LogOut } from 'lucide-react'
import { api, signOut, useLatestVersion, useLoad } from './api'
import { Alert, useToast } from './ui'
import Login from './pages/Login'
import OrderAlert from './OrderAlert'
import { FormatContext } from './Sheet'
import { shopHours, unlockSound } from './orderSound'

const NAV = [['/', 'Overview', LayoutDashboard], ['/orders', 'Orders', ShoppingBag], ['/quotations', 'Quotations', ScrollText], ['/invoices', 'Invoices', FileText], ['/customers', 'Customers', Users], ['/products', 'Products', Package], ['/settings', 'Settings', Cog]]

export default function App() {
  const [session, setSession] = useState(null)
  const [error, setError] = useState('')
  const load = () => api('GET', '/session').then((s) => { setSession(s); setError('') }, (e) => setError(e.message))
  useEffect(() => {
    load()
    const out = () => setSession({ user: null, needsSetup: false })
    window.addEventListener('signed-out', out)
    return () => window.removeEventListener('signed-out', out)
  }, [])

  if (error && !session) return <div className="p-6"><Alert action={<button className="btn" onClick={load}>Try again</button>}>{error}</Alert></div>
  if (!session) return null
  if (!session.user) return <Login setup={session.needsSetup} onDone={load} />
  return <Shell user={session.user} />
}

function Shell({ user }) {
  const nav = NAV.filter(([to]) => to !== '/products' || user.role === 'owner')
  const { pathname } = useLocation()
  useLatestVersion(pathname)
  const toast = useToast()
  const leave = async () => { if (!(await signOut())) toast('Couldn’t sign out. Check your connection and try again.') }
  const { data, reload } = useLoad('/new-count', { poll: 30, background: shopHours })
  useEffect(() => reload(), [pathname, reload])
  const format = useLoad('/paper-format')
  const { reload: reloadFormat } = format
  useEffect(() => { if (/invoice|quotation/.test(pathname)) return reloadFormat() }, [pathname, reloadFormat]) // may have been changed on another device
  useEffect(() => {
    const back = () => { if (!document.hidden) reload() }
    window.addEventListener('data-changed', reload)
    document.addEventListener('visibilitychange', back)
    return () => { window.removeEventListener('data-changed', reload); document.removeEventListener('visibilitychange', back) }
  }, [reload])
  useEffect(unlockSound, [])
  const count = data?.count || 0
  useEffect(() => { document.title = `${count ? `(${count}) ` : ''}The Palm Story orders` }, [count])

  const badgeFor = (to) => {
    const [n, word] = { '/orders': [count, 'new'] }[to] || []
    return n > 0 && <span className="num rounded-full bg-[#F3C77B] px-1.5 text-xs leading-5 font-bold text-espresso">{n}<span className="sr-only"> {word}</span></span>
  }
  return (
    <div className="lg:pl-56">
      <aside className="screen fixed inset-y-0 left-0 hidden w-56 flex-col bg-espresso px-3 py-6 text-[#EFE3D5] lg:flex">
        <div className="mb-6 flex items-center gap-3 px-3">
          <img src="/logo.png" alt="" className="h-9" />
          <span className="leading-tight font-semibold text-white">The Palm Story</span>
        </div>
        <Link to="/orders/new" className="btn mb-5 border-transparent! bg-[#F3C77B]! text-espresso hover:bg-[#f7d799]!"><Plus size={17} /> New offline order</Link>
        <nav className="grid gap-1" aria-label="Main">
          {nav.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2.5 font-medium ${isActive ? 'bg-white/12 text-white' : 'hover:bg-white/6'}`}>
              <Icon size={18} /> <span className="flex-1">{label}</span>{badgeFor(to)}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto rounded-xl bg-white/8 p-3">
          <div className="flex items-center gap-3">
            <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#F3C77B] font-bold text-espresso uppercase">{[...user.name][0]}</span>
            <div className="min-w-0 leading-tight">
              <p className="truncate font-semibold text-white" title={user.name}>{user.name}</p>
              <p className="mt-0.5 text-sm">{user.role === 'owner' ? 'Owner' : 'Staff'}</p>
            </div>
          </div>
          <button type="button" onClick={leave} className="mt-3 flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border border-white/20 text-sm font-semibold text-white transition-colors hover:bg-white/10">
            <LogOut size={16} /> Sign out
          </button>
        </div>
      </aside>

      <main className="screen mx-auto max-w-6xl px-4 pt-6 pb-28 sm:px-6 lg:px-8 lg:pt-8 lg:pb-12">
        <FormatContext value={format}><Outlet context={user} /></FormatContext>
      </main>
      <ScrollRestoration />

      <nav className="screen fixed inset-x-0 bottom-0 z-40 grid auto-cols-fr grid-flow-col border-t border-line bg-white lg:hidden" aria-label="Main">
        {nav.map(([to, label, Icon]) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => `relative grid justify-items-center gap-0.5 py-2 ${nav.length > 6 ? 'text-[10px]' : 'text-[11px]'} font-medium ${isActive ? 'text-cocoa' : 'text-muted'}`}>
            <Icon size={21} />{label === 'Quotations' ? 'Quotes' : label}
            {badgeFor(to) && <span className="absolute top-0.5 left-[calc(50%+6px)]">{badgeFor(to)}</span>}
          </NavLink>
        ))}
      </nav>
      <OrderAlert newest={data?.newest} />
      <div id="print" />
    </div>
  )
}
