import { useLayoutEffect, useRef } from 'react'

// Rows marked `data-glide` travel to their new place when a list changes
// around them, also from one list into another; a new one fades in. Every row
// is measured after each change, so nothing has to announce a move.
const GLIDE = { duration: 520, easing: 'cubic-bezier(.3, .9, .25, 1)' }

export function useGlide() {
  const ref = useRef(null)
  const places = useRef(null)
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect()
    if (!box) return
    const before = places.current
    const next = places.current = new Map()
    const calm = !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    for (const row of ref.current.querySelectorAll('[data-glide]')) {
      const id = row.dataset.glide
      const old = before?.get(id)
      // Still on its way: it arrives where it was headed, then moves on.
      if (old && row.getAnimations?.().some(move => move.id === 'glide')) { next.set(id, old); continue }
      const rect = row.getBoundingClientRect()
      const place = { x: rect.left - box.left, y: rect.top - box.top }
      next.set(id, place)
      if (!before || calm || !row.animate) continue
      const [x, y] = old ? [old.x - place.x, old.y - place.y] : [0, 0]
      if (old && Math.abs(x) < 1 && Math.abs(y) < 1) continue
      row.animate(old ? [{ transform: `translate(${x}px, ${y}px)` }, { transform: 'none' }]
        : [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { ...GLIDE, id: 'glide' })
    }
  })
  return ref
}
