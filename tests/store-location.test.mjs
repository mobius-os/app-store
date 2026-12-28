import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { restoredStoreLocation, storeLocation } from '../store-location.js'
import { isOfficialRead, OFFICIAL_ROWS, officialManifest, officialRow, SAVED_OFFICIAL_APPS } from './official-apps.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-store-location')

test('the reported place keeps only bounded navigation fields', () => {
  assert.deepEqual(storeLocation({
    tab: 'browse', category: 'all', query: 'q'.repeat(300),
    activeCollection: 'picks', detailId: 'voice',
  }), { tab: 'browse', category: 'all', query: 'q'.repeat(200), collection: 'picks', detail: 'voice' })
  assert.equal(storeLocation({ tab: 'library', activeCollection: 'picks' }).collection, null)
})

test('a restored place is validated and anything unknown falls back', () => {
  assert.equal(restoredStoreLocation(null), null)
  assert.equal(restoredStoreLocation({ tab: 'settings' }), null)
  assert.deepEqual(restoredStoreLocation({
    tab: 'library', category: '<img onerror>', query: 7, collection: 'picks', detail: '../x',
  }), { tab: 'library', category: 'all', query: '', collection: null, detail: null })
  assert.deepEqual(restoredStoreLocation({
    tab: 'browse', category: 'update', query: 'notes', collection: 'picks', detail: 'community:abc-1',
  }), { tab: 'browse', category: 'all', query: 'notes', collection: 'picks', detail: 'community:abc-1' })
})

test('restoration accepts only reachable filters and known collection IDs', () => {
  for (const category of ['all', 'needs', 'installed', 'update', 'saved', 'setup']) {
    assert.equal(restoredStoreLocation({ tab: 'library', category }).category, category)
  }
  for (const category of ['installed', 'personal finance', 'nonexistent']) {
    assert.equal(restoredStoreLocation({ tab: 'browse', category }).category, 'all')
  }
  assert.equal(restoredStoreLocation({ tab: 'browse', collection: 'nonexistent' }).collection, null)
  // Retired shelf ids from before categories fall back to the tab's home.
  for (const collection of ['play', 'community', 'other-installed']) {
    assert.equal(restoredStoreLocation({ tab: 'browse', collection }).collection, null)
  }
  // The Apps and Games tabs remember a known category, nothing else.
  assert.equal(restoredStoreLocation({ tab: 'games', category: 'music' }).category, 'music')
  assert.equal(restoredStoreLocation({ tab: 'apps', category: 'update' }).category, 'all')
  assert.equal(restoredStoreLocation({ tab: 'apps', collection: 'top-rated' }).collection, 'top-rated')
  for (const collection of ['picks', 'arrivals', 'top-rated', 'updated', 'trending', 'action', 'developer']) {
    assert.equal(restoredStoreLocation({ tab: 'browse', collection }).collection, collection)
  }
})

const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'content-type': 'application/json' },
})
const deferred = () => {
  let resolve
  const promise = new Promise(finish => { resolve = finish })
  return { promise, resolve }
}

// Flush React and actual task queues until the observable contract completes.
// A timeout is a failure bound, not an assumed network/ownership duration.
async function until(condition, description = 'Store completion') {
  const deadline = Date.now() + 5000
  while (!condition()) {
    assert.ok(Date.now() < deadline, `Timed out waiting for ${description}`)
    await act(async () => { await new Promise(resolve => setImmediate(resolve)) })
  }
}

// `respond` hears the Store's read of its own apps as 'official-apps'.
async function mountStore(nav, respond = () => undefined, storage, saved = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.test/', pretendToBeVisual: true })
  for (const [key, value] of Object.entries({ ...SAVED_OFFICIAL_APPS, ...saved })) dom.window.localStorage.setItem(key, value)
  const old = {
    window: globalThis.window, document: globalThis.document, HTMLElement: globalThis.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT, fetch: globalThis.fetch,
    ResizeObserver: globalThis.ResizeObserver,
  }
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  dom.window.ResizeObserver = globalThis.ResizeObserver
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}
  dom.window.matchMedia = () => ({
    matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {},
  })
  dom.window.mobius = { signal() {}, nav, storage }
  globalThis.fetch = async (url, options = {}) => {
    const path = isOfficialRead(String(url)) ? 'official-apps' : String(url)
    const response = respond(path, options)
    if (response !== undefined) return response
    if (path === '/api/apps/') return json([])
    if (path === 'official-apps') return json({ items: OFFICIAL_ROWS })
    if (path.startsWith('/api/community/apps?')) return json({ items: [] })
    return json({}, 404)
  }
  const frontend = process.env.MOBIUS_FRONTEND_NODE_MODULES
  const requireFromFrontend = createRequire(join(frontend, 'package.json'))
  const { rolldown } = await import(pathToFileURL(requireFromFrontend.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const build = await rolldown({
    input: join(here, '..', 'index.jsx'), platform: 'node', tsconfig: false,
    external: ['react', 'react/jsx-runtime'],
    resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
    transform: { jsx: 'react-jsx' },
  })
  const output = join(buildDir, `app-${Date.now()}-${Math.random().toString(36).slice(2)}.mjs`)
  await build.write({ file: output, format: 'es' })
  await build.close()
  const { default: App } = await import(pathToFileURL(output).href)
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => root.render(React.createElement(App, { appId: 39, token: 'tok' })))
  return {
    dom,
    async intent(intent) {
      await act(async () => dom.window.dispatchEvent(new dom.window.MessageEvent('message', {
        origin: dom.window.location.origin, source: dom.window.parent,
        data: { type: 'moebius:app-intent', intent },
      })))
    },
    async close() {
      await act(async () => root.unmount())
      Object.assign(globalThis, old)
      dom.window.close()
      await rm(buildDir, { recursive: true, force: true })
    },
  }
}

function fakeNav(location, { delayed = false } = {}) {
  const nav = {
    location,
    reports: [],
    opened: [],
    entries: [],
    setLocation(value) { nav.reports.push(value) },
    open(label, callbacks) {
      nav.opened.push(label)
      const result = deferred()
      const entry = {
        label, callbacks, outcome: result.promise, closed: false,
        own() { result.resolve({ status: 'owned' }) },
        reject() { result.resolve({ status: 'rejected' }) },
        close() { entry.closed = true; result.resolve({ status: 'cancelled' }) },
      }
      nav.entries.push(entry)
      if (!delayed) entry.own()
      return entry
    },
  }
  return nav
}

const selectedTab = dom => dom.window.document.querySelector('[role="tab"][aria-selected="true"]')?.id

test('the Store reopens a saved tab and filter and never reports Browse first', async () => {
  const nav = fakeNav({ tab: 'library', category: 'setup', query: '', collection: null, detail: null })
  const view = await mountStore(nav)
  try {
    await until(() => nav.reports.length > 0)
    assert.equal(selectedTab(view.dom), 'st-tab-library')
    assert.ok(nav.reports.every(place => place.tab === 'library'), JSON.stringify(nav.reports))
    assert.equal(nav.reports.at(-1).category, 'setup')

    await act(async () => view.dom.window.document.querySelector('#st-tab-browse').click())
    assert.equal(nav.reports.at(-1).tab, 'browse')
  } finally {
    await view.close()
  }
})

test('the Store reopens a saved detail page with a real Back entry', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', query: '', collection: null, detail: 'voice' })
  const view = await mountStore(nav)
  try {
    await until(() => nav.reports.at(-1)?.detail === 'voice')
    assert.deepEqual(nav.opened, ['app-store-detail'])
    assert.equal(nav.reports.at(-1).detail, 'voice')
    assert.equal(nav.reports.some(place => place.detail === null), false, JSON.stringify(nav.reports))
  } finally {
    await view.close()
  }
})

test('without the platform contract the Store starts at Browse as before', async () => {
  const nav = fakeNav(undefined)
  delete nav.setLocation
  const view = await mountStore(nav)
  try {
    assert.equal(selectedTab(view.dom), 'st-tab-browse')
    assert.deepEqual(nav.opened, [])
  } finally {
    await view.close()
  }
})

test('delayed collection ownership precedes detail ownership and Back unwinds both levels', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', collection: 'picks', detail: 'voice' }, { delayed: true })
  const view = await mountStore(nav)
  try {
    await until(() => nav.entries.length === 1, 'collection request')
    assert.deepEqual(nav.opened, ['app-store-collection'])
    assert.deepEqual(nav.reports, [])
    await act(async () => nav.entries[0].own())
    await until(() => nav.entries.length === 2, 'detail request')
    assert.equal(view.dom.window.document.querySelector('.st-collection-view .st-pagehead-title')?.textContent, 'Our picks')
    assert.deepEqual(nav.reports, [])
    await act(async () => nav.entries[1].own())
    await until(() => nav.reports.at(-1)?.detail === 'voice', 'full restore')
    assert.ok(nav.reports.every(place => place.collection === 'picks' && place.detail === 'voice'))
    await act(async () => nav.entries[1].callbacks.onBack())
    assert.equal(nav.reports.at(-1).detail, null)
    assert.equal(nav.reports.at(-1).collection, 'picks')
    assert.equal(view.dom.window.document.querySelector('.st-collection-view .st-pagehead-title')?.textContent, 'Our picks')
    await act(async () => nav.entries[0].callbacks.onBack())
    assert.equal(nav.reports.at(-1).collection, null)
  } finally { await view.close() }
})

