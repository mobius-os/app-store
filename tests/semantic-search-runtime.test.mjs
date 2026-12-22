import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

import { continuationProgressed, createSearchQueue, readCommunityListing, useSemanticSearch } from '../semantic-search.js'

// The hook waits DEBOUNCE_MS (250) before indexing and before searching.
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 400)))
const item = (id, name, description = '') => ({ id, name, description, manifest: { name } })
const CATALOG = [item('notes', 'Notes', 'Markdown notes.'), item('recepti', 'Mamini Recepti', 'Kuharica.')]
const json = body => ({ ok: true, status: 200, json: async () => body })

// Mounts the hook with Search answered by `answer(path, body)`; returns the
// calls Search received and the latest hits the hook reported.
async function mount(answer, { query = 'recipe', readListing } = {}) {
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
    const state = useSemanticSearch({ token: 't', items: CATALOG, readListing, ...props })
    seen.hits = state.hits
    seen.searching = state.searching
    seen.state = state
    return null
  }
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => root.render(React.createElement(Probe, { query })))
  return {
    calls,
    seen,
    rerender: props => act(async () => root.render(React.createElement(Probe, { query, ...props }))),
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

test('every index call sends the whole public set with complete:true, never a local-only or private app', async () => {
  const local = { ...item('other-installed-7', 'Recipe Box'), collection: 'other-installed' }
  const shared = item('other-installed-9', 'Private Recipes')
  const store = await mount(path => (path === 'search' ? { hits: [] } : { added: 1, pending_embeddings: 0 }),
    { query: '' })
  try {
    await store.rerender({ items: [...CATALOG, local, shared] })
    await settle()
    await store.rerender({ items: [...CATALOG, item('community:abc', 'Status Šehera'), local] })
    await settle()
    const full = store.calls.filter(call => call.path === 'index' && call.body.documents.length)
    assert.ok(full.length >= 2)
    for (const call of full) {
      assert.equal(call.body.complete, true)
      assert.ok(call.body.documents.every(doc => !doc.id.startsWith('other-installed-')))
    }
    assert.deepEqual(full.at(-1).body.documents.map(doc => doc.id).sort(), ['community:abc', 'notes', 'recepti'],
      'listings seen earlier in the session stay in the complete set')
  } finally { await store.unmount(); store.restore() }
})

test('a withdrawn listing is forgotten and dropped from the next complete index', async () => {
  const listing = item('community:abc', 'Status Šehera')
  const store = await mount(path => (path === 'search' ? { hits: [] } : { added: 1, pending_embeddings: 0 }),
    { query: '', items: [...CATALOG, listing] })
  try {
    await settle()
    await act(async () => store.seen.state.forget('community:abc'))
    await settle()
    const last = store.calls.filter(call => call.path === 'index').at(-1)
    assert.equal(last.body.complete, true)
    assert.deepEqual(last.body.documents.map(doc => doc.id).sort(), ['notes', 'recepti'])
    assert.equal(store.seen.state.storedListing('community:abc'), null)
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
  function Probe({ query }) { seen.searching = useSemanticSearch({ token: 't', items: CATALOG, query }).searching; return null }
  const root = createRoot(dom.window.document.getElementById('root'))
  try {
    await act(async () => root.render(React.createElement(Probe, { query: '' })))
    await settle()
    await act(async () => root.render(React.createElement(Probe, { query: 'recipe' })))
    assert.equal(seen.searching, false)
  } finally { await act(async () => root.unmount()); Object.assign(globalThis, saved) }
})
