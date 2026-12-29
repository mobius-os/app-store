import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { appStatus, openLibrary, pressSpot, spotOf, spotText, updateAll, updateButton, updateOne } from './update-flow-helpers.mjs'
import { isOfficialRead, OFFICIAL_ROWS, officialRow, SAVED_OFFICIAL_APPS } from './official-apps.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-managed-event-runtime')
let modulePromise
async function appModule() {
  if (!modulePromise) modulePromise = (async () => {
    const require = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
    const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href)
    await mkdir(buildDir, { recursive: true })
    const build = await rolldown({
      input: join(here, '..', 'index.jsx'), platform: 'node', tsconfig: false,
      external: ['react', 'react/jsx-runtime'],
      resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
      transform: { jsx: 'react-jsx' },
    })
    const output = join(buildDir, 'app.mjs')
    await build.write({ file: output, format: 'es' })
    await build.close()
    return import(pathToFileURL(output).href)
  })()
  return modulePromise
}

const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'content-type': 'application/json' },
})
function installed(version = '1.0.0') {
  return [{
    id: 11, slug: 'voice', name: 'Voice', version,
    manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-voice/main#manifest-id=voice',
    source_manifest: { id: 'voice', url: 'https://raw.githubusercontent.com/mobius-os/app-voice/main/mobius.json' },
  }]
}

async function mount(fetchApps, { official = OFFICIAL_ROWS, hidden = false, officialGate = null, officialStatus = 200,
  selfCheck = () => json({}, 404), community = null, communityFetch = null, publications = null, location = null } = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.test/' })
  for (const [key, value] of Object.entries(SAVED_OFFICIAL_APPS)) dom.window.localStorage.setItem(key, value)
  const keys = ['window', 'document', 'HTMLElement', 'ResizeObserver', 'fetch', 'IS_REACT_ACT_ENVIRONMENT']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  const parent = {}
  Object.defineProperty(dom.window, 'parent', { value: parent })
  Object.defineProperty(dom.window.document, 'visibilityState', { value: 'hidden', configurable: true })
  const signals = []
  const uninstalledReads = []
  const batchSnapshots = new Map()
  const batchPayloads = []
  // The Store's own storage record and sidebar badge (library-updates.js).
  const sidebar = { file: null, version: 0, reports: [] }
  dom.window.mobius = {
    signal(name, data) { signals.push({ name, data }) },
    nav: { location, setLocation() {}, open: () => ({ outcome: Promise.resolve({ status: 'owned' }), close() {} }) },
  }
  let width = 1360
  let phoneLayoutListener
  dom.window.matchMedia = query => /reduced-motion/.test(query) ? { matches: true, addEventListener() {}, removeEventListener() {} } : ({
    get matches() { return width <= 680 },
    addEventListener(event, callback) { if (event === 'change') phoneLayoutListener = callback },
    removeEventListener() {},
  })
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
  dom.window.HTMLDialogElement.prototype.close = function () {
    this.open = false
    this.dispatchEvent(new dom.window.Event('close'))
  }
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url, options = {}) => {
      const path = String(url)
      if (path === '/api/models') return json({ providers: { codex: [{ id: 'test-agent', label: 'Test agent', effort_levels: ['high'] }] } })
      if (path === '/api/owner/model-prefs') return json({ selected_agent: { provider: 'codex', model: 'test-agent', effort: 'high' } })
      if (path === '/api/auth/providers/status') return json({ codex: { configured: true } })
      if (isOfficialRead(path)) {
        await officialGate
        return json({ items: official }, officialStatus)
      }
      if (communityFetch && path.startsWith('/api/community/apps')) {
        const answer = communityFetch(path)
        if (answer) return answer
      }
      if (community && path.startsWith('/api/community/apps?')) return json(community)
      if (publications && path.startsWith('/api/community/publications?')) {
        const items = publications()
        return items ? json({ items }) : json({ detail: 'The Store registry is unavailable.' }, 503)
      }
      if (path === '/api/apps/uninstalled') { uninstalledReads.push(path); return json([]) }
      // The server batch owner, played by this fixture: it applies each
      // reviewed update through the same install fixture and reports the
      // finished batch. The browser itself never calls /install for updates.
      if (path === '/api/apps/update-batches' && options.method !== 'POST') return json({ batches: [...batchSnapshots.values()].reverse() })
      if (path === '/api/apps/update-batches' && options.method === 'POST') {
        const payload = JSON.parse(options.body)
        batchPayloads.push(payload)
        const entries = await Promise.all(payload.updates.map(async update => {
          const res = await fetchApps('/api/apps/install', { body: JSON.stringify({ update_app_id: update.app_id }) })
          const result = await res.json()
          return { app_id: update.app_id, name: update.app_id === 11 ? 'Voice' : 'Maps',
            status: !res.ok ? 'failed' : result.mode === 'conflict' ? 'conflict' : 'updated',
            error: !res.ok ? result.detail || 'Update failed' : '', error_code: null, retryable: false,
            warnings: [], version: result.version || null, resolver_chat_id: null }
        }))
        const snapshot = { id: payload.id, phase: 'complete', entries }
        batchSnapshots.set(payload.id, snapshot)
        return json(snapshot)
      }
      if (path.startsWith('/api/apps/update-batches/')) {
        const snapshot = batchSnapshots.get(path.split('/')[4])
        return json(snapshot || {}, snapshot ? 200 : 404)
      }
      if (path === '/api/storage/apps/999/store/library-updates.json') {
        if (options.method !== 'PUT') {
          return sidebar.file ? new Response(JSON.stringify(sidebar.file), { status: 200, headers: { ETag: `"${sidebar.version}"` } }) : json({}, 404)
        }
        if ((options.headers['If-Match'] || null) !== (sidebar.file ? `"${sidebar.version}"` : null)) return json({}, 412)
        sidebar.file = JSON.parse(options.body)
        sidebar.version += 1
        return new Response(null, { status: 204 })
      }
      if (path === '/api/apps/999/badge') { sidebar.reports.push(JSON.parse(options.body)); return json({}) }
      if (path.startsWith('/api/apps/999/update-check')) return selfCheck()
      if (path === '/api/apps/' || path === '/api/apps/install' || path === '/api/apps/conflict-resolver-batch' || (/^\/api\/apps\/\d+\/update-candidate-preview/.test(path) && !path.startsWith('/api/apps/999/'))
        || (/^\/api\/apps\/\d+\/update-check/.test(path) && !path.startsWith('/api/apps/999/'))) return fetchApps(path, options)
      return json({}, 404)
    },
  })
  const root = createRoot(dom.window.document.getElementById('root'))
  const { default: App } = await appModule()
  await act(async () => root.render(React.createElement(App, { appId: 999, token: 'tok' })))
  Object.defineProperty(dom.window.document, 'visibilityState', { value: hidden ? 'hidden' : 'visible', configurable: true })
  return {
    dom, signals, uninstalledReads, batchPayloads, sidebar,
    async resize(next) {
      width = next
      await act(async () => phoneLayoutListener?.())
    },
    async foreground() {
      Object.defineProperty(dom.window.document, 'visibilityState', { value: 'visible', configurable: true })
      await act(async () => dom.window.dispatchEvent(new dom.window.Event('focus')))
    },
    async message({ source = parent, type = 'moebius:managed-app-event', appId = '11' } = {}) {
      await act(async () => dom.window.dispatchEvent(new dom.window.MessageEvent('message', {
        source, origin: 'https://shell.test', data: { type, event: { type: 'app_updated', appId } },
      })))
    },
    async batchMessages(ids) {
      await act(async () => {
        for (const appId of ids) dom.window.dispatchEvent(new dom.window.MessageEvent('message', { source: parent, data: { type: 'moebius:managed-app-event', event: { type: 'app_updated', appId } } }))
      })
    },
    // Apps lists every installed app with its state; a conflict's action is
    // in Needs you, a waiting update's on the Updates page.
    library: (place = 'home') => openLibrary(dom.window.document, place),
    voiceAction() {
      const card = [...dom.window.document.querySelectorAll('.st-card')]
        .find(node => node.querySelector('.st-card-open')?.textContent === 'Voice')
      if (!card) {
        const status = appStatus(dom.window.document, 'voice')
        return status ? `Voice — ${status}` : undefined
      }
      const action = card.querySelector('.st-card-action, .st-up-pill')
      return action ? action.getAttribute('aria-label') : card.querySelector('.st-card-open').getAttribute('aria-label')
    },
    async close() {
      await act(async () => root.unmount())
      dom.window.close()
      Object.assign(globalThis, old)
      await rm(buildDir, { recursive: true, force: true })
    },
  }
}

