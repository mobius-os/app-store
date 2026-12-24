import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-self-update-runtime')

async function selfUpdateModule() {
  const frontend = process.env.MOBIUS_FRONTEND_NODE_MODULES
  const requireFromFrontend = createRequire(join(frontend, 'package.json'))
  const { rolldown } = await import(pathToFileURL(requireFromFrontend.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const build = await rolldown({
    input: join(here, '..', 'ui', 'SelfUpdate.jsx'),
    platform: 'node',
    tsconfig: false,
    external: ['react', 'react/jsx-runtime'],
    resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
    transform: { jsx: 'react-jsx' },
  })
  const output = join(buildDir, 'self-update.mjs')
  await build.write({ file: output, format: 'es' })
  await build.close()
  return import(pathToFileURL(output).href)
}

const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'content-type': 'application/json' },
})

async function mount(fetchImpl, props = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.test/' })
  const old = {
    window: globalThis.window,
    document: globalThis.document,
    HTMLElement: globalThis.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
    fetch: globalThis.fetch,
  }
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: fetchImpl,
  })
  const root = createRoot(dom.window.document.getElementById('root'))
  const { useSelfUpdate, selfUpdateEntry, withSelfUpdate } = await selfUpdateModule()
  // The Store mounts one shared state behind the Updates row and the update
  // page; `self` is that state as last rendered.
  const live = {}
  function Harness() {
    const [fixing, setFixing] = React.useState(false)
    live.self = useSelfUpdate({ appId: 1, token: 'test-token', fixing, onFixing: () => setFixing(true), ...props })
    if (live.self.kind !== 'conflict') return null
    return React.createElement('div', { className: 'store-conflict' }, live.self.releaseName, fixing ? 'Möbius is working on it'
      : React.createElement('button', { 'aria-label': 'Update App Store', onClick: live.self.resolve }, 'Update'))
  }
  await act(async () => root.render(React.createElement(Harness)))
  return {
    dom,
    get self() { return live.self },
    // The Store's update as the update page shows it.
    entry: (step = {}) => selfUpdateEntry(live.self, 1, step),
    flow: (review, step) => withSelfUpdate(review, live.self, 1, step),
    async click(label) {
      const button = [...dom.window.document.querySelectorAll('body button')]
        .find(node => node.textContent === label || node.getAttribute('aria-label') === label)
      assert.ok(button, `button ${label} is visible`)
      await act(async () => button.click())
    },
    async close() {
      await act(async () => root.unmount())
      Object.assign(globalThis, old)
      dom.window.close()
      await rm(buildDir, { recursive: true, force: true })
    },
  }
}

test('an existing self-update conflict is fixed in the background, even when preview fails', async () => {
  const requests = []
  const posted = []
  const view = await mount(async (url, options = {}) => {
    requests.push({ url: String(url), options })
    if (String(url).includes('/update-check')) return json({
      update_available: true, pending_update_state: 'needs_resolution', upstream_version: '1.21.4',
    })
    if (String(url).includes('/update-candidate-preview')) return json({ detail: 'offline' }, 503)
    if (String(url).includes('/conflict-resolver-chat')) return json({ chat_id: 'resolver-chat' })
    throw new Error(`Unexpected request: ${url}`)
  })
  view.dom.window.postMessage = message => posted.push(message)
  try {
    await view.click('Update App Store')
    const resolverCalls = requests.filter(request => request.url.includes('/conflict-resolver-chat'))
    assert.equal(resolverCalls.length, 1)
    assert.deepEqual(JSON.parse(resolverCalls[0].options.body), { resolution_policy: 'preserve_local' }, 'the background agent is the owner default')
    assert.equal(posted.length, 0, 'no chat opens')
    assert.match(view.dom.window.document.body.textContent, /Möbius is working on it/)
    assert.equal(view.dom.window.document.querySelector('.store-conflict button'), null, 'nothing is left to press')
  } finally {
    await view.close()
  }
})

