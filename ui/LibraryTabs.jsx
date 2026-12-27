import { useEffect, useRef } from 'react'

// Library's five pages under one strip: your apps, waiting updates, apps
// shared privately, saved apps and the apps you publish. Needs you is not a
// tab: it opens from the line above your apps and belongs to that page. The
// strip stays pinned under the Store header while the page scrolls.

// Shared exists only on a Möbius with the private-sharing routes.
const SHARED_TAB = { id: 'invites', label: 'Shared', counted: true }
export const LIBRARY_TABS = [
  { id: 'home', label: 'Apps' },
  { id: 'update', label: 'Updates', counted: true },
  { id: 'saved', label: 'Saved' },
  // Publishing lives here: your published apps, and Publish an app.
  { id: 'yours', label: 'Published' },
]
const PLACES = new Set(['needs', ...[...LIBRARY_TABS, SHARED_TAB].map((tab) => tab.id)])

export function libraryTabsFor({ invites = false } = {}) {
  return invites ? [...LIBRARY_TABS.slice(0, 2), SHARED_TAB, ...LIBRARY_TABS.slice(2)] : LIBRARY_TABS
}
const PANEL_ID = 'st-library-panel'
// Needs you shows under Apps.
const tabOf = place => (place === 'needs' ? 'home' : place)
const tabId = id => `st-libtab-${tabOf(id)}`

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
// when Library opens) lands on Apps. Older saved places map onto the page that
// now holds them ('setup' on Needs you, 'installed' on Apps), and Shared falls
// back to Apps where it is not shown.
export function libraryTabFor(category, { invites = false } = {}) {
  if (category === 'invites' && !invites) return 'home'
  if (PLACES.has(category)) return category
  if (category === 'setup') return 'needs'
  return 'home'
}

// `over`: what a cover behind the strip asks of its text (headerOverCover).
export function LibraryTabs({ active: place, counts, onChange, tabs = LIBRARY_TABS, over }) {
  const active = tabOf(place)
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
    // Reveal the active tab, clear of the edge fade, without scrolling the surrounding Library.
    const fade = 20
    const edge = strip.getBoundingClientRect()
    const tab = selected.getBoundingClientRect()
    if (tab.left < edge.left + fade) strip.scrollLeft += tab.left - edge.left - fade
    if (tab.right > edge.right - fade) strip.scrollLeft += tab.right - edge.right + fade
    updateEdgesRef.current?.()
  }, [active, counts?.update, counts?.invites, tabs.length])
  const onKeyDown = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const i = tabs.findIndex((tab) => tab.id === active)
    const step = event.key === 'ArrowRight' ? 1 : -1
    const next = tabs[(i + step + tabs.length) % tabs.length].id
    onChange(next)
    event.currentTarget.querySelector(`[data-library-tab="${next}"]`)?.focus({ preventScroll: true })
  }
  return (
    <div className="st-libtabs-frame" ref={frameRef} data-over={over}>
      <div className="st-libtabs" role="tablist" aria-label="Library" ref={stripRef} onKeyDown={onKeyDown}>
        {tabs.map(({ id, label, counted }) => {
          const selected = id === active
          const count = counts?.[id]
          return (
            <button key={id} type="button" role="tab" data-library-tab={id}
              id={tabId(id)} aria-selected={selected} aria-controls={PANEL_ID}
              tabIndex={selected ? 0 : -1} className="st-libtab" onClick={() => onChange(id)}>
              {label}
              {counted && count > 0 ? <span className="st-libtab-count" aria-label={`${count} ${count === 1 ? 'app' : 'apps'}`}>{count}</span> : null}
            </button>
          )
        })}
      </div>
    </div>
  )
}