test('the recoverable-apps list is read with the installed apps, so a shell event refreshes both', async () => {
  const view = await mount(async () => json(installed()))
  try {
    const opened = view.uninstalledReads.length
    assert.ok(opened >= 1, 'read when the Store opens')
    await view.message()
    assert.equal(view.uninstalledReads.length, opened + 1)
  } finally {
    await view.close()
  }
})

test('Published says an app has something new once it changes', async () => {
  const [listed, changed] = ['1'.repeat(40), '2'.repeat(40)]
  let accepted = listed
  let updatedAt = '2026-12-01T10:00:00Z'
  let reads = 0
  let down = false
  const view = await mount(async path => (path === '/api/apps/'
    ? json(installed().map(app => ({ ...app, updated_at: updatedAt })))
    : json({ update_available: false })), {
    publications: () => {
      reads += 1
      if (down) return null
      return [{ local_app_id: 'app:11:voice', status: 'live', community_app_id: 'app_voice', revision_id: 'rev_1', accepted_tree_sha: accepted }]
    },
    communityFetch: path => (path === '/api/community/apps/app_voice'
      ? json({ latest_revision: { id: 'rev_1', tree_sha: listed } }) : null),
  })
  const doc = view.dom.window.document
  try {
    await act(async () => doc.querySelector('#st-tab-library').click())
    assert.equal(reads, 1, 'opening the Store reads the publications once')
    await act(async () => doc.querySelector('#st-libtab-yours').click())
    const status = () => doc.querySelector('[aria-label="Your published apps"] .st-mine-status')?.textContent
    assert.equal(status(), 'Live · Up to date')
    const settled = reads
    await view.message()
    assert.equal(reads, settled, 'an event that changed nothing reads nothing again')
    accepted = changed
    updatedAt = '2026-12-02T10:00:00Z'
    await view.message()
    assert.equal(status(), 'Live · Changes not published yet')
    assert.equal(reads, settled + 1)
    accepted = listed
    updatedAt = '2026-12-03T10:00:00Z'
    await view.message()
    assert.equal(status(), 'Live · Up to date')
    // The app changes again, but the registry can't be reached to compare it.
    down = true
    updatedAt = '2026-12-04T10:00:00Z'
    await view.message()
    assert.equal(status(), 'Live', 'an old answer never says a changed app is up to date')
    down = false
    updatedAt = '2026-12-05T10:00:00Z'
    await view.message()
    assert.equal(status(), 'Live · Up to date')
  } finally { await view.close() }
})

test('resolver completion refreshes an open Store, including repeated events during a read', async () => {
  let reads = 0
  let checks = 0
  let resolved = false
  let release
  const view = await mount(async path => {
    if (path === '/api/apps/') {
      reads++
      if (reads === 4) return new Promise(resolve => { release = () => resolve(json(installed('2.0.0'))) })
      return json(installed(resolved ? '2.0.0' : '1.0.0'))
    }
    checks++
    return json({ update_available: !resolved, pending_update_state: resolved ? 'none' : 'needs_resolution' })
  })
  try {
    await view.library('update')
    // Blocked by the owner's changes, it still waits as an ordinary update.
    assert.ok(updateButton(view.dom.window.document, 'voice'))
    assert.equal(reads, 2)
    assert.equal(checks, 1)
    await view.message({ source: view.dom.window })
    await view.message({ type: 'unrelated-event' })
    assert.equal(reads, 2, 'only parent messages with the managed-app type invalidate state')

    resolved = true
    await view.message()
    assert.equal(reads, 3)
    assert.equal(checks, 2, 'completion bypasses the foreground-check debounce')
    await view.library()
    assert.equal(view.voiceAction(), 'Voice — ready', 'fresh pending state removes the resolver action')

    await view.message()
    assert.ok(release, 'the fourth installed read is still in flight')
    resolved = false
    await view.message()
    await act(async () => release())
    assert.equal(reads, 5, 'a newer event never waits for the in-flight installed read')
    assert.equal(checks, 3)
    await view.library('update')
    // Blocked by the owner's changes, it still waits as an ordinary update.
    assert.ok(updateButton(view.dom.window.document, 'voice'))
  } finally {
    release?.()
    await view.close()
  }
})