test('a conflict during the Store update goes straight to Möbius, without a second tap', async () => {
  let installs = 0
  let resolvers = 0
  const view = await mount(async (url) => {
    const path = String(url)
    if (path.includes('/update-check')) return json({ update_available: true, pending_update_state: 'none' })
    if (path.includes('/update-candidate-preview')) return json({
      app_id: 1, source_digest: 'a'.repeat(64), upstream_commit: 'b'.repeat(40),
      capability_preview: {
        manifest: { version: '1.21.4' }, capability_digest: 'c'.repeat(64), access_rows: [], installed_access_rows: [],
        capability_diff: { unknown_previous: false, added: [], removed: [], changed: [] },
      },
    })
    if (path === '/api/apps/install') {
      installs++
      return json({ id: 1, mode: 'conflict', conflict_paths: ['mobius.json'] })
    }
    if (path.includes('/conflict-resolver-chat')) {
      resolvers++
      return json({ chat_id: 'resolver-chat' })
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  try {
    assert.equal(view.dom.window.document.querySelector('.store-conflict'), null, 'an ordinary update is not a conflict')
    await act(async () => view.self.install())
    assert.equal(view.entry({ confirmed: true }).status, 'conflict')
    assert.match(view.dom.window.document.body.textContent, /Möbius is working on it/)
    assert.equal(resolvers, 1)
    assert.equal(installs, 1)
  } finally {
    await view.close()
  }
})

test('a transient unknown check keeps the Update offer until resolution is confirmed', async () => {
  let checks = 0
  const view = await mount(async (url) => {
    if (String(url).includes('/update-candidate-preview')) return json({ detail: 'offline' }, 503)
    if (String(url).includes('/update-check')) {
      checks++
      if (checks === 1) return json({ update_available: true, pending_update_state: 'needs_resolution' })
      if (checks === 2) return json({ update_available: null, pending_update_state: 'unknown' })
      return json({ update_available: false, pending_update_state: 'none' })
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  try {
    assert.ok(view.dom.window.document.querySelector('button[aria-label="Update App Store"]'))
    await act(async () => view.dom.window.dispatchEvent(new view.dom.window.Event('focus')))
    assert.ok(view.dom.window.document.querySelector('button[aria-label="Update App Store"]'))
    await act(async () => view.dom.window.dispatchEvent(new view.dom.window.Event('focus')))
    assert.equal(view.dom.window.document.querySelector('.store-conflict'), null)
  } finally {
    await view.close()
  }
})

test('focus does not re-check for a Store update unless a conflict is showing', async () => {
  let checks = 0
  const view = await mount(async (url) => {
    if (String(url).includes('/update-candidate-preview')) return json({ detail: 'offline' }, 503)
    if (String(url).includes('/update-check')) {
      checks++
      if (checks === 1) return json({ update_available: true, pending_update_state: 'needs_resolution' })
      return json({ update_available: false, pending_update_state: 'none' })
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  const focus = () => act(async () => view.dom.window.dispatchEvent(new view.dom.window.Event('focus')))
  try {
    assert.equal(checks, 1)
    await focus()
    assert.equal(checks, 2)
    assert.equal(view.dom.window.document.querySelector('.store-conflict'), null)
    await focus()
    await focus()
    assert.equal(checks, 2)
  } finally {
    await view.close()
  }
})

test('focus never checks for a Store update when nothing is pending', async () => {
  let checks = 0
  const view = await mount(async (url) => {
    if (String(url).includes('/update-candidate-preview')) return json({ detail: 'offline' }, 503)
    if (String(url).includes('/update-check')) {
      checks++
      return json({ update_available: false, pending_update_state: 'none' })
    }
    throw new Error(`Unexpected request: ${url}`)
  })
  try {
    for (let i = 0; i < 5; i++) {
      await act(async () => view.dom.window.dispatchEvent(new view.dom.window.Event('focus')))
    }
    assert.equal(checks, 1)
  } finally {
    await view.close()
  }
})

test('a pending conflict names its receipt version, not a newer published release', async () => {
  const view = await mount(async (url) => {
    const path = String(url)
    if (path.includes('/update-check')) return json({
      update_available: true, pending_update_state: 'needs_resolution', upstream_version: '1.21.4',
    })
    if (path.includes('/update-candidate-preview')) return json({
      app_id: 1, source_digest: 'a'.repeat(64), upstream_commit: 'b'.repeat(40),
      capability_preview: {
        manifest: { version: '1.22.0' }, capability_digest: 'c'.repeat(64), access_rows: [], installed_access_rows: [],
        capability_diff: { unknown_previous: false, added: [], removed: [], changed: [] },
      },
    })
    throw new Error(`Unexpected request: ${url}`)
  })
  try {
    const text = view.dom.window.document.body.textContent
    assert.match(text, /1\.21\.4/)
    assert.doesNotMatch(text, /1\.22\.0/)
    assert.ok(view.dom.window.document.querySelector('.store-conflict'))
    assert.ok(view.dom.window.document.querySelector('button[aria-label="Update App Store"]'))
  } finally {
    await view.close()
  }
})

const preview = (diff = { unknown_previous: false, added: [], removed: [], changed: [] }) => ({
  app_id: 1, source_digest: 'a'.repeat(64), upstream_commit: 'b'.repeat(40),
  capability_preview: {
    manifest: { version: '1.22.0' }, capability_digest: 'c'.repeat(64),
    access_rows: [{ id: 'manage_apps', title: 'Install and remove apps' }],
    installed_access_rows: [{ id: 'manage_apps', title: 'Install and remove apps' }],
    capability_diff: diff,
  },
})

const routes = ({ check = {}, candidate = () => json(preview()), install = () => json({ id: 1, mode: 'updated' }), other } = {}) => async (url, options) => {
  const path = String(url)
  if (path.includes('/update-check')) return json({ update_available: true, pending_update_state: 'none', ...check })
  if (path.includes('/update-candidate-preview')) return candidate()
  if (path === '/api/apps/install') return install(JSON.parse(options.body))
  const answer = other?.(path)
  if (answer) return answer
  throw new Error(`Unexpected request: ${url}`)
}

test('a new App Store version waits: nothing opens or installs by itself, and it installs exactly what was reviewed', async () => {
  const installs = []
  const view = await mount(routes({ install: body => { installs.push(body); return json({ id: 1, mode: 'updated' }) } }))
  const doc = view.dom.window.document
  try {
    assert.equal(doc.querySelectorAll('[role="dialog"], dialog').length, 0, 'no popup')
    assert.equal(view.self.pending, true, 'it counts with the other updates')
    assert.equal(view.entry().status, 'ready')
    assert.equal(view.entry({ confirmed: true }).status, 'queued', 'confirmed, it waits for its turn')
    assert.equal(installs.length, 0)
    await act(async () => view.self.install())
    await act(async () => view.self.install())
    assert.equal(installs.length, 1, 'a finished update never installs again')
    assert.equal(installs[0].reviewed_upstream_commit, 'b'.repeat(40))
    assert.equal(installs[0].reviewed_source_digest, 'a'.repeat(64))
    assert.equal(installs[0].reviewed_capability_digest, 'c'.repeat(64))
    assert.equal(view.entry({ confirmed: true }).status, 'updated')
    assert.equal(view.self.pending, false)
  } finally {
    await view.close()
  }
})

test("the App Store joins the other apps' review, last, and only as far as the owner took it", async () => {
  const view = await mount(routes())
  const other = (status, extra) => ({ item: { id: 'voice' }, status, ...extra })
  const names = review => review.entries.map(entry => entry.item.id)
  try {
    const batch = { phase: 'review', entries: [other('ready')], error: '' }
    assert.equal(view.flow(batch, null), batch, 'left out unless the owner chose it')
    assert.equal(view.flow(null, null), null)
    assert.deepEqual(names(view.flow(batch, {})), ['voice', 'store'])
    assert.equal(view.flow(batch, {}).phase, 'review')
    assert.equal(view.flow({ ...batch, phase: 'applying' }, { confirmed: true }).phase, 'applying')
    assert.equal(view.flow({ ...batch, entries: [other('updated')] }, { confirmed: true }).phase, 'applying', 'its turn comes when the others are done')
    assert.equal(view.flow({ ...batch, entries: [other('failed')] }, { confirmed: true }).phase, 'review', 'a problem is shown before the Store reloads')
    assert.equal(view.flow({ ...batch, error: 'Refused' }, { confirmed: true }).phase, 'review')
  } finally {
    await view.close()
  }
})

test('an update whose preview is unavailable stays visible but cannot install until it is read', async () => {
  let installs = 0
  let online = false
  const view = await mount(routes({
    check: { upstream_version: '1.22.0', local_version: '1.21.0' },
    candidate: () => (online ? json(preview()) : json({ detail: 'offline' }, 503)),
    install: () => { installs++; return json({ id: 1, mode: 'updated' }) },
  }))
  try {
    assert.equal(view.self.pending, true)
    assert.equal(view.self.releaseName, '1.22.0')
    assert.equal(view.entry().status, 'failed')
    assert.equal(view.entry().retryable, true)
    await act(async () => view.self.install())
    assert.equal(installs, 0)
    online = true
    await act(async () => view.self.retryReview())
    assert.equal(view.entry().status, 'ready')
    assert.equal(installs, 0, 'reading it again installs nothing')
  } finally {
    await view.close()
  }
})

test('a failed Store update says why and can be reviewed again', async () => {
  let installs = 0
  const view = await mount(routes({ install: () => { installs++; return json({ detail: 'The publisher is unreachable' }, 502) } }))
  try {
    await act(async () => view.self.install())
    assert.equal(installs, 1)
    assert.equal(view.entry({ confirmed: true }).status, 'failed')
    assert.match(view.entry({ confirmed: true }).error, /unreachable/)
    assert.equal(view.self.pending, true)
    await act(async () => view.self.reset())
    assert.equal(view.entry().status, 'ready')
    assert.equal(installs, 1, 'trying again starts from the review')
  } finally {
    await view.close()
  }
})

test('access that changed after the review installs nothing and is reviewed as the new request', async () => {
  let reads = 0
  const wider = { ...preview({ unknown_previous: false, added: ['data.manage_apps'], removed: [], changed: [], widens: true }) }
  wider.capability_preview.capability_digest = 'd'.repeat(64)
  const view = await mount(routes({
    candidate: () => json(reads++ ? wider : preview()),
    install: () => json({ detail: { code: 'capability_changed', capability_digest: 'd'.repeat(64) } }, 409),
  }))
  try {
    await act(async () => view.self.install())
    assert.equal(view.entry({ confirmed: true }).status, 'failed')
    assert.match(view.entry({ confirmed: true }).error, /nothing was installed/)
    await act(async () => view.self.reset())
    const again = view.entry()
    assert.equal(again.status, 'ready')
    assert.equal(again.prepared.capabilityReview.preview.capability_digest, 'd'.repeat(64))
    assert.equal(again.prepared.capabilityReview.preview.capability_diff.widens, true, 'the new request is asked about')
  } finally {
    await view.close()
  }
})

test('the release changes are read only for Updates, through the proxy, without merge commits', async () => {
  let compares = 0
  const answers = () => routes({
    check: { installed_source_revision: 'e'.repeat(40) },
    other: path => {
      if (!path.startsWith('/api/proxy?url=')) return null
      compares++
      const target = decodeURIComponent(path.slice('/api/proxy?url='.length))
      assert.equal(target, `https://api.github.com/repos/mobius-os/app-store/compare/${'e'.repeat(40)}...${'b'.repeat(40)}`)
      return json({ commits: [
        { parents: [{}], commit: { message: 'Read the recoverable-apps list together with the installed apps\n\nLonger body.', committer: { date: '2026-10-30T10:00:00Z' } } },
        { parents: [{}, {}], commit: { message: 'Merge pull request #101', committer: { date: '2026-10-30T11:00:00Z' } } },
      ] })
    },
  })
  const browsing = await mount(answers())
  try { assert.equal(compares, 0, 'nothing is read outside Updates') } finally { await browsing.close() }
  const view = await mount(answers(), { readLibraryNotes: true })
  try {
    for (let i = 0; i < 40 && view.self.notes.status === 'loading'; i++) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)) })
    }
    assert.equal(compares, 1)
    assert.deepEqual(view.entry().notes.items, ['Read the recoverable-apps list together with the installed apps'])
    assert.match(view.self.notes.releasedAt, /^2026-10-30/)
  } finally {
    await view.close()
  }
})

test('the Store\'s own check is read under a claimed sidebar-count generation and recorded', async () => {
  const order = []
  const libraryUpdates = {
    async claim() { order.push('claim'); return 6 },
    async record(generation, round) { order.push(['record', generation, round.checks[1]?.available]); return 'reported' },
  }
  const view = await mount(async (url) => {
    const path = String(url)
    if (path.includes('/update-check')) {
      order.push('check')
      return json({ update_available: true, pending_update_state: 'none' })
    }
    if (path.includes('/update-candidate-preview')) return json({ detail: 'offline' }, 503)
    throw new Error(`Unexpected request: ${url}`)
  }, { libraryUpdates })
  try {
    assert.deepEqual(order, ['claim', 'check', ['record', 6, true]])
  } finally {
    await view.close()
  }
})

function recordingLibraryUpdates() {
  const calls = []
  return {
    calls,
    async claim() { calls.push('claim'); return 6 },
    async record(generation, round) { calls.push(['record', generation, round.checks[1]?.available ?? null]); return 'reported' },
    async confirm(checks) { calls.push(['confirm', checks[1]]); return 'reported' },
  }
}

for (const mode of ['updated', 'conflict']) {
  test(`the Store's own ${mode} update is recorded for the sidebar count as it happens`, async () => {
    const libraryUpdates = recordingLibraryUpdates()
    const view = await mount(async (url) => {
      const path = String(url)
      if (path.includes('/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (path.includes('/update-candidate-preview')) return json(preview())
      if (path === '/api/apps/install') return json({ id: 1, mode })
      throw new Error(`Unexpected request: ${url}`)
    }, { libraryUpdates })
    try {
      await act(async () => view.self.install())
      assert.deepEqual(libraryUpdates.calls.filter(call => call[0] === 'confirm'), [['confirm', mode === 'conflict'
        ? { available: true, pendingUpdateState: 'needs_resolution' }
        : { available: false, pendingUpdateState: 'none' }]])
    } finally {
      await view.close()
    }
  })
}

test('a conflict re-check on focus is read under a claimed generation and recorded', async () => {
  const libraryUpdates = recordingLibraryUpdates()
  let checks = 0
  const view = await mount(async (url) => {
    const path = String(url)
    if (path.includes('/update-candidate-preview')) return json({ detail: 'offline' }, 503)
    if (path.includes('/update-check')) {
      checks++
      return json(checks === 1
        ? { update_available: true, pending_update_state: 'needs_resolution' }
        : { update_available: false, pending_update_state: 'none' })
    }
    throw new Error(`Unexpected request: ${url}`)
  }, { libraryUpdates })
  try {
    libraryUpdates.calls.length = 0
    await act(async () => view.dom.window.dispatchEvent(new view.dom.window.Event('focus')))
    assert.deepEqual(libraryUpdates.calls, ['claim', ['record', 6, false]])
  } finally {
    await view.close()
  }
})