test('a missing detail falls back only after remote registry hydration finishes', async () => {
  const registry = deferred()
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'gone', collection: 'nonexistent' })
  const view = await mountStore(nav, path => path === 'official-apps'
    ? registry.promise : undefined)
  try {
    assert.deepEqual(nav.reports, [])
    await act(async () => registry.resolve(json({ items: OFFICIAL_ROWS })))
    await until(() => nav.reports.length > 0)
    assert.deepEqual(nav.opened, [])
    assert.equal(nav.reports.at(-1).detail, null)
    assert.equal(nav.reports.at(-1).collection, null)
  } finally { await view.close() }
})

const communityRow = {
  id: 'beyond-page-one', name: 'Distant app', categories: ['Personal Finance'],
  latest_revision: { id: 'revision', manifest_url: 'https://example.test/distant/mobius.json', raw_base: 'https://example.test/distant/' },
  manifest: { id: 'distant', name: 'Distant app', version: '1.0.0', description: 'A shared app.' },
}

test('a community detail resolves by identity beyond the first catalog page', async () => {
  const target = deferred()
  let requested = false
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'community:beyond-page-one' })
  const view = await mountStore(nav, path => {
    if (path === '/api/community/apps/beyond-page-one') { requested = true; return target.promise }
    if (path.startsWith('/api/community/apps?')) return json({
      items: Array.from({ length: 24 }, (_, index) => ({ ...communityRow, id: `first-page-${index}` })),
      next_offset: 24,
    })
  })
  try {
    await until(() => requested, 'identity lookup')
    assert.deepEqual(nav.reports, [])
    await act(async () => target.resolve(json({ ...communityRow, manifest: { ...communityRow.manifest, store: { category: 'agent' } } })))
    await until(() => nav.reports.at(-1)?.detail === 'community:beyond-page-one')
    assert.deepEqual(nav.opened, ['app-store-detail'])
    assert.equal(nav.reports.at(-1).category, 'all')
    assert.equal(view.dom.window.document.querySelector('.st-dh [data-focus-return="category"]')?.textContent, 'Agent tools',
      'a page opened from a link shows the category the server sent')
    assert.equal(view.dom.window.document.querySelector('.st-dh-name')?.textContent, 'Distant app')
    assert.ok(nav.reports.every(place => place.detail === 'community:beyond-page-one'))
  } finally { await view.close() }
})

test('a removed community target completes with the list fallback', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'community:removed' })
  const view = await mountStore(nav)
  try {
    await until(() => nav.reports.length > 0)
    assert.deepEqual(nav.opened, [])
    assert.equal(nav.reports.at(-1).detail, null)
  } finally { await view.close() }
})

test('installed-only detail waits for its manifest hydration', async () => {
  const manifest = deferred()
  let requested = false
  const nav = fakeNav({ tab: 'library', category: 'setup', detail: 'other-installed-34' })
  const view = await mountStore(nav, path => {
    if (path === '/api/apps/') return json([{
      id: 34, slug: 'linked', name: 'Linked App', version: '1.0.0',
      manifest_url: 'https://example.test/linked#manifest-id=linked',
      source_manifest: { id: 'linked', url: 'https://example.test/linked/mobius.json' },
    }])
    if (path.startsWith('/api/proxy?') && path.includes('example.test')) { requested = true; return manifest.promise.then(value => json(value)) }
  })
  try {
    await until(() => requested, 'installed manifest lookup')
    assert.deepEqual(nav.reports, [])
    await act(async () => manifest.resolve({ id: 'linked', name: 'Hydrated app', version: '2.0.0' }))
    await until(() => nav.reports.at(-1)?.detail === 'other-installed-34')
    assert.deepEqual(nav.opened, ['app-store-detail'])
    assert.equal(view.dom.window.document.querySelector('.st-dh-name')?.textContent, 'Hydrated app')
  } finally { await view.close() }
})

test('a newer intent cancels pending collection ownership and never opens the stale detail', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', collection: 'picks', detail: 'voice' }, { delayed: true })
  const view = await mountStore(nav)
  try {
    await until(() => nav.entries.length === 1)
    await view.intent('updates')
    await until(() => nav.reports.at(-1)?.tab === 'library')
    assert.equal(nav.entries[0].closed, true)
    await act(async () => nav.entries[0].own())
    assert.deepEqual(nav.opened, ['app-store-collection'])
    assert.equal(nav.reports.at(-1).collection, null)
    assert.equal(nav.reports.at(-1).detail, null)
    assert.equal(nav.reports.at(-1).category, 'update')
  } finally { await view.close() }
})

test('a newer detail intent cancels stale ownership before opening its own entry', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'voice' }, { delayed: true })
  const view = await mountStore(nav)
  try {
    await until(() => nav.entries.length === 1)
    await view.intent('app:notes')
    await until(() => nav.entries.length === 2)
    assert.equal(nav.entries[0].closed, true)
    assert.deepEqual(nav.reports, [])
    await act(async () => nav.entries[1].own())
    await until(() => nav.reports.at(-1)?.detail === 'notes')
    assert.ok(nav.reports.every(place => place.detail === 'notes'))
  } finally { await view.close() }
})

test('superseding a community lookup aborts it and ignores a late response', async () => {
  const target = deferred()
  let signal
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'community:beyond-page-one' })
  const view = await mountStore(nav, (path, options) => {
    if (path === '/api/community/apps/beyond-page-one') { signal = options.signal; return target.promise }
  })
  try {
    await until(() => signal)
    await view.intent('updates')
    await until(() => nav.reports.at(-1)?.tab === 'library')
    assert.equal(signal.aborted, true)
    await act(async () => target.resolve(json(communityRow)))
    assert.deepEqual(nav.opened, [])
    assert.equal(nav.reports.at(-1).detail, null)
  } finally { await view.close() }
})

test('unmount closes pending restored ownership without reporting an incomplete place', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'voice' }, { delayed: true })
  const view = await mountStore(nav)
  try { await until(() => nav.entries.length === 1) }
  finally { await view.close() }
  assert.equal(nav.entries[0].closed, true)
  assert.deepEqual(nav.reports, [])
})

for (const collection of [null, 'picks']) {
  test(`refused detail ownership ${collection ? 'leaves the collection visible and finishes' : 'preserves the saved place'}`, async () => {
    const nav = fakeNav({ tab: 'browse', collection, detail: 'voice' }, { delayed: true })
    const view = await mountStore(nav)
    try {
      await until(() => nav.entries.length === 1)
      if (collection) {
        await act(async () => nav.entries[0].own())
        await until(() => nav.entries.length === 2)
      }
      await act(async () => nav.entries.at(-1).reject())
      if (!collection) assert.deepEqual(nav.reports, [])
      else assert.equal(nav.reports.at(-1)?.collection, 'picks')
      await act(async () => view.dom.window.document.querySelector('.st-brand-name')
        .dispatchEvent(new view.dom.window.Event('pointerdown', { bubbles: true })))
      assert.equal(nav.reports.at(-1).collection, collection)
      if (collection) assert.equal(nav.entries[0].closed, false)
    } finally { await view.close() }
  })
}

test('Updates intent closes an owned detail and collection before showing Library', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', collection: 'picks', detail: 'voice' })
  const view = await mountStore(nav)
  try {
    await until(() => nav.reports.at(-1)?.detail === 'voice')
    await view.intent('updates')
    await until(() => nav.reports.at(-1)?.tab === 'library')
    assert.ok(nav.entries.every(entry => entry.closed))
    assert.equal(selectedTab(view.dom), 'st-tab-library')
    assert.equal(nav.reports.at(-1).detail, null)
    assert.equal(nav.reports.at(-1).collection, null)
    assert.equal(nav.reports.at(-1).category, 'update')
  } finally { await view.close() }
})

test('an app intent whose manifest is unavailable searches for the named app without a stranded detail', async () => {
  const nav = fakeNav({ tab: 'library', category: 'setup' })
  const view = await mountStore(nav, path => path.startsWith('/api/community/apps?')
    ? json({ items: [{ ...communityRow, id: 'network-app', name: 'Network app', manifest: null }] }) : undefined)
  try {
    await until(() => nav.reports.at(-1)?.tab === 'library')
    // Discover loads the community listings.
    await act(async () => view.dom.window.document.querySelector('#st-tab-apps').click())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    await view.intent('app:community:network-app')
    await until(() => nav.reports.at(-1)?.query === 'Network app')
    assert.equal(selectedTab(view.dom), undefined)
    assert.deepEqual(nav.opened, [])
    assert.equal(nav.reports.at(-1).detail, null)
  } finally { await view.close() }
})


test('an app intent retargets an owned detail without replacing its Back entry', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'voice' })
  const view = await mountStore(nav)
  try {
    await until(() => nav.reports.at(-1)?.detail === 'voice')
    await view.intent('app:notes')
    await until(() => nav.reports.at(-1)?.detail === 'notes')
    assert.deepEqual(nav.opened, ['app-store-detail'])
    assert.equal(nav.entries[0].closed, false)
    await act(async () => nav.entries[0].callbacks.onBack())
    assert.equal(nav.reports.at(-1).detail, null)
    await act(async () => nav.entries[0].callbacks.onForward())
    assert.equal(nav.reports.at(-1).detail, 'notes')
  } finally { await view.close() }
})

test('saved scalars are visible and reported before registry hydration', async () => {
  const registry = deferred()
  const nav = fakeNav({ tab: 'library', category: 'setup', query: 'voice' })
  const view = await mountStore(nav, path => path === 'official-apps' ? registry.promise : undefined)
  try {
    assert.equal(selectedTab(view.dom), 'st-tab-library')
    assert.equal(nav.reports.at(-1)?.category, 'setup')
    assert.equal(nav.reports.at(-1)?.query, 'voice')
  } finally { registry.resolve(json({ items: OFFICIAL_ROWS })); await view.close() }
})

