/* The new order sound, made in the browser, so there is no sound file to load. On or off for each device. */
const KEY = 'order-sound'
export const soundOn = () => localStorage.getItem(KEY) !== 'off'
export const setSoundOn = (on) => localStorage.setItem(KEY, on ? 'on' : 'off')

let ctx
/** Browsers only allow sound after the page was clicked or typed in once */
export function unlockSound() {
  const start = () => { ctx ??= new AudioContext(); if (ctx.state === 'suspended') ctx.resume() }
  for (const e of ['pointerdown', 'keydown']) window.addEventListener(e, start, { passive: true })
  return () => { for (const e of ['pointerdown', 'keydown']) window.removeEventListener(e, start) }
}

/** Two bell notes, three times. Answers whether the browser allowed it. */
export async function chime() {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 300))])
    if (ctx.state !== 'running') return false
    for (let i = 0; i < 3; i++) {
      for (const [note, after] of [[880, 0], [1174.7, 0.18]]) {
        const at = ctx.currentTime + 0.05 + i * 0.9 + after
        const osc = ctx.createOscillator(), vol = ctx.createGain()
        osc.frequency.value = note
        vol.gain.setValueAtTime(0.0001, at)
        vol.gain.exponentialRampToValueAtTime(0.4, at + 0.02)
        vol.gain.exponentialRampToValueAtTime(0.0001, at + 0.6)
        osc.connect(vol).connect(ctx.destination)
        osc.start(at)
        osc.stop(at + 0.65)
      }
    }
    return true
  } catch { return false } // no sound on this device; the message still shows
}

/** Keep checking for orders in a background tab during shop hours. At night the online database may sleep, which the free plan needs. */
export function shopHours() {
  const hour = Math.floor((Date.now() / 36e5 + 5.5) % 24)
  return soundOn() && hour >= 9 && hour < 21
}
