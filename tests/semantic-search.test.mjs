import test from 'node:test'
import assert from 'node:assert/strict'

import { catalogDocument, createSearchClient, mergeSearchResults } from '../semantic-search.js'
import { filterCatalog } from '../domain.js'

const item = (id, name, description = '') => ({ id, name, description, manifest: { name } })
const CATALOG = [
  item('notes', 'Notes', 'Markdown notes with checklists.'),
  item('recepti', 'Mamini Recepti', 'Kuharica s receptima.'),
  item('noted', 'Noted Music', 'A music player.'),
]
const byId = new Map(CATALOG.map(entry => [entry.id, entry]))

test('exact-name literal matches stay first and keep their order', () => {
  const literal = filterCatalog(CATALOG, { query: 'notes' })
  const merged = mergeSearchResults(literal, [{ id: 'recepti' }, { id: 'notes' }], byId)
  assert.deepEqual(merged.map(entry => entry.id), ['notes', 'recepti'])
})

test('meaning-based hits the literal filter missed are appended in Search order', () => {
  const literal = filterCatalog(CATALOG, { query: 'recipe' })
  assert.deepEqual(literal, [])
  const merged = mergeSearchResults(literal, [{ id: 'recepti' }, { id: 'noted' }], byId)
  assert.deepEqual(merged.map(entry => entry.id), ['recepti', 'noted'])
})

test('hits for listings this Store never showed are skipped', () => {
  const merged = mergeSearchResults([], [{ id: 'community:gone' }, { id: 'notes' }], byId)
  assert.deepEqual(merged.map(entry => entry.id), ['notes'])
})

test('without Search hits the literal result is returned unchanged', () => {
  const literal = filterCatalog(CATALOG, { query: 'notes' })
  assert.equal(mergeSearchResults(literal, null, byId), literal)
  assert.equal(mergeSearchResults(literal, [], byId), literal)
})

test('a listing is indexed by its name and the text the literal filter reads', () => {
  const doc = catalogDocument(CATALOG[1])
  assert.equal(doc.id, 'recepti')
  assert.equal(doc.title, 'Mamini Recepti')
  assert.match(doc.text, /kuharica s receptima/)
})

test('an unavailable Search service falls back to no extra results', async () => {
  const notInstalled = async () => ({ ok: false, status: 404, json: async () => ({}) })
  const offline = async () => { throw new TypeError('Failed to fetch') }
  for (const fetchImpl of [notInstalled, offline]) {
    const client = createSearchClient('token', fetchImpl)
    assert.equal(await client.search('recipe'), null)
    assert.equal(await client.index([catalogDocument(CATALOG[0])]), null)
  }
})

test('the Store asks Search with its own app token', async () => {
  const calls = []
  const client = createSearchClient('app-token', async (url, init) => {
    calls.push({ url, init })
    return { ok: true, status: 200, json: async () => ({ hits: [{ id: 'recepti' }] }) }
  })
  assert.deepEqual(await client.search('recipe'), [{ id: 'recepti' }])
  assert.equal(calls[0].url, '/api/services/search/collections/catalog/search')
  assert.equal(calls[0].init.headers.Authorization, 'Bearer app-token')
  assert.deepEqual(JSON.parse(calls[0].init.body), { query: 'recipe' })
})

test('a community hit outside the loaded window is read by id, and a vanished one is skipped', async () => {
  const { readCommunityListing } = await import('../semantic-search.js')
  const original = globalThis.fetch
  const urls = []
  globalThis.fetch = async (url) => {
    urls.push(url)
    if (url.endsWith('/gone')) return { ok: false, status: 404, text: async () => '{"detail":"gone"}' }
    return {
      ok: true, status: 200,
      json: async () => ({
        id: 'abc', manifest: { name: 'Status Šehera', store: { tagline: 'Nestanci struje' } },
        latest_revision: { manifest_url: 'https://example.test/m.json', raw_base: 'https://example.test/' },
      }),
    }
  }
  try {
    const found = await readCommunityListing('token', 'community:abc')
    assert.equal(found.id, 'community:abc')
    assert.equal(found.name, 'Status Šehera')
    assert.equal(await readCommunityListing('token', 'community:gone'), null)
    assert.equal(await readCommunityListing('token', 'notes'), null, 'curated listings are never fetched')
    assert.deepEqual(urls, ['/api/community/apps/abc', '/api/community/apps/gone'])
  } finally {
    globalThis.fetch = original
  }
})