test('owner tab selection cancels a destination waiting for the registry', async () => {
  const registry = deferred()
  const nav = fakeNav({ tab: 'library', category: 'setup', detail: 'gone' })
  const view = await mountStore(nav, path => path === 'official-apps' ? registry.promise : undefined)
  try {
    // Publish lives under Library's Your apps.
    await act(async () => view.dom.window.document.querySelector('[data-library-tab="yours"]').click())
    await act(async () => view.dom.window.document.querySelector('.st-upload-btn').click())
    await act(async () => registry.resolve(json({ items: OFFICIAL_ROWS })))
    await until(() => nav.reports.length > 0)
    assert.equal(selectedTab(view.dom), 'st-tab-library')
    assert.match(view.dom.window.document.querySelector('.st-publish-heading')?.textContent || '', /Publish an app/)
    assert.equal(nav.reports.at(-1).tab, 'library')
    assert.equal(nav.reports.at(-1).category, 'yours')
    assert.deepEqual(nav.opened, ['app-store-publish'], 'only publishing\'s own Back step opens; the stale detail never does')
  } finally { await view.close() }
})

test('opening a card cancels a slow community restore without closing the owner entry', async () => {
  const target = deferred()
  let signal
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'community:beyond-page-one' })
  const view = await mountStore(nav, (path, options) => {
    if (path === '/api/community/apps/beyond-page-one') { signal = options.signal; return target.promise }
  })
  try {
    await until(() => signal)
    await act(async () => view.dom.window.document.querySelector('[aria-label="Pages — open details"]').click())
    const ownerEntry = nav.entries.at(-1)
    await act(async () => target.resolve(json(communityRow)))
    await until(() => nav.reports.length > 0)
    assert.equal(signal.aborted, true)
    assert.equal(ownerEntry.closed, false)
    assert.equal(nav.reports.at(-1).detail, 'pages')
    assert.deepEqual(nav.opened, ['app-store-detail'])
  } finally { await view.close() }
})

for (const restored of [false, true]) {
  test(`a ${restored ? 'restored detail' : 'shell app intent'} waits for installed identity, not registry hydration`, async () => {
    const registry = deferred(), apps = deferred()
    const nav = fakeNav(restored ? { tab: 'browse', detail: 'voice' } : undefined)
    const view = await mountStore(nav, path => path === 'official-apps' ? registry.promise
      : path === '/api/apps/' ? apps.promise : undefined)
    try {
      if (!restored) await view.intent('app:voice')
      assert.deepEqual(nav.opened, [])
      const source_manifest = { id: 'voice', url: 'https://raw.githubusercontent.com/mobius-os/app-voice/main/mobius.json' }
      await act(async () => apps.resolve(json([{ id: 12, slug: 'voice', source_manifest }])))
      await until(() => nav.reports.at(-1)?.detail === 'voice')
      assert.deepEqual(nav.opened, ['app-store-detail'])
      assert.ok(view.dom.window.document.querySelector('.st-detail-action-skeleton'),
        'restoration is not blocked by startup checks, but the stale action is not shown')
    } finally { registry.resolve(json({ items: OFFICIAL_ROWS })); apps.resolve(json([])); await view.close() }
  })
}

test('an installed alias restores its current registry representative and reports the canonical id', async () => {
  const nav = fakeNav({ tab: 'library', category: 'all', detail: 'other-installed-34' })
  const view = await mountStore(nav, path => {
    if (path === '/api/apps/') return json([{
      id: 34, slug: 'linked', name: 'Linked App', version: '1.0.0',
      manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-linked/main#manifest-id=linked',
      source_manifest: { id: 'linked', url: 'https://raw.githubusercontent.com/mobius-os/app-linked/main/mobius.json' },
    }])
    if (path === 'official-apps') return json({ items: [...OFFICIAL_ROWS, officialRow({ id: 'linked', name: 'Linked App' })] })
    if (path.startsWith('/api/proxy?') && path.includes('app-linked')) return json({
      id: 'linked', name: 'Linked App', version: '1.0.0',
    })
  })
  try {
    await until(() => nav.reports.length > 0)
    assert.equal(view.dom.window.document.querySelector('.st-dh-name')?.textContent, 'Linked App')
    assert.equal(nav.reports.at(-1).detail, 'linked')
    await act(async () => nav.entries[0].callbacks.onBack())
    await view.intent('app:other-installed-34')
    await until(() => nav.reports.at(-1)?.detail === 'linked')
    assert.equal(nav.entries.length, 2)
    assert.equal(nav.entries[1].closed, false)
  } finally { await view.close() }
})

test('a loaded community detail survives an unavailable identity endpoint without a refetch', async () => {
  const registry = deferred()
  let identityRequests = 0
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'community:beyond-page-one' })
  const view = await mountStore(nav, path => {
    if (path === 'official-apps') return registry.promise
    if (path.startsWith('/api/community/apps?')) return json({ items: [communityRow] })
    if (path === '/api/community/apps/beyond-page-one') { identityRequests++; return json({}, 503) }
  })
  try {
    await act(async () => registry.resolve(json({ items: OFFICIAL_ROWS })))
    await until(() => nav.reports.length > 0)
    assert.equal(identityRequests, 0)
    assert.equal(nav.reports.at(-1).detail, 'community:beyond-page-one')
  } finally { await view.close() }
})

test('owner card selection cancels pending restored ownership before opening its own entry', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'voice' }, { delayed: true })
  const view = await mountStore(nav)
  try {
    await until(() => nav.entries.length === 1)
    await act(async () => view.dom.window.document.querySelector('[aria-label="Notes — open details"]').click())
    assert.equal(nav.entries.length, 2)
    assert.equal(nav.entries[0].closed, true)
    assert.equal(nav.entries[1].closed, false)
    await act(async () => { nav.entries[0].own(); nav.entries[1].own() })
    await until(() => nav.reports.at(-1)?.detail === 'notes')
    assert.equal(nav.entries[1].closed, false)
    assert.equal(nav.reports.some(place => place.detail === 'voice'), false)
  } finally { await view.close() }
})

test('collection Back cancels a pending detail without undoing owned history', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', collection: 'picks', detail: 'voice' }, { delayed: true })
  const view = await mountStore(nav)
  try {
    await until(() => nav.entries.length === 1)
    await act(async () => nav.entries[0].own())
    await until(() => nav.entries.length === 2)
    await act(async () => nav.entries[0].callbacks.onBack())
    await act(async () => nav.entries[1].own())
    await until(() => nav.reports.length > 0)
    assert.equal(nav.entries[0].closed, false)
    assert.equal(nav.entries[1].closed, true)
    assert.equal(nav.reports.at(-1).collection, null)
    assert.equal(nav.reports.at(-1).detail, null)
  } finally { await view.close() }
})

test('a saved Browse query is visible and can be cleared in one click', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', query: 'voice' })
  const view = await mountStore(nav)
  try {
    assert.equal(view.dom.window.document.querySelector('#st-catalog-search')?.value, 'voice')
    await act(async () => view.dom.window.document.querySelector('.st-search-clear').click())
    assert.equal(nav.reports.at(-1).query, '')
  } finally { await view.close() }
})

test('Browse never retains a Library-only filter', async () => {
  const nav = fakeNav({ tab: 'library', category: 'setup' })
  const view = await mountStore(nav)
  try {
    await act(async () => view.dom.window.document.querySelector('#st-tab-browse').click())
    assert.equal(nav.reports.at(-1).category, 'all')
    assert.equal(restoredStoreLocation({ tab: 'browse', category: 'update' }).category, 'all')
  } finally { await view.close() }
})

test('a saved collection opens without waiting for registry or installed data', async () => {
  const registry = deferred()
  const apps = deferred()
  const nav = fakeNav({ tab: 'browse', category: 'all', collection: 'picks' })
  const view = await mountStore(nav, path => path === 'official-apps' ? registry.promise
    : path === '/api/apps/' ? apps.promise : undefined)
  try {
    assert.deepEqual(nav.opened, ['app-store-collection'])
    assert.equal(nav.reports.at(-1)?.collection, 'picks')
  } finally {
    registry.resolve(json({ items: OFFICIAL_ROWS })); apps.resolve(json([]))
    await view.close()
  }
})

test('a transient community lookup failure preserves the saved detail until owner navigation', async () => {
  const lookup = deferred()
  let requested = false
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'community:beyond-page-one' })
  const view = await mountStore(nav, path => {
    if (path === '/api/community/apps/beyond-page-one') { requested = true; return lookup.promise }
  })
  try {
    await until(() => requested)
    await act(async () => lookup.resolve(json({}, 503)))
    assert.deepEqual(nav.reports, [])
    await act(async () => view.dom.window.document.querySelector('#st-tab-library').click())
    assert.equal(nav.reports.at(-1).tab, 'library')
  } finally { await view.close() }
})

test('community dot segments are not restored as app identities', () => {
  for (const detail of ['community:.', 'community:..']) {
    assert.equal(restoredStoreLocation({ tab: 'browse', detail }).detail, null)
  }
})

test('an oversized reported target is skipped, never truncated or sent above 4 KiB', () => {
  assert.equal(storeLocation({ tab: 'browse', detailId: 'x'.repeat(4096) }), null)
  assert.equal(storeLocation({ tab: 'browse', detailId: '😀'.repeat(1024) }), null)
  const detailId = 'x'.repeat(3900)
  assert.equal(storeLocation({ tab: 'browse', detailId }).detail, detailId)
})

