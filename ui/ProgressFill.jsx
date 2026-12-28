import { useEffect, useRef, useState } from 'react'

// Download and update progress: the action button itself
// fills in place. It always plays: it starts on tap, stays at least
// MIN_VISIBLE_MS however fast the work is, then completes the fill and hands
// back to the button's own label. Installs report no real percentage, so the
// fill eases toward 90% and keeps slowing; a real fraction (Update all) steers
// it instead. The button keeps the size it had on tap, so nothing shifts.
// `long`: an update, which may turn into minutes of an agent's work. It eases to
// a little over half, then keeps creeping, so nothing about it changes when an
// agent takes over. `since` places the fill when the page opens later.
export const MIN_VISIBLE_MS = 1000

const RUNNING = { target: 0.9, rate: 1 / 2600 }
const LONG = { target: 0.98, least: 0.6, rate: 1 / (3 * 60_000), tickMs: 1000 }
// The least a long fill shows after this much time; it never reaches the end.
const longShare = ms => LONG.target - (LONG.target - LONG.least) * Math.exp(-Math.max(0, ms) * LONG.rate)
// Frames when the page paints them; a timer where there is no frame clock.
const nextFrame = (cb) => (typeof requestAnimationFrame === 'function'
  ? requestAnimationFrame(cb) : setTimeout(() => cb(performance.now()), 16))
const cancelFrame = (id) => (typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame(id) : clearTimeout(id))
const FINISHING = { target: 1.02, rate: 1 / 140 }

export function ProgressFill({ busy, label, value = null, long = false, since = 0, children }) {
  const [phase, setPhase] = useState(busy ? 'running' : 'idle')   // idle | running | finishing
  const startedRef = useRef(busy ? performance.now() : 0)
  const heldRef = useRef(busy ? children : null)
  const labelRef = useRef(label)
  const layerRef = useRef(null)
  const motion = useRef({ p: busy && long && since ? longShare(Date.now() - since) : 0, ...RUNNING })
  if (busy && label) labelRef.current = label
  const sinceRef = useRef(0)
  if (!long) sinceRef.current = 0
  else sinceRef.current = since || sinceRef.current || Date.now()

  if (busy && phase === 'idle') {
    // Freeze what the button showed on tap; it keeps the button's width.
    heldRef.current = children
  }

  useEffect(() => {
    if (busy) {
      if (phase !== 'running') {
        if (phase === 'idle') {
          startedRef.current = performance.now()
          motion.current = { p: 0, ...RUNNING }
        } else {
          Object.assign(motion.current, RUNNING)
        }
        setPhase('running')
      }
      return undefined
    }
    if (phase !== 'running') return undefined
    const wait = Math.max(0, startedRef.current + MIN_VISIBLE_MS - performance.now())
    const timer = setTimeout(() => {
      Object.assign(motion.current, FINISHING)
      setPhase('finishing')
    }, wait)
    return () => clearTimeout(timer)
  }, [busy, phase])

  useEffect(() => {
    if (phase === 'running' && value != null) {
      motion.current.target = Math.min(0.95, Math.max(0.08, value))
    }
  }, [phase, value])

  useEffect(() => {
    if (phase === 'idle') return undefined
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    let frame = 0
    let last = performance.now()
    let doneTimer = 0
    let slowTimer = 0
    const creep = phase === 'running' && long
    const tick = (now) => {
      const m = motion.current
      if (creep) {
        const least = longShare(Date.now() - sinceRef.current)
        const passed = now - last
        last = now
        m.p += Math.max(0, LONG.target - m.p) * (1 - Math.exp(-passed * LONG.rate))
        const behind = least - m.p
        if (behind > 0) m.p = reduced ? least : m.p + behind * (1 - Math.exp(-Math.min(64, passed) * RUNNING.rate))
        layerRef.current?.style.setProperty('--p', m.p.toFixed(4))
        // Too slow to see: once it has caught up, a look a second is enough.
        if (behind > 0.004) frame = nextFrame(tick)
        else slowTimer = setTimeout(() => tick(performance.now()), LONG.tickMs)
        return
      }
      const dt = Math.min(64, now - last)
      last = now
      m.p = reduced ? m.target : m.p + (m.target - m.p) * (1 - Math.exp(-dt * m.rate))
      layerRef.current?.style.setProperty('--p', Math.min(1, m.p).toFixed(4))
      if (phase === 'finishing' && m.p > 0.995) {
        doneTimer = setTimeout(() => setPhase('idle'), 120)
        return
      }
      frame = nextFrame(tick)
    }
    frame = nextFrame(tick)
    return () => { cancelFrame(frame); clearTimeout(doneTimer); clearTimeout(slowTimer) }
  }, [phase, long])

  if (phase === 'idle' && !busy) return children
  const shown = labelRef.current
  return (
    <>
      <span className="st-fillp-hold" aria-hidden="true">{heldRef.current}</span>
      <span className="st-fillp" ref={layerRef} role="progressbar" aria-label={shown}>
        <span className="st-fillp-bar" />
        <span className="st-fillp-text">
          <span>{shown}</span>
          <span className="is-on" aria-hidden="true">{shown}</span>
        </span>
      </span>
    </>
  )
}
