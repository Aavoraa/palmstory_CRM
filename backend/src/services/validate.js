export class AppError extends Error {
  constructor(status, message, fields) {
    super(message)
    this.status = status
    this.fields = fields
  }
}
export const bad = (message, fields) => new AppError(400, message, fields)

export const text = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
export const int = (v) => (Number.isSafeInteger(v) ? v : NaN)
export const oneOf = (v, list, message) => {
  if (!list.includes(v)) throw bad(message)
  return v
}
/** 10-digit Indian mobile, or '' when it is not one */
export const phone10 = (v) => {
  const d = String(v ?? '').replace(/\D/g, '').slice(-10)
  return /^[6-9]\d{9}$/.test(d) ? d : ''
}
export const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)
export const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v)
export const now = () => new Date().toISOString()
/** today's date in India */
export const today = () => new Date(Date.now() + 330 * 60e3).toISOString().slice(0, 10)