test('the search label never includes the separate Clear search button', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', query: 'voice' })
  const view = await mountStore(nav)
  const doc = view.dom.window.document
  try {
    const input = doc.querySelector('#st-catalog-search')
    const clear = doc.querySelector('button[aria-label="Clear search"]')
    assert.equal(input.value, 'voice')
    assert.equal(input.labels.length, 1)
    assert.equal(input.labels[0].textContent.trim(), 'Search apps and games')
    assert.ok(clear && !input.labels[0].contains(clear), 'Clear is its own labelled control')
    await act(async () => clear.focus())
    await act(async () => clear.click())
    assert.equal(input.value, '')
    assert.ok(doc.activeElement === input, 'clearing returns keyboard focus to the field')
    assert.equal(input.labels[0].textContent.trim(), 'Search apps and games')
    assert.equal(doc.querySelector('button[aria-label="Clear search"]'), null)
  } finally {
    await view.close()
  }
})

test('a mouse click on a desktop search suggestion lands in browsers that do not focus clicked buttons', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', query: 'voice' })
  const view = await mountStore(nav)
  const { window } = view.dom
  const doc = window.document
  // Safari and macOS Firefox: mousedown blurs the field (relatedTarget null)
  // unless it was cancelled, and the button itself never takes focus.
  const clickWithoutFocus = async (button) => {
    await act(async () => {
      const press = new window.MouseEvent('mousedown', { bubbles: true, cancelable: true })
      if (button.dispatchEvent(press)) doc.activeElement?.blur()
    })
    await act(async () => button.click())
  }
  try {
    const input = doc.querySelector('#st-catalog-search')
    await act(async () => input.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, key: 'Enter' })))
    await act(async () => doc.querySelector('.st-search-clear').click())
    assert.ok(doc.activeElement === input)
    const recent = [...doc.querySelectorAll('.st-qdrop .st-qdrop-item')].find(item => item.textContent === 'voice')
    assert.ok(recent, 'the remembered search is offered')
    await clickWithoutFocus(recent)
    assert.equal(input.value, 'voice')
    assert.equal(nav.reports.at(-1).query, 'voice')

    await act(async () => doc.querySelector('.st-search-clear').click())
    await clickWithoutFocus(doc.querySelector('.st-qdrop .st-qdrop-x[aria-label="Remove voice"]'))
    assert.equal(doc.querySelector('.st-qdrop .st-qdrop-x'), null, 'the remove button removed its entry')
    assert.ok(doc.activeElement === input)
  } finally {
    await view.close()
  }
})

test('keyboard interaction in the search box cancels a pending restored detail', async () => {
  const lookup = deferred()
  let signal
  const nav = fakeNav({ tab: 'browse', category: 'all', query: 'voice', detail: 'community:beyond-page-one' })
  const view = await mountStore(nav, (path, options) => {
    if (path === '/api/community/apps/beyond-page-one') { signal = options.signal; return lookup.promise }
  })
  try {
    await until(() => signal)
    const input = view.dom.window.document.querySelector('#st-catalog-search')
    assert.ok(input)
    await act(async () => input.dispatchEvent(new view.dom.window.KeyboardEvent('keydown', { bubbles: true, key: 'ArrowLeft' })))
    assert.equal(signal.aborted, true)
    await act(async () => lookup.resolve(json(communityRow)))
    assert.equal(nav.reports.at(-1).query, 'voice')
    assert.equal(nav.reports.at(-1).detail, null)
    assert.deepEqual(nav.opened, [])
  } finally { await view.close() }
})

test('a Library tab cancels a pending restored detail before switching tabs', async () => {
  const lookup = deferred()
  let signal
  const nav = fakeNav({ tab: 'library', category: 'all', detail: 'community:beyond-page-one' })
  const view = await mountStore(nav, (path, options) => {
    if (path === '/api/community/apps/beyond-page-one') { signal = options.signal; return lookup.promise }
  })
  try {
    await until(() => signal)
    const libraryTab = view.dom.window.document.querySelector('[data-library-tab="update"]')
    assert.ok(libraryTab)
    await act(async () => libraryTab.click())
    assert.equal(signal.aborted, true)
    await act(async () => lookup.resolve(json(communityRow)))
    assert.equal(nav.reports.at(-1).category, 'update')
    assert.equal(nav.reports.at(-1).detail, null)
    assert.deepEqual(nav.opened, [])
  } finally { await view.close() }
})

test('a pointer interaction without its own navigation handler still cancels restoration', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'voice' }, { delayed: true })
  const view = await mountStore(nav)
  try {
    await until(() => nav.entries.length === 1)
    await act(async () => view.dom.window.document.querySelector('.st-brand-name')
      .dispatchEvent(new view.dom.window.Event('pointerdown', { bubbles: true })))
    assert.equal(nav.entries[0].closed, true)
    await act(async () => nav.entries[0].own())
    assert.equal(nav.reports.at(-1).detail, null)
    assert.equal(nav.reports.some(place => place.detail === 'voice'), false)
  } finally { await view.close() }
})

test('superseding an intent that reuses an owner detail never closes the owner entry', async () => {
  const registry = deferred()
  const nav = fakeNav(undefined, { delayed: true })
  const view = await mountStore(nav, path => path === 'official-apps' ? registry.promise : undefined)
  try {
    await until(() => view.dom.window.document.querySelector('[aria-label="Pages — open details"]'))
    await act(async () => view.dom.window.document.querySelector('[aria-label="Pages — open details"]').click())
    const ownerEntry = nav.entries[0]
    await view.intent('app:notes')
    assert.equal(nav.entries.length, 1)
    await view.intent('app:gone')
    assert.equal(ownerEntry.closed, false)
    await act(async () => ownerEntry.own())
    assert.equal(view.dom.window.document.querySelector('.st-dh-name')?.textContent, 'Notes')
    await act(async () => registry.resolve(json({ items: OFFICIAL_ROWS })))
    await until(() => nav.reports.at(-1)?.detail === 'notes')
    assert.equal(ownerEntry.closed, false)
  } finally {
    registry.resolve(json({ items: OFFICIAL_ROWS }))
    await view.close()
  }
})

test('an installed-list failure preserves a saved installed alias until background recovery', async () => {
  const apps = deferred()
  let recovered = false
  const nav = fakeNav({ tab: 'library', category: 'all', detail: 'other-installed-34' })
  const view = await mountStore(nav, path => {
    if (path === '/api/apps/') return recovered ? json([{
      id: 34, slug: 'linked', name: 'Linked App', version: '1.0.0',
      manifest_url: 'https://example.test/linked#manifest-id=linked',
      source_manifest: { id: 'linked', url: 'https://example.test/linked/mobius.json' },
    }]) : apps.promise
    if (path.startsWith('/api/proxy?') && path.includes('example.test')) return json({
      id: 'linked', name: 'Linked App', version: '1.0.0',
    })
  })
  try {
    await act(async () => apps.resolve(json({}, 503)))
    await until(() => view.dom.window.document.querySelector('.st-notice.is-warning'))
    assert.deepEqual(nav.reports, [])
    recovered = true
    await act(async () => view.dom.window.dispatchEvent(new view.dom.window.Event('focus')))
    await until(() => nav.reports.at(-1)?.detail === 'other-installed-34')
    assert.ok(nav.reports.every(place => place.detail === 'other-installed-34'))
  } finally { await view.close() }
})

for (const collection of [null, 'picks']) {
  test(`a listing without its details ${collection ? 'leaves the collection visible' : 'preserves the saved place'}`, async () => {
    // An entry with no category waits under More apps in the Apps tab.
    const nav = fakeNav({ tab: 'apps', category: 'all', collection, detail: 'community:network-app' })
    const view = await mountStore(nav, path => path.startsWith('/api/community/apps')
      ? path.includes('?') ? json({ items: [{ ...communityRow, id: 'network-app', name: 'Network app', manifest: null }] }) : json({}, 503)
      : undefined)
    try {
      await until(() => collection ? nav.reports.at(-1)?.collection === collection
        : view.dom.window.document.querySelector('.st-card.is-loading-card'))
      if (collection) assert.equal(nav.reports.at(-1)?.collection, collection)
      else assert.deepEqual(nav.reports, [])
      assert.deepEqual(nav.opened, collection ? ['app-store-collection'] : [])
      await act(async () => view.dom.window.document.querySelector('#st-tab-library').click())
      assert.equal(nav.reports.at(-1).detail, null)
    } finally { await view.close() }
  })
}

for (const row of [{ ...communityRow, manifest: null }, {}]) {
  test(`an incomplete community response preserves the saved target (${row.id || 'malformed'})`, async () => {
    const lookup = deferred()
    let requested = false
    const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'community:beyond-page-one' })
    const view = await mountStore(nav, path => {
      if (path === '/api/community/apps/beyond-page-one') { requested = true; return lookup.promise }
    })
    try {
      await until(() => requested)
      await act(async () => lookup.resolve(json(row)))
      assert.deepEqual(nav.reports, [])
      await act(async () => view.dom.window.document.querySelector('#st-tab-library').click())
      assert.equal(nav.reports.at(-1).detail, null)
    } finally { await view.close() }
  })
}

test('a registry failure cannot establish that a saved target is missing', async () => {
  const registry = deferred()
  const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'remote-target' })
  const view = await mountStore(nav, path => path === 'official-apps' ? registry.promise : undefined)
  try {
    await act(async () => registry.resolve(json({}, 404)))
    assert.deepEqual(nav.reports, [])
    await act(async () => view.dom.window.document.querySelector('#st-tab-library').click())
    assert.equal(nav.reports.at(-1).tab, 'library')
  } finally { await view.close() }
})

