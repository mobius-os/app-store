// Meaning-based search through the local Search app, when it is installed.
//
// The literal filter (domain.js filterCatalog) stays the Store's search and
// keeps its order, so exact-name matches still come first. This module only
// adds the listings Search finds by meaning or by partial keywords that the
// literal filter misses ("recipe" for "Mamini Recepti", "power outage" for a
// Bosnian listing). Any failure (Search not installed, model still preparing,
// a network error) adds nothing: the Store behaves exactly as without it.

import { useCallback, useEffect, useRef, useState } from 'react'
import { loadCommunityApp } from './api.js'
import {
  catalogSearchText,
  communityCatalogItems,
  dedupeCatalogDiscovery,
  installedCatalogItemId,
  withAssignedCategories,
} from './domain.js'

const SERVICE = '/api/services/search/collections/catalog'
// The same pause the community search waits after typing.
const DEBOUNCE_MS = 250

// Whether a listing may reach Search: only public catalogue listings. Apps
// installed from elsewhere and apps shared privately with this owner are
// local-only (`other-installed`) entries that stay in Library. The owner's
// agents can read every Search collection, so these are never indexed, and a
// hit for one (left by an older Store) is never shown.
const LOCAL_ONLY_PREFIX = installedCatalogItemId('')
export function isPublicListing(item) {
  const id = String(item?.id || '')
  return !!id && item.collection !== 'other-installed' && !id.startsWith(LOCAL_ONLY_PREFIX)
}

// What Search indexes for one listing: its name as the title and the same
// fields the literal filter reads as the text.
export function catalogDocument(item) {
  const m = item?.manifest || {}
  return {
    id: String(item.id),
    title: String(m.name || item.name || item.id),
    text: catalogSearchText(item),
  }
}

// Resolves a Search hit to the listing to show, or null. The current
// discovery catalogue wins, so a hit always shows the same copy the grid
// would (with its loaded details). A copy the hook stored earlier (a listing
// read by id, or one the current community window no longer includes) is
// only a fallback, and only while Discover would still show it: public, not
// replaced by its successor listing, with the catalogue's category attached.
export function searchHitLookup(catalog, storedListing = () => null, categoryAssignments = {}) {
  const current = new Map((catalog || []).map(item => [item.id, item]))
  return (id) => {
    const item = current.get(id)
    if (item) return isPublicListing(item) ? item : null
    const stored = storedListing(id)
    if (!stored || !isPublicListing(stored)) return null
    if (dedupeCatalogDiscovery([...current.values(), stored]).at(-1) !== stored) return null
    return withAssignedCategories([stored], categoryAssignments)[0]
  }
}

// Literal matches first, in their own order; then each Search hit the
// literal filter missed, in Search's order. `listingFor(id)` (see
// searchHitLookup) returns null for listings this Store would not show, and
// those hits are skipped.
export function mergeSearchResults(literal, hits, listingFor) {
  const seen = new Set(literal.map(item => item.id))
  const extra = []
  for (const hit of hits || []) {
    const item = listingFor(hit.id)
    if (!item || seen.has(hit.id)) continue
    seen.add(hit.id)
    extra.push(item)
  }
  return extra.length ? [...literal, ...extra] : literal
}

// A community listing Search found but this session has not loaded (a Store
// opened on a saved query loads only the registry's literal matches, while
// Search still holds what an earlier session indexed), read
// by id the way Library › Saved reads its listings. Resolves to the listing,
// or null only when the registry says it is gone (404); any other failure
// rejects, so the caller can try again on a later search.
export function readCommunityListing(token, id, signal) {
  if (!String(id).startsWith('community:')) return Promise.resolve(null)
  return loadCommunityApp(token, id.slice('community:'.length), { signal }).then(
    row => communityCatalogItems([row]).find(item => item.id === id) || null,
    (error) => {
      if (error?.status === 404) return null
      throw error
    },
  )
}