test('a completion during mount cannot be overwritten by the older mount snapshot', async () => {
  let reads = 0
  let checks = 0
  let releaseMount
  const view = await mount(async path => {
    if (path === '/api/apps/') {
      reads++
      if (reads === 1) return new Promise(resolve => { releaseMount = () => resolve(json([])) })
      return json(installed('2.0.0'))
    }
    checks++
    return json({ update_available: false, pending_update_state: 'none' })
  })
  try {
    await view.message()
    assert.equal(reads, 2)
    await act(async () => releaseMount())
    await view.library()
    assert.equal(view.voiceAction(), 'Voice — ready', 'mount must not erase the newly installed row')
    assert.equal(checks, 1, 'mount must not probe its stale installed-app snapshot')
  } finally {
    await view.close()
  }
})

test('completion never waits for a pre-event update check and ignores its stale outcome', async () => {
  let checks = 0
  let releaseCheck
  const view = await mount(async path => {
    if (path === '/api/apps/') return json(installed('2.0.0'))
    checks++
    if (checks === 1) return new Promise(resolve => {
      releaseCheck = () => resolve(json({ update_available: true, pending_update_state: 'needs_resolution' }))
    })
    return json({ update_available: false, pending_update_state: 'none' })
  })
  try {
    await view.message()
    assert.equal(checks, 2, 'a newer check starts even while the old check is hung')
    await act(async () => releaseCheck())
    await view.library()
    assert.equal(checks, 2)
    assert.equal(view.voiceAction(), 'Voice — ready', 'the old resolver state cannot overwrite completion')
  } finally {
    await act(async () => releaseCheck?.())
    await view.close()
  }
})

test('managed-app events coalesce IDs and only probe affected installed apps; hidden frames defer', async () => {
  const calls = []
  let reads = 0
  const rows = [...installed(), { ...installed()[0], id: 12, slug: 'other' }, { ...installed()[0], id: 13, slug: 'third' }]
  const view = await mount(async path => {
    if (path === '/api/apps/') { reads++; return json(rows) }
    calls.push(Number(path.match(/apps\/(\d+)/)[1]))
    return json({ update_available: false, pending_update_state: 'none' })
  })
  try {
    calls.length = 0
    const initialReads = reads
    await view.batchMessages(['11', '11', '12', 'missing'])
    assert.deepEqual(calls.sort(), [11, 12], 'no unrelated Git fetches')
    assert.equal(reads, initialReads + 1, 'one cheap read for a burst')
    calls.length = 0
    await view.message({ appId: 'not-installed' })
    assert.deepEqual(calls, [])
    const beforeHidden = reads
    Object.defineProperty(view.dom.window.document, 'visibilityState', { value: 'hidden', configurable: true })
    await view.batchMessages(['11', '12', '11'])
    assert.equal(reads, beforeHidden)
    Object.defineProperty(view.dom.window.document, 'visibilityState', { value: 'visible', configurable: true })
    await act(async () => view.dom.window.document.dispatchEvent(new view.dom.window.Event('visibilitychange')))
    assert.deepEqual(calls.sort(), [11, 12])
  } finally { await view.close() }
})

test('an event during startup still checks all apps using the live listings', async () => {
  let releaseMount
  let reads = 0
  const checks = []
  const liveUrl = 'https://raw.githubusercontent.com/mobius-os/app-linked/main/mobius.json'
  // Voice is pinned to one release of a listing this device has not kept yet.
  const pinned = liveUrl.replace('/main/', `/${'b'.repeat(40)}/`)
  const rows = [
    { ...installed()[0], manifest_url: pinned, source_manifest: { id: 'linked', url: pinned } },
    { ...installed()[0], id: 12, slug: 'other', source_manifest: { id: 'other' } },
  ]
  const view = await mount(async path => {
    if (path === '/api/apps/') {
      if (++reads === 1) return new Promise(resolve => { releaseMount = () => resolve(json([])) })
      return json(rows)
    }
    checks.push(path)
    return json({ update_available: false, pending_update_state: 'none' })
  }, { official: [...OFFICIAL_ROWS, officialRow({ id: 'linked', name: 'Voice' })] })
  try {
    await view.message()
    await act(async () => releaseMount())
    assert.equal(checks.length, 2, 'startup probes both apps, not just the event ID')
    const voice = checks.find(path => path.startsWith('/api/apps/11/'))
    assert.equal(new URL(voice, 'https://store.test').searchParams.get('manifest_url'), liveUrl)
    await view.library()
    assert.equal(view.voiceAction(), 'Voice — ready')
  } finally { await view.close() }
})

test('a newer event retains IDs from a hung installed read without waiting for it', async () => {
  const checks = []
  let hold = false
  let releaseRead
  const rows = [...installed(), { ...installed()[0], id: 12, slug: 'other' }]
  const view = await mount(async path => {
    if (path === '/api/apps/') {
      if (hold) { hold = false; return new Promise(resolve => { releaseRead = () => resolve(json(rows)) }) }
      return json(rows)
    }
    checks.push(Number(path.match(/apps\/(\d+)/)[1]))
    return json({ update_available: false, pending_update_state: 'none' })
  })
  try {
    checks.length = 0
    hold = true
    await view.message({ appId: '11' })
    assert.ok(releaseRead)
    await view.message({ appId: '12' })
    assert.deepEqual(checks.sort(), [11, 12], 'the newer read covers both outstanding invalidations')
    await act(async () => releaseRead())
    assert.deepEqual(checks.sort(), [11, 12], 'the stale read never starts another check round')
  } finally { await act(async () => releaseRead?.()); await view.close() }
})

test('an event superseding the startup full read preserves checks for all installed apps', async () => {
  let reads = 0
  let releaseStartup
  const checks = []
  const rows = [...installed(), { ...installed()[0], id: 12, slug: 'other' }]
  const view = await mount(async path => {
    if (path === '/api/apps/') {
      if (++reads === 2) return new Promise(resolve => { releaseStartup = () => resolve(json(rows)) })
      return json(rows)
    }
    checks.push(Number(path.match(/apps\/(\d+)/)[1]))
    return json({ update_available: false, pending_update_state: 'none' })
  })
  try {
    assert.ok(releaseStartup)
    await view.message()
    assert.deepEqual(checks.sort(), [11, 12], 'the newest read inherits the startup full-check obligation')
    await act(async () => releaseStartup())
    assert.deepEqual(checks.sort(), [11, 12], 'the stale startup read launches no duplicate checks')
  } finally { await act(async () => releaseStartup?.()); await view.close() }
})