test('opening an oversized community detail does not report a replacement bookmark', async () => {
  // A listing without a category is reachable under More apps in the Apps tab.
  const nav = fakeNav({ tab: 'apps', category: 'all' })
  const view = await mountStore(nav, path => path.startsWith('/api/community/apps?')
    ? json({ items: [{ ...communityRow, id: 'x'.repeat(4096) }] }) : undefined)
  try {
    await until(() => view.dom.window.document.querySelector('[aria-label="Distant app — open details"]'))
    const reportsBefore = nav.reports.length
    await act(async () => view.dom.window.document.querySelector('[aria-label="Distant app — open details"]').click())
    assert.equal(view.dom.window.document.querySelector('.st-dh-name')?.textContent, 'Distant app')
    assert.equal(nav.reports.length, reportsBefore)
  } finally { await view.close() }
})

test('detail host Back cancels a waiting app intent', async () => {
  const registry = deferred()
  const nav = fakeNav({ tab: 'browse', detail: 'voice' })
  const view = await mountStore(nav, path => path === 'official-apps' ? registry.promise : undefined)
  try {
    await until(() => nav.reports.at(-1)?.detail === 'voice')
    await view.intent('app:remote-target')
    await act(async () => nav.entries[0].callbacks.onBack())
    assert.equal(nav.reports.at(-1).detail, null)
    await act(async () => registry.resolve(json({ items: [...OFFICIAL_ROWS, officialRow({ id: 'remote-target', name: 'Remote' })] })))
    assert.deepEqual(nav.opened, ['app-store-detail'])
  } finally { registry.resolve(json({ items: OFFICIAL_ROWS })); await view.close() }
})

// The copy this device kept is only a first-paint placeholder: the registry's
// answer replaces it in place, also on an open app page.
const releaseMeta = dom => (dom.window.document.querySelector('.st-fine-version')?.textContent || '').replace(/^Version /, '')

test('an open official app page takes the registry\u2019s answer in place, and keeps the saved copy without one', async () => {
  for (const answer of [json({ items: [officialRow({ ...officialManifest('kanban'), version: '99.0.0' })] }), json({}, 503)]) {
    const registry = deferred()
    const nav = fakeNav({ tab: 'browse', category: 'all', detail: 'kanban' })
    const view = await mountStore(nav, path => path === 'official-apps' ? registry.promise : undefined)
    try {
      await until(() => releaseMeta(view.dom) === 'v1.0.0', 'the saved Kanban page')
      const version = answer.ok ? 'v99.0.0' : 'v1.0.0'
      await act(async () => { registry.resolve(answer); await new Promise(resolve => setTimeout(resolve, 30)) })
      await until(() => releaseMeta(view.dom) === version, 'the Kanban page after the answer')
      assert.equal(nav.opened.length, 1, 'the open app page updates without reopening')
    } finally { await view.close() }
  }
})

test('a creator portfolio keeps its Games filter across app details and host Back/Forward', async () => {
  const rows = ['world', 'tool'].map((name, i) => ({
    ...communityRow, id: `maker-${name}`, repository: `maker/${name}`, repository_url: `https://github.com/maker/${name}`,
    publisher: { kind: 'github', login: 'maker' },
    manifest: { id: name, name, version: '1.0.0', store: { category: i ? 'create' : 'worlds', tagline: name } },
    latest_revision: { ...communityRow.latest_revision,
      manifest_url: `https://raw.githubusercontent.com/maker/${name}/main/mobius.json`,
      raw_base: `https://raw.githubusercontent.com/maker/${name}/main/` },
  }))
  const nav = fakeNav({ tab: 'browse', category: 'all', collection: 'dev:maker' })
  const view = await mountStore(nav, path => path.startsWith('/api/community/apps?') ? json({ items: rows }) : undefined)
  try {
    const doc = view.dom.window.document
    await until(() => doc.querySelectorAll('.st-creator-card').length === 2, 'complete creator portfolio')
    await act(async () => [...doc.querySelectorAll('.st-creator-filters button')].find(b => b.textContent === 'Games').click())
    assert.equal(doc.querySelectorAll('.st-creator-card').length, 1)
    await act(async () => doc.querySelector('.st-creator-card').click())
    await until(() => doc.querySelector('.st-dh-name')?.textContent === 'world')
    await act(async () => nav.entries.at(-1).callbacks.onBack())
    assert.equal(doc.querySelectorAll('.st-creator-card').length, 1)
    assert.equal(doc.querySelector('.st-creator-filters button[aria-pressed="true"]')?.textContent, 'Games')
    await act(async () => nav.entries[0].callbacks.onBack())
    assert.equal(doc.querySelector('.st-creator'), null)
    await act(async () => nav.entries[0].callbacks.onForward())
    assert.equal(doc.querySelectorAll('.st-creator-card').length, 1)
    assert.equal(doc.querySelector('.st-creator-filters button[aria-pressed="true"]')?.textContent, 'Games')
  } finally { await view.close() }
})

test('Library opens on the last opened app, lists the rest, and reaches each app page from its menu', async () => {
  const respond = routedResponses()
  const view = await mountStore(fakeNav({ tab: 'library', category: 'home' }), (path, options) => {
    if (path === '/api/apps/') return json([
      { ...routedInstalled[0], last_opened_at: '2026-03-10T10:00:00Z' },
      { ...routedInstalled[1], last_opened_at: '2026-03-10T11:00:00Z' },
    ])
    if (path.startsWith('/api/apps/12/update-check')) return json({ update_available: false, pending_update_state: 'none' })
    // Only the checked manifest says what Voice adds to chats.
    if (path === '/api/apps/preview') return json({ capability_contract: {}, manifest: {
      id: 'voice', name: 'Voice', version: routedInstalled[0].version, contributes: { actions: [{ id: 'read', title: 'Read aloud', in: ['message'] }] },
    } })
    return respond(path, options)
  })
  const window = view.dom.window
  const parent = window.parent
  try {
    const doc = window.document
    const hero = () => doc.querySelector('.st-lib-hero')
    await until(hero, 'the last opened app')
    assert.match(hero().textContent, /Last opened[\s\S]*Maps/)
    const rows = () => [...doc.querySelectorAll('[data-lib-app]')]
    await until(() => /Update ready/.test(rows()[0]?.textContent), 'the waiting update')
    assert.deepEqual(rows().map(row => row.dataset.libApp), ['voice'], 'the cover is not repeated in the list while it is up to date')

    const opens = []
    window.parent = { postMessage: message => { if (message.type === 'moebius:open-app') opens.push(message.appId) } }
    await act(async () => hero().querySelector('button[aria-label="Open Maps"]').click())
    await act(async () => rows()[0].querySelector('.st-lib-row-open').click())
    assert.deepEqual(opens, [12, 11], 'a tap opens the app, also while its update waits')
    window.parent = parent

    await act(async () => rows()[0].querySelector('.st-rowmenu-btn').click())
    await act(async () => doc.querySelector('[aria-label="Voice page in Library"]').click())
    assert.equal(doc.querySelector('.st-lib-app .st-dh-name')?.textContent, 'Voice')
    assert.ok(!hero(), 'the app page has no cover of another app')
    await until(() => doc.querySelector('.st-lib-app .st-missing'), 'the part this Möbius cannot show')
    assert.match(doc.querySelector('.st-missing').textContent, /“Read aloud” needs a newer Möbius/)
    await act(async () => doc.querySelector('.st-lib-app .st-backlink').click())
    assert.ok(hero())
  } finally { window.parent = parent; await view.close() }
})

