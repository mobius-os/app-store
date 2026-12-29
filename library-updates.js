// What the Library knows about updates, kept in the Store's own storage so the
// open Store and the daily job (notify-updates.py keeps the same rules) report
// one sidebar count.
//
// Each app keeps its last confirmed place, stamped with the generation its
// writer claimed before checking. A write from an older claim never replaces a
// newer place, so a slow check can't restore a count an update already
// cleared, and a check that gives no answer keeps the last confirmed place.
// The installed list a round read after its claim is kept the same way, so an
// older round can't bring back an app a newer list no longer has. Every write
// bumps the generation and the badge carries it as its revision, so the
// platform keeps the report of the latest write. The badge is sent as kind
// 'updates': the sidebar announces available updates and keeps the activity
// dot for other news, such as an invite. A Möbius from before badge kinds
// ignores the field and shows the plain count. The Library also records the
// community listing each pinned install updates from (null for none), fenced
// by generation too, which the job uses before its own registry search.

export const LIBRARY_UPDATES_PATH = 'store/library-updates.json'
const PLACES = new Set(['ready', 'waiting', 'none'])
const LISTING_ID = /^app_[A-Za-z0-9_-]+$/
const WRITE_ATTEMPTS = 4
const CLAIM_DEADLINE_MS = 3000

const isGeneration = value => Number.isInteger(value) && value >= 0

export function cleanLibraryUpdates(value) {
  const apps = {}
  for (const [id, entry] of Object.entries(value?.apps && typeof value.apps === 'object' ? value.apps : {})) {
    if (/^\d+$/.test(id) && PLACES.has(entry?.place) && isGeneration(entry?.generation)) {
      apps[id] = { place: entry.place, generation: entry.generation }
    }
  }
  const listings = {}
  for (const [id, entry] of Object.entries(value?.listings && typeof value.listings === 'object' ? value.listings : {})) {
    const listing = entry?.listing
    if (/^\d+$/.test(id) && isGeneration(entry?.generation) && (listing === null || (typeof listing === 'string' && LISTING_ID.test(listing)))) {
      listings[id] = { listing, generation: entry.generation }
    }
  }
  const members = value?.membership
  const membership = isGeneration(members?.generation) && Array.isArray(members.ids)
    ? { generation: members.generation, ids: members.ids.map(String).filter(id => /^\d+$/.test(id)) }
    : null
  return { generation: isGeneration(value?.generation) ? value.generation : 0, apps, listings, membership }
}

// Where the Library's tabs put an app by its update check (fetchUpdateCheck's
// shape): 'ready' counts in Updates, 'waiting' (local changes to reconcile)
// sits in Needs you, 'none' is neither, and null means the check gave no
// answer. Git that can't classify a receipt keeps a known conflict.
export function libraryUpdatePlace(check, prior) {
  if (!check || typeof check !== 'object') return null
  // The sharer took the private source away: the Library stops offering it.
  if (check.available === false || check.sourceAccess === 'removed') return 'none'
  if (check.available !== true) return check.candidateRejected ? 'none' : null
  const pending = check.pendingUpdateState
  if (pending === 'needs_resolution' || (pending === 'unknown' && prior === 'waiting')) return 'waiting'
  return 'ready'
}

// Whether a check made without knowing the app's latest release still answers.
// The platform reads a pending update's receipt, and learns that a sharer took
// access away, without that release; but the pinned source it falls back to can
// only match the install, which never means the app is current.
export function confirmsWithoutRelease(check) {
  return check?.available === true || check?.sourceAccess === 'removed'
}