test('an installed-only foreground read consumes pending event checks when it supersedes their read', async () => {
  let hold = false
  let releaseEvent
  const checks = []
  const view = await mount(async path => {
    if (path === '/api/apps/') {
      if (hold) { hold = false; return new Promise(resolve => { releaseEvent = () => resolve(json(installed())) }) }
      return json(installed())
    }
    checks.push(path)
    return json({ update_available: false, pending_update_state: 'none' })
  })
  try {
    checks.length = 0
    hold = true
    await view.message()
    assert.ok(releaseEvent)
    await act(async () => view.dom.window.dispatchEvent(new view.dom.window.Event('focus')))
    assert.equal(checks.length, 1, 'the debounced installed-only read still fulfills the pending event')
    await act(async () => releaseEvent())
    assert.equal(checks.length, 1)
  } finally { await act(async () => releaseEvent?.()); await view.close() }
})

test('an event during hung startup checks probes only its app and preserves unrelated answers', async () => {
  let releaseMaps
  const checks = []
  const mapsUrl = 'https://raw.githubusercontent.com/mobius-os/app-maps/main/mobius.json'
  const rows = [...installed(), {
    id: 12, slug: 'maps', name: 'Maps', version: '1.0.0', manifest_url: mapsUrl,
    source_manifest: { id: 'maps', url: mapsUrl },
  }]
  const view = await mount(async path => {
    if (path === '/api/apps/') return json(rows)
    const id = Number(path.match(/apps\/(\d+)/)[1])
    checks.push(id)
    if (id === 12) return new Promise(resolve => {
      releaseMaps = () => resolve(json({ update_available: true, pending_update_state: 'needs_resolution' }))
    })
    return json({ update_available: checks.length === 1, pending_update_state: checks.length === 1 ? 'needs_resolution' : 'none' })
  })
  try {
    assert.ok(releaseMaps)
    await view.message()
    assert.deepEqual(checks, [11, 12, 11], 'the event does not fan out across the hung startup round')
    await act(async () => releaseMaps())
    await view.library()
    assert.equal(view.voiceAction(), 'Voice — ready', 'older startup state cannot overwrite the event result')
    await view.library('update')
    assert.ok(updateButton(view.dom.window.document, 'maps'), 'the unaffected startup answer is not discarded')
  } finally { await act(async () => releaseMaps?.()); await view.close() }
})

test('a local update supersedes an older background check without waiting for it', async () => {
  let checks = 0
  let releaseCheck
  let updated = false
  const view = await mount(async path => {
    if (path === '/api/apps/') return json(installed(updated ? '2.0.0' : '1.0.0'))
    if (path.startsWith('/api/apps/11/update-candidate-preview')) return json({
      app_id: 11, upstream_version: '2.0.0', upstream_diff: '', source_digest: 'a'.repeat(64),
      upstream_commit: 'b'.repeat(40), capability_preview: {
        capability_digest: 'c'.repeat(64), access_rows: [], installed_access_rows: [], capability_diff: { unknown_previous: false, widens: true, added: [], removed: [], changed: [] },
      },
    })
    if (path === '/api/apps/install') {
      updated = true
      return json({ id: 11, slug: 'voice', name: 'Voice', version: '2.0.0', mode: 'update', divergence: 'fast_forward' })
    }
    if (++checks === 2) return new Promise(resolve => {
      releaseCheck = () => resolve(json({ update_available: true, pending_update_state: 'needs_resolution' }))
    })
    return json({ update_available: true, pending_update_state: 'none' })
  })
  try {
    await view.library('update')
    await view.message()
    assert.ok(releaseCheck)
    await updateOne(view.dom.window.document, 'voice')
    await pressSpot(view.dom.window.document, 'voice', 'Allow and update')
    assert.ok(updated)
    await view.library()
    assert.equal(view.voiceAction(), 'Voice — ready')
    await act(async () => releaseCheck())
    assert.equal(view.voiceAction(), 'Voice — ready', 'the pre-install resolver answer cannot undo local success')
  } finally { await act(async () => releaseCheck?.()); await view.close() }
})

const preview = (id, widens = true) => json({
  app_id: id, upstream_version: '2.0.0', upstream_diff: '', source_digest: 'a'.repeat(64),
  upstream_commit: 'b'.repeat(40), capability_preview: {
    capability_digest: 'c'.repeat(64), access_rows: [], installed_access_rows: [], capability_diff: { unknown_previous: false, widens, added: [], removed: [], changed: [] },
  },
})
const updateResult = id => json({
  id, slug: id === 11 ? 'voice' : 'maps', name: id === 11 ? 'Voice' : 'Maps',
  version: '2.0.0', mode: 'update', divergence: 'fast_forward',
})
// An updated row says so for a moment before it leaves the list.
const beat = () => new Promise(resolve => setTimeout(resolve, 30))
const settled = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 2700)) })

async function confirmVoiceUpdate(view) {
  await view.library('update')
  await updateOne(view.dom.window.document, 'voice')
  // This fixture's release asks for more access: the owner allows it here.
  await pressSpot(view.dom.window.document, 'voice', 'Allow and update')
}

for (const event of ['completion', 'focus', 'failed older read']) {
  test(`load follows the latest read after ${event}, before painting cards or signaling ready`, async () => {
    const releases = []
    let reads = 0
    const view = await mount(async path => {
      if (path === '/api/apps/') {
        if (++reads <= 2) {
          const response = reads === 1 && event === 'failed older read' ? json({}, 403) : json(installed())
          return new Promise(resolve => { releases.push(() => resolve(response)) })
        }
        return json(installed())
      }
      return json({ update_available: false, pending_update_state: 'none' })
    })
    try {
      if (event !== 'focus') await view.message()
      else await view.foreground()
      assert.equal(reads, 2)
      await act(async () => releases[0]())
      assert.equal(view.voiceAction(), undefined, 'older read must not dismiss the first-paint skeleton')
      assert.equal(view.signals.some(signal => signal.name === 'app_ready'), false)
      await act(async () => releases[1]())
      await view.library()
      assert.equal(view.voiceAction(), 'Voice — ready')
      assert.deepEqual(view.signals.filter(signal => signal.name === 'app_ready'), [{ name: 'app_ready', data: { installed_count: 1 } }])
    } finally { await act(async () => releases.forEach(release => release())); await view.close() }
  })
}