test('a personal collection adds installed apps and games together without losing its other members', async () => {
  const entries = [
    { id: 'brick-jump', name: 'Brick Jump', category: 'action' },
    { id: 'drift-city', name: 'Drift City', category: 'racing' },
    { id: 'field-notes', name: 'Field Notes', category: 'productivity' },
    { id: 'rune-trail', name: 'Rune Trail', category: 'adventure' },
  ]
  const url = id => `https://raw.githubusercontent.com/mobius-os/app-${id}/main/mobius.json`
  const catalog = [...entries, { id: 'not-installed', name: 'Not Installed', category: 'action' }].map(officialRow)
  const installed = [routedInstalled[0], ...entries.map((game, i) => ({
    id: 21 + i, slug: game.id, name: game.name, version: '1.0.0',
    source_manifest: { id: game.id, url: url(game.id) },
  }))]
  let saved = [{ id: 'own:weekend', name: 'Weekend', items: ['voice', 'rune-trail'] }]
  const otherCollection = { id: 'own:other', name: 'Other', items: ['voice'] }
  const writes = []
  const attempts = []
  let version = 'v1'
  const storage = {
    get: async () => null,
    getWithVersion: async key => key === 'library-collections.json' ? { value: saved, version } : null,
    durableWrite: async (key, value, options) => {
      if (key !== 'library-collections.json') return
      assert.equal(options.ifMatch, version)
      attempts.push(version)
      if (version === 'v1') {
        // Another device adds one of the selected games and a separate collection
        // after the read. The retried edit must preserve both.
        saved = [{ ...saved[0], items: [...saved[0].items, 'brick-jump'] }, otherCollection]
        version = 'v2'
        throw Object.assign(new Error('Collection changed'), { code: 'conflict' })
      }
      writes.push(value)
      saved = value
      version = 'v3'
    },
  }
  const respond = path => {
    if (path === '/api/apps/') return json(installed)
    if (path === 'official-apps') return json({ items: [...OFFICIAL_ROWS, ...catalog] })
    return undefined
  }
  const mountLibrary = () => mountStore(fakeNav({ tab: 'library', category: 'home' }), respond, storage)
  let view = await mountLibrary()
  try {
    let doc = view.dom.window.document
    const namedButton = name => [...doc.querySelectorAll('button')].find(button => button.textContent.trim() === name)
    const openCollection = async name => {
      const tile = () => [...doc.querySelectorAll('.st-lib-tile')].find(button => button.querySelector('.st-lib-tile-name').textContent === name)
      await until(tile, name)
      await act(async () => tile().click())
    }
    await openCollection('Weekend')
    await act(async () => namedButton('Add apps').click())
    const choices = () => [...doc.querySelectorAll('input[type="checkbox"]')].map(input => input.labels[0].textContent.trim())
    assert.deepEqual(choices(), ['Brick Jump', 'Drift City', 'Field Notes'], 'only installed apps and games not already in this collection are offered')
    assert.ok(namedButton('Add selected apps').disabled)
    await act(async () => doc.querySelector('input[type="checkbox"]').click())
    await act(async () => namedButton('Cancel').click())
    assert.equal(doc.activeElement, namedButton('Add apps'))
    assert.deepEqual(writes, [], 'cancelling never saves')
    await act(async () => namedButton('Add apps').click())
    assert.equal(doc.querySelectorAll('input[type="checkbox"]:checked').length, 0)
    await act(async () => doc.querySelectorAll('input[type="checkbox"]').forEach(input => input.click()))
    await act(async () => namedButton('Add 3 apps').click())
    assert.deepEqual(attempts, ['v1', 'v2'])
    assert.deepEqual(writes, [[
      { id: 'own:weekend', name: 'Weekend', items: ['voice', 'rune-trail', 'brick-jump', 'drift-city', 'field-notes'] },
      otherCollection,
    ]])
    assert.deepEqual([...doc.querySelectorAll('[data-lib-capsule]')].map(item => item.dataset.libCapsule), saved[0].items)

    await view.close()
    view = await mountLibrary()
    doc = view.dom.window.document
    await openCollection('Weekend')
    assert.deepEqual([...doc.querySelectorAll('[data-lib-capsule]')].map(item => item.dataset.libCapsule), saved[0].items)
    await act(async () => namedButton('Add apps').click())
    assert.match(doc.querySelector('#st-lib-picker-form').textContent, /No other installed apps/)
  } finally { await view.close() }
})

test('Library › Your apps is where Publish starts, without submitting anything', async () => {
  const nav = fakeNav(undefined)
  let publicWrites = 0
  const view = await mountStore(nav, (path, options) => {
    if (path === '/api/community/github-status') return json({ connected: true, login: 'owner-login' })
    if (path === '/api/community/identity') return json({ linked: true })
    if (path.startsWith('/api/community/publications?')) return json({ items: [], viewer: { handle: 'owner-handle' } })
    if (path.startsWith('/api/community/') && options.method === 'POST') { publicWrites++; return json({}) }
    return undefined
  })
  try {
    const doc = view.dom.window.document
    assert.equal(doc.querySelector('.st-publish-btn'), null, 'no header plus or Publish shortcut')
    assert.equal(doc.querySelector('.st-profile-bubble'), null, 'no profile button in the header')
    await act(async () => doc.querySelector('#st-tab-library').click())
    await act(async () => doc.querySelector('#st-libtab-yours').click())
    assert.equal(selectedTab(view.dom), 'st-tab-library', 'Your apps lives in Library')
    assert.equal(doc.querySelector('#st-libtab-yours')?.getAttribute('aria-selected'), 'true')
    assert.equal(doc.querySelector('.st-my-profile'), null, 'there is no separate profile page')
    assert.equal(nav.reports.at(-1).category, 'yours')
    const publish = [...doc.querySelectorAll('button')].find(b => b.textContent.trim() === 'Publish an app')
    assert.ok(publish, 'publishing is reachable from Your apps')
    assert.match(publish.closest('.st-libbar').textContent, /^\d+ published apps?Publish an app$/)
    assert.doesNotMatch(doc.querySelector('#st-library-panel').textContent, /Apps you publish to the Store/)
    await act(async () => publish.click())
    assert.match(doc.querySelector('.st-publish-heading')?.textContent || '', /Publish an app/)
    await act(async () => [...doc.querySelectorAll('button')].find(b => b.textContent.trim() === 'Your apps' && b.closest('.st-publish-heading')).click())
    assert.ok([...doc.querySelectorAll('button')].some(b => b.textContent.trim() === 'Publish an app'), 'back returns to Your apps')
    await act(async () => publish.isConnected ? publish.click() : [...doc.querySelectorAll('button')].find(b => b.textContent.trim() === 'Publish an app').click())
    const publishEntry = nav.entries.filter(entry => entry.label === 'app-store-publish').at(-1)
    await act(async () => publishEntry.callbacks.onBack())
    assert.doesNotMatch(doc.querySelector('.st-publish-heading')?.textContent || '', /Choose an app/, 'Back returns to Your apps')
    assert.equal(doc.querySelector('#st-libtab-yours')?.getAttribute('aria-selected'), 'true', 'Back stays in Library')
    assert.equal(publicWrites, 0, 'opening Your apps or the publishing picker is not public-action approval')
  } finally { await view.close() }
})

test('the notice about a review opens that app’s page from anywhere, also a second time', async () => {
  const nav = fakeNav({ tab: 'browse', category: 'all' })
  const view = await mountStore(nav, path => {
    if (path === '/api/apps/') return json([[42, 'Pocket List'], [43, 'Tide Clock']].map(([id, name]) => ({ id, slug: `app-${id}`, name, version: '1.0.0', local: true })))
    if (path.startsWith('/api/community/publications')) return json({ items: [42, 43].map(id => ({
      id: `pub_${id}`, local_app_id: `app:${id}:app-${id}`, status: 'rejected', community_app_id: `app_${id}`,
      review: { status: 'rejected', name: `App ${id}`, version: '1.0.0', commit_sha: `${id}`.repeat(20), note: `Reason ${id}` },
    })) })
    return undefined
  })
  const doc = view.dom.window.document
  const reason = () => doc.querySelector('.st-review-reason')?.textContent || ''
  try {
    for (const id of [42, 43, 43]) {
      await view.intent(`yours:${id}`)
      await until(() => reason().startsWith(`Reason ${id}`))
      assert.equal(selectedTab(view.dom), 'st-tab-library')
    }
    await act(async () => nav.entries.filter(entry => entry.label === 'app-store-publish').at(-1).callbacks.onBack())
    assert.equal(doc.querySelectorAll('.st-mine-row').length, 2, 'Back shows every published app')
    await view.intent('yours:99')
    await until(() => doc.querySelectorAll('.st-mine-row').length === 2)
  } finally { await view.close() }
})

test('the notice about a review shows the decision when Your apps is already open', async () => {
  let review = { status: 'in_review', version: '1.0.0', note: '' }
  const view = await mountStore(fakeNav({ tab: 'library', category: 'yours' }), path => {
    if (path === '/api/apps/') return json([{ id: 42, slug: 'pocket-list', name: 'Pocket List', version: '1.0.0', local: true }])
    if (path.startsWith('/api/community/publications')) return json({ items: [{
      id: 'pub_1', local_app_id: 'app:42:pocket-list', status: review.status, community_app_id: 'app_1', review,
    }] })
    return undefined
  })
  const text = () => view.dom.window.document.body.textContent
  try {
    await until(() => text().includes('Version 1.0.0 is in review'))
    review = { ...review, status: 'rejected', note: 'It does not start.' }
    await view.intent('yours')
    await until(() => text().includes('Version 1.0.0 was not approved'), 'the decision')
  } finally { await view.close() }
})

test('a saved Publish place from before reopens as Library › Your apps', async () => {
  const nav = fakeNav({ tab: 'publish', category: 'all', query: '', collection: null, detail: null })
  const view = await mountStore(nav)
  try {
    await until(() => nav.reports.length > 0)
    assert.equal(selectedTab(view.dom), 'st-tab-library')
    assert.equal(nav.reports.at(-1).tab, 'library')
    assert.equal(nav.reports.at(-1).category, 'yours')
  } finally { await view.close() }
})

test('a category replaces the tab title, and pressing the current tab returns to its page', async () => {
  const nav = fakeNav({ tab: 'apps', category: 'productivity', query: '', collection: null, detail: null })
  const view = await mountStore(nav)
  try {
    const doc = view.dom.window.document
    const titles = () => [...doc.querySelectorAll('#st-tabpanel h1')].map(h => h.textContent.trim())
    await until(() => nav.reports.length > 0)
    assert.equal(nav.reports.at(-1).category, 'productivity')
    assert.ok(!titles().includes('Apps'), `the category heading replaces the tab title: ${titles()}`)
    await act(async () => doc.querySelector('#st-tab-apps').click())
    assert.equal(nav.reports.at(-1).tab, 'apps')
    assert.equal(nav.reports.at(-1).category, 'all', 'pressing Apps again leaves the category')
    assert.ok(titles().includes('Apps'), 'back on the Apps page')
  } finally { await view.close() }
})

// A Store server with 200 apps and a category this Store release does not know.
const science = { id: 'science', kind: 'apps', title: 'Science', color: '#123456', description: 'Lab tools.' }
function manyApps() {
  const row = (id, name, category, handle) => ({ ...communityRow, id, name, publisher: { handle },
    manifest: { ...communityRow.manifest, id, name, store: { category } } })
  const listed = Array.from({ length: 200 }, (_, index) => row(`app-${index}`, `App ${index}`, 'games', 'someone'))
  listed[3] = row('early', 'Early Lab', 'science', 'ada')
  listed[150] = row('late', 'Late Lab', 'science', 'ada')
  listed[151] = row('other', 'Late Game', 'games', 'ada')
  return listed
}
function appsPage(path, listed, filters = true) {
  const params = new URL(path, 'https://store.test').searchParams
  const offset = Number(params.get('offset'))
  const limit = Number(params.get('limit'))
  const category = filters ? params.get('category') || '' : ''
  const rows = category ? listed.filter(app => app.manifest.store.category === category) : listed
  return json({ items: rows.slice(offset, offset + limit), next_offset: offset + limit < rows.length ? offset + limit : null,
    ...(filters ? { category } : {}), categories: [science] })
}

