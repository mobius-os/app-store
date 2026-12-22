import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

import { continuationProgressed, createSearchQueue, readCommunityListing, useSemanticSearch } from '../semantic-search.js'

// The tests mount the hook with no debounce (debounceMs: 0), so each pause
// only lets the zero-delay timers and the mocked fetch replies run; it does
// not race the Store's 250 ms debounce.
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 60)))
const item = (id, name, description = '') => ({ id, name, description, manifest: { name } })
const CATALOG = [item('notes', 'Notes', 'Markdown notes.'), item('recepti', 'Mamini Recepti', 'Kuharica.')]
const json = body => ({ ok: true, status: 200, json: async () => body })

// Mounts the hook with Search answered by `answer(path, body)`; returns the
// calls Search received and the latest hits the hook reported.
async function mount(answer, { query = 'recipe', readListing, ...initial } = {}) {
  const dom = new JSDOM('<div id="root"></div>')
  const saved = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })
  const calls = []
  globalThis.fetch = async (url, init) => {
    const path = url.split('/').pop()
    const body = JSON.parse(init.body)
    calls.push({ path, body })
    if (init.signal?.aborted) throw new DOMException('aborted', 'AbortError')
    return json(await answer(path, body, calls))
  }
  const seen = { hits: null, searching: false, state: null }
  function Probe(props) {
    const state = useSemanticSearch({ token: 't', items: CATALOG, readListing, debounceMs: 0, ...props })
    seen.hits = state.hits
    seen.searching = state.searching
    seen.state = state
    return null
  }
  const root = createRoot(dom.window.document.getElementById('root'))
  let props = { query, ...initial }
  await act(async () => root.render(React.createElement(Probe, props)))
  return {
    calls,
    seen,
    rerender: next => act(async () => {
      props = { ...props, ...next }
      root.render(React.createElement(Probe, props))
    }),
    unmount: () => act(async () => root.unmount()),
    restore: () => Object.assign(globalThis, saved),
  }
}

test('a search made before indexing finished is searched again once embeddings land', async () => {
  let embedded = false
  const store = await mount((path, body) => {
    if (path === 'search') return { hits: embedded ? [{ id: 'recepti' }] : [] }
    if (body.documents.length) return { added: 2, embedded: 0, pending_embeddings: 2 }
    embedded = true
    return { added: 0, embedded: 2, pending_embeddings: 0 }
  })
  try {
    await settle()
    await settle()
    assert.deepEqual(store.seen.hits, [{ id: 'recepti' }])
    const searches = store.calls.filter(call => call.path === 'search')
    assert.ok(searches.length >= 2, 'the first, empty answer was not the last word')
  } finally { await store.unmount(); store.restore() }
})

test('continuation keeps going while the model downloads, and stops when nothing moves', async () => {
  const downloads = [0, 40, 90, 90]
  let step = 0
  const store = await mount((path, body) => {
    if (path === 'search') return { hits: [] }
    if (body.documents.length) return { added: 2, pending_embeddings: 2, model_download: { bytes: 0, total_bytes: 100 } }
    step += 1
    return { pending_embeddings: 2, model_download: { bytes: downloads[step], total_bytes: 100 } }
  })
  try {
    await settle()
    await settle()
    assert.equal(store.calls.filter(call => call.path === 'index').length, 4,
      'the first index call, two that downloaded more, and one that did not')
  } finally { await store.unmount(); store.restore() }
})

test('unmounting the Store stops the indexing continuation', async () => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const store = await mount(async (path, body) => {
    if (path === 'search') return { hits: [] }
    if (body.documents.length) return { added: 2, pending_embeddings: 2 }
    await gate
    return { embedded: 1, pending_embeddings: 1 }
  })
  try {
    await settle()
    const before = store.calls.filter(call => call.path === 'index').length
    await store.unmount()
    release()
    await new Promise(resolve => setTimeout(resolve, 100))
    assert.equal(store.calls.filter(call => call.path === 'index').length, before)
  } finally { store.restore() }
})

