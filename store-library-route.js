// Use the same row membership as Library, not a second interpretation of
// the update check. One installed source can have more than one listing.
export function libraryRoutesFor(attention, updates, lifecycleById, { appId, selfWaits = false } = {}) {
  const byItem = new Map()
  const byInstalled = new Map()
  const add = (itemId, installedId, category) => {
    const route = { itemId, category }
    byItem.set(itemId, route)
    if (installedId != null) byInstalled.set(String(installedId), route)
  }
  for (const [category, items] of [['update', updates], ['needs', attention]]) {
    for (const item of items) {
      // A listing with no manifest does not render a focusable Library row.
      if (item.manifest) add(item.id, lifecycleById.get(item.id)?.installedApp?.id, category)
    }
  }
  if (selfWaits) add('store', appId, 'update')
  return itemId => {
    const installedId = lifecycleById.get(itemId)?.installedApp?.id
    // Prefer installed identity, even when the exact listing is in both
    // buckets, so Needs you wins across aliases as well.
    return byInstalled.get(String(installedId)) || byItem.get(itemId) || null
  }
}

export function libraryHighlightId(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9:._-]{0,127}$/i.test(value)
    && value !== 'community:.' && value !== 'community:..' ? value : null
}

export function libraryStatusLabel(route, updateStage) {
  if (route.category === 'needs') return 'Needs your attention'
  if (updateStage === 'queued') return 'Update queued'
  if (updateStage === 'applying') return 'Updating'
  return 'New Update Ready'
}

export function highlightLibraryRow(root, route) {
  const row = Array.from(root?.querySelectorAll('[data-library-item]') || []).find(
    node => node.dataset.libraryItem === route.itemId,
  )
  if (!row) return undefined
  row.setAttribute('data-library-highlight', route.category)
  row.scrollIntoView?.({ block: 'center', inline: 'nearest', behavior: 'instant' })
  row.focus({ preventScroll: true })
  const clear = () => row.removeAttribute('data-library-highlight')
  const timer = setTimeout(clear, 2000)
  return () => { clearTimeout(timer); clear() }
}
