import { useEffect, useRef } from 'react'

// Library is five tabs under the page title: what needs you, everything
// installed, waiting updates, saved apps and the apps you publish. The strip
// is an underlined tab row that stays pinned under the Store header while the
// list scrolls.

export const LIBRARY_TABS = [
  // Counts describe the visible rows in each app list, including empty lists.
  { id: 'needs', label: 'Needs you', counted: true },
  { id: 'installed', label: 'Installed', counted: true },
  { id: 'update', label: 'Updates', counted: true },
  { id: 'saved', label: 'Saved', counted: true },
  // Publishing lives here: your published apps, and Publish an app.
  { id: 'yours', label: 'Your apps' },
]
const TAB_IDS = new Set(LIBRARY_TABS.map((tab) => tab.id))
const PANEL_ID = 'st-library-panel'
const tabId = id => `st-libtab-${id}`

// The panel's element is always rendered and only its tab-panel attributes
// follow `active`. Swapping between a bare fragment and a wrapper would change
// the root element type, and React would remount the whole Store body (the
// Library list, an update's progress, an open row menu) each time search or
// the Store tab toggles the Library tabs.
export function LibraryPanel({ active, children }) {
  const panel = active
    ? { id: PANEL_ID, role: 'tabpanel', 'aria-labelledby': tabId(active), tabIndex: 0 }
    : {}
  return <div {...panel}>{children}</div>
}

// `category` is the Library place the Store remembers. 'all' (the default
// when Library opens) lands on the first tab with something to act on: Needs
// you, then Updates, otherwise Installed. Older saved places ('setup') map
// onto the tab that now holds them.
export function libraryTabFor(category, counts = {}) {
  if (TAB_IDS.has(category)) return category
  if (category === 'setup') return 'needs'
  if (counts.needs > 0) return 'needs'
  if (counts.update > 0) return 'update'
  return 'installed'
}

export function LibraryTabs({ active, counts, onChange }) {
  const stripRef = useRef(null)
  const frameRef = useRef(null)
  const updateEdgesRef = useRef(null)
  useEffect(() => {
    const strip = stripRef.current
    const frame = frameRef.current
    const updateEdges = () => {
      frame.toggleAttribute('data-overflow-before', strip.scrollLeft > 1)
      frame.toggleAttribute('data-overflow-after', strip.scrollWidth - strip.clientWidth - strip.scrollLeft > 1)
    }
    updateEdgesRef.current = updateEdges
    strip.addEventListener('scroll', updateEdges, { passive: true })
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(updateEdges) : null
    observer?.observe(strip)
    for (const tab of strip.children) observer?.observe(tab)
    return () => {
      strip.removeEventListener('scroll', updateEdges)
      observer?.disconnect()
      updateEdgesRef.current = null
    }
  }, [])
  useEffect(() => {
    const strip = stripRef.current
    const selected = strip?.querySelector('[aria-selected="true"]')
    if (!selected) return
    // Reveal the active tab without scrolling the surrounding Library.
    const edge = strip.getBoundingClientRect()
    const tab = selected.getBoundingClientRect()
    if (tab.left < edge.left) strip.scrollLeft += tab.left - edge.left
    if (tab.right > edge.right) strip.scrollLeft += tab.right - edge.right
    updateEdgesRef.current?.()
  }, [active, counts?.needs, counts?.update, counts?.installed, counts?.saved])
  const onKeyDown = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const i = LIBRARY_TABS.findIndex((tab) => tab.id === active)
    const step = event.key === 'ArrowRight' ? 1 : -1
    const next = LIBRARY_TABS[(i + step + LIBRARY_TABS.length) % LIBRARY_TABS.length].id
    onChange(next)
    event.currentTarget.querySelector(`[data-library-tab="${next}"]`)?.focus({ preventScroll: true })
  }
  return (
    <div className="st-libtabs-frame" ref={frameRef}>
      <div className="st-libtabs" role="tablist" aria-label="Library" ref={stripRef} onKeyDown={onKeyDown}>
        {LIBRARY_TABS.map(({ id, label, counted }) => {
          const selected = id === active
          const count = counts?.[id]
          return (
            <button key={id} type="button" role="tab" data-library-tab={id}
              id={tabId(id)} aria-selected={selected} aria-controls={PANEL_ID}
              tabIndex={selected ? 0 : -1} className="st-libtab" onClick={() => onChange(id)}>
              {label}
              {counted && count != null ? <span className="st-libtab-count" aria-label={`${count} ${count === 1 ? 'app' : 'apps'}`}>{count}</span> : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