test('a listing read that failed transiently is read again on a later search; a gone one is not', async () => {
  const reads = []
  let failNext = true
  const readListing = async (token, id, signal) => {
    reads.push(id)
    assert.ok(signal instanceof AbortSignal, 'the search\'s abort signal reaches the read')
    if (id === 'community:gone') return null
    if (failNext) { failNext = false; throw new Error('network') }
    return item(id, 'Status Šehera')
  }
  const hits = [{ id: 'community:flaky' }, { id: 'community:gone' }]
  const store = await mount(path => (path === 'search' ? { hits } : { pending_embeddings: 0 }),
    { query: 'power outage', readListing })
  try {
    await settle()
    await store.rerender({ query: 'power outages' })
    await settle()
    assert.deepEqual(reads.filter(id => id === 'community:flaky').length, 2)
    assert.deepEqual(reads.filter(id => id === 'community:gone').length, 1)
  } finally { await store.unmount(); store.restore() }
})

test('progress means fewer pending documents or more downloaded bytes', () => {
  const at = (pending, bytes) => ({ pending_embeddings: pending, model_download: { bytes } })
  assert.equal(continuationProgressed(at(5, 0), at(4, 0)), true)
  assert.equal(continuationProgressed(at(5, 10), at(5, 20)), true)
  assert.equal(continuationProgressed(at(5, 20), at(5, 20)), false)
  assert.equal(continuationProgressed({ pending_embeddings: 5 }, { pending_embeddings: 5 }), false)
})

test('reading a listing by id tells a gone listing from a transient failure', async () => {
  const original = globalThis.fetch
  const seen = []
  globalThis.fetch = async (url, init) => {
    seen.push(init.signal)
    if (url.endsWith('/gone')) return { ok: false, status: 404, text: async () => '{"detail":"gone"}' }
    return { ok: false, status: 503, text: async () => '{"detail":"busy"}' }
  }
  try {
    const controller = new AbortController()
    assert.equal(await readCommunityListing('t', 'community:gone', controller.signal), null)
    await assert.rejects(readCommunityListing('t', 'community:busy', controller.signal))
    assert.ok(seen.every(signal => signal === controller.signal), 'the abort signal is forwarded')
  } finally {
    globalThis.fetch = original
  }
})

test('rapid typing keeps at most one search in flight and sends only the newest query next', async () => {
  let inFlight = 0
  let most = 0
  const gates = []
  const store = await mount(async (path, body) => {
    if (path !== 'search') return { pending_embeddings: 0 }
    inFlight += 1
    most = Math.max(most, inFlight)
    await new Promise(resolve => gates.push(resolve))
    inFlight -= 1
    return { hits: [{ id: 'recepti', for: body.query }] }
  }, { query: 'r' })
  const searches = () => store.calls.filter(call => call.path === 'search').map(call => call.body.query)
  try {
    await settle() // 'r' is sent and Search is slow to answer
    assert.deepEqual(searches(), ['r'])
    for (const query of ['re', 'rec', 'reci', 'recip', 'recipe']) {
      await store.rerender({ query })
      await settle() // each pause is past the debounce, so each would have gone out before
    }
    assert.deepEqual(searches(), ['r'], 'nothing new starts while one is running')
    assert.equal(store.seen.searching, true, 'the newest query is still unanswered')
    await act(async () => { gates.shift()() })
    await settle()
    assert.deepEqual(searches(), ['r', 'recipe'], 'only the newest query follows')
    await act(async () => { gates.shift()() })
    await settle()
    assert.equal(most, 1)
    assert.deepEqual(store.seen.hits, [{ id: 'recepti', for: 'recipe' }])
    assert.equal(store.seen.searching, false)
  } finally {
    gates.forEach(release => release())
    await store.unmount(); store.restore()
  }
})

test('the search queue drops a waiting query the user typed back out of', async () => {
  const runs = []
  const answers = []
  const gates = []
  const queue = createSearchQueue(
    request => { runs.push(request.term); return new Promise(resolve => gates.push(resolve)) },
    (request, hits) => answers.push([request.term, hits]),
  )
  queue.request({ key: 'a', term: 'a' })
  queue.request({ key: 'ab', term: 'ab' })
  queue.request({ key: 'a', term: 'a' }) // back to what is already running
  await Promise.resolve()
  gates.shift()(['hit-a'])
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(runs, ['a'])
  assert.deepEqual(answers, [['a', ['hit-a']]])
  queue.request({ key: 'b', term: 'b' })
  queue.request({ key: 'c', term: 'c' })
  queue.cancel() // the query was cleared
  await Promise.resolve()
  gates.shift()(null)
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(runs, ['a', 'b'], 'a cleared query sends nothing more')
})