// Fold one round, claimed at `generation`, into `state`. `checks` maps app ids
// to checks; `present`, when the round read the installed list after its
// claim, holds every app id still listed, so any other app has definitively
// left the Library. `listings` maps pinned installs to their listing id, or
// null for none.
export function mergeLibraryUpdates(state, { generation, checks = {}, present = null, listings = {} }) {
  const apps = { ...state.apps }
  const place = (id, value) => {
    const prior = apps[id]
    if (value && (!prior || prior.generation <= generation)) apps[id] = { place: value, generation }
  }
  let membership = state.membership
  if (present && (!membership || membership.generation <= generation)) {
    membership = { generation, ids: [...new Set([...present].map(String))] }
  }
  // A round older than the latest installed list only speaks for apps on it.
  const members = new Set(membership?.ids || [])
  const admitted = id => !membership || membership.generation < generation || members.has(id)
  for (const [id, check] of Object.entries(checks)) {
    if (admitted(id)) place(id, libraryUpdatePlace(check, apps[id]?.place))
  }
  const nextListings = { ...state.listings }
  for (const [id, listing] of Object.entries(listings)) {
    if (!admitted(id) || nextListings[id]?.generation > generation) continue
    nextListings[id] = { listing: typeof listing === 'string' && LISTING_ID.test(listing) ? listing : null, generation }
  }
  if (membership !== state.membership) {
    for (const id of Object.keys(apps)) if (!members.has(id)) place(id, 'none')
    for (const [id, entry] of Object.entries(nextListings)) {
      if (!members.has(id) && entry.generation <= generation) delete nextListings[id]
    }
  }
  return { generation: state.generation + 1, apps, listings: nextListings, membership }
}

export function readyUpdateCount(state) {
  return Object.values(state.apps).filter(entry => entry.place === 'ready').length
}

// The open Store's writer. `claim()` answers a generation to read checks
// under (null when the record can't be written, so that round reports
// nothing); `record()` folds the round in and reports the count; `confirm()`
// records an outcome the Store saw itself (an update applied or stopped at a
// conflict), which is newer than any check still in flight. A failed
// write never blocks a later round: each round reconciles the count, even
// when it hasn't changed. A Möbius without badges answers 404 once and the
// Store stops reporting. `readyIds()` is the apps the record last written here
// says have an update.
export function createLibraryUpdates({ appId, token }) {
  const path = `/api/storage/apps/${appId}/${LIBRARY_UPDATES_PATH}`
  const headers = { Authorization: `Bearer ${token}` }
  let unsupported = false
  let ready = new Set()

  // One write at a time: every finished app reports here, and writes that
  // overlap refuse each other.
  let queue = Promise.resolve()
  function edit(change, signal) {
    const next = queue.then(() => write(change, signal))
    queue = next.catch(() => {})
    return next
  }

  async function write(change, signal) {
    for (let attempt = 0; attempt < WRITE_ATTEMPTS; attempt += 1) {
      const read = await fetch(path, { headers, signal })
      if (!read.ok && read.status !== 404) return null
      const version = read.ok ? read.headers.get('ETag') : null
      const next = change(cleanLibraryUpdates(read.ok ? await read.json() : null))
      const answer = await fetch(path, {
        method: 'PUT',
        signal,
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          ...(version ? { 'If-Match': version } : { 'If-None-Match': '*' }),
        },
        body: JSON.stringify(next),
      })
      if (answer.ok) {
        ready = new Set(Object.keys(next.apps).filter(id => next.apps[id].place === 'ready'))
        return next
      }
      if (answer.status !== 412) return null
    }
    return null
  }

  async function claim() {
    if (unsupported) return null
    const deadline = new AbortController()
    const timer = setTimeout(() => deadline.abort(), CLAIM_DEADLINE_MS)
    try {
      const state = await edit(current => ({ ...current, generation: current.generation + 1 }), deadline.signal)
      return state ? state.generation : null
    } catch {
      return null
    } finally {
      clearTimeout(timer)
    }
  }

  async function publish(state) {
    const response = await fetch(`/api/apps/${appId}/badge`, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: readyUpdateCount(state), revision: state.generation, kind: 'updates' }),
    })
    if (response.status === 404) { unsupported = true; return { outcome: 'unsupported' } }
    if (!response.ok) return { outcome: 'failed' }
    return { outcome: 'reported', stored: await response.json().catch(() => null) }
  }

  async function record(generation, round) {
    if (unsupported || !isGeneration(generation)) return 'skipped'
    try {
      let state = await edit(current => mergeLibraryUpdates(current, { ...round, generation }))
      if (!state) return 'failed'
      let answer = await publish(state)
      // A newer report landed first, or the record came back from a backup
      // behind the badge: report the latest record once, past both.
      const stored = answer.stored
      if (stored?.applied === false && isGeneration(stored.revision)) {
        state = await edit(current => ({ ...current, generation: Math.max(current.generation, stored.revision) + 1 }))
        if (!state) return 'failed'
        answer = await publish(state)
      }
      return answer.outcome
    } catch {
      return 'failed'
    }
  }

  async function confirm(checks) {
    return record(await claim(), { checks })
  }

  return { claim, record, confirm, readyIds: () => ready }
}
