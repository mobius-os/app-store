import test from 'node:test'
import assert from 'node:assert/strict'

import { catalogDocument, createSearchClient, isPublicListing, mergeSearchResults, searchHitLookup } from '../semantic-search.js'
import { filterCatalog } from '../domain.js'

const item = (id, name, description = '') => ({ id, name, description, manifest: { name } })
const CATALOG = [
  item('notes', 'Notes', 'Markdown notes with checklists.'),
  item('recepti', 'Mamini Recepti', 'Kuharica s receptima.'),
  item('noted', 'Noted Music', 'A music player.'),
]
const byId = searchHitLookup(CATALOG)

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

test('local-only and privately shared apps are never public listings', () => {
  assert.equal(isPublicListing(item('notes', 'Notes')), true)
  assert.equal(isPublicListing(item('community:abc', 'Shared')), true)
  assert.equal(isPublicListing({ ...item('other-installed-7', 'Mine'), collection: 'other-installed' }), false)
  assert.equal(isPublicListing(item('other-installed-9', 'Shared with me')), false, 'the id alone marks it local-only')
  assert.equal(isPublicListing(null), false)
})

test('a hit for a local-only or privately shared app is never shown, even from an older index', () => {
  const local = { ...item('other-installed-7', 'Recipe Box'), collection: 'other-installed' }
  const catalog = [...CATALOG, local]
  const stored = new Map([['other-installed-9', item('other-installed-9', 'Private Recipes')]])
  const merged = mergeSearchResults([], [{ id: 'other-installed-7' }, { id: 'other-installed-9' }, { id: 'recepti' }],
    searchHitLookup(catalog, id => stored.get(id)))
  assert.deepEqual(merged.map(entry => entry.id), ['recepti'])
})

test('a hit shows the current catalogue copy, not an older stored one', () => {
  const stale = item('recepti', 'Mamini Recepti')
  const fresh = { ...stale, details: true }
  const merged = mergeSearchResults([], [{ id: 'recepti' }], searchHitLookup([fresh], () => stale))
  assert.equal(merged[0], fresh)
})

test('a stored copy outside the current catalogue is a fallback with its assigned category', () => {
  const listing = { ...item('community:abc', 'Status Šehera'), repository: 'owner/status' }
  const lookup = searchHitLookup(CATALOG, id => (id === 'community:abc' ? listing : null), { 'owner/status': 'utilities' })
  const merged = mergeSearchResults([], [{ id: 'community:abc' }, { id: 'community:unknown' }], lookup)
  assert.deepEqual(merged.map(entry => entry.id), ['community:abc'])
})

test('a stored copy Discover hides behind its successor listing is not shown', () => {
  const slack = (id, url) => ({
    id, name: 'Slack Bridge', manifest: { id: 'slack-bridge', name: 'Slack Bridge' },
    community: { verified_repository_url: url },
  })
  const previous = slack('community:old', 'https://github.com/alenbrkic-cod/slack-bridge')
  const canonical = slack('community:new', 'https://github.com/mobius-agent/slack-bridge')
  const lookup = searchHitLookup([...CATALOG, canonical], id => (id === previous.id ? previous : null))
  const merged = mergeSearchResults([], [{ id: previous.id }, { id: canonical.id }], lookup)
  assert.deepEqual(merged.map(entry => entry.id), ['community:new'])
})

test('the complete index call says so; continuation calls never do', async () => {
  const bodies = []
  const client = createSearchClient('t', async (url, init) => {
    bodies.push(JSON.parse(init.body))
    return { ok: true, status: 200, json: async () => ({}) }
  })
  await client.index([catalogDocument(CATALOG[0])], undefined, { complete: true })
  await client.index([])
  assert.equal(bodies[0].complete, true)
  assert.equal('complete' in bodies[1], false)
})

test('the Store lets semantic search send its complete set only once an unsearched browse has every page', async () => {
  const { readFileSync } = await import('node:fs')
  const app = readFileSync(new URL('../index.jsx', import.meta.url), 'utf8')
  assert.match(app, /useSemanticSearch\(\s*\{[^}]*\bcomplete\s*:\s*communityBrowsed\b/)
  const sets = [...app.matchAll(/setCommunityBrowsed\(/g)]
  assert.equal(sets.length, 1)
  assert.match(app, /setCommunityError\(\s*''\s*\)\s*;?\s*if\s*\(\s*!term\s*\)\s*setCommunityBrowsed\(\s*!page\.hasMore\s*\)/,
    'set on the success path of an unsearched browse, true only when the registry has no more pages; not by the settle cap or a failure')
})