test('a failed search still frees the queue for the next query', async () => {
  const runs = []
  const queue = createSearchQueue(async (request) => {
    runs.push(request.term)
    if (request.term === 'x') throw new Error('network')
    return []
  }, () => {})
  queue.request({ key: 'x', term: 'x' })
  queue.request({ key: 'y', term: 'y' })
  await new Promise(resolve => setTimeout(resolve, 0))
  assert.deepEqual(runs, ['x', 'y'])
})

const indexCalls = store => store.calls.filter(call => call.path === 'index' && call.body.documents.length)
const ids = call => call.body.documents.map(doc => doc.id).sort()

test('before the browse window loads, index calls only add what changed and never say complete', async () => {
  const local = { ...item('other-installed-7', 'Recipe Box'), collection: 'other-installed' }
  const shared = item('other-installed-9', 'Private Recipes')
  const store = await mount(path => (path === 'search' ? { hits: [] } : { added: 1, pending_embeddings: 0 }),
    { query: '' })
  try {
    await settle() // the curated listings alone
    await store.rerender({ items: [...CATALOG, local, shared, item('community:abc', 'Status Šehera')] })
    await settle() // a saved query's literal matches
    const calls = indexCalls(store)
    assert.equal(calls.length, 2)
    assert.ok(calls.every(call => !('complete' in call.body)), 'nothing tells Search to drop other listings')
    assert.deepEqual(ids(calls[0]), ['notes', 'recepti'])
    assert.deepEqual(ids(calls[1]), ['community:abc'], 'only the new listing; never a local-only or private app')
  } finally { await store.unmount(); store.restore() }
})

test('once the browse window has loaded, one complete call sends every public listing seen', async () => {
  const local = { ...item('other-installed-7', 'Recipe Box'), collection: 'other-installed' }
  const community = Array.from({ length: 3 }, (_, n) => item(`community:c${n}`, `Listing ${n}`))
  const store = await mount(path => (path === 'search' ? { hits: [] } : { added: 1, pending_embeddings: 0 }),
    { query: '', items: [...CATALOG, local] })
  try {
    await settle()
    // The window answers: the community listings and `complete` arrive together.
    await store.rerender({ items: [...CATALOG, local, ...community], complete: true })
    await settle()
    // Later changes (a typed search's literal matches) are added, not complete.
    await store.rerender({ items: [...CATALOG, item('community:late', 'Late')] })
    await settle()
    const calls = indexCalls(store)
    const complete = calls.filter(call => call.body.complete === true)
    assert.equal(complete.length, 1, 'exactly one complete call per session')
    assert.ok(calls.indexOf(complete[0]) > 0, 'the curated-only call came first and was not complete')
    assert.deepEqual(ids(complete[0]), ['community:c0', 'community:c1', 'community:c2', 'notes', 'recepti'])
    assert.deepEqual(ids(calls.at(-1)), ['community:late'])
    assert.equal('complete' in calls.at(-1).body, false)
  } finally { await store.unmount(); store.restore() }
})

test('a withdrawn listing is forgotten and dropped by another complete index', async () => {
  const listing = item('community:abc', 'Status Šehera')
  const store = await mount(path => (path === 'search' ? { hits: [] } : { added: 1, pending_embeddings: 0 }),
    { query: '', items: [...CATALOG, listing], complete: true })
  try {
    await settle()
    await act(async () => store.seen.state.forget('community:abc'))
    await settle()
    const calls = indexCalls(store)
    assert.equal(calls.filter(call => call.body.complete === true).length, 2)
    assert.deepEqual(ids(calls.at(-1)), ['notes', 'recepti'])
    assert.equal(store.seen.state.storedListing('community:abc'), null)
  } finally { await store.unmount(); store.restore() }
})