test('ready is signalled once installed apps are painted, without waiting for the registry', async () => {
  let releaseOfficial
  const checks = []
  const officialGate = new Promise(resolve => { releaseOfficial = resolve })
  const view = await mount(async path => {
    if (path === '/api/apps/') return json(installed())
    checks.push(path)
    return json({ update_available: false, pending_update_state: 'none' })
  }, { officialGate })
  try {
    await view.library()
    assert.equal(view.voiceAction(), 'Voice — ready', 'the saved copy painted with installed state')
    assert.deepEqual(checks, [], 'update checks wait for the registry')
    assert.deepEqual(view.signals.filter(signal => signal.name === 'app_ready'), [{ name: 'app_ready', data: { installed_count: 1 } }])
    await act(async () => releaseOfficial())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    assert.equal(checks.length, 1, 'startup continued after ready')
    assert.equal(view.signals.filter(signal => signal.name === 'app_ready').length, 1, 'ready is signalled once')
  } finally { releaseOfficial(); await view.close() }
})

test('Library waits for installed, managed and self checks; both responsive badges share one count', async () => {
  let releaseInstalled
  let releaseManaged
  let releaseSelf
  const installedGate = new Promise(resolve => { releaseInstalled = () => resolve(json(installed())) })
  const managedGate = new Promise(resolve => { releaseManaged = () => resolve(json({
    update_available: true, upstream_version: '2.0.0', pending_update_state: 'none',
  })) })
  const selfGate = new Promise(resolve => { releaseSelf = () => resolve(json({
    update_available: true, upstream_version: '2.0.0', pending_update_state: 'none',
  })) })
  const view = await mount(async path => (await (path === '/api/apps/' ? installedGate : managedGate)).clone(),
    { selfCheck: async () => (await selfGate).clone() })
  const doc = view.dom.window.document
  const badges = () => [...doc.querySelectorAll('.st-tab-dot, .st-bottombar-dot')]
  try {
    await view.library('update')
    assert.equal(doc.querySelectorAll('.st-libtab-count').length, 0)
    assert.equal(badges().length, 0)
    await act(async () => releaseInstalled())
    assert.equal(badges().length, 0, 'installed state alone is not enough')
    await act(async () => releaseSelf())
    assert.equal(badges().length, 0, 'the first settled check does not publish an intermediate badge')
    assert.equal(doc.querySelectorAll('.st-libtab-count').length, 0)
    await act(async () => releaseManaged())
    for (const width of [360, 768, 1024, 1360, 1536]) {
      await view.resize(width)
      // Updates wait inside Library: they never raise the Library tab's dot.
      assert.equal(badges().length, 0, `${width}: updates alone raise no Library dot`)
      assert.equal(doc.querySelector('[data-library-tab="update"] .st-libtab-count').textContent, '2')
      assert.deepEqual([...doc.querySelectorAll('.st-up [data-library-item]')].map(row => row.dataset.libraryItem),
        ['store', 'voice'])
    }
    const strip = doc.querySelector('.st-libtabs')
    Object.defineProperties(strip, { clientWidth: { value: 260 }, scrollWidth: { value: 340 } })
    await act(async () => strip.dispatchEvent(new view.dom.window.Event('scroll')))
    assert.equal(strip.parentElement.hasAttribute('data-overflow-after'), true)
    assert.equal(strip.parentElement.hasAttribute('data-overflow-before'), false)
    strip.scrollLeft = 80
    await act(async () => strip.dispatchEvent(new view.dom.window.Event('scroll')))
    assert.equal(strip.parentElement.hasAttribute('data-overflow-after'), false)
    assert.equal(strip.parentElement.hasAttribute('data-overflow-before'), true)
  } finally {
    await act(async () => { releaseInstalled(); releaseManaged(); releaseSelf() })
    await view.close()
  }
})

test('an installed source has the same Library identity without a community discovery page', async () => {
  const url = 'https://raw.githubusercontent.com/test/widget/main/mobius.json'
  const source = { id: 78, slug: 'widget', name: 'Installed Widget', version: '1.0', manifest_url: url, source_manifest: { id: 'widget', url } }
  const registry = { id: 'app_widget', name: 'Registry Widget', repository: 'test/widget', manifest: { id: 'widget', name: 'Registry Widget' },
    created_at: '2026-12-01T10:00:00Z', rating_count: 7, rating_average: 5,
    latest_revision: { manifest_url: url.replace('/main/', '/release/'), raw_base: url.replace('/main/mobius.json', '/release') } }
  const checkUrls = []
  const view = await mount(async path => {
    if (path === '/api/apps/') return json([source])
    checkUrls.push(path)
    return json({ update_available: true, upstream_version: '2.0', pending_update_state: 'none' })
  }, {
    community: { items: [registry], has_more: false },
    location: { tab: 'library', category: 'update', query: '' },
  })
  const doc = view.dom.window.document
  const verify = () => {
    const row = doc.querySelector('.st-up [data-library-item]')
    assert.equal(row?.dataset.libraryItem, 'other-installed-78')
    assert.match(row.textContent, /Installed Widget/)
    assert.equal(doc.querySelector('[data-library-tab="update"] .st-libtab-count').textContent, '1')
  }
  try {
    verify()
    await act(async () => doc.querySelector('#st-tab-browse').click())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    assert.match(doc.querySelector('.st-scroll').textContent, /Registry Widget/)
    await view.library('update')
    await view.message({ appId: 78 })
    verify()
    assert.deepEqual(checkUrls, Array(2).fill('/api/apps/78/update-check'),
      'neither scoped community results nor fallback hydration redirect the update check to a mutable browsed listing')
  } finally { await view.close() }
})