test('categories come from the Store server, and a category page lists its apps past the browse window', async () => {
  const listed = manyApps()
  for (const filters of [true, false]) {
    const view = await mountStore(fakeNav({ tab: 'browse', category: 'all' }),
      path => path.startsWith('/api/community/apps?') ? appsPage(path, listed, filters) : undefined)
    const doc = view.dom.window.document
    const button = label => [...doc.querySelectorAll('button')].find(entry => entry.textContent.includes(label))
    try {
      await until(() => button('Science'), 'the category only the server knows')
      await act(async () => button('Science').click())
      await until(() => doc.body.textContent.includes('Early Lab') && doc.querySelector('.st-pagehead-title')?.textContent === 'Science')
      if (filters) {
        await until(() => doc.body.textContent.includes('Late Lab'), 'an app past the browse window')
        assert.equal(button('Load more'), undefined, 'nothing in this category is left to load')
      } else {
        await act(async () => new Promise(resolve => setTimeout(resolve, 20)))
        assert.ok(!doc.body.textContent.includes('Late Lab'))
        assert.ok(button('Load more'), 'an older server keeps loading page by page')
      }
    } finally { await view.close() }
  }
})

test('a category page stays current past the browse window, and a creator opened from it can load more', async () => {
  const listed = manyApps()
  const view = await mountStore(fakeNav({ tab: 'browse', category: 'all' }), (path, options) => {
    if (path.startsWith('/api/community/apps?')) return appsPage(path, listed)
    if (path === '/api/community/identity') return json({ linked: true })
    if (path === '/api/community/apps/late/reviews') return json({ items: [] })
    if (path === '/api/community/apps/late/review' && options.method === 'PUT') {
      return json({ user_review: { stars: 4 }, rating_average: 4, rating_count: 1, review_eligibility: 'eligible' })
    }
    return undefined
  })
  listed.find(app => app.id === 'late').review_eligibility = 'eligible'
  const doc = view.dom.window.document
  const text = () => doc.body.textContent
  const button = label => [...doc.querySelectorAll('button')].find(entry => entry.textContent.includes(label))
  const open = name => doc.querySelector(`.st-card-open[aria-label="${name} — open details"]`)
  const click = async element => act(async () => element.click())
  try {
    await until(() => button('Science'))
    await click(button('Science'))
    await until(() => open('Late Lab'))

    await click(open('Late Lab'))
    await until(() => doc.querySelector('[aria-label="4 stars"]'))
    await click(doc.querySelector('[aria-label="4 stars"]'))
    await click(button('Post review'))
    await until(() => text().includes('1 rating'))
    await click(doc.querySelector('.st-backlink[aria-label="Back"]'))
    await click(open('Late Lab'))
    assert.ok(text().includes('1 rating'), 'the posted rating is still there')

    await click(doc.querySelector('[data-focus-return="developer"]'))
    assert.ok(!text().includes('Late Game'))
    while (button('Load more') && !text().includes('Late Game')) {
      await click(button('Load more'))
      await act(async () => new Promise(resolve => setTimeout(resolve, 5)))
    }
    assert.ok(text().includes('Late Game'), 'the rest of the creator’s apps can be loaded')
  } finally { await view.close() }
})

test('an app its creator withdrew leaves the open category', async () => {
  let listed = manyApps()
  const view = await mountStore(fakeNav({ tab: 'browse', category: 'all' }),
    path => path.startsWith('/api/community/apps?') ? appsPage(path, listed) : undefined)
  const doc = view.dom.window.document
  try {
    const science = () => [...doc.querySelectorAll('button')].find(entry => entry.textContent.includes('Science'))
    await until(science)
    await act(async () => science().click())
    await until(() => doc.body.textContent.includes('Late Lab'))
    listed = listed.filter(app => app.id !== 'late')
    await act(async () => view.dom.window.dispatchEvent(new view.dom.window.Event('focus')))
    await until(() => !doc.body.textContent.includes('Late Lab'), 'the refreshed category')
    assert.ok(doc.body.textContent.includes('Early Lab'))
  } finally { await view.close() }
})

test('the server’s categories are there from Library and after a reload', async () => {
  const respond = path => path.startsWith('/api/community/apps?') ? appsPage(path, manyApps()) : undefined
  let view = await mountStore(fakeNav({ tab: 'library', category: 'yours' }), respond)
  let saved
  try {
    await until(() => view.dom.window.localStorage.length, 'the categories a creator can choose')
    saved = { ...view.dom.window.localStorage }
  } finally { await view.close() }
  view = await mountStore(fakeNav({ tab: 'apps', category: 'science' }),
    path => path.startsWith('/api/community/apps?') ? json({}, 503) : undefined, undefined, saved)
  try {
    await until(() => view.dom.window.document.querySelector('.st-pagehead-title')?.textContent === 'Science', 'the category page without the server')
  } finally { await view.close() }
})

const routedInstalled = [
  { id: 11, slug: 'voice', name: 'Voice', version: '1.0.0',
    source_manifest: { id: 'voice', url: 'https://raw.githubusercontent.com/mobius-os/app-voice/main/mobius.json' } },
  { id: 12, slug: 'maps', name: 'Maps', version: '1.0.0',
    source_manifest: { id: 'maps', url: 'https://raw.githubusercontent.com/mobius-os/app-maps/main/mobius.json' } },
]

// Contribute's connection step is unfinished until its account is connected.
const setupInstalled = { id: 13, slug: 'contribute', name: 'Contribute', version: '2.0.0',
  source_manifest: { id: 'contribute', url: 'https://raw.githubusercontent.com/mobius-os/app-contribute/main/mobius.json' } }

function routedResponses({ conflict = false, setup = false, rejected = [], picked = [] } = {}) {
  return (path, options) => {
    if (path === '/api/apps/') return json(setup ? [...routedInstalled, setupInstalled] : routedInstalled)
    if (path.startsWith('/api/apps/13/update-check')) return json({ update_available: false, pending_update_state: 'none' })
    const refused = path.match(/^\/api\/apps\/(\d+)\/update-check/)?.[1]
    if (rejected.includes(Number(refused))) return json({ update_available: null, pending_update_state: 'none',
      candidate_rejected: { code: 'repository_moved', message: 'It moved to another repository.' } })
    if (path.startsWith('/api/apps/11/update-check')) return json({
      update_available: true, upstream_version: '2.0.0',
      pending_update_state: conflict ? 'needs_resolution' : 'none',
    })
    if (path.startsWith('/api/apps/12/update-check')) return json({
      update_available: true, upstream_version: '2.0.0',
      pending_update_state: 'none',
    })
    if (options.method === 'POST' && /install|conflict-resolver|update-batches/.test(path)) picked.push(path)
    return undefined
  }
}

// Needs you is a place under the Apps tab, named by its own heading.
const selectedLibraryTab = doc => {
  const tab = doc.querySelector('[data-library-tab][aria-selected="true"]')?.dataset.libraryTab
  const heading = [...doc.querySelectorAll('#st-library-panel h2')].some(node => node.textContent === 'Needs you')
  return tab === 'home' && heading ? 'needs' : tab
}
const highlighted = doc => doc.querySelector('[data-library-highlight]')?.dataset.libraryItem

test('browsing shows no update line: an update-only app looks like any installed app and opens its page', async () => {
  const nav = fakeNav({ tab: 'browse', query: 'Voice' })
  const view = await mountStore(nav, routedResponses())
  try {
    const doc = view.dom.window.document
    const open = () => doc.querySelector('.st-card-open[aria-label="Voice — open details"]')
    await until(open, 'Voice browse row')
    const card = open().closest('.st-card')
    assert.equal(card.querySelector('.st-library-status'), null, 'no "New Update Ready" while browsing')
    assert.ok(card.querySelector('.st-installed-dot'), 'the installed seal still shows')
    assert.equal(card.querySelector('.st-card-action'), null)
  } finally { await view.close() }
})

test('discovery attention status waits for host ownership and restores search on Back', async () => {
  const nav = fakeNav({ tab: 'browse', query: 'Voice' }, { delayed: true })
  const writes = []
  const view = await mountStore(nav, routedResponses({ rejected: [11], picked: writes }))
  try {
    const doc = view.dom.window.document
    doc.hasFocus = () => true
    const action = () => doc.querySelector('.st-card-open[aria-label^="Voice — Needs your attention"]')
    await until(action, 'Voice discovery status')
    const card = action().closest('.st-card')
    assert.equal(card.querySelector('.st-library-status').textContent, 'Needs your attention')
    assert.equal(card.querySelector('.st-card-action'), null)
    action().focus()
    await act(async () => action().click())
    const route = nav.entries.at(-1)
    assert.equal(route.label, 'app-store-library-highlight')
    assert.equal(nav.reports.at(-1).query, 'Voice')
    await act(async () => route.own())
    assert.equal(selectedLibraryTab(doc), 'needs')
    assert.equal(highlighted(doc), 'voice')
    assert.equal(doc.activeElement.dataset.libraryItem, 'voice')
    assert.equal(nav.reports.at(-1).highlight, 'voice')
    assert.equal(nav.reports.at(-1).query, '')
    await act(async () => route.callbacks.onBack())
    assert.equal(nav.reports.at(-1).query, 'Voice')
    assert.equal(nav.reports.at(-1).highlight, undefined)
    assert.equal(doc.activeElement, action())
    await act(async () => route.callbacks.onForward())
    assert.equal(highlighted(doc), 'voice')
    assert.deepEqual(writes, [], 'navigation does not submit or apply updates')
  } finally { await view.close() }
})

