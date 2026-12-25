import { useLayoutEffect, useRef } from 'react'

// Rows marked `data-glide` travel to their new place when a list changes
// around them, also from one list into another; a new one fades in, and one
// that is gone slides out. Every row is measured after each change, so nothing
// has to announce a move.
const GLIDE = { duration: 520, easing: 'cubic-bezier(.3, .9, .25, 1)' }

// A row that left the list, shown once more on its way out. The others close
// the gap once it is gone.
const LEAVE_MS = 240
function slideOut(box, { x, y, width, height, row }) {
  const ghost = row.cloneNode(true)
  ghost.removeAttribute('data-glide')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.inert = true
  Object.assign(ghost.style, { position: 'absolute', left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px`, margin: 0, pointerEvents: 'none' })
  box.append(ghost)
  ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(24px)' }], { duration: LEAVE_MS, easing: 'ease-in', fill: 'forwards' })
    .finished.catch(() => {}).then(() => ghost.remove())
}

export function useGlide() {
  const ref = useRef(null)
  const places = useRef(null)
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    const before = places.current
    const next = places.current = new Map()
    const rows = [...ref.current.querySelectorAll('[data-glide]')]
    const left = [...before || []].filter(([id]) => !rows.some(row => row.dataset.glide === id))
    const calm = !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    for (const row of rows) {
      const id = row.dataset.glide
      const old = before?.get(id)
      // Still on its way: it arrives where it was headed, then moves on.
      if (old && row.getAnimations?.().some(move => move.id === 'glide')) { next.set(id, old); continue }
      const rect = row.getBoundingClientRect()
      const place = { x: rect.left - box.left, y: rect.top - box.top, width: rect.width, height: rect.height, row }
      next.set(id, place)
      if (!before || calm || !row.animate) continue
      const [x, y] = old ? [old.x - place.x, old.y - place.y] : [0, 0]
      if (old && Math.abs(x) < 1 && Math.abs(y) < 1) continue
      row.animate(old ? [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }]
        : [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { ...GLIDE, id: 'glide', ...(old && left.length ? { delay: LEAVE_MS * .6, fill: 'backwards' } : {}) })
    }
    if (calm) return
    for (const [, old] of left) if (old.row.animate && old.width) slideOut(ref.current, old)
    // What takes an emptied list's place waits until the last row is out.
    if (left.length && !rows.length) for (const page of ref.current.children) if (!page.inert) page.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: LEAVE_MS, easing: 'ease-out', fill: 'backwards' })
  })
  return ref
}