test('a late reply from a superseded index run changes nothing', async () => {
  const gates = []
  const store = await mount(async (path, body) => {
    if (path === 'search') return new Promise(() => {}) // the query stays unanswered
    if (body.documents.length && !body.documents.some(doc => doc.id === 'community:abc')) {
      await new Promise(resolve => gates.push(resolve))
      return null // the older run's late answer reads as a refusal
    }
    return { added: 1, pending_embeddings: 0 }
  }, { query: '' })
  try {
    await settle() // run 1 (curated) is waiting on Search
    await store.rerender({ items: [...CATALOG, item('community:abc', 'Status Šehera')] })
    await settle() // run 2 supersedes it and answers
    await act(async () => { gates.shift()() })
    await settle()
    await store.rerender({ query: 'recipe' })
    await settle()
    assert.equal(store.seen.searching, true, 'the stale refusal did not mark Search unavailable')
    // Run 2's record stands: the next change sends only the new listing.
    await store.rerender({ items: [...CATALOG, item('community:abc', 'Status Šehera'), item('community:x', 'X')] })
    await settle()
    assert.deepEqual(ids(indexCalls(store).at(-1)), ['community:x'])
  } finally { await store.unmount(); store.restore() }
})

test('without a query the hook never asks Search to search', async () => {
  const store = await mount(path => (path === 'search' ? { hits: [] } : { pending_embeddings: 0 }), { query: '' })
  try {
    await settle()
    assert.equal(store.calls.filter(call => call.path === 'search').length, 0)
    assert.equal(store.seen.searching, false)
  } finally { await store.unmount(); store.restore() }
})

test('the meaning note stays hidden once Search turns out not to be installed', async () => {
  const dom = new JSDOM('<div id="root"></div>')
  const saved = { window: globalThis.window, document: globalThis.document, fetch: globalThis.fetch }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })
  globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) })
  const seen = {}
  function Probe({ query }) {
    seen.searching = useSemanticSearch({ token: 't', items: CATALOG, query, debounceMs: 0 }).searching
    return null
  }
  const root = createRoot(dom.window.document.getElementById('root'))
  try {
    await act(async () => root.render(React.createElement(Probe, { query: '' })))
    await settle()
    await act(async () => root.render(React.createElement(Probe, { query: 'recipe' })))
    assert.equal(seen.searching, false)
  } finally { await act(async () => root.unmount()); Object.assign(globalThis, saved) }
})

// The search view's note and its screen-reader status, rendered from the real
// CatalogList (bundled the way the Store's other UI runtime tests do).
const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-semantic-search')
test.after(() => rm(buildDir, { recursive: true, force: true }))
async function catalogList() {
  const require = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
  const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const build = await rolldown({ input: join(here, '..', 'ui', 'CatalogList.jsx'), platform: 'node', tsconfig: false,
    external: ['react', 'react/jsx-runtime'],
    resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
    transform: { jsx: 'react-jsx' } })
  const output = join(buildDir, 'CatalogList.mjs')
  await build.write({ file: output, format: 'es' }); await build.close()
  return (await import(pathToFileURL(output).href)).CatalogList
}

test('while a meaning search runs with no results, the screen and its live status both say so', async () => {
  const CatalogList = await catalogList()
  const dom = new JSDOM('<div id="root"></div>')
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  const root = createRoot(dom.window.document.getElementById('root'))
  const render = props => act(async () => root.render(React.createElement(CatalogList, {
    items: [], allItems: CATALOG, installed: [], view: 'search', searchQuery: 'power outage',
    onBrowseCategory: () => {}, ...props,
  })))
  const status = () => dom.window.document.querySelector('[role="status"]').textContent
  const empty = () => dom.window.document.querySelector('.st-qempty b')?.textContent
  try {
    await render({ meaningSearching: true })
    assert.equal(empty(), 'Searching by meaning…')
    assert.equal(status(), 'Searching by meaning.')
    await render({ meaningSearching: false })
    assert.equal(empty(), 'Nothing matches “power outage”')
    assert.equal(status(), '0 results')
    await render({ meaningSearching: true, items: [CATALOG[0]] })
    assert.equal(status(), '1 results', 'with results on screen the count is announced')
    assert.ok([...dom.window.document.querySelectorAll('.st-qhead span')]
      .some(span => span.textContent === 'Searching by meaning…'))
  } finally {
    await act(async () => root.unmount())
    Object.assign(globalThis, old)
  }
})
