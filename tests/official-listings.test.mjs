import test from 'node:test'
import assert from 'node:assert/strict'
import { loadOfficialApps, savedOfficialApps } from '../api.js'
import {
  appLifecycleFor, catalogCategory, communityCatalogItems, communityFeedbackOf, findInstalled, mergeOfficialCommunityFeedback,
  newestPublications, resolveCatalogItemIntent, resolveSavedApps,
} from '../domain.js'
import { OFFICIAL_ROWS, officialItems, officialRow } from './official-apps.mjs'

test('one of our own apps keeps the short id and the main-branch source installs already have', () => {
  const [notes, workout, social] = officialItems([
    officialRow({ id: 'notes', categories: ['Writing'] }), officialRow({ id: 'workout', category: 'health' }), officialRow({ id: 'social' }),
  ])
  assert.equal(notes.id, 'notes')
  assert.equal(notes.manifest_url, 'https://raw.githubusercontent.com/mobius-os/app-notes/main/mobius.json')
  assert.equal(notes.raw_base, 'https://raw.githubusercontent.com/mobius-os/app-notes/main/')
  assert.equal(notes.picture_base, `https://raw.githubusercontent.com/mobius-os/app-notes/${'a'.repeat(40)}/`, 'pictures match the listed version')
  assert.equal(notes.community, undefined, 'it installs like it always did, not as a community app')
  assert.deepEqual(notes.categories, ['Writing'])
  assert.equal(workout.id, 'gym', 'saved apps and links still name Workout by its old id')
  assert.equal(catalogCategory(workout), 'health')
  assert.deepEqual(social.previous_repositories, ['hamzamerzic/app-social'])
  const installed = { id: 4, manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-notes/main/mobius.json', source_manifest: { id: 'notes' } }
  assert.equal(findInstalled([installed], notes), installed)
})

test('what the registry does not send yet about our own apps is filled in, and never over its own answer', () => {
  const [memory, pages, kanban] = officialItems(['memory', 'pages', 'kanban'].map(id => officialRow({ id })))
  assert.equal(memory.setup.section, 'background-agents')
  assert.equal(memory.manifest.offline_capable, true)
  assert.equal(memory.manifest.store.tagline, 'memory tagline.')
  const artifacts = 'https://raw.githubusercontent.com/mobius-os/app-artifacts/main/mobius.json'
  const old = { id: 6, manifest_url: artifacts, source_manifest: { id: 'artifacts', url: artifacts } }
  assert.equal(findInstalled([old], pages), old)
  const moved = { id: 7, manifest_url: 'https://raw.githubusercontent.com/example/kanban/main/mobius.json', package_id: kanban.manifest.package_id }
  assert.equal(findInstalled([moved], kanban), moved)

  const [complete] = officialItems([officialRow({ id: 'memory', offline_capable: false })])
  assert.equal(complete.setup, null, 'a registry that sends everything is believed when it names no setup')
  assert.equal(complete.manifest.offline_capable, false)
  const [community] = communityCatalogItems([officialRow({ id: 'memory', repository: 'example/app-memory' })])
  assert.equal(community.setup, null)
})

test('a link finds Workout by either of its ids', () => {
  for (const id of ['gym', 'workout']) assert.equal(resolveCatalogItemIntent(officialItems(), id).item.name, 'Workout')
})

test('while our apps can’t be read, a missing one is unreachable, not gone', () => {
  assert.equal(resolveSavedApps(['notes'], [], {}, { unreachable: true }).status, 'failed')
  assert.equal(resolveSavedApps(['notes'], [], {}).status, 'ready')
  assert.match(resolveCatalogItemIntent([], 'voice', [], { unreachable: true }).toast.message, /can’t be reached/)
  assert.match(resolveCatalogItemIntent([], 'voice').toast.message, /not available/)
})

test('only a repository of ours makes an official app, whatever a listing says about itself', () => {
  for (const repository of ['someone/app-notes', 'mobius-os-fans/app-notes', 'mobius-os/', '']) {
    const [item] = communityCatalogItems({ items: [{ ...officialRow({ id: 'notes', author: 'mobius-os' }), repository }] })
    assert.equal(item.id, 'community:app_notes', repository)
    assert.equal(item.collection, 'community')
  }
})

test('the day a job copied our apps in is not a publication date', () => {
  assert.deepEqual(newestPublications(officialItems()), [])
})

test('ratings ride along, and a stranger’s copy of the same app id stays out', () => {
  const [row] = [officialRow({ id: 'notes' })]
  row.rating_average = 4.5
  row.rating_count = 2
  const official = officialItems([row])
  assert.equal(communityFeedbackOf(official[0]).rating_average, 4.5)
  const copy = communityCatalogItems({ items: [{ ...officialRow({ id: 'notes' }), id: 'app_copy', repository: 'someone/app-notes' }] })
  assert.deepEqual(mergeOfficialCommunityFeedback(official, copy).map(item => item.id), ['notes'])
})

test('setup steps come with the listing', () => {
  const memory = officialItems().find(item => item.id === 'memory')
  assert.equal(memory.setup.section, 'background-agents')
  assert.equal(appLifecycleFor(memory).setupNeedsAttention, true)
  assert.equal(officialItems().find(item => item.id === 'notes').setup, null)
})

test('the Store asks for all our apps at once and keeps the answer for the next visit', async () => {
  const old = { window: globalThis.window, fetch: globalThis.fetch }
  const kept = new Map()
  const asked = []
  const stranger = { ...officialRow({ id: 'fan-page' }), repository: 'someone/mobius-os-fan-page' }
  globalThis.window = { localStorage: { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value) } }
  globalThis.fetch = async url => {
    asked.push(String(url))
    return new Response(JSON.stringify({ items: [...OFFICIAL_ROWS, stranger] }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  try {
    assert.deepEqual(savedOfficialApps(), [], 'a first visit has nothing saved')
    const loaded = await loadOfficialApps('token')
    assert.deepEqual(asked, ['/api/community/apps?q=mobius-os&limit=100&offset=0'])
    const unlisted = loaded.filter(item => !item.community_feedback)
    assert.deepEqual(unlisted.map(item => [item.id, item.manifest_url]), [['atlas', 'https://raw.githubusercontent.com/mobius-os/app-atlas/main/mobius.json']],
      'the registry lists Social here, but not Atlas yet')
    assert.equal(loaded.length - unlisted.length, OFFICIAL_ROWS.length, 'a search hit from someone else is not ours')
    assert.deepEqual(savedOfficialApps(), JSON.parse(JSON.stringify(loaded)))

    globalThis.fetch = async () => new Response(JSON.stringify({ items: [] }), { status: 200, headers: { 'content-type': 'application/json' } })
    await assert.rejects(loadOfficialApps('token'), /no official apps/)
    let failures = 2
    globalThis.fetch = async () => failures-- > 0 ? new Response('{}', { status: 503 })
      : new Response(JSON.stringify({ items: OFFICIAL_ROWS }), { status: 200, headers: { 'content-type': 'application/json' } })
    assert.equal((await loadOfficialApps('token', { retryDelayMs: 1 })).length, loaded.length, 'a short outage is tried again')
    assert.equal(savedOfficialApps().length, loaded.length, 'an empty answer never replaces the saved apps')
    kept.set('store:official-apps:v1', '{broken')
    assert.deepEqual(savedOfficialApps(), [])
  } finally {
    Object.assign(globalThis, old)
  }
})
