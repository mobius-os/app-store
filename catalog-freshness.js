import { communityCatalogPage, mergeCommunityCatalog } from './domain.js'

// Only the visible Store polls; returning to the browser or reconnecting
// revalidates immediately. The owner of requests handles cancellation/errors.
export function watchCatalogFreshness(refresh, { win = window, doc = document } = {}) {
  const check = () => {
    if (doc.visibilityState !== 'hidden' && win.navigator.onLine !== false) refresh()
  }
  const timer = win.setInterval(check, 60_000)
  win.addEventListener('online', check)
  win.addEventListener('focus', check)
  doc.addEventListener('visibilitychange', check)
  return () => {
    win.clearInterval(timer)
    win.removeEventListener('online', check)
    win.removeEventListener('focus', check)
    doc.removeEventListener('visibilitychange', check)
  }
}

// Return one complete window; callers commit it only after every page succeeds.
export async function loadCommunityWindow(loadPage, { offset = 0, limit = 24, target = 24 } = {}) {
  let items = []
  let nextOffset = offset
  let page
  do {
    const payload = await loadPage({ limit, offset: nextOffset })
    // An incomplete response is not a successful last page. Reject the
    // window so a background refresh keeps the previous catalog intact.
    if (!Array.isArray(payload) && !Array.isArray(payload?.items)) {
      throw new Error('Missing community catalog page.')
    }
    if (payload.next_offset != null && !Number.isSafeInteger(payload.next_offset)) {
      throw new Error('Invalid community catalog offset.')
    }
    page = communityCatalogPage(payload, limit)
    if (page.hasMore && !page.rowCount) throw new Error('Unexpected empty community catalog page.')
    items = mergeCommunityCatalog(items, page.items)
    const following = page.nextCursor ? Number(page.nextCursor) : nextOffset + page.rowCount
    if (page.hasMore && following <= nextOffset) throw new Error('Community pagination did not advance.')
    nextOffset = following
  } while (page.hasMore && nextOffset < target)
  return { items, nextOffset, hasMore: page.hasMore }
}
