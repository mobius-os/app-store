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
      const rect = row.getBoundingClientRect()
      const moving = row.getAnimations?.().find(move => move.id === 'glide')
      const { m41 = 0, m42 = 0 } = moving ? new DOMMatrixReadOnly(getComputedStyle(row).transform) : {}
      const place = { x: rect.left - box.left - m41, y: rect.top - box.top - m42, width: rect.width, height: rect.height, row }
      next.set(id, place)
      if (!before || calm || !row.animate) continue
      if (old && Math.abs(old.x - place.x) < 1 && Math.abs(old.y - place.y) < 1) continue
      // One still on its way turns towards its new place from where it is.
      moving?.cancel()
      row.animate(old ? [{ transform: `translate(${old.x - place.x + m41}px, ${old.y - place.y + m42}px)` }, { transform: 'none' }]
        : [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { ...GLIDE, id: 'glide', ...(old && left.length ? { delay: LEAVE_MS * .6, fill: 'backwards' } : {}) })
    }
    if (calm) return
    for (const [, old] of left) if (old.row.animate && old.width) slideOut(ref.current, old)
    // What takes an emptied list's place waits until the last row is out.
    if (left.length && !rows.length) for (const page of ref.current.children) if (!page.inert) page.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 320, delay: LEAVE_MS, easing: 'ease-out', fill: 'backwards' })
  })
  return ref
}
