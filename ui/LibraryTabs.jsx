// Library is five tabs under the page title: what needs you, everything
// installed, waiting updates, saved apps and the apps you publish. A Möbius
// that can share apps privately adds Invites after Needs you. The strip
// is an underlined tab row that stays pinned under the Store header while the
// list scrolls.

export const LIBRARY_TABS = [
  // Only tabs that ask for action show how many things are waiting.
  { id: 'needs', label: 'Needs you', counted: true },
  { id: 'installed', label: 'Installed' },
  { id: 'update', label: 'Updates', counted: true },
  { id: 'saved', label: 'Saved' },
  // Publishing lives here: your published apps, and Publish an app.
  { id: 'yours', label: 'Your apps' },
]
// Apps people shared with you privately. Only on a Möbius with the
// private-sharing routes; elsewhere the tab does not exist.
const INVITES_TAB = { id: 'invites', label: 'Invites', counted: true }
const TAB_IDS = new Set([...LIBRARY_TABS, INVITES_TAB].map((tab) => tab.id))

export function libraryTabsFor({ invites = false } = {}) {
  return invites ? [LIBRARY_TABS[0], INVITES_TAB, ...LIBRARY_TABS.slice(1)] : LIBRARY_TABS
}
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
// you, then Invites (where shown), then Updates, otherwise Installed. Older
// saved places ('setup') map onto the tab that now holds them, and Invites
// lands like 'all' where the tab is not shown.
export function libraryTabFor(category, counts = {}, { invites = false } = {}) {
  if (TAB_IDS.has(category) && (category !== 'invites' || invites)) return category
  if (category === 'setup') return 'needs'
  if (counts.needs > 0) return 'needs'
  if (invites && counts.invites > 0) return 'invites'
  if (counts.update > 0) return 'update'
  return 'installed'
}

export function LibraryTabs({ active, counts = {}, onChange, tabs = LIBRARY_TABS }) {
  const onKeyDown = (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const i = tabs.findIndex((tab) => tab.id === active)
    const step = event.key === 'ArrowRight' ? 1 : -1
    const next = tabs[(i + step + tabs.length) % tabs.length].id
    onChange(next)
    event.currentTarget.querySelector(`[data-library-tab="${next}"]`)?.focus()
  }
  return (
    <div className="st-libtabs" role="tablist" aria-label="Library" onKeyDown={onKeyDown}>
      {tabs.map(({ id, label, counted }) => {
        const selected = id === active
        const count = counts[id] || 0
        return (
          <button key={id} type="button" role="tab" data-library-tab={id}
            id={tabId(id)} aria-selected={selected} aria-controls={PANEL_ID}
            tabIndex={selected ? 0 : -1} className="st-libtab" onClick={() => onChange(id)}>
            {label}
            {counted && count > 0 ? <span className="st-libtab-count" aria-label={`${count} waiting`}>{count}</span> : null}
          </button>
        )
      })}
    </div>
  )
}