test('a branch-tracking install is never offered its older registry listing', async () => {
  const url = 'https://raw.githubusercontent.com/test/bridge/main/mobius.json'
  const older = `https://raw.githubusercontent.com/test/bridge/${'d'.repeat(40)}/mobius.json`
  const source = { id: 80, slug: 'bridge', name: 'Bridge', version: '0.17.0',
    manifest_url: 'https://raw.githubusercontent.com/test/bridge/main#manifest-id=bridge', source_manifest: { id: 'bridge', url } }
  // The registry lags behind the branch the app was installed from.
  const registry = { id: 'app_bridge', name: 'Bridge', repository: 'test/bridge', manifest: { id: 'bridge', name: 'Bridge', version: '0.7.2' },
    created_at: '2026-12-01T10:00:00Z',
    latest_revision: { id: 'rev_old', manifest_url: older, raw_base: older.replace('/mobius.json', '') } }
  const searches = []
  const checks = []
  const view = await mount(async path => {
    if (path === '/api/apps/') return json([source])
    checks.push(path)
    // The platform compares content, so any other candidate reads as an update.
    const candidate = path.includes('manifest_url=')
    return json({ update_available: candidate, upstream_version: candidate ? '0.7.2' : '0.17.0', pending_update_state: 'none' })
  }, {
    communityFetch: path => {
      if (new URL(path, 'https://store.test').searchParams.get('q') === 'bridge') searches.push(path)
      return json({ items: [registry], has_more: false })
    },
    location: { tab: 'library', category: 'update', query: '' },
  })
  const doc = view.dom.window.document
  const updates = () => doc.querySelector('[data-library-tab="update"] .st-libtab-count')?.textContent || '0'
  try {
    await act(async () => doc.querySelector('#st-tab-browse').click())
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    await view.library('update')
    await view.message({ appId: 80 })
    assert.deepEqual(searches, [], 'a branch-tracking install never looks up its listing')
    assert.ok(checks.length >= 2)
    assert.deepEqual(new Set(checks), new Set(['/api/apps/80/update-check']),
      'every check leaves the branch to the platform\'s own fallback')
    assert.equal(updates(), '0')
    assert.equal(doc.querySelector('button[aria-label="Update Bridge"]'), null, 'and no downgrade is offered')
  } finally { await view.close() }
})

test('a pinned community install is offered its listing\'s next commit, independent of the browse window', async () => {
  const at = sha => `https://raw.githubusercontent.com/test/pinned/${sha.repeat(40)}/mobius.json`
  const source = {
    id: 79, slug: 'pinned', name: 'Pinned', version: '1.0',
    manifest_url: `https://raw.githubusercontent.com/test/pinned/${'a'.repeat(40)}#manifest-id=pinned`,
    source_manifest: { id: 'pinned', url: at('a') },
  }
  let revision = 'a'
  const listing = () => ({
    id: 'app_pinned', name: 'Pinned', repository: 'test/pinned', manifest: { id: 'pinned', name: 'Pinned' },
    created_at: '2026-12-01T10:00:00Z',
    latest_revision: { id: `rev_${revision}`, manifest_url: at(revision), raw_base: at(revision).replace('/mobius.json', '') },
  })
  const searches = []
  const checks = []
  const previews = []
  const view = await mount(async (path, options) => {
    if (path === '/api/apps/') return json([source])
    if (path.includes('/update-candidate-preview')) { previews.push(path); return preview(79) }
    if (path === '/api/apps/install') return json({ id: 79, slug: 'pinned', name: 'Pinned', version: '2.0', mode: 'update' })
    checks.push(path)
    const candidate = decodeURIComponent(path.split('manifest_url=')[1] || '')
    return json({ update_available: candidate === at('b'), upstream_version: candidate === at('b') ? '2.0' : '1.0', pending_update_state: 'none' })
  }, {
    // Discover's pages never list it; only the direct lookup by its manifest
    // id finds the listing, which the repository then ties to this install.
    communityFetch: path => {
      const query = new URL(path, 'https://store.test').searchParams.get('q')
      if (query === 'pinned') { searches.push(path); return json({ items: [listing()], has_more: false }) }
      return json({ items: [], has_more: false })
    },
    location: { tab: 'library', category: 'update', query: '' },
  })
  const doc = view.dom.window.document
  const updates = () => doc.querySelector('[data-library-tab="update"] .st-libtab-count')?.textContent || '0'
  try {
    assert.ok(searches.length >= 1, 'the listing is looked up directly')
    assert.deepEqual(checks, [`/api/apps/79/update-check?manifest_url=${encodeURIComponent(at('a'))}`])
    assert.equal(updates(), '0')

    revision = 'b'
    await view.message({ appId: 79 })
    assert.equal(checks.at(-1), `/api/apps/79/update-check?manifest_url=${encodeURIComponent(at('b'))}`,
      'the next check follows the listing to its new commit, not the installed pin')
    assert.equal(updates(), '1')

    await view.library('update')
    const update = doc.querySelector('button[aria-label="Update Pinned"]')
    assert.ok(update)
    await act(async () => { update.click(); await new Promise(resolve => setTimeout(resolve, 30)) })
    assert.deepEqual(previews, [`/api/apps/79/update-candidate-preview?manifest_url=${encodeURIComponent(at('b'))}`],
      'the update previews the listing\'s new commit')
    await pressSpot(doc, 'other-installed-79', 'Allow and update', () => new Promise(resolve => setTimeout(resolve, 30)))
    assert.equal(view.batchPayloads.at(-1)?.updates?.[0]?.manifest_url, at('b'), 'and applies that same commit')
  } finally { await view.close() }
})

test('while the registry is down, a pinned install is never read as current, and its waiting update still counts', async () => {
  const source = {
    id: 79, slug: 'pinned', name: 'Pinned', version: '1.0',
    manifest_url: `https://raw.githubusercontent.com/test/pinned/${'a'.repeat(40)}#manifest-id=pinned`,
    source_manifest: { id: 'pinned', url: `https://raw.githubusercontent.com/test/pinned/${'a'.repeat(40)}/mobius.json` },
  }
  let check = { update_available: false, pending_update_state: 'none' }
  const checks = []
  const view = await mount(async path => {
    if (path === '/api/apps/') return json([source])
    checks.push(path)
    return json(check)
  }, { communityFetch: () => json({}, 503), location: { tab: 'library', category: 'update', query: '' } })
  const updates = () => view.dom.window.document.querySelector('[data-library-tab="update"] .st-libtab-count')?.textContent || '0'
  try {
    assert.deepEqual(checks, ['/api/apps/79/update-check'])
    assert.equal(view.sidebar.file.apps[79], undefined, 'matching its own pinned source says nothing about the latest release')

    check = { update_available: true, pending_update_state: 'replay_pending', upstream_version: '2.0' }
    await view.message({ appId: 79 })
    assert.equal(updates(), '1')
    assert.equal(view.sidebar.file.apps[79].place, 'ready')
    assert.equal(view.sidebar.reports.at(-1).count, 1)

    check = { update_available: false, pending_update_state: 'none' }
    await view.message({ appId: 79 })
    assert.equal(updates(), '1')
    assert.equal(view.sidebar.reports.at(-1).count, 1, 'the Library and the sidebar keep the last confirmed answer')
  } finally { await view.close() }
})

