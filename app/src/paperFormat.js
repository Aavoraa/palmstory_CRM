/* Turns the choices on the Format page into what the papers need. No imports, so the server tests can check it too. */

export const COLOURS = [
  ['Palm brown', null],
  ['Maroon', { dark: '#5d1713', accent: '#b8834a' }],
  ['Green', { dark: '#24452b', accent: '#9a8a3c' }],
  ['Blue', { dark: '#1f3a5f', accent: '#7c93b2' }],
  ['Black', { dark: '#222222', accent: '#8a8a8a' }],
]
const FONTS = { classic: 'Cambria, Caladea, Georgia, serif', modern: 'Arial, "Liberation Sans", Helvetica, sans-serif' }
const SIZES = { small: 0.75, large: 1.35 }

/** Mixes a colour with white; part is how much of the colour is left */
export const lighter = (hex, part) =>
  `#${[1, 3, 5].map((i) => Math.round(255 - (255 - parseInt(hex.slice(i, i + 2), 16)) * part).toString(16).padStart(2, '0')).join('')}`

/** CSS variables; what is not set keeps the look of The Palm Story's own forms (index.css) */
export function paperStyle({ colours: c, font, logo_size }) {
  return {
    ...(c && { '--p-dark': c.dark, '--p-accent': c.accent, '--p-line': lighter(c.accent, 0.6), '--p-box': lighter(c.accent, 0.1), '--p-on': '#ffffff' }),
    ...(FONTS[font] && { '--p-font': FONTS[font] }),
    ...(SIZES[logo_size] && { '--p-logo': SIZES[logo_size] }),
  }
}
/** The wording of one paper, "quotation" or "invoice"; empty ones are the standard wording */
export const wording = (format, paper) => Object.fromEntries(Object.entries(format.standard[paper].text).map(([k, v]) => [k, format[paper].text[k]?.trim() || v]))