test('detail maintenance is a status link; Back returns to the same app page', async () => {
  const nav = fakeNav({ tab: 'browse', detail: 'contribute' })
  const view = await mountStore(nav, routedResponses({ setup: true }))
  try {
    const doc = view.dom.window.document
    const status = () => doc.querySelector('a.st-detail-status-link')
    await until(status, 'Contribute detail attention status')
    assert.equal(status().textContent, 'Needs your attention')
    await act(async () => status().click())
    assert.equal(selectedLibraryTab(doc), 'needs')
    assert.equal(highlighted(doc), 'contribute')
    assert.equal(nav.entries[0].closed, false, 'the detail entry remains beneath Library')
    await act(async () => doc.querySelector('.st-library-back').click())
    assert.equal(doc.querySelector('#st-detail-name')?.textContent, 'Contribute')
    assert.equal(nav.reports.at(-1).detail, 'contribute')
    assert.equal(nav.reports.at(-1).highlight, undefined)
  } finally { await view.close() }
})

test('an app page updates in place: its own button, no link away and no other page', async () => {
  const nav = fakeNav({ tab: 'browse', detail: 'voice' })
  const starts = []
  const respond = routedResponses({ conflict: true })
  const view = await mountStore(nav, (path, options) => {
    if (path === '/api/apps/conflict-resolver-batch') { starts.push(JSON.parse(options.body)); return json({ chat_id: 'resolver', started: true }) }
    return respond(path, options)
  })
  try {
    const doc = view.dom.window.document
    const button = () => doc.querySelector('.st-dh-acts .st-up-pill')
    await until(button, 'Voice update button')
    assert.equal(doc.querySelector('.st-dh-acts button.is-primary').textContent, 'Open', 'the app still opens while its update waits')
    assert.equal(doc.querySelector('a.st-detail-status-link'), null)
    await act(async () => button().click())
    await until(() => /Möbius is working on it/.test(doc.querySelector('.st-dh').textContent), 'Möbius took over')
    assert.deepEqual(starts, [{ app_ids: [11], resolution_policy: 'preserve_local' }])
    assert.equal(doc.querySelector('#st-detail-name')?.textContent, 'Voice', 'the page never changed')
    assert.equal(nav.reports.at(-1).detail, 'voice')
  } finally { await view.close() }
})

test('an inbound highlight and its saved location land on the exact current row', async () => {
  const nav = fakeNav({ tab: 'browse' })
  const view = await mountStore(nav, routedResponses())
  let saved
  try {
    await view.intent('highlight:voice')
    await until(() => highlighted(view.dom.window.document) === 'voice', 'inbound highlight')
    saved = nav.reports.at(-1)
    assert.equal(saved.category, 'update')
  } finally { await view.close() }

  // The app may need to switch to the attention tab if the check changed
  // while the frame was gone. Its row key, not its old index, is restored.
  const restored = await mountStore(fakeNav(saved), routedResponses({ rejected: [11] }))
  try {
    const doc = restored.dom.window.document
    await until(() => highlighted(doc) === 'voice', 'restored highlight')
    assert.equal(selectedLibraryTab(doc), 'needs')
  } finally { await restored.close() }
})

test('highlight is saved only for an unfiltered Library maintenance tab', () => {
  const base = { tab: 'library', category: 'needs', highlight: 'community:app_42' }
  assert.equal(restoredStoreLocation(storeLocation(base)).highlight, base.highlight)
  for (const invalid of [{ tab: 'browse' }, { category: 'installed' }, { query: 'voice' }, { highlight: 'other/app' }]) {
    const value = { ...base, ...invalid }
    assert.equal(storeLocation(value).highlight, undefined)
    assert.equal(restoredStoreLocation(value).highlight, undefined)
  }
})

test('Spotlight keeps Explore for an update-only app', async () => {
  const nav = fakeNav({ tab: 'browse' })
  const view = await mountStore(nav, routedResponses())
  try {
    const doc = view.dom.window.document
    await until(() => doc.querySelector('.st-spotlight-open[aria-label="Explore Voice"]'), 'Voice Explore')
    const spotlight = doc.querySelector('.st-spotlight-slide')
    assert.equal(spotlight.querySelector('.st-library-status'), null)
    assert.equal(spotlight.querySelector('.st-spotlight-route'), null)
  } finally { await view.close() }
})

test('Spotlight replaces Explore with clickable attention text and Back restores the selected slide', async () => {
  const nav = fakeNav({ tab: 'browse' })
  const view = await mountStore(nav, routedResponses({ rejected: [12] }))
  try {
    const doc = view.dom.window.document
    await until(() => doc.querySelector('.st-spotlight-pagination button[aria-label^="Show Maps"]'), 'Spotlight pagination')
    const mapSlide = doc.querySelector('.st-spotlight-pagination button[aria-label^="Show Maps"]')
    assert.ok(mapSlide, 'Maps is the non-first bundled slide')
    await act(async () => mapSlide.click())
    await until(() => doc.querySelector('.st-spotlight-route[aria-label^="Maps"]'), 'Maps attention route')
    const spotlight = doc.querySelector('.st-spotlight-slide')
    assert.equal(spotlight.querySelector('.st-library-status')?.textContent, 'Needs your attention')
    assert.equal(spotlight.querySelector('.st-spotlight-open'), null)
    await act(async () => spotlight.querySelector('.st-spotlight-route').click())
    assert.equal(highlighted(doc), 'maps')
    await act(async () => nav.entries.at(-1).callbacks.onBack())
    assert.ok(doc.querySelector('.st-spotlight-route[aria-label^="Maps"]'))
  } finally { await view.close() }
})

test('host Back cancels a Library highlight that still awaits ownership', async () => {
  const nav = fakeNav({ tab: 'browse', detail: 'contribute' }, { delayed: true })
  const view = await mountStore(nav, routedResponses({ setup: true }))
  try {
    const doc = view.dom.window.document
    await until(() => nav.entries.length === 1)
    await act(async () => nav.entries[0].own())
    await until(() => doc.querySelector('.st-detail-status-link'))
    await act(async () => doc.querySelector('.st-detail-status-link').click())
    const route = nav.entries.at(-1)
    assert.equal(route.label, 'app-store-library-highlight')
    await act(async () => nav.entries[0].callbacks.onBack())
    assert.equal(route.closed, true)
    await act(async () => route.own())
    assert.equal(highlighted(doc), undefined)
    assert.equal(nav.reports.at(-1).tab, 'browse')
    assert.equal(nav.reports.at(-1).detail, null)
  } finally { await view.close() }
})

test('without its server the Store shows the saved apps, and a first visit says so and tries again', async () => {
  let down = true
  const source = { id: 'news', url: 'https://raw.githubusercontent.com/mobius-os/app-news/main/mobius.json' }
  const respond = path => {
    if (path === '/api/apps/') return json([{ id: 5, name: 'News', version: '1.0.0', manifest_url: source.url, source_manifest: source }])
    return down && (path === 'official-apps' || path.startsWith('/api/community/')) ? json({}, 503) : undefined
  }
  const saved = await mountStore(fakeNav({ tab: 'browse', category: 'all' }), respond)
  try {
    await until(() => saved.dom.window.document.querySelector('[aria-label="Notes — open details"]'), 'a saved app')
  } finally { await saved.close() }

  // Browsing hangs here instead of failing: the Store says so without waiting for it.
  const hanging = path => (down && path.startsWith('/api/community/apps?') ? new Promise(() => {}) : respond(path))
  const first = await mountStore(fakeNav({ tab: 'browse', category: 'all' }), hanging, undefined, { 'store:official-apps:v1': '[]' })
  try {
    const page = first.dom.window.document
    // Also with an app installed: it is not passed off as one of the Store's picks.
    await until(() => page.querySelector('.st-empty-title')?.textContent === 'The Store can’t be reached', 'the first visit to say why it is empty')
    await first.intent('app:voice')
    await until(() => /The Store can’t be reached. Check your connection and try again/.test(page.querySelector('.st-root').textContent), 'a link to say the same')
    await act(async () => page.querySelector('#st-tab-library').click())
    down = false
    await act(async () => first.dom.window.dispatchEvent(new first.dom.window.Event('online')))
    await act(async () => page.querySelector('#st-tab-browse').click())
    await until(() => page.querySelector('[aria-label="Notes — open details"]'), 'our apps once the server answers')
  } finally { await first.close() }
})

test('a link to the registry id of one of our own apps opens it', async () => {
  const row = OFFICIAL_ROWS.find(item => item.manifest.id === 'notes')
  // The catalog this Store holds does not have it yet.
  const view = await mountStore(fakeNav({ tab: 'browse', category: 'all' }), path => {
    if (path === 'official-apps') return json({ items: OFFICIAL_ROWS.filter(item => item !== row) })
    if (path === `/api/community/apps/${row.id}`) return json(row)
  }, undefined, { 'store:official-apps:v1': '[]' })
  try {
    await view.intent(`app:community:${row.id}`)
    await until(() => view.dom.window.document.querySelector('.st-dh-name')?.textContent === 'Notes', 'its page')
  } finally { await view.close() }
})