test('a failed registry read keeps the saved copy the card painted with, and still checks for updates', async () => {
  const checks = []
  const view = await mount(async path => {
    if (path === '/api/apps/') return json(installed())
    checks.push(path)
    return json({ update_available: false, pending_update_state: 'none' })
  }, { officialStatus: 503 })
  try {
    // The check follows the last quick retry of the registry read.
    for (let i = 0; i < 100 && !checks.length; i += 1) await act(async () => { await new Promise(resolve => setTimeout(resolve, 50)) })
    await view.library()
    assert.equal(checks.length, 1)
    assert.equal(view.voiceAction(), 'Voice — ready')
  } finally { await view.close() }
})

test('a successful Store update with an interleaved completion read has no false refresh error', async () => {
  let updated = false
  let releaseRead
  let held = false
  const view = await mount(async path => {
    if (path === '/api/apps/') {
      if (updated && !held) { held = true; return new Promise(resolve => { releaseRead = () => resolve(json(installed('2.0.0'))) }) }
      return json(installed(updated ? '2.0.0' : '1.0.0'))
    }
    if (path.includes('/update-candidate-preview')) return preview(11)
    if (path === '/api/apps/install') { updated = true; return updateResult(11) }
    return json({ update_available: !updated, pending_update_state: 'none' })
  })
  try {
    await confirmVoiceUpdate(view)
    assert.ok(releaseRead)
    await view.message()
    await act(async () => releaseRead())
    assert.equal(updateButton(view.dom.window.document, 'voice').getAttribute('aria-label'), 'Voice is updated')
    await settled()
    assert.doesNotMatch(view.dom.window.document.body.textContent, /could not be refreshed/)
    await view.library()
    assert.equal(view.voiceAction(), 'Voice — ready')
  } finally { await act(async () => releaseRead?.()); await view.close() }
})

test('a due foreground full check includes pending event IDs and unrelated apps', async () => {
  const calls = []
  const now = Date.now
  let time = now()
  Date.now = () => time
  const rows = [...installed(), { ...installed()[0], id: 12, slug: 'other' }]
  let view
  try {
    view = await mount(async path => {
      if (path === '/api/apps/') return json(rows)
      calls.push(Number(path.match(/apps\/(\d+)/)[1]))
      return json({ update_available: false, pending_update_state: 'none' })
    })
    calls.length = 0
    Object.defineProperty(view.dom.window.document, 'visibilityState', { value: 'hidden', configurable: true })
    await view.message()
    time += 50_001
    await view.foreground()
    assert.deepEqual(calls.sort(), [11, 12], 'pending IDs are covered by, not a reason to skip, the due full check')
  } finally { Date.now = now; await view?.close() }
})

test('due foreground checks reuse the in-flight full round while events replace only their own answers', async () => {
  const now = Date.now
  let time = now()
  Date.now = () => time
  const releases = []
  const calls = []
  const rows = [...installed(), { ...installed()[0], id: 12, slug: 'other' }]
  let view
  try {
    view = await mount(async path => {
      if (path === '/api/apps/') return json(rows)
      calls.push(Number(path.match(/apps\/(\d+)/)[1]))
      if (calls.length <= 2) return new Promise(resolve => { releases.push(() => resolve(json({ update_available: true, pending_update_state: 'needs_resolution' }))) })
      return json({ update_available: false, pending_update_state: 'none' })
    })
    time += 50_001
    await view.foreground()
    assert.deepEqual(calls, [11, 12], 'a slow startup round is reused, never duplicated')
    await view.message()
    assert.deepEqual(calls, [11, 12, 11], 'events still bypass the older probe for their app')
    time += 50_001
    await view.foreground()
    assert.deepEqual(calls, [11, 12, 11])
    await act(async () => releases.forEach(release => release()))
    await view.library()
    assert.equal(view.voiceAction(), 'Voice — ready', 'reused rounds cannot overwrite the event answer')
    time += 50_001
    await view.foreground()
    assert.deepEqual(calls, [11, 12, 11, 11, 12], 'a fresh full round can start after completion')
  } finally { Date.now = now; await act(async () => releases.forEach(release => release())); await view?.close() }
})

test('an authoritative installed read in flight survives a server batch submission', async () => {
  const mapsUrl = 'https://raw.githubusercontent.com/mobius-os/app-maps/main/mobius.json'
  const rows = [...installed(), { id: 12, slug: 'maps', name: 'Maps', manifest_url: mapsUrl, source_manifest: { id: 'maps', url: mapsUrl } }]
  let holdRead = false
  let releaseRead
  let releaseInstall
  let installs = 0
  const view = await mount(async (path, options) => {
    if (path === '/api/apps/') {
      if (holdRead) { holdRead = false; return new Promise(resolve => { releaseRead = () => resolve(json(installed('2.0.0'))) }) }
      return json(rows)
    }
    if (path.includes('/update-candidate-preview')) return preview(Number(path.match(/apps\/(\d+)/)[1]), false)
    if (path === '/api/apps/install') {
      const id = JSON.parse(options.body).update_app_id
      if (++installs === 2) return new Promise(resolve => { releaseInstall = () => resolve(updateResult(id)) })
      return updateResult(id)
    }
    return json({ update_available: true, pending_update_state: 'none' })
  })
  try {
    await view.library('update')
    holdRead = true
    await view.foreground()
    assert.ok(releaseRead)
    const doc = view.dom.window.document
    await updateAll(doc, beat)
    assert.ok(releaseInstall, 'the server fixture finished one app and waits on its sibling')
    await act(async () => releaseRead())
    await view.library()
    assert.equal(appStatus(doc, 'voice') !== null, true)
    assert.equal(appStatus(doc, 'maps'), null, 'the installed read is applied while the batch is still running')
    await act(async () => releaseInstall())
  } finally { await act(async () => { releaseRead?.(); releaseInstall?.() }); await view.close() }
})

test('a genuinely failed latest installed read still reports the refresh failure after an update', async () => {
  let updated = false
  const view = await mount(async path => {
    if (path === '/api/apps/') return updated ? json({}, 403) : json(installed())
    if (path.includes('/update-candidate-preview')) return preview(11)
    if (path === '/api/apps/install') { updated = true; return updateResult(11) }
    return json({ update_available: true, pending_update_state: 'none' })
  })
  try {
    await confirmVoiceUpdate(view)
    assert.equal(updateButton(view.dom.window.document, 'voice').getAttribute('aria-label'), 'Voice is updated')
    await settled()
    assert.match(view.dom.window.document.body.textContent, /app list could not be refreshed/)
  } finally { await view.close() }
})