export function createSearchClient(token, fetchImpl = (...args) => fetch(...args)) {
  const post = async (path, body, signal) => {
    const response = await fetchImpl(`${SERVICE}/${path}`, {
      method: 'POST',
      signal,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!response.ok) throw new Error(`Search answered ${response.status}`)
    return response.json()
  }
  return {
    // Resolves to Search's index outcome, or null when it refused; never rejects.
    // `complete` makes `documents` the whole collection: Search removes every
    // document not sent. Continuation calls (no documents) must never set it.
    index: (documents, signal, { complete = false } = {}) => post(
      'index', complete ? { documents, complete: true } : { documents }, signal,
    ).catch(() => null),
    // Resolves to the ranked hits, or null when Search cannot answer.
    search: (query, signal) => post('search', { query }, signal)
      .then(payload => (Array.isArray(payload?.hits) ? payload.hits : null), () => null),
  }
}

// Whether an index outcome changed what a search would find: documents
// added, changed or removed (keyword index), or vectors filled (meaning).
export function indexChangedResults(outcome) {
  return ['added', 'updated', 'removed', 'embedded'].some(key => (outcome?.[key] || 0) > 0)
}

// Whether a follow-up index call moved on from the previous one: fewer
// documents await a vector, or more of the model has downloaded (while it
// downloads, the pending count cannot fall).
export function continuationProgressed(previous, next) {
  const downloaded = outcome => outcome?.model_download?.bytes || 0
  return next.pending_embeddings < previous.pending_embeddings
    || downloaded(next) > downloaded(previous)
}

// At most one search in flight and one waiting to replace it. Aborting a
// fetch does not stop Search's work on the server (each request is a process
// that loads the model), so a newer query does not start beside a running one:
// it waits, replacing whatever was already waiting, and goes once the running
// one answers, unless the user has since returned to that same query.
// `run(request)` resolves to the hits; `settled(request, hits)` hears every
// answer in order, so the last one reported is always the newest.
export function createSearchQueue(run, settled) {
  let running = null
  let waiting = null
  const start = (request) => {
    running = request
    Promise.resolve().then(() => run(request)).catch(() => null).then((hits) => {
      running = null
      settled(request, hits)
      const next = waiting
      waiting = null
      if (next) start(next)
    })
  }
  return {
    request(request) {
      if (!running) start(request)
      else waiting = request.key === running.key ? null : request
    },
    // The query was cleared: nothing waiting goes; a running one still answers.
    cancel() { waiting = null },
  }
}

// Keeps Search's catalogue current with every public listing this Store has
// shown and returns the extra listings it finds for `query`. Listings
// accumulate across the session, but nothing goes to Search until the owner
// searches: opening the Store sends no request (Search loads its model for
// each one), and indexing then follows changes only while a query is active.
// A search still finds what earlier sessions indexed. Until `complete` says
// the Store holds the registry's whole catalogue, index calls only add or
// update what changed: the curated listings alone (or a search's literal
// matches) must not tell Search to drop every community listing an earlier
// session indexed. Once `complete` holds, one call sends the whole set with
// `complete: true`, so Search drops anything else (a listing withdrawn
// elsewhere, or local-only entries an older Store indexed); after that, calls
// go back to changes only, until a listing withdrawn here asks for another
// complete call.
// A hit for a listing not loaded (the Store opened on a saved query, before
// the browse window) is read by id, and read again on a later search if that
// read failed for a transient reason.
// Whenever indexing changes what Search would find, the current query is
// searched again, so results appear as the model and embeddings arrive.
export function useSemanticSearch({
  token, items, query, complete = false, readListing = readCommunityListing, debounceMs = DEBOUNCE_MS,
}) {
  const knownRef = useRef(new Map())
  const goneRef = useRef(new Set())
  const sentRef = useRef(new Map())
  // A complete call is owed: none has landed yet, or a listing was withdrawn.
  const completeDueRef = useRef(true)
  // Counts withdrawals, so a complete call that was already in flight when a
  // listing was withdrawn leaves another complete call owed.
  const forgetCountRef = useRef(0)
  const indexRunRef = useRef(0)
  const lifetimeRef = useRef(null)
  const [catalogVersion, setCatalogVersion] = useState(0)
  const [indexVersion, setIndexVersion] = useState(0)
  const [result, setResult] = useState({ query: '', hits: null })
  // false once Search has refused (not installed, or failing): the quiet
  // "searching by meaning" note then stays hidden until it answers again.
  const [available, setAvailable] = useState(null)
  const client = useRef(null)
  if (!client.current || client.current.token !== token) {
    client.current = { token, ...createSearchClient(token) }
  }

  // Indexing outlives a single render but not the Store: unmounting stops it.
  useEffect(() => {
    const lifetime = new AbortController()
    lifetimeRef.current = lifetime
    return () => lifetime.abort()
  }, [])

  useEffect(() => {
    let grew = false
    for (const item of items || []) {
      if (!isPublicListing(item) || goneRef.current.has(item.id)) continue
      if (knownRef.current.get(item.id) !== item) grew = true
      knownRef.current.set(item.id, item)
    }
    if (grew) setCatalogVersion(v => v + 1)
  }, [items])

  const term = String(query || '').trim()
  const searching = !!term
  useEffect(() => {
    if (!catalogVersion || !searching) return undefined
    const timer = setTimeout(async () => {
      const all = [...knownRef.current.values()].filter(isPublicListing).map((item) => {
        const doc = catalogDocument(item)
        return [doc, `${doc.title}\n${doc.text}`]
      })
      const whole = complete && completeDueRef.current
      const forgetCount = forgetCountRef.current
      const sending = whole ? all : all.filter(([doc, key]) => sentRef.current.get(doc.id) !== key)
      if (!sending.length && !whole) return
      // Only the newest run continues or records anything; an older one
      // stops at its next step.
      const run = ++indexRunRef.current
      const { signal } = lifetimeRef.current
      const current = () => run === indexRunRef.current && !signal.aborted
      const settle = (outcome) => {
        if (current() && indexChangedResults(outcome)) setIndexVersion(v => v + 1)
      }
      let outcome = await client.current.index(sending.map(([doc]) => doc), signal, { complete: whole })
      if (!current()) return
      setAvailable(!!outcome)
      if (!outcome) return
      if (whole) {
        sentRef.current = new Map(all.map(([doc, key]) => [doc.id, key]))
        if (forgetCountRef.current === forgetCount) completeDueRef.current = false
      } else {
        for (const [doc, key] of sending) sentRef.current.set(doc.id, key)
      }
      settle(outcome)
      // One request downloads and embeds what fits in its time budget; keep
      // asking while each call still makes progress.
      while (current() && outcome.pending_embeddings > 0) {
        const next = await client.current.index([], signal)
        if (!next || !current()) return
        settle(next)
        if (!continuationProgressed(outcome, next)) return
        outcome = next
      }
    }, debounceMs)
    return () => clearTimeout(timer)
  }, [catalogVersion, complete, searching, debounceMs])

  const queueRef = useRef(null)
  if (!queueRef.current) {
    queueRef.current = createSearchQueue(async ({ term: asked }) => {
      const { signal } = lifetimeRef.current
      const hits = await client.current.search(asked, signal)
      const missing = (hits || []).map(hit => hit.id)
        .filter(id => !knownRef.current.has(id) && !goneRef.current.has(id))
      await Promise.all(missing.map(id => readListing(client.current.token, id, signal).then(
        (item) => {
          if (item && isPublicListing(item)) knownRef.current.set(id, item)
          else goneRef.current.add(id)
        },
        () => {}, // transient: not remembered, so a later search reads it again
      )))
      return hits
    }, (request, hits) => {
      if (lifetimeRef.current?.signal.aborted) return
      setAvailable(!!hits)
      setResult({ query: request.term, key: request.key, hits })
    })
  }
  const key = term ? `${indexVersion}\n${term}` : ''
  useEffect(() => {
    if (!term) { queueRef.current.cancel(); return undefined }
    const timer = setTimeout(() => queueRef.current.request({ key, term }), debounceMs)
    return () => clearTimeout(timer)
  }, [key, term, token, debounceMs])

  // A listing withdrawn here: never shown again, and the next complete index
  // call removes it from Search.
  const forget = useCallback((id) => {
    goneRef.current.add(id)
    forgetCountRef.current += 1
    completeDueRef.current = true
    knownRef.current.delete(id)
    setCatalogVersion(v => v + 1)
  }, [])
  // The copy stored for a listing the current catalogue may not include;
  // read through searchHitLookup, which prefers the current catalogue.
  const storedListing = useCallback(id => knownRef.current.get(id) || null, [])

  return {
    hits: result.query === term ? result.hits : null,
    // The newest query (or the index's newest state) has no answer yet. The
    // literal matches stay on screen; this only drives a quiet note.
    searching: !!term && available !== false && result.key !== key,
    storedListing,
    forget,
  }
}
