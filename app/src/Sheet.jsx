/* eslint-disable react/only-export-components */
import { createContext, useContext } from 'react'
import { paperStyle } from './paperFormat'
import { Loaded } from './ui'

/** The useLoad result of /paper-format, loaded once for the whole CRM */
export const FormatContext = createContext(null)

/** Gives a paper the saved format. Nothing is drawn before it is known, so a paper never prints in the wrong one. */
export function WithFormat({ children }) {
  const state = useContext(FormatContext)
  return state.data ? children(state.data) : <Loaded state={state}>{children}</Loaded>
}

/** The frame both papers share: their look, the logo and the title */
export function Sheet({ format, className = '', title, showLogo, alt, children }) {
  return (
    <div className={`quote ${className}`} style={paperStyle(format)}>
      <div className="flex items-center justify-between gap-6">
        {showLogo ? <img src={format.logo || '/quotation-logo.jpg'} alt={alt} className="q-logo" /> : <span />}
        <p className="q-title text-right">{title}</p>
      </div>
      {children}
    </div>
  )
}

const COLS = ['no', 'name', 'rate', 'size', 'qty', 'amount']
/** Column names; changed ones, or ones in wider lettering, may need a second line */
export function TableHead({ words, standard, font }) {
  return <thead><tr>{COLS.map((c) => <th key={c} className={font === 'standard' && words[`col_${c}`] === standard[`col_${c}`] ? '' : 'whitespace-normal! wrap-anywhere'}>{words[`col_${c}`]}</th>)}</tr></thead>
}
export const Signature = ({ children }) => <div className="mt-14 flex break-inside-avoid justify-end px-2.5"><p className="min-w-52 border-t border-current pt-1 text-center">{children}</p></div>