for (const place of ['one app', 'Update all']) {
  test(`a blocked update goes on in the background and settles when Möbius finishes (${place})`, async () => {
    let conflict = false
    let resolved = false
    const resolvers = []
    const posted = []
    const mapsUrl = 'https://raw.githubusercontent.com/mobius-os/app-maps/main/mobius.json'
    const rows = () => [...installed(resolved ? '2.0.0' : '1.0.0'), ...(place === 'one app' ? []
      : [{ id: 12, slug: 'maps', name: 'Maps', version: '1.0.0', manifest_url: mapsUrl, source_manifest: { id: 'maps', url: mapsUrl } }])]
    let mapsDone = false
    const view = await mount(async (path, options) => {
      if (path === '/api/apps/') return json(rows())
      if (path.includes('/update-candidate-preview')) return preview(Number(path.match(/apps\/(\d+)/)[1]))
      if (path === '/api/apps/install') {
        const id = JSON.parse(options.body).update_app_id
        if (id === 12) { mapsDone = true; return updateResult(12) }
        conflict = true
        return json({ id: 11, mode: 'conflict', upstream_version: '2.0.0' })
      }
      if (path === '/api/apps/conflict-resolver-batch') {
        resolvers.push(JSON.parse(options.body))
        return json({ chat_id: 'resolver', started: true })
      }
      if (path.includes('/12/')) return json({ update_available: !mapsDone, pending_update_state: 'none' })
      return json({ update_available: !resolved, pending_update_state: conflict && !resolved ? 'needs_resolution' : 'none' })
    })
    const doc = view.dom.window.document
    const parentPost = view.dom.window.parent.postMessage
    view.dom.window.parent.postMessage = (message, ...rest) => { posted.push(message); return parentPost?.call(view.dom.window.parent, message, ...rest) }
    try {
      if (place === 'one app') await confirmVoiceUpdate(view)
      else {
        await view.library('update')
        await updateAll(doc, beat)
        assert.deepEqual(resolvers, [], 'nothing starts before the owner answers')
        for (const id of ['maps', 'voice']) await pressSpot(doc, id, 'Allow and update', beat)
      }
      assert.deepEqual(resolvers, [{ app_ids: [11], resolution_policy: 'preserve_local' }], 'Möbius starts by itself, once, with the owner\'s default agent')
      assert.equal(doc.querySelector('.st-agent-choice'), null, 'no agent to choose')
      assert.ok(!posted.some(message => /chat/i.test(message?.type || '')), 'no chat opens')
      if (place === 'Update all') assert.equal(updateButton(doc, 'maps').getAttribute('aria-label'), 'Maps is updated')
      assert.match(spotText(doc, 'voice'), /VoiceJust startedWorking with an agent[\s\S]*See chat/)
      assert.ok(spotOf(doc, 'voice').querySelector('.st-lines .is-now').textContent, 'the row says an agent is at work')
      await view.library()
      assert.match(spotText(doc, 'voice'), /Working with an agent/)
      assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'See the chat about Voice', 'only the chat to open meanwhile')
      assert.ok(updateButton(doc, 'voice').querySelector('[role="progressbar"]'), 'still updating')
      assert.equal(doc.querySelector('[data-lib-app="voice"] .st-lines .is-now').textContent, 'Working with an agent', 'the row says what is going on the whole time')
      resolved = true
      await view.message()
      assert.equal(view.voiceAction(), 'Voice — ready')
      assert.doesNotMatch(doc.body.textContent, /Working with an agent/)
      assert.equal(doc.querySelector('.st-lines'), null)
      assert.equal(resolvers.length, 1, 'completion never starts Möbius or an install again')
    } finally { await view.close() }
  })
}

test('a blocked update Möbius cannot start on says so and can be tried again', async () => {
  let conflict = false
  let online = false
  let tries = 0
  const view = await mount(async path => {
    if (path === '/api/apps/') return json(installed())
    if (path.includes('/update-candidate-preview')) return preview(11)
    if (path === '/api/apps/install') { conflict = true; return json({ id: 11, mode: 'conflict', upstream_version: '2.0.0' }) }
    if (path === '/api/apps/conflict-resolver-batch') { tries++; return online ? json({ chat_id: 'resolver', started: true }) : json({ detail: 'No agent is connected' }, 503) }
    return json({ update_available: true, pending_update_state: conflict ? 'needs_resolution' : 'none' })
  })
  const doc = view.dom.window.document
  try {
    await confirmVoiceUpdate(view)
    await view.library()
    assert.match(spotText(doc, 'voice'), /No agent is connected[\s\S]*Your version still works/)
    assert.equal(tries, 1)
    online = true
    await pressSpot(doc, 'voice', 'Try again Voice')
    assert.equal(tries, 2)
    assert.match(spotText(doc, 'voice'), /Working with an agent/)
  } finally { await view.close() }
})

test('a completed update clears the sidebar count even when the re-check gives no answer', async () => {
  let updated = false
  const view = await mount(async path => {
    if (path === '/api/apps/') return json(installed(updated ? '2.0.0' : '1.0.0'))
    if (path.includes('/update-candidate-preview')) return preview(11)
    if (path === '/api/apps/install') { updated = true; return updateResult(11) }
    if (updated) return json({ detail: 'unavailable' }, 503)
    return json({ update_available: true, pending_update_state: 'none' })
  })
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  const latest = () => view.sidebar.reports.reduce((last, report) => (report.revision > last.revision ? report : last))
  try {
    await settle()
    assert.equal(latest().count, 1)
    await confirmVoiceUpdate(view)
    await view.message()
    await settle()
    assert.equal(latest().count, 0)
    assert.equal(view.sidebar.file.apps['11'].place, 'none')
  } finally { await view.close() }
})

test('the sidebar count drops with the re-check that follows a local update', async () => {
  let updated = false
  const view = await mount(async path => {
    if (path === '/api/apps/') return json(installed(updated ? '2.0.0' : '1.0.0'))
    if (path.includes('/update-candidate-preview')) return preview(11)
    if (path === '/api/apps/install') { updated = true; return updateResult(11) }
    return json({ update_available: !updated, pending_update_state: 'none' })
  })
  const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
  const latest = () => view.sidebar.reports.reduce((last, report) => (report.revision > last.revision ? report : last))
  try {
    await settle()
    assert.equal(latest().count, 1)
    await confirmVoiceUpdate(view)
    // The shell announces the finished update; the Store re-checks that app.
    await view.message()
    await settle()
    assert.equal(latest().count, 0)
    assert.equal(latest().revision, view.sidebar.file.generation)
    assert.equal(view.sidebar.file.apps['11'].place, 'none')
  } finally { await view.close() }
})
