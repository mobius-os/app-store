import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { act } from 'react'
import { ASSET_CACHE, MICROPHONE, platformContract, platformPreview } from './capability-fixtures.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-review-runtime')
const frontend = process.env.MOBIUS_FRONTEND_NODE_MODULES

async function bundle(input, name) {
  const requireFromFrontend = createRequire(join(frontend, 'package.json'))
  const { rolldown } = await import(pathToFileURL(requireFromFrontend.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const build = await rolldown({
    input: join(here, '..', input),
    platform: 'node',
    tsconfig: false,
    external: ['react', 'react/jsx-runtime'],
    resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
    transform: { jsx: 'react-jsx' },
  })
  const output = join(buildDir, `${name}.mjs`)
  await build.write({ file: output, format: 'es' })
  await build.close()
  return import(pathToFileURL(output).href)
}
const modalModule = () => bundle(join('ui', 'UpdateReviewModal.jsx'), 'modal')

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
const capabilityPreview = { capability_digest: 'c'.repeat(64), access_rows: [], installed_access_rows: [], capability_diff: { unknown_previous: false, added: [], removed: [], changed: [] } }
const candidate = id => ({ app_id: id, upstream_version: '2.0.0', upstream_diff: '', source_digest: 'a'.repeat(64), upstream_commit: 'b'.repeat(40), capability_preview: capabilityPreview })
const voiceRow = { id: 11, slug: 'voice', name: 'Voice', manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-voice/main#manifest-id=voice', source_manifest: { id: 'voice', url: 'https://raw.githubusercontent.com/mobius-os/app-voice/main/mobius.json' }, manifest: { id: 'voice', name: 'Voice', version: '1.0.0' } }
const memoryRow = { id: 12, slug: 'memory', name: 'Memory', manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-memory/main#manifest-id=memory', source_manifest: { id: 'memory', url: 'https://raw.githubusercontent.com/mobius-os/app-memory/main/mobius.json' }, manifest: { id: 'memory', name: 'Memory', version: '1.0.0' } }

function useDom() {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.test/' })
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT', 'fetch', 'ResizeObserver']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true }
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new dom.window.Event('close')) }
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  dom.window.ResizeObserver = globalThis.ResizeObserver
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}
  dom.window.mobius = { signal() {} }
  dom.window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
  return {
    dom,
    restore() { Object.assign(globalThis, old); dom.window.close() },
  }
}

// The whole Store, against a fetch fixture. `routes` answers first; the
// catalog and manifests are served from the bundled snapshots.
async function mountApp(dom, routes) {
  const { MANIFEST_SNAPSHOTS } = await import('../manifest-snapshots.js')
  globalThis.fetch = async (url, options = {}) => {
    const path = String(url)
    if (path === '/api/models') return json({ providers: { codex: [{ id: 'test', label: 'Test agent' }] } })
    if (path === '/api/owner/model-prefs') return json({ selected_agent: { provider: 'codex', model: 'test' } })
    if (path === '/api/auth/providers/status') return json({ codex: { configured: true } })
    const answer = await routes(path, options)
    if (answer) return answer
    if (path.startsWith('/api/proxy?')) {
      const remote = decodeURIComponent(path.split('url=')[1] || '')
      if (remote.endsWith('/catalog.json')) return json({ schema: 1, apps: [] })
      if (remote.includes('app-voice')) return json(MANIFEST_SNAPSHOTS.voice)
      if (remote.includes('app-memory')) return json(MANIFEST_SNAPSHOTS.memory)
      if (remote.includes('app-contribute')) return json(MANIFEST_SNAPSHOTS.contribute)
    }
    return json({}, 404)
  }
  const { default: App } = await bundle('index.jsx', `app-${Math.random().toString(36).slice(2)}`)
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => root.render(React.createElement(App, { appId: 999, token: 'tok' })))
  await act(async () => { await wait(20) })
  await act(async () => dom.window.document.querySelector('#st-tab-library').click())
  // Update all and update results live in Library's Updates tab.
  await act(async () => dom.window.document.querySelector('[data-library-tab="update"]')?.click())
  return root
}

test('each Library tab controls the same rendered panel and supplies its current label', async () => {
  const { dom, restore } = useDom()
  const doc = dom.window.document
  let root
  try {
    root = await mountApp(dom, () => null)
    const strip = doc.querySelector('[role="tablist"][aria-label="Library"]')
    const tabs = [...strip.querySelectorAll('[role="tab"]')]
    assert.equal(tabs.length, 6)
    assert.equal(tabs[0].dataset.libraryTab, 'home', 'Library opens on Home')
    const panel = doc.getElementById(tabs[0].getAttribute('aria-controls'))
    assert.ok(panel, 'the controlled panel is rendered')
    assert.equal(panel.getAttribute('role'), 'tabpanel')
    assert.equal(panel.tabIndex, 0, 'the panel is reachable even when empty')
    assert.equal(strip.contains(panel) || panel.contains(strip), false)

    for (const tab of tabs) {
      await act(async () => tab.click())
      assert.equal(doc.getElementById(tab.getAttribute('aria-controls')), panel)
      assert.equal(panel.getAttribute('aria-labelledby'), tab.id)
      assert.equal(strip.querySelector('[aria-selected="true"]'), tab)
    }

    tabs.at(-1).focus()
    await act(async () => tabs.at(-1).dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })))
    assert.equal(doc.activeElement, tabs[0], 'arrow navigation wraps from Your apps to Home')
    assert.equal(panel.getAttribute('aria-labelledby'), tabs[0].id)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
  }
})

test('searching from Library opens Store results without remounting the Store body', async () => {
  const { dom, restore } = useDom()
  const doc = dom.window.document
  let root
  try {
    root = await mountApp(dom, async path => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      return null
    })
    await act(async () => doc.querySelector('[data-library-tab="installed"]').click())
    const voiceCard = () => [...doc.querySelectorAll('.st-card')].find(node => node.querySelector('.st-card-open')?.textContent === 'Voice')
    // Installed is a poster grid; each poster opens the app's Library page.
    const poster = [...doc.querySelectorAll('[data-lib-capsule]')].find(node => node.querySelector('.st-lib-capsule-name')?.textContent === 'Voice')
    assert.ok(poster, 'Installed lists Voice')
    const panel = doc.getElementById('st-library-panel')
    assert.ok(panel.contains(poster))

    const input = doc.getElementById('st-catalog-search')
    const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
    // react-dom loads before this file installs a DOM, so React watches text
    // fields through its keyup fallback rather than the input event.
    const type = async value => act(async () => {
      input.focus()
      setValue.call(input, value)
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
      input.dispatchEvent(new dom.window.KeyboardEvent('keyup', { key: value.at(-1) || 'Backspace', bubbles: true }))
    })

    // The header field searches the whole Store, so its results replace Library.
    await type('v')
    assert.ok(!doc.querySelector('[role="tablist"][aria-label="Library"]'), 'search hides the Library tabs')
    assert.equal(panel.isConnected, true, 'the panel element stays mounted while searching')
    assert.equal(panel.hasAttribute('role') || panel.hasAttribute('id'), false, 'without tabs it is no longer a tab panel')
    assert.ok(voiceCard(), 'the Store results list Voice')

    await type('')
    assert.equal(panel.isConnected, true, 'clearing the search keeps the same body')

    // Leaving for another Store tab and coming back to Library keeps the body too.
    await act(async () => doc.querySelector('#st-tab-apps').click())
    assert.ok(panel.isConnected && !panel.hasAttribute('role'), 'Apps reuses the same, untabbed body')
    await act(async () => doc.querySelector('#st-tab-library').click())
    assert.ok(doc.getElementById('st-library-panel') === panel, 'Library returns to the same panel')
    await act(async () => doc.querySelector('[data-library-tab="installed"]').click())
    assert.equal(panel.getAttribute('aria-labelledby'), 'st-libtab-installed', 'the tabs control the same panel again')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
  }
})

function entry(id, status = 'ready', extra = {}) {
  return {
    item: { id, manifest_url: `https://example.test/${id}/mobius.json`, manifest: { name: id, version: '2.0.0' } },
    status,
    error: '',
    prepared: {
      installedApp: { id: id.length },
      preview: { source_digest: 'a'.repeat(64), upstream_diff: '' },
      capabilityReview: { preview: capabilityPreview },
    },
    ...extra,
  }
}

test('update agent chooser uses provider defaults unless model effort levels override them', async () => {
  const { dom, restore } = useDom()
  const { UpdateAgentChooser } = await modalModule()
  const root = createRoot(dom.window.document.getElementById('root'))
  const started = []
  try {
    for (const [provider, levels, savedEffort, expectedEffort, scale] of [
      ['codex', undefined, 'xhigh', 'xhigh', 'xhigh'],
      ['codex', null, 'none', 'none', 'xhigh'],
      ['claude', undefined, 'max', 'max', 'ultracode'],
      ['claude', null, 'ultracode', 'ultracode', 'ultracode'],
      ['mobius', undefined, 'max', 'max', 'max'],
      ['other', undefined, 'high', 'high', 'high'],
      ['claude', [], 'max', undefined, null],
      ['claude', ['low', 'max', 'ultra'], 'max', 'max', 'ultra'],
    ]) {
      globalThis.fetch = async url => json(url === '/api/models'
        ? { providers: { [provider]: [{ id: 'test', label: 'Test', ...(levels === undefined ? {} : { effort_levels: levels }) }] } }
        : url === '/api/owner/model-prefs'
          ? { selected_agent: { provider, model: 'test', effort: savedEffort } }
          : { [provider]: { configured: true } })
      await act(async () => { root.render(React.createElement(UpdateAgentChooser, { token: 'tok', onStart: agent => started.push(agent), onCancel() {} })); await wait(5) })
      const doc = dom.window.document
      assert.equal(doc.querySelector('.st-agent-choice-badge')?.textContent, expectedEffort)
      await act(async () => doc.querySelector('.st-agent-choice-current').click())
      assert.equal(doc.querySelector('.st-agent-choice-effort-scale span:last-child')?.textContent ?? null, scale)
      await act(async () => doc.querySelector('.st-agent-choice-actions button.st-btn-primary').click())
      assert.deepEqual(started.at(-1), { provider, model: 'test', ...(expectedEffort ? { effort: expectedEffort } : {}) })
      await act(async () => root.render(null))
    }
  } finally {
    await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('update agent chooser does not dispatch a saved effort outside the selected provider scale', async () => {
  const { dom, restore } = useDom()
  const { UpdateAgentChooser } = await modalModule()
  const root = createRoot(dom.window.document.getElementById('root'))
  const started = []
  try {
    globalThis.fetch = async url => json(url === '/api/models'
      ? { providers: { claude: [{ id: 'test', label: 'Test' }] } }
      : url === '/api/owner/model-prefs'
        ? { selected_agent: { provider: 'claude', model: 'test', effort: 'ultra' } }
        : { claude: { configured: true } })
    await act(async () => { root.render(React.createElement(UpdateAgentChooser, { token: 'tok', onStart: agent => started.push(agent), onCancel() {} })); await wait(5) })
    const doc = dom.window.document
    assert.match(doc.querySelector('[role="alert"]')?.textContent || '', /saved effort is unavailable/i)
    assert.equal(doc.querySelector('.st-agent-choice-actions button.st-btn-primary').disabled, true)
    assert.deepEqual(started, [])
  } finally {
    await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('Library Resolve all opens agent chooser before starting any resolver', async () => {
  const { dom, restore } = useDom()
  const posts = []
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (options.method === 'POST') posts.push({ path, body: JSON.parse(options.body || '{}') })
      // Fix all is for several changed apps; a single one keeps its own row Review.
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/1[12]\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'needs_resolution' })
      if (/^\/api\/apps\/1[12]\/conflict-resolver-chat$/.test(path)) return json({ chat_id: `resolver-${path}` })
      return null
    })
    const doc = dom.window.document
    // Fix all lives in Library › Needs you.
    const libraryTab = [...doc.querySelectorAll('button.st-tab')].find(button => button.textContent.startsWith('Library'))
    await act(async () => { libraryTab.click(); await wait(5) })
    await act(async () => { doc.querySelector('[data-library-tab="needs"]').click(); await wait(5) })
    const resolveAll = doc.querySelector('.st-resolve-all-trigger')
    assert.ok(resolveAll, 'conflict appears in Library › Needs you')
    await act(async () => { resolveAll.click(); await wait(5) })
    assert.ok(doc.querySelector('.st-agent-choice'), 'the click event must not become the agent choice')
    assert.deepEqual(posts, [], 'no resolver starts before agent confirmation')
    await act(async () => { doc.querySelector('.st-agent-choice-actions button.st-btn-primary').click(); await wait(5) })
    const body = { resolution_policy: 'preserve_local', agent: { provider: 'codex', model: 'test' } }
    assert.deepEqual([...posts].sort((a, b) => a.path.localeCompare(b.path)), [
      { path: '/api/apps/11/conflict-resolver-chat', body },
      { path: '/api/apps/12/conflict-resolver-chat', body },
    ])
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('Contribute may need setup and an update but counts once in Library navigation', async () => {
  const { dom, restore } = useDom()
  const doc = dom.window.document
  let root
  try {
    root = await mountApp(dom, path => {
      if (path === '/api/apps/') return json([
        { id: 13, slug: 'contribute', name: 'Contribute', version: '2.0.0',
          source_manifest: { id: 'contribute', url: 'https://raw.githubusercontent.com/mobius-os/app-contribute/main/mobius.json' } },
        { id: 14, slug: 'built-in', name: 'Built-in tool' },
      ])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (path.startsWith('/api/apps/13/update-check')) return json({
        update_available: true, pending_update_state: 'none', upstream_version: '2.0.0', access_change: 'widens',
      })
      return null
    })
    const panel = doc.querySelector('#st-library-panel')
    const tab = id => doc.querySelector(`[data-library-tab="${id}"]`)
    const count = id => tab(id).querySelector('.st-libtab-count').textContent
    assert.deepEqual(['needs', 'update', 'installed'].map(count), ['1', '1', '1'])
    // One app needs the owner, so the Library tab carries one quiet dot (no number).
    assert.equal(doc.querySelectorAll('#st-tab-library .st-tab-dot').length, 1)
    assert.equal(doc.querySelector('#st-tab-library .st-tab-dot').getAttribute('aria-label'), '1 app needs you in Library')
    assert.match(panel.textContent, /Contribute/)
    assert.match(panel.textContent, /Rebuilt/)
    assert.doesNotMatch(panel.textContent, /same version label|Release notes unavailable/)
    const accessBadge = panel.querySelector('.st-libpane.is-update .st-card-update-summary .st-status-badge.is-warning')
    assert.equal(accessBadge?.textContent, 'Requests broader access')
    assert.equal(accessBadge.querySelector('.st-access-widening-icon')?.getAttribute('aria-hidden'), 'true')
    assert.ok(panel.querySelector('button[aria-label="Update Contribute"]'))
    await act(async () => tab('needs').click())
    assert.match(panel.textContent, /Contribute[\s\S]*Finish.*setup/i)
    await act(async () => tab('installed').click())
    assert.equal(panel.querySelectorAll('[data-lib-capsule]').length, 1, 'Installed shows each app once, as a poster')
    const toolbar = panel.querySelector('.st-lib-installed-toolbar')
    assert.match(toolbar?.textContent || '', /1 app from the Store/)
    assert.ok(toolbar.querySelector('button[aria-pressed="true"]'), 'the count and current sort share the Installed toolbar')
    assert.doesNotMatch(panel.textContent, /Built-in tool/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('failed entries offer Try again or Ask agent by retryability, and only confirmation applies', async () => {
  const { dom, restore } = useDom()
  const { UpdateReviewModal } = await modalModule()
  const root = createRoot(dom.window.document.getElementById('root'))
  const calls = { confirm: 0, retry: [], agent: [] }
  const props = { onClose() {}, onConfirm() { calls.confirm++ }, onRetry(id) { calls.retry.push(id) }, onAskAgent(entries) { calls.agent.push(entries.map(e => e.item.id)) }, onResolveOne() {}, onOpenChat() {} }
  const buttonsOf = id => [...dom.window.document.querySelectorAll('.st-update-review-section')]
    .find(section => section.querySelector('h3').textContent === id)
    .querySelectorAll('button')
  try {
    const review = { phase: 'review', batchId: 'b', entries: [
      entry('transient', 'failed', { error: 'Git transfer timed out', retryable: true, errorCode: 'git_transfer_timeout' }),
      entry('permanent', 'failed', { error: 'Repository not found', retryable: false, errorCode: 'git_update_unavailable' }),
      entry('legacy', 'failed', { error: 'Build failed', retryable: null }),
      entry('not-applied', 'failed', { error: 'Not applied', retryable: false, errorCode: 'update_not_applied' }),
    ] }
    await act(async () => root.render(React.createElement(UpdateReviewModal, { ...props, review })))
    assert.equal(dom.window.document.querySelector('button.st-btn-primary'), null, 'nothing is ready to confirm')
    assert.deepEqual([...buttonsOf('transient')].map(b => b.textContent), ['Try again'])
    assert.deepEqual([...buttonsOf('permanent')].map(b => b.textContent), ['Ask agent'])
    assert.deepEqual([...buttonsOf('legacy')].map(b => b.textContent), ['Try again', 'Ask agent'], 'an older platform that does not say gets both')
    assert.deepEqual([...buttonsOf('not-applied')].map(b => b.textContent), ['Try again'], 'a release that never ran can be reviewed again')
    await act(async () => buttonsOf('transient')[0].click())
    await act(async () => buttonsOf('permanent')[0].click())
    assert.deepEqual(calls.retry, ['transient'])
    assert.deepEqual(calls.agent, [['permanent']])
    assert.equal(calls.confirm, 0)
    await act(async () => root.render(React.createElement(UpdateReviewModal, { ...props, review: { ...review, entries: [entry('transient'), review.entries[1]] } })))
    assert.match(dom.window.document.body.textContent, /Repository not found/)
    assert.equal(calls.confirm, 0, 'a retried check cannot apply a release')
    await act(async () => dom.window.document.querySelector('button.st-btn-primary').click())
    assert.equal(calls.confirm, 1)
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('the dialog shows per-app progress and can be closed while the batch continues', async () => {
  const { dom, restore } = useDom()
  const { UpdateReviewModal } = await modalModule()
  const root = createRoot(dom.window.document.getElementById('root'))
  let closed = 0
  const doc = dom.window.document
  try {
    const review = { phase: 'applying', batchId: 'b', entries: [
      entry('one', 'updated'), entry('two', 'applying'), entry('three', 'queued'),
      entry('four', 'conflict', { resolver: { chat_id: 'old', message: 'Another chat is still resolving an earlier update of four; open or stop it there.' } }),
      entry('five', 'failed', { error: 'boom', retryable: true }),
    ] }
    await act(async () => root.render(React.createElement(UpdateReviewModal, { review, onClose() { closed++ }, onConfirm() {} })))
    assert.equal(doc.querySelector('#st-update-review-title').textContent, 'Updating apps')
    assert.match(doc.querySelector('.st-update-review-subtitle').textContent, /3 of 5 finished · 2 in progress/)
    const labels = [...doc.querySelectorAll('.st-update-status')].map(node => node.textContent)
    assert.deepEqual(labels, ['Updated', 'Updating…', 'Queued', 'Local edits need review', 'Could not update'])
    assert.match(doc.body.textContent, /still resolving an earlier update of four/, 'the server says why the chat is reused')
    assert.doesNotMatch(doc.body.textContent, /An agent is reconciling your edits/)
    assert.ok([...doc.querySelectorAll('.st-update-review-section button')].filter(button => button.textContent !== 'Open resolver chat').every(button => button.disabled), 'per-app actions wait for the batch')
    const close = doc.querySelector('.st-update-review-actions .st-btn-ghost')
    assert.equal(close.textContent, 'Continue in background')
    assert.equal(close.disabled, false)
    await act(async () => close.click())
    assert.equal(closed, 1)
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('update review leads with verified changes and keeps technical details collapsed', async () => {
  const { dom, restore } = useDom()
  const { UpdateReviewModal } = await modalModule()
  const root = createRoot(dom.window.document.getElementById('root'))
  const ready = entry('Pocket List')
  ready.prepared.preview.upstream_diff = 'diff --git a/index.jsx b/index.jsx\n--- a/index.jsx\n+++ b/index.jsx\n@@ -1 +1 @@\n-old\n+new\n'
  const props = { onClose() {}, onConfirm() {}, onAskAgent() {}, onResolveOne() {} }
  const render = (entries, extra = {}) => act(async () => root.render(React.createElement(UpdateReviewModal, { ...props, review: { phase: 'review', entries, ...extra } })))
  try {
    await render([ready])
    const details = dom.window.document.querySelector('details.st-update-technical')
    assert.ok(details)
    assert.equal(details.open, false)
    assert.match(dom.window.document.body.textContent, /What changed/)
    assert.match(dom.window.document.body.textContent, /1 file changed/)
    assert.match(dom.window.document.querySelector('.st-update-facts').textContent, /Access.*No new access/)
    assert.match(dom.window.document.querySelector('button.st-btn-primary').textContent, /Confirm update/)
    await render([entry('Local edits', 'conflict')])
    assert.match(dom.window.document.body.textContent, /Local edits need review/)
    assert.match(dom.window.document.body.textContent, /Local changes must be reconciled before updating/)
    assert.deepEqual([...dom.window.document.querySelectorAll('.st-update-review-section button')].map(b => b.textContent), ['Fix in chat'], 'a conflict offers only the resolver')
    assert.equal(dom.window.document.querySelector('button.st-btn-primary'), null)
    await render([entry('Pocket List', 'updated')], { batchId: 'b' })
    assert.match(dom.window.document.body.textContent, /Update results/)
    assert.match(dom.window.document.body.textContent, /1 updated · 0 need attention/)
    assert.equal(dom.window.document.querySelector('button.st-btn-primary'), null)
    assert.equal([...dom.window.document.querySelectorAll('button')].some(b => /agent/i.test(b.textContent)), false)
    assert.ok([...dom.window.document.querySelectorAll('button')].some(b => b.textContent === 'Done'))
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('an access change is reviewed once per capability, with the full access one tap away', async () => {
  const { dom, restore } = useDom()
  const { UpdateReviewModal } = await modalModule()
  const root = createRoot(dom.window.document.getElementById('root'))
  const doc = dom.window.document
  const withAccess = (id, capability) => {
    const result = entry(id)
    result.prepared.capabilityReview = { status: 'changed', preview: capability }
    return result
  }
  const search = { name: 'search', description: 'Find notes.', input_schema: { type: 'object' } }
  const installed = platformContract({ tools: [search] })
  const props = { onClose() {}, onConfirm() {}, onAskAgent() {}, onResolveOne() {} }
  const render = preview => act(async () => root.render(React.createElement(UpdateReviewModal, { ...props, review: { phase: 'review', entries: [withAccess('Planner', preview)] } })))
  try {
    await render(platformPreview(installed, platformContract({
      tools: [{ ...search, description: 'Find notes and tasks.' }],
      runtime: { 'media.microphone.capture': MICROPHONE },
    })))
    const rows = [...doc.querySelectorAll('.st-capability-diff-row')].map(row => row.textContent)
    assert.deepEqual(rows, [
      'AddedRecord audioUse the device microphone while this app is visible.',
      'ChangedAgent tool “search”Agent tool · Find notes.→Agent tool · Find notes and tasks.',
    ])
    assert.doesNotMatch(doc.body.textContent, /Runtime capability|Not granted|Nothing was installed/)
    const full = doc.querySelector('details.st-capability-full-access')
    assert.equal(full.open, false)
    assert.match(full.textContent, /Show full resulting access[\s\S]*Record audio/)

    // A change the access list cannot describe falls back to its path.
    const job = { job: 'fetch.sh', mode: 'scheduled', cron: '0 4 * * *', user_configurable: false, initialize_on_install: false }
    await render(platformPreview(
      platformContract({ tools: [search], background: job }),
      platformContract({ tools: [search], background: { ...job, user_configurable: true } }),
    ))
    assert.equal(doc.querySelector('.st-capability-diff-row'), null)
    assert.match(doc.body.textContent, /This update changes: background\.user_configurable\./)

    await render({ ...platformPreview(installed, platformContract({ data: { manage_apps: true } })), installed_contract: null,
      capability_diff: { unknown_previous: true, widens: true, added: [], removed: [], changed: [] } })
    assert.equal(doc.querySelector('.st-capability-diff-row'), null)
    assert.equal(doc.querySelector('details.st-capability-full-access'), null, 'with no earlier record the full access is shown openly')
    assert.match(doc.body.textContent, /no earlier access record[\s\S]*Use manage_apps/)
    assert.doesNotMatch(doc.body.textContent, /Nothing was installed/, 'a review installs nothing and says nothing about it')
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('an update review always lists every path the platform reports, beside its rows', async () => {
  const { dom, restore } = useDom()
  const { CapabilityContract } = await bundle(join('ui', 'CapabilityContract.jsx'), 'contract-paths')
  const root = createRoot(dom.window.document.getElementById('root'))
  const prompt = { file: 'agent.md', scope: 'chats_started_while_installed', activation: 'chat_start' }
  const job = { job: 'fetch.sh', mode: 'scheduled', cron: '0 4 * * *', user_configurable: false, initialize_on_install: false }
  const tool = { name: 'search', description: 'Find notes.', input_schema: { type: 'object' } }
  const cases = {
    'system prompt file with scope and activation': [{ systemPrompt: prompt }, { systemPrompt: { file: 'agent2.md', scope: 'all_agent_chats', activation: 'next_turn' } }],
    'microphone wording with lifecycle, risk and kind': [
      { runtime: { 'media.microphone.capture': MICROPHONE } },
      { runtime: { 'media.microphone.capture': { ...MICROPHONE, description: 'Use the microphone.', lifecycle: 'always', risk: 'storage', kind: 'invoke' } } },
    ],
    'background schedule with job script and configurability': [{ background: job }, { background: { ...job, cron: '*/5 * * * *', job: 'sync.sh', user_configurable: true } }],
    'tool wording with input schema': [{ tools: [tool] }, { tools: [{ ...tool, description: 'Find notes and tasks.', input_schema: { type: 'object', required: ['query'] } }] }],
    'new skill, job secret and asset-cache limit': [
      { runtime: { 'device.asset-cache': ASSET_CACHE }, data: { job_secret_read: ['A'] } },
      { runtime: { 'device.asset-cache': { ...ASSET_CACHE, limits: { max_bytes: 2 * 1024 ** 3 } } }, data: { job_secret_read: ['A', 'B'] }, skills: ['x.md'] },
    ],
  }
  try {
    for (const [name, [before, after]] of Object.entries(cases)) {
      const preview = platformPreview(platformContract(before), platformContract(after))
      const { added, removed, changed } = preview.capability_diff
      await act(async () => root.render(React.createElement(CapabilityContract, { review: { status: 'changed', preview }, isInstalled: true, updateReview: true })))
      const doc = dom.window.document
      assert.ok(doc.querySelector('.st-capability-diff-row'), `${name}: the summary rows render`)
      const listed = doc.querySelector('.st-capability-change')?.textContent || ''
      for (const path of [...added, ...removed, ...changed]) assert.ok(listed.includes(path), `${name}: ${path} is listed`)
    }
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a refused install says nothing was installed, in words that fit a fresh install', async () => {
  const { dom, restore } = useDom()
  const { CapabilityContract } = await bundle(join('ui', 'CapabilityContract.jsx'), 'contract')
  const root = createRoot(dom.window.document.getElementById('root'))
  const alert = () => dom.window.document.querySelector('[role="alert"]')?.textContent || ''
  const contract = platformContract({ data: { manage_apps: true } })
  const unrecorded = { capability_digest: 'c'.repeat(64), capability_contract: contract, installed_contract: null,
    capability_diff: { unknown_previous: true, widens: true, added: [], removed: [], changed: [] } }
  const render = props => act(async () => root.render(React.createElement(CapabilityContract, props)))
  try {
    await render({ review: { status: 'refused', preview: unrecorded } })
    assert.match(alert(), /^This app’s access changed after your review\. Nothing was installed\. Review the current access below, then click again\.$/)
    await render({ review: { status: 'refused', preview: unrecorded }, isInstalled: true })
    assert.match(alert(), /installed before access receipts were recorded[\s\S]*Nothing was installed[\s\S]*click again/)
    await render({ review: { status: 'refused', preview: platformPreview(platformContract(), contract) }, isInstalled: true })
    assert.match(alert(), /publisher changed this app’s capabilities[\s\S]*Nothing was installed[\s\S]*click again/)
    await render({ review: { status: 'ready', preview: unrecorded } })
    assert.equal(alert(), '')
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a changed install access contract is shown and resubmitted only when the owner presses the install button again', async () => {
  const { dom, restore } = useDom()
  const doc = dom.window.document
  const lowDigest = 'a'.repeat(64)
  const nextDigest = 'b'.repeat(64)
  const requests = []
  let root
  dom.window.mobius.nav = { open: () => ({ outcome: Promise.resolve({ status: 'owned' }), close() {} }) }
  const click = selector => act(async () => {
    const target = doc.querySelector(selector)
    assert.ok(target, selector)
    target.click()
  })
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([])
      if (path === '/api/apps/preview') return json({
        ...platformPreview(platformContract(), platformContract()), installed_contract: null, capability_digest: lowDigest,
      })
      if (path === '/api/apps/install') {
        requests.push(JSON.parse(options.body))
        if (requests.length === 1) return json({ detail: {
          code: 'capability_changed', capability_digest: nextDigest,
          capability_contract: platformContract({ data: { manage_apps: true } }),
          access_rows: [{ id: 'manage_apps', title: 'Install and remove apps', text: 'Can install and uninstall apps.', critical: true }],
        } }, 409)
        return json({ detail: 'Fixture: no installation ran.' }, 503)
      }
      return null
    })
    await click('#st-tab-browse')
    await click('.st-spotlight-open')
    const get = '.st-dh-acts .st-dbtn.is-primary'
    assert.equal(doc.querySelector(get)?.textContent, 'Add to Möbius')
    await click(get)
    assert.equal(requests.length, 1)
    assert.equal(requests[0].reviewed_capability_digest, lowDigest)
    assert.match(doc.querySelector('.st-dh .st-detail-note').textContent, /Nothing was installed/)
    assert.match(doc.querySelector('.st-dh .st-facts').textContent, /1 permission requested/)
    assert.equal(requests.length, 1, 'the changed access is never sent on its own')
    await click(get)
    assert.equal(doc.querySelector('[aria-modal=true]'), null)
    assert.equal(requests.length, 2)
    assert.deepEqual(requests[1], { ...requests[0], reviewed_capability_digest: nextDigest })
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('App submits one server batch despite repeated confirmation; a retry needs a fresh check and batch', async () => {
  const { dom, restore } = useDom()
  const submitted = []
  const batchSnapshots = new Map()
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/auth/providers/status') return json({ openai: { configured: true } })
      if (path === '/api/apps/update-batches' && options.method === 'POST') {
        const payload = JSON.parse(options.body)
        submitted.push(payload)
        const entries = payload.updates.map(update => ({
          app_id: update.app_id, name: update.app_id === 11 ? 'Voice' : 'Memory',
          status: submitted.length > 1 ? 'updated' : 'failed',
          error: submitted.length > 1 ? '' : update.app_id === 11 ? 'voice timed out' : 'memory failed',
          error_code: update.app_id === 11 ? 'git_transfer_timeout' : 'git_update_unavailable',
          retryable: update.app_id === 11, warnings: [], version: '2.0.0', resolver_chat_id: null,
        }))
        const snapshot = { id: payload.id, phase: 'complete', updated_at: new Date().toISOString(), entries }
        batchSnapshots.set(payload.id, snapshot)
        return json(snapshot)
      }
      if (path === '/api/apps/update-batches') return json({ batches: [...batchSnapshots.values()].reverse() })
      if (path.startsWith('/api/apps/update-batches/')) return batchSnapshots.has(path.split('/')[4]) ? json(batchSnapshots.get(path.split('/')[4])) : json({ detail: 'App update batch not found.' }, 404)
      if (/^\/api\/apps\/(11|12)\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/^\/api\/apps\/(11|12)\/update-candidate-preview/.test(path)) return json(candidate(Number(path.match(/apps\/(\d+)/)[1])))
      if (path === '/api/apps/install') throw new Error('A reviewed update must not be applied by the browser')
      return null
    })
    const doc = dom.window.document
    const modal = () => doc.querySelector('.st-update-review')
    const updateAll = doc.querySelector('button[aria-label^="Update all"]')
    assert.ok(updateAll, [...doc.querySelectorAll('button')].map(x => x.getAttribute('aria-label') || x.textContent).slice(0, 30).join(' | '))
    await act(async () => updateAll.click())
    const confirm = doc.querySelector('.st-update-review-actions button.st-btn-primary')
    assert.ok(confirm, doc.body.textContent.slice(-400))
    await act(async () => { confirm.click(); confirm.click(); await wait(20) })
    await act(async () => { await wait(30) })
    assert.equal(submitted.length, 1, 'one durable submission despite repeated confirmation')
    assert.deepEqual(submitted[0].updates.map(update => update.app_id).sort(), [11, 12])
    assert.deepEqual(Object.keys(submitted[0].updates[0]).sort(), ['app_id', 'capability_digest', 'manifest_url', 'source_digest', 'upstream_commit'])
    assert.match(submitted[0].id, /^[0-9a-f-]{36}$/)
    assert.match(modal()?.textContent || '', /voice timed out/)
    assert.match(modal()?.textContent || '', /memory failed/)
    const section = name => [...doc.querySelectorAll('.st-update-review-section')].find(node => node.querySelector('h3').textContent === name)
    assert.deepEqual([...section('Memory').querySelectorAll('button')].map(b => b.textContent), ['Ask agent'], 'a permanent failure is for an agent, not a retry')
    const retry = section('Voice').querySelector('button')
    assert.equal(retry.textContent, 'Try again')
    await act(async () => { retry.click(); await wait(20) })
    assert.match(modal()?.textContent || '', /memory failed/, 'a sibling result stays')
    assert.equal(submitted.length, 1, 'trying again only re-checks')
    const second = doc.querySelector('.st-update-review-actions button.st-btn-primary')
    assert.ok(second, 'the retried app needs a fresh confirmation')
    await act(async () => { second.click(); await wait(20) })
    assert.equal(submitted.length, 2, 'the retry is a new explicit batch')
    assert.deepEqual(submitted[1].updates.map(update => update.app_id), [11])
    assert.notEqual(submitted[1].id, submitted[0].id)
    assert.match(section('Voice').textContent, /This app was updated/)
    assert.match(modal().textContent, /memory failed/)
    await act(async () => doc.querySelector('.st-update-review-actions .st-btn-ghost').click())
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
    const listed = [...doc.querySelectorAll('.st-update-batch-list button')]
    assert.equal(listed.length, 2, 'each batch with results stays reachable from Library')
    await act(async () => { listed[1].click(); await wait(20) })
    assert.match(modal().textContent, /memory failed/)
    assert.equal(submitted.length, 2, 'opening an older batch never resubmits it')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('closing an accepted batch keeps live progress; reopening shows it from the stream', async () => {
  const { dom, restore } = useDom()
  let submitted = 0
  let streamController
  let batch
  let listFails = true
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') {
        submitted++
        const { id } = JSON.parse(options.body)
        // An older platform: no error_code, no retryable, no queued state.
        batch = { id, phase: 'applying', entries: [{ app_id: 11, name: 'Voice', status: 'pending', error: '', warnings: [], version: null }] }
        return json(batch)
      }
      if (path === '/api/apps/update-batches') return listFails
        ? json({ detail: 'App update progress is unavailable while the server restarts.' }, 503)
        : json({ batches: batch ? [batch] : [] })
      if (/^\/api\/apps\/update-batches\/[^/]+\/events$/.test(path)) {
        return new Response(new ReadableStream({ start(controller) { streamController = controller } }), { headers: { 'content-type': 'text/event-stream' } })
      }
      if (path.startsWith('/api/apps/update-batches/')) return json(batch)
      if (path.includes('/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (path.includes('/update-candidate-preview')) return json(candidate(11))
      if (path === '/api/apps/install') throw new Error('Browser must not apply an accepted batch')
      return null
    })
    const doc = dom.window.document
    assert.match(doc.querySelector('[role="alert"]')?.textContent || '', /Update progress could not be read: App update progress is unavailable/)
    listFails = false
    await act(async () => { doc.querySelector('[role="alert"] button').click(); await wait(10) })
    assert.equal(doc.querySelector('[role="alert"]'), null)
    await act(async () => doc.querySelector('button[aria-label^="Update all"]').click())
    await act(async () => doc.querySelector('.st-update-review-actions button.st-btn-primary').click())
    await act(async () => { await wait(20) })
    assert.ok(streamController, 'progress is followed over the event stream')
    assert.match(doc.querySelector('.st-update-review').textContent, /Queued/, 'an older "pending" entry reads as queued')
    const background = doc.querySelector('.st-update-review-actions .st-btn-ghost')
    assert.equal(background.textContent, 'Continue in background')
    await act(async () => background.click())
    assert.equal(doc.querySelector('.st-update-review'), null)
    assert.match(doc.querySelector('.st-update-batch-list').textContent, /View update progress · 0\/1 finished/)
    const frame = value => new TextEncoder().encode(`data: ${JSON.stringify(value)}\n\n`)
    batch = { ...batch, entries: [{ ...batch.entries[0], status: 'applying' }] }
    // A keepalive comment, then a snapshot split across two chunks.
    await act(async () => {
      streamController.enqueue(new TextEncoder().encode(': keepalive\n\n'))
      const bytes = frame(batch)
      streamController.enqueue(bytes.slice(0, 9)); streamController.enqueue(bytes.slice(9))
      await wait(20)
    })
    await act(async () => { doc.querySelector('.st-update-batch-list button').click(); await wait(10) })
    assert.match(doc.querySelector('.st-update-review').textContent, /Updating apps/)
    assert.match(doc.querySelector('.st-update-review').textContent, /Applying this update/)
    batch = { ...batch, phase: 'complete', entries: [{ ...batch.entries[0], status: 'updated', version: '2.0.0' }] }
    await act(async () => { streamController.enqueue(frame(batch)); await wait(20) })
    assert.match(doc.querySelector('.st-update-review').textContent, /1 updated · 0 need attention/)
    assert.equal(submitted, 1)
    await act(async () => doc.querySelector('.st-update-review-actions .st-btn-ghost').click())
    assert.match(doc.querySelector('.st-update-batch-list').textContent, /View update results/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a stale update-check meets a conflict-blocked preview: card and review both route to Resolve in chat', async () => {
  const { dom, restore } = useDom()
  const posts = []
  const openedChats = []
  dom.window.addEventListener('message', event => { if (event.data?.type === 'moebius:open-chat') openedChats.push(event.data.chatId) })
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (options.method === 'POST') posts.push(path)
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      // The update-check answer predates the conflict; only the preview knows.
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/^\/api\/apps\/11\/update-candidate-preview/.test(path)) return json({ ...candidate(11), pending_update_state: 'needs_resolution' })
      if (path === '/api/apps/conflict-resolver-batch') return json({ chat_id: 'resolver-chat', created: true })
      return null
    })
    const doc = dom.window.document
    await act(async () => doc.querySelector('[data-library-tab="update"]').click())
    const cardAction = () => doc.querySelector('.st-card-status-row button[aria-label$=" Voice"]')
    assert.equal(cardAction()?.getAttribute('aria-label'), 'Update Voice', 'the stale check offers an update')
    await act(async () => { cardAction().click(); await wait(20) })
    const modal = doc.querySelector('.st-update-review')
    assert.ok(modal, 'the update review opens')
    assert.match(modal.textContent, /Local edits need review/)
    const modalButtons = [...modal.querySelectorAll('.st-update-review-section button')].map(button => button.textContent)
    assert.deepEqual(modalButtons, ['Fix in chat'], 'retrying would only meet the same conflict')
    assert.doesNotMatch(modal.textContent, /Access changes|Access review/)
    assert.equal(modal.querySelector('.st-update-review-actions button.st-btn-primary'), null, 'nothing can be confirmed')
    assert.ok(!cardAction(), 'the conflict no longer appears as an update action')
    await act(async () => doc.querySelector('[data-library-tab="needs"]').click())
    assert.equal(cardAction()?.getAttribute('aria-label'), 'Review Voice', 'the conflict now appears under Needs you')
    assert.match(doc.querySelector('#st-library-panel').textContent, /Your edits are safe\. An update is waiting\./)
    await act(async () => { modal.querySelector('.st-update-review-section button').click(); await wait(20) })
    await act(async () => { doc.querySelector('.st-agent-choice-actions button.st-btn-primary').click(); await wait(20) })
    assert.deepEqual(posts, ['/api/apps/conflict-resolver-batch'], 'resolving starts the resolver and installs nothing')
    await act(async () => { [...modal.querySelectorAll('button')].find(button => button.textContent === 'Open resolver chat').click(); await wait(20) })
    assert.deepEqual(openedChats, ['resolver-chat'])
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a candidate the platform would not apply says why on the card and in the review', async () => {
  const { dom, restore } = useDom()
  let root
  const moved = 'The catalog lists Voice in another repository. Reinstall it from the Store to follow the move.'
  try {
    root = await mountApp(dom, async path => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: null, pending_update_state: 'none', candidate_rejected: { code: 'repository_moved', message: moved } })
      if (/^\/api\/apps\/12\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/^\/api\/apps\/12\/update-candidate-preview/.test(path)) return json({ detail: { code: 'identity_mismatch', message: 'This release is a different app than the one installed.' } }, 409)
      return null
    })
    const doc = dom.window.document
    await act(async () => doc.querySelector('[data-library-tab="needs"]').click())
    const card = name => [...doc.querySelectorAll('.st-card')].find(node => node.querySelector('.st-card-open')?.textContent === name)
    assert.match(card('Voice').textContent, /another repository/)
    assert.ok(!card('Voice').querySelector('.st-card-action'), 'a rejected candidate leaves no update action')
    assert.equal(card('Voice').querySelector('.st-card-open').getAttribute('aria-label'), 'Voice — open app')
    await act(async () => doc.querySelector('[data-library-tab="update"]').click())
    await act(async () => { card('Memory').querySelector('button[aria-label="Update Memory"]').click(); await wait(20) })
    const modal = doc.querySelector('.st-update-review')
    assert.match(modal.textContent, /different app than the one installed/)
    assert.deepEqual([...modal.querySelectorAll('.st-update-review-section button')].map(b => b.textContent), ['Ask agent'])
    assert.equal(doc.querySelector('.st-toast-msg'), null, 'the review shows the error once, without a toast')
    await act(async () => doc.querySelector('.st-update-review-actions .st-btn-ghost').click())
    await act(async () => doc.querySelector('[data-library-tab="needs"]').click())
    assert.match(card('Memory').textContent, /different app than the one installed/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a card error the same action may get past offers Try again; others keep Ask agent', async () => {
  const { dom, restore } = useDom()
  const { CatalogCard } = await bundle(join('ui', 'CatalogCard.jsx'), 'card')
  const root = createRoot(dom.window.document.getElementById('root'))
  const item = { id: 'voice', manifest_url: 'https://example.test/voice/mobius.json', manifest: { id: 'voice', name: 'Voice', version: '1.0.0' } }
  const calls = { retry: 0, agent: 0 }
  const render = props => act(async () => root.render(React.createElement(CatalogCard, {
    item, installed: [], error: 'The Git transfer timed out.', onAskAgentError() { calls.agent++ }, layout: 'list', ...props,
  })))
  const errorButtons = () => [...dom.window.document.querySelectorAll('.st-card-inline-error button')].map(button => button.textContent)
  try {
    await render({ onRetryError: () => { calls.retry++ } })
    assert.deepEqual(errorButtons(), ['Try again'])
    await act(async () => dom.window.document.querySelector('.st-card-inline-error button').click())
    assert.equal(calls.retry, 1)
    await render({ onRetryError: null })
    assert.deepEqual(errorButtons(), ['Ask agent'])
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a refusal after the dialog closed during Starting leaves no stuck placeholder', async () => {
  const { dom, restore } = useDom()
  let answer
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') return new Promise(resolve => { answer = resolve })
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (path.includes('/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (path.includes('/update-candidate-preview')) return json(candidate(11))
      return null
    })
    const doc = dom.window.document
    await act(async () => doc.querySelector('button[aria-label="Update Voice"]').click())
    await act(async () => doc.querySelector('.st-update-review-actions button.st-btn-primary').click())
    assert.ok(answer, 'the submission is in flight')
    await act(async () => doc.querySelector('.st-update-review-actions .st-btn-ghost').click())
    assert.match(doc.querySelector('.st-update-batch-list')?.textContent || '', /Check update status/)
    assert.equal(doc.querySelector('.st-card-status-row button[aria-label$=" Voice"]')?.disabled, true, 'possibly accepted: shown as updating')
    await act(async () => { answer(json({ detail: { code: 'app_update_running', batch_id: 'other', message: 'Already running.' } }, 409)); await wait(20) })
    assert.equal(doc.querySelector('.st-update-batch-list'), null, 'a refused id leaves Library')
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
    assert.equal(doc.querySelector('.st-update-batch-list'), null)
    assert.equal(doc.querySelector('button[aria-label="Update Voice"]')?.disabled, false, 'the app is free to update again')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('closing after a lost submission keeps its possibly running batch in Library', async () => {
  const { dom, restore } = useDom()
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') throw new TypeError('Failed to fetch')
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (path.startsWith('/api/apps/update-batches/')) throw new TypeError('Failed to fetch')
      if (path.includes('/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (path.includes('/update-candidate-preview')) return json(candidate(11))
      return null
    })
    const doc = dom.window.document
    await act(async () => doc.querySelector('button[aria-label="Update Voice"]').click())
    await act(async () => { doc.querySelector('.st-update-review-actions button.st-btn-primary').click(); await wait(20) })
    assert.match(doc.querySelector('.st-update-review').textContent, /Could not confirm whether the updates started/)
    await act(async () => doc.querySelector('.st-update-review-actions .st-btn-ghost').click())
    assert.match(doc.querySelector('.st-update-batch-list')?.textContent || '', /Check update status/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a lost submission the server does not list yet holds new reviews and is resent unchanged', async () => {
  const { dom, restore } = useDom()
  const submitted = [], previews = []
  const accepted = new Map()
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') {
        const payload = JSON.parse(options.body)
        submitted.push(payload)
        if (submitted.length === 1) throw new TypeError('Failed to fetch')
        const snapshot = { id: payload.id, phase: 'complete', updated_at: new Date().toISOString(), entries: payload.updates.map(update => ({
          app_id: update.app_id, name: 'Voice', status: 'updated', error: '', error_code: null, retryable: false, warnings: [], version: '2.0.0', resolver_chat_id: null,
        })) }
        accepted.set(payload.id, snapshot)
        return json(snapshot)
      }
      if (path === '/api/apps/update-batches') return json({ batches: [...accepted.values()] })
      if (path.startsWith('/api/apps/update-batches/')) {
        const id = path.split('/')[4]
        return accepted.has(id) ? json(accepted.get(id)) : json({ detail: 'App update batch not found.' }, 404)
      }
      if (/^\/api\/apps\/(11|12)\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/^\/api\/apps\/(11|12)\/update-candidate-preview/.test(path)) {
        const id = Number(path.match(/apps\/(\d+)/)[1])
        previews.push(id)
        return json(candidate(id))
      }
      if (path === '/api/apps/install') throw new Error('A reviewed update must not be applied by the browser')
      return null
    })
    const doc = dom.window.document
    const modal = () => doc.querySelector('.st-update-review')
    const sections = () => [...doc.querySelectorAll('.st-update-review-section h3')].map(node => node.textContent)
    const close = () => act(async () => doc.querySelector('.st-update-review-actions .st-btn-ghost').click())
    await act(async () => doc.querySelector('button[aria-label="Update Voice"]').click())
    await act(async () => { doc.querySelector('.st-update-review-actions button.st-btn-primary').click(); await wait(20) })
    assert.equal(submitted.length, 1)
    assert.match(modal().textContent, /Could not confirm whether the updates started/)
    await close()
    assert.equal(modal(), null)
    // Later reads find nothing yet: the approval stays pending.
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
    assert.match(doc.querySelector('.st-update-batch-list')?.textContent || '', /Check update status/, 'Library keeps the pending approval')

    // Neither another app's update nor Update all starts a new review.
    previews.length = 0
    await act(async () => { doc.querySelector('button[aria-label="Update Memory"]').click(); await wait(20) })
    assert.deepEqual(sections(), ['Voice'], 'the pending approval reopens instead')
    assert.match(modal().textContent, /may already be running/)
    assert.deepEqual(previews, [], 'no new check ran')
    await close()
    // Update all counts the pending approval as running and waits for it.
    assert.equal(doc.querySelector('button[aria-label^="Update all"]')?.disabled, true, 'Update all waits for the pending approval')
    assert.deepEqual(previews, [])

    // Reopening from Library reads its status again and keeps the same approval.
    await act(async () => { doc.querySelector('.st-update-batch-list button').click(); await wait(20) })
    assert.deepEqual(sections(), ['Voice'])
    assert.match(modal().textContent, /has not received these updates yet/)
    assert.equal(submitted.length, 1, 'reading status never resubmits')
    await act(async () => { doc.querySelector('.st-update-review-actions button.st-btn-primary').click(); await wait(20) })
    assert.equal(submitted.length, 2, 'Confirm resends once')
    assert.deepEqual(submitted[1], submitted[0], 'the same id and the same reviewed updates')
    assert.match(modal().textContent, /This app was updated/)
    assert.deepEqual(previews, [], 'the resend needed no new check')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a submission still in flight after its dialog closed holds new reviews, then is resent unchanged', async () => {
  const { dom, restore } = useDom()
  const submitted = [], previews = []
  const accepted = new Map()
  let fail
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') {
        const payload = JSON.parse(options.body)
        submitted.push(payload)
        if (submitted.length === 1) return new Promise((_resolve, reject) => { fail = reject })
        const snapshot = { id: payload.id, phase: 'complete', updated_at: new Date().toISOString(), entries: payload.updates.map(update => ({
          app_id: update.app_id, name: 'Voice', status: 'updated', error: '', error_code: null, retryable: false, warnings: [], version: '2.0.0', resolver_chat_id: null,
        })) }
        accepted.set(payload.id, snapshot)
        return json(snapshot)
      }
      if (path === '/api/apps/update-batches') return json({ batches: [...accepted.values()] })
      if (path.startsWith('/api/apps/update-batches/')) {
        const id = path.split('/')[4]
        return accepted.has(id) ? json(accepted.get(id)) : json({ detail: 'App update batch not found.' }, 404)
      }
      if (/^\/api\/apps\/(11|12)\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/^\/api\/apps\/(11|12)\/update-candidate-preview/.test(path)) {
        const id = Number(path.match(/apps\/(\d+)/)[1])
        previews.push(id)
        return json(candidate(id))
      }
      if (path === '/api/apps/install') throw new Error('A reviewed update must not be applied by the browser')
      return null
    })
    const doc = dom.window.document
    const modal = () => doc.querySelector('.st-update-review')
    const sections = () => [...doc.querySelectorAll('.st-update-review-section h3')].map(node => node.textContent)
    const close = () => act(async () => doc.querySelector('.st-update-review-actions .st-btn-ghost').click())
    await act(async () => doc.querySelector('button[aria-label="Update Voice"]').click())
    await act(async () => { doc.querySelector('.st-update-review-actions button.st-btn-primary').click(); await wait(20) })
    assert.ok(fail, 'the submission is in flight')
    await close()
    assert.match(doc.querySelector('.st-update-batch-list')?.textContent || '', /Check update status/)

    // While it is still being sent, neither another app's update nor Update
    // all starts a review beside it: the busy approval reopens, and Update
    // all waits for it.
    previews.length = 0
    await act(async () => { doc.querySelector('button[aria-label="Update Memory"]').click(); await wait(20) })
    assert.deepEqual(sections(), ['Voice'], 'the in-flight approval reopens instead')
    assert.match(modal().textContent, /Starting the confirmed updates/)
    await close()
    assert.equal(doc.querySelector('button[aria-label^="Update all"]')?.disabled, true, 'Update all waits for the busy approval')
    assert.deepEqual(previews, [], 'no new check ran')
    assert.equal(submitted.length, 1, 'no new approval was sent')

    // The answer is lost and later reads find nothing: still the same approval.
    await act(async () => { fail(new TypeError('Failed to fetch')); await wait(20) })
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
    assert.match(doc.querySelector('.st-update-batch-list')?.textContent || '', /Check update status/)
    await act(async () => { doc.querySelector('.st-update-batch-list button').click(); await wait(20) })
    assert.deepEqual(sections(), ['Voice'])
    assert.match(modal().textContent, /has not received these updates yet/)
    await act(async () => { doc.querySelector('.st-update-review-actions button.st-btn-primary').click(); await wait(20) })
    assert.equal(submitted.length, 2, 'Confirm resends once')
    assert.deepEqual(submitted[1], submitted[0], 'the same id and the same reviewed updates')
    assert.match(modal().textContent, /This app was updated/)
    assert.deepEqual(previews, [])
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a temporary Git failure in the preview is an ordinary error with Try again, not a rejection', async () => {
  const { dom, restore } = useDom()
  let root
  try {
    root = await mountApp(dom, async path => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (path.includes('/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (path.includes('/update-candidate-preview')) return json({ detail: { code: 'git_transfer_timeout', message: 'The app\'s Git transfer timed out.', retryable: true } }, 409)
      return null
    })
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update Voice"]').click(); await wait(20) })
    const modal = doc.querySelector('.st-update-review')
    assert.match(modal.textContent, /Git transfer timed out/)
    assert.deepEqual([...modal.querySelectorAll('.st-update-review-section button')].map(b => b.textContent), ['Try again'])
    await act(async () => doc.querySelector('.st-update-review-actions .st-btn-ghost').click())
    assert.doesNotMatch(doc.body.textContent, /Update not offered|Repository moved/)
    assert.ok(doc.querySelector('button[aria-label="Update Voice"]'), 'the update is still offered')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a Möbius without server batches still updates through the per-app reviewed install', async () => {
  const { dom, restore } = useDom()
  const installs = []
  let batchPosts = 0
  let releaseInstall
  let updated = false
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([{ ...voiceRow, version: updated ? '2.0.0' : '1.0.0' }])
      if (path.startsWith('/api/apps/update-batches')) {
        if (options.method === 'POST') batchPosts++
        return json({ detail: 'Not Found' }, 404)
      }
      if (path.includes('/update-check')) return json({ update_available: !updated, pending_update_state: 'none' })
      if (path.includes('/update-candidate-preview')) return json(candidate(11))
      if (path === '/api/apps/install') {
        installs.push(JSON.parse(options.body))
        return new Promise(resolve => { releaseInstall = () => { updated = true; resolve(json({ id: 11, slug: 'voice', name: 'Voice', version: '2.0.0', mode: 'update', divergence: 'fast_forward' })) } })
      }
      return null
    })
    const doc = dom.window.document
    await act(async () => doc.querySelector('[data-library-tab="update"]').click())
    assert.equal(doc.querySelector('[role="alert"]'), null, 'a missing batch list is not an error')
    await act(async () => doc.querySelector('button[aria-label="Update Voice"]').click())
    await act(async () => { doc.querySelector('.st-update-review-actions button.st-btn-primary').click(); await wait(20) })
    assert.equal(installs.length, 1)
    assert.equal(batchPosts, 0, 'the batch list already showed no batch routes')
    assert.deepEqual(installs[0], {
      manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-voice/main/mobius.json',
      reviewed_capability_digest: 'c'.repeat(64), reviewed_source_digest: 'a'.repeat(64),
      update_app_id: 11, reviewed_upstream_commit: 'b'.repeat(40),
    })
    const close = doc.querySelector('.st-update-review-actions .st-btn-ghost')
    assert.equal(close.disabled, true, 'the Store applies these itself, so the dialog stays open')
    assert.match(doc.querySelector('.st-update-review-subtitle').textContent, /Keep the Store open/)
    await act(async () => { releaseInstall(); await wait(20) })
    assert.match(doc.querySelector('.st-update-review').textContent, /1 updated · 0 need attention/)
    await act(async () => doc.querySelector('.st-update-review-actions .st-btn-ghost').click())
    assert.equal(doc.querySelector('.st-update-review'), null)
    await act(async () => doc.querySelector('[data-library-tab="installed"]').click())
    assert.ok(doc.querySelector('[data-lib-capsule="voice"][data-status="ready"]'), 'the updated app is ready again, with nothing waiting')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('an older Möbius whose app route answers 422 for the batch list shows no warning and still updates', async () => {
  const { dom, restore } = useDom()
  const installs = []
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow])
      // GET /api/apps/{app_id} reads "update-batches" as an app id.
      if (path === '/api/apps/update-batches' && options.method !== 'POST') return json({ detail: [{ type: 'int_parsing', loc: ['path', 'app_id'], msg: 'Input should be a valid integer, unable to parse string as an integer', input: 'update-batches' }] }, 422)
      if (path === '/api/apps/update-batches') return json({ detail: 'Method Not Allowed' }, 405)
      if (path.includes('/update-check')) return json({ update_available: installs.length === 0, pending_update_state: 'none' })
      if (path.includes('/update-candidate-preview')) return json(candidate(11))
      if (path === '/api/apps/install') {
        installs.push(JSON.parse(options.body))
        return json({ id: 11, slug: 'voice', name: 'Voice', version: '2.0.0', mode: 'update', divergence: 'fast_forward' })
      }
      return null
    })
    const doc = dom.window.document
    assert.equal(doc.querySelector('[role="alert"]'), null, 'no "Update progress could not be read" warning')
    await act(async () => doc.querySelector('button[aria-label="Update Voice"]').click())
    await act(async () => { doc.querySelector('.st-update-review-actions button.st-btn-primary').click(); await wait(20) })
    assert.equal(installs.length, 1, 'the per-app fallback applied the reviewed update')
    assert.match(doc.querySelector('.st-update-review').textContent, /1 updated · 0 need attention/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('on a Möbius with batches, an app removed after its check is reported, never installed one by one', async () => {
  const { dom, restore } = useDom()
  let installs = 0
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') return json({ detail: 'App not found.' }, 404)
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (path.includes('/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (path.includes('/update-candidate-preview')) return json(candidate(11))
      if (path === '/api/apps/install') { installs++; return json({}, 500) }
      return null
    })
    const doc = dom.window.document
    await act(async () => doc.querySelector('button[aria-label="Update Voice"]').click())
    await act(async () => { doc.querySelector('.st-update-review-actions button.st-btn-primary').click(); await wait(20) })
    assert.equal(installs, 0)
    assert.match(doc.querySelector('.st-update-review').textContent, /App not found\./)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('an update that keeps the same access still opens the review dialog; nothing is sent until confirmed', async () => {
  const { dom, restore } = useDom()
  const submitted = []
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') {
        const payload = JSON.parse(options.body)
        submitted.push(payload)
        return json({ id: payload.id, phase: 'applying', entries: payload.updates.map(update => ({ app_id: update.app_id, name: 'App', status: 'queued', error: '', warnings: [], version: null })) })
      }
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/update-batches\/[^/]+\/events$/.test(path)) return new Response(new ReadableStream({ start() {} }), { headers: { 'content-type': 'text/event-stream' } })
      if (/^\/api\/apps\/(11|12)\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/^\/api\/apps\/(11|12)\/update-candidate-preview/.test(path)) return json(candidate(Number(path.match(/apps\/(\d+)/)[1])))
      if (path === '/api/apps/install') throw new Error('A reviewed update must not be applied by the browser')
      return null
    })
    const doc = dom.window.document
    const confirm = () => doc.querySelector('.st-update-review-actions button.st-btn-primary')
    await act(async () => { doc.querySelector('button[aria-label^="Update all"]').click(); await wait(30) })
    assert.equal(submitted.length, 0, 'Update all sends nothing before the review')
    assert.ok(doc.querySelector('.st-update-review'), 'Update all opens the review dialog')
    assert.ok(confirm(), 'the dialog asks for confirmation')
    await act(async () => doc.querySelector('.st-update-review-actions .st-btn-ghost').click())
    assert.equal(doc.querySelector('.st-update-review'), null)
    assert.equal(submitted.length, 0, 'closing the review sends nothing')

    await act(async () => { doc.querySelector('button[aria-label="Update Voice"]').click(); await wait(30) })
    assert.equal(submitted.length, 0, 'unchanged access is still reviewed before anything is sent')
    assert.ok(doc.querySelector('.st-update-review'), 'Update opens the review dialog')
    await act(async () => { confirm().click(); await wait(30) })
    assert.equal(submitted.length, 1, 'confirming sends the reviewed update')
    assert.deepEqual(submitted[0].updates.map(update => update.app_id), [11])
    assert.deepEqual(Object.keys(submitted[0].updates[0]).sort(), ['app_id', 'capability_digest', 'manifest_url', 'source_digest', 'upstream_commit'])
    assert.equal(submitted[0].updates[0].source_digest, 'a'.repeat(64), 'the exact checked source')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('Library Home has no update pop-up; Updates offers a reviewed shortcut for same-access apps only', async () => {
  const { dom, restore } = useDom()
  const checked = []
  const submitted = []
  let root
  try {
    root = await mountApp(dom, (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') submitted.push(path)
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      const id = Number(path.match(/^\/api\/apps\/(11|12)\//)?.[1])
      if (id && path.includes('/update-check')) return json({
        update_available: true, upstream_version: '2.0.0', pending_update_state: 'none',
        access_change: id === 11 ? 'unchanged' : 'widens',
      })
      if (id && path.includes('/update-candidate-preview')) {
        checked.push(id)
        return json(candidate(id))
      }
      return null
    })
    const doc = dom.window.document
    const tab = name => doc.querySelector(`[data-library-tab="${name}"]`)
    const shortcut = 'button[aria-label="Review and update the app that keeps the same access"]'
    await act(async () => tab('home').click())
    assert.equal(doc.querySelector(shortcut), null, 'Home never shows the same-access update control')
    assert.doesNotMatch(doc.querySelector('#st-library-panel').textContent, /Same access as now|Check each when you have a minute/)

    await act(async () => tab('update').click())
    const sameAccess = doc.querySelector('section[aria-label="Same access as now"]')
    const updateSame = sameAccess?.querySelector(shortcut)
    assert.ok(updateSame, 'the shortcut is on the same-access list')
    assert.ok(doc.querySelector('button[aria-label="Update all 2 apps"]'))
    assert.ok(doc.querySelector('button[aria-label="Update Memory"]'))
    await act(async () => updateSame.click())
    assert.deepEqual(checked, [11], 'the shortcut excludes the app asking for more access')
    assert.ok(doc.querySelector('.st-update-review-actions button.st-btn-primary'), 'the selected update still requires review')
    assert.deepEqual(submitted, [], 'opening the review does not install anything')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test("Update all installs the App Store's own same-access update without a second review", async () => {
  const { dom, restore } = useDom()
  const installs = []
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/999\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/^\/api\/apps\/999\/update-candidate-preview/.test(path)) return json({ ...candidate(999), capability_preview: { ...capabilityPreview, manifest: { version: '9.9.9' } } })
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: false, pending_update_state: 'none' })
      if (path === '/api/apps/install') { installs.push(JSON.parse(options.body)); return json({ id: 999, mode: 'updated' }) }
      return null
    })
    const doc = dom.window.document
    const updateAll = doc.querySelector('button[aria-label="Update all 1 app"]')
    assert.ok(updateAll, 'the Store update alone counts toward Update all')
    await act(async () => { updateAll.click(); await wait(30) })
    assert.equal(installs.length, 1, 'Update all installs the Store like any other same-access update')
    assert.equal(installs[0].reviewed_upstream_commit, 'b'.repeat(40), 'it installs the exact previewed commit')
    assert.equal(doc.querySelector('.st-selfupd-sheet'), null, 'no second review sheet opens')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test("the same-access group's Update includes the App Store's own same-access update", async () => {
  const { dom, restore } = useDom()
  const checked = []
  let root
  try {
    root = await mountApp(dom, (path) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/999\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none', access_change: 'unchanged' })
      if (/^\/api\/apps\/999\/update-candidate-preview/.test(path)) return json(candidate(999))
      const id = Number(path.match(/^\/api\/apps\/(11|12)\//)?.[1])
      if (id && path.includes('/update-check')) return json({
        update_available: true, upstream_version: '2.0.0', pending_update_state: 'none',
        access_change: id === 11 ? 'unchanged' : 'widens',
      })
      if (id && path.includes('/update-candidate-preview')) { checked.push(id); return json(candidate(id)) }
      return null
    })
    const doc = dom.window.document
    await act(async () => doc.querySelector('[data-library-tab="update"]').click())
    const updateSame = doc.querySelector('button[aria-label="Review and update 2 apps that keep the same access"]')
    assert.ok(updateSame, 'the Store counts with the other same-access app')
    await act(async () => { updateSame.click(); await wait(30) })
    assert.deepEqual(checked, [11], 'only the other app goes to the batch review')
    assert.match(doc.querySelector('.st-update-review')?.textContent || '', /The App Store updates too, last/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test("Update all opens the App Store's update sheet when that update changes its access", async () => {
  const { dom, restore } = useDom()
  let installs = 0
  let root
  try {
    root = await mountApp(dom, async (path) => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/999\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/^\/api\/apps\/999\/update-candidate-preview/.test(path)) return json({ ...candidate(999), capability_preview: {
        ...capabilityPreview, manifest: { version: '9.9.9' },
        capability_diff: { unknown_previous: false, widens: true, added: ['data.manage_apps'], removed: [], changed: [] },
      } })
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: false, pending_update_state: 'none' })
      if (path === '/api/apps/install') { installs++; return json({ id: 999, mode: 'updated' }) }
      return null
    })
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 1 app"]').click(); await wait(30) })
    assert.equal(installs, 0, 'wider access is never installed without review')
    assert.match(doc.querySelector('.st-selfupd-sheet')?.textContent || '', /changes what the App Store can access/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

// Update all with Voice and the App Store (and Memory, when `apps` lists it).
// `voicePreview`, `memoryPreview` and `storePreview` answer each candidate
// check; `batches` the batch list (null lists what was submitted); `submit`
// and `readBatch` one batch; `batchPhase` whether Voice's server batch is
// still 'applying' or 'complete'; `onStream` gets each progress stream.
const voiceBatch = (id, phase) => ({ id, phase, entries: [{ app_id: 11, name: 'Voice', status: phase === 'complete' ? 'updated' : 'applying', error: '', warnings: [], version: '2.0.0' }] })
function storeFollowRoutes({ installs, submitted, apps = [voiceRow], voicePreview = () => json(candidate(11)), memoryPreview = () => json({ detail: 'The publisher is unreachable' }, 502), memoryCheck = {}, storePreview = () => json(candidate(999)), batches = () => json({ batches: [] }), storeCheck = {}, batchPhase = () => 'complete', voiceInstall = null, submit = payload => json(voiceBatch(payload.id, batchPhase())), readBatch = id => json(voiceBatch(id, batchPhase())), onStream = () => {} }) {
  return async (path, options) => {
    if (path === '/api/apps/') return json(apps)
    if (path === '/api/apps/update-batches' && options?.method === 'POST') {
      const payload = JSON.parse(options.body)
      submitted.push(payload)
      return submit(payload)
    }
    if (path === '/api/apps/update-batches') return batches ? batches() : json({ batches: submitted.map(payload => voiceBatch(payload.id, batchPhase())) })
    if (/^\/api\/apps\/update-batches\/[^/]+\/events$/.test(path)) return new Response(new ReadableStream({ start: onStream }), { headers: { 'content-type': 'text/event-stream' } })
    if (/^\/api\/apps\/update-batches\/[^/]+$/.test(path)) return readBatch(path.split('/').pop())
    if (/^\/api\/apps\/12\/update-check/.test(path)) return json({ update_available: true, upstream_version: '2.0.0', pending_update_state: 'none', ...memoryCheck })
    if (/^\/api\/apps\/12\/update-candidate-preview/.test(path)) return memoryPreview()
    if (/^\/api\/apps\/999\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none', ...storeCheck })
    if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: !installs.some(body => body.update_app_id === 11), pending_update_state: 'none' })
    if (/^\/api\/apps\/999\/update-candidate-preview/.test(path)) return storePreview()
    if (/^\/api\/apps\/11\/update-candidate-preview/.test(path)) return voicePreview()
    if (path === '/api/apps/install') {
      const body = JSON.parse(options.body)
      installs.push(body)
      if (body.update_app_id === 11 && voiceInstall) return voiceInstall()
      return json({ id: body.update_app_id, version: '2.0.0', mode: 'update', divergence: 'fast_forward' })
    }
    return null
  }
}

// The Store re-reads update batches when it comes back into view.
const showStore = dom => {
  Object.defineProperty(dom.window.document, 'visibilityState', { configurable: true, value: 'visible' })
  dom.window.dispatchEvent(new dom.window.Event('focus'))
}
const reviewButton = (doc, label) => [...doc.querySelectorAll('.st-update-review-actions button')].find(button => button.textContent === label)

test('the App Store follows the confirmed batch as soon as it finishes, with the results still open', async () => {
  const { dom, restore } = useDom()
  const installs = []
  const submitted = []
  let root
  try {
    root = await mountApp(dom, storeFollowRoutes({ installs, submitted }))
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 2 apps"]').click(); await wait(30) })
    assert.match(doc.querySelector('.st-update-review')?.textContent || '', /The App Store updates too, last/)
    assert.equal(installs.length, 0, 'the Store waits for the other apps')
    await act(async () => { doc.querySelector('.st-update-review-actions button.st-btn-primary').click(); await wait(60) })
    assert.equal(submitted.length, 1, 'the other apps go to the server batch')
    assert.ok(!submitted[0].updates.some(update => update.app_id === 999), 'the Store is not part of the server batch')
    assert.match(doc.querySelector('.st-update-review-title')?.textContent || '', /Update results/, 'the results are still open')
    assert.equal(installs.length, 1, 'the Store installs when the batch finishes, not when its dialog closes')
    assert.equal(installs[0].update_app_id, 999)
    assert.equal(installs[0].reviewed_upstream_commit, 'b'.repeat(40), 'it installs the exact previewed commit')
    await act(async () => { doc.querySelector('.st-update-review-actions .st-btn-ghost').click(); await wait(30) })
    assert.equal(installs.length, 1, 'closing the results never installs it a second time')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('on a Möbius without server batches the App Store follows the per-app updates it was confirmed with', async () => {
  const { dom, restore } = useDom()
  const installs = []
  const submitted = []
  let root
  try {
    root = await mountApp(dom, storeFollowRoutes({ installs, submitted, batches: () => json({ detail: 'Not Found' }, 404) }))
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 2 apps"]').click(); await wait(30) })
    await act(async () => { doc.querySelector('.st-update-review-actions button.st-btn-primary').click(); await wait(60) })
    assert.equal(submitted.length, 0, 'no server batch is posted')
    assert.deepEqual(installs.map(body => body.update_app_id), [11, 999], 'Voice first, then the Store')
    assert.match(doc.querySelector('.st-update-review')?.textContent || '', /1 updated · 0 need attention/, 'the results are still open')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('closing the Update all review before confirming leaves the App Store as it is', async () => {
  const { dom, restore } = useDom()
  const installs = []
  const submitted = []
  let root
  try {
    root = await mountApp(dom, storeFollowRoutes({ installs, submitted }))
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 2 apps"]').click(); await wait(30) })
    await act(async () => { doc.querySelector('.st-update-review-actions .st-btn-ghost').click(); await wait(60) })
    assert.ok(!doc.querySelector('.st-update-review'))
    assert.equal(installs.length, 0, 'Not now installs nothing')
    assert.ok(!doc.querySelector('.st-selfupd-sheet'), 'and opens nothing')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('with no other update ready, the review confirms the App Store’s verified update on its own', async () => {
  const { dom, restore } = useDom()
  const installs = []
  const submitted = []
  let root
  try {
    root = await mountApp(dom, storeFollowRoutes({ installs, submitted, voicePreview: () => json({ detail: 'The publisher is unreachable' }, 502) }))
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 2 apps"]').click(); await wait(60) })
    const dialog = doc.querySelector('.st-update-review')
    assert.match(dialog.textContent, /Only the App Store’s own update is ready/)
    assert.doesNotMatch(dialog.textContent, /No updates are ready to confirm/, 'the dialog never says nothing is ready while offering the Store')
    assert.doesNotMatch(dialog.textContent, /once these apps finish/, 'nothing else will run first')
    const confirmStore = [...doc.querySelectorAll('.st-update-review-actions button')].find(button => button.textContent === 'Update App Store')
    assert.ok(confirmStore, 'the owner can confirm the Store update')
    await act(async () => { confirmStore.click(); await wait(30) })
    assert.equal(submitted.length, 0, 'no empty server batch is started')
    assert.deepEqual(installs.map(body => body.update_app_id), [999])
    assert.ok(!doc.querySelector('.st-update-review'), 'the review closes')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('with no other update ready, a Store update that changes access still goes to its own review', async () => {
  const { dom, restore } = useDom()
  const installs = []
  const submitted = []
  let root
  try {
    root = await mountApp(dom, storeFollowRoutes({
      installs, submitted,
      voicePreview: () => json({ detail: 'The publisher is unreachable' }, 502),
      storePreview: () => json({ ...candidate(999), capability_preview: {
        ...capabilityPreview, capability_diff: { unknown_previous: false, widens: true, added: ['data.manage_apps'], removed: [], changed: [] },
      } }),
    }))
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 2 apps"]').click(); await wait(60) })
    assert.match(doc.querySelector('.st-update-review').textContent, /needs your review before it installs/)
    const reviewStore = [...doc.querySelectorAll('.st-update-review-actions button')].find(button => button.textContent === 'Review App Store update')
    assert.ok(reviewStore)
    await act(async () => { reviewStore.click(); await wait(30) })
    assert.equal(installs.length, 0, 'wider access is never installed from this dialog')
    assert.match(doc.querySelector('.st-selfupd-sheet')?.textContent || '', /changes what the App Store can access/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a later review closed with Not now keeps the App Store update an earlier batch confirmed', async () => {
  const { dom, restore } = useDom()
  const installs = []
  const submitted = []
  let phase = 'applying'
  let root
  try {
    // Contribute widens its access, so Memory's same access gets its own shortcut.
    const contributeRow = { id: 13, slug: 'contribute', name: 'Contribute', version: '1.0.0',
      source_manifest: { id: 'contribute', url: 'https://raw.githubusercontent.com/mobius-os/app-contribute/main/mobius.json' } }
    const routes = storeFollowRoutes({
      installs, submitted, apps: [voiceRow, memoryRow, contributeRow], batchPhase: () => phase,
      memoryCheck: { access_change: 'unchanged' },
      batches: () => json({ batches: submitted.map(payload => voiceBatch(payload.id, phase)) }),
    })
    root = await mountApp(dom, (path, options) => path.startsWith('/api/apps/13/update-check')
      ? json({ update_available: true, pending_update_state: 'none', upstream_version: '2.0.0', access_change: 'widens' })
      : routes(path, options))
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 4 apps"]').click(); await wait(60) })
    await act(async () => { reviewButton(doc, 'Confirm & update · 1').click(); await wait(60) })
    await act(async () => { reviewButton(doc, 'Continue in background').click(); await wait(30) })
    assert.ok(!doc.querySelector('.st-update-review'), 'Voice keeps running in the background')
    // A second review while Voice runs: the Store is already on its way.
    assert.ok(doc.querySelector('button[aria-label="Update all 2 apps"]'), 'the confirmed Store update is not counted again')
    await act(async () => { doc.querySelector('button[aria-label^="Review and update"]').click(); await wait(60) })
    assert.ok(doc.querySelector('.st-update-review'), 'the same-access review opens')
    assert.ok(!/App Store/.test(doc.querySelector('.st-update-review').textContent), 'the second review does not take over the Store update')
    await act(async () => { reviewButton(doc, 'Not now').click(); await wait(30) })
    phase = 'complete'
    await act(async () => { showStore(dom); await wait(60) })
    assert.deepEqual(installs.map(body => body.update_app_id), [999], 'the Store follows the batch it was confirmed with')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a Store update confirmed for review opens its sheet, even if it verifies as same access before the batch finishes', async () => {
  const { dom, restore } = useDom()
  const installs = []
  const submitted = []
  let phase = 'applying'
  let releasePreview
  const held = new Promise(resolve => { releasePreview = resolve })
  let root
  try {
    root = await mountApp(dom, storeFollowRoutes({
      installs, submitted, batchPhase: () => phase,
      storePreview: () => held.then(() => json(candidate(999))),
      batches: () => json({ batches: submitted.map(payload => voiceBatch(payload.id, phase)) }),
    }))
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 2 apps"]').click(); await wait(60) })
    assert.match(doc.querySelector('.st-update-review').textContent, /opens for you to review once these apps finish/)
    await act(async () => { reviewButton(doc, 'Confirm update').click(); await wait(60) })
    await act(async () => { releasePreview(); await wait(60) })
    phase = 'complete'
    await act(async () => { showStore(dom); await wait(60) })
    assert.equal(submitted.length, 1)
    assert.ok(!installs.some(body => body.update_app_id === 999), 'a promised review is never turned into an install')
    assert.ok(doc.querySelector('.st-selfupd-sheet'), 'the Store update opens for review')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('the App Store waits for open results that need attention to close before it reloads', async () => {
  const { dom, restore } = useDom()
  const installs = []
  const submitted = []
  let root
  try {
    root = await mountApp(dom, storeFollowRoutes({ installs, submitted, apps: [voiceRow, memoryRow] }))
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 3 apps"]').click(); await wait(60) })
    await act(async () => { reviewButton(doc, 'Confirm & update · 1').click(); await wait(60) })
    const dialog = doc.querySelector('.st-update-review')
    assert.match(dialog.textContent, /1 updated · 1 need attention/, 'the batch finished with Memory still failing')
    assert.ok(reviewButton(doc, 'Done'), 'the results are open')
    assert.ok([...dialog.querySelectorAll('button')].some(button => button.textContent === 'Try again'), 'Memory can still be tried again')
    assert.match(dialog.textContent, /The App Store updates after you close this window/)
    assert.equal(installs.length, 0, 'the Store does not reload over results it cannot restore')
    await act(async () => { reviewButton(doc, 'Done').click(); await wait(60) })
    assert.deepEqual(installs.map(body => body.update_app_id), [999], 'closing the results lets the Store follow')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('on a Möbius without server batches a failed update stays readable until its results close', async () => {
  const { dom, restore } = useDom()
  const installs = []
  const submitted = []
  let root
  try {
    root = await mountApp(dom, storeFollowRoutes({
      installs, submitted, batches: () => json({ detail: 'Not Found' }, 404),
      voiceInstall: () => json({ detail: 'The update could not be applied.' }, 500),
    }))
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 2 apps"]').click(); await wait(60) })
    await act(async () => { reviewButton(doc, 'Confirm update').click(); await wait(60) })
    assert.equal(submitted.length, 0)
    assert.match(doc.querySelector('.st-update-review').textContent, /0 updated · 1 need attention/)
    assert.deepEqual(installs.map(body => body.update_app_id), [11], 'the Store waits while the failure is open')
    await act(async () => { reviewButton(doc, 'Done').click(); await wait(60) })
    assert.deepEqual(installs.map(body => body.update_app_id), [11, 999])
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

// Mounts the Store with `options` for storeFollowRoutes, runs `steps`, and
// always unmounts. `remount` opens the Store again on the same platform.
async function withStoreFollow(options, steps) {
  const { dom, restore } = useDom()
  const installs = []
  const submitted = []
  const doc = dom.window.document
  const click = node => act(async () => { node.click(); await wait(60) })
  let root
  const mount = async () => { root = await mountApp(dom, storeFollowRoutes({ installs, submitted, ...options })) }
  try {
    await mount()
    await steps({
      dom, doc, submitted, click,
      installed: () => installs.map(body => body.update_app_id),
      review: () => doc.querySelector('.st-update-review:not(.st-selfupd-sheet)'),
      storeSheet: () => doc.querySelector('.st-selfupd-sheet'),
      updateAll: () => click(doc.querySelector('button[aria-label^="Update all"]')),
      press: label => click(reviewButton(doc, label)),
      lookAgain: () => act(async () => { showStore(dom); await wait(60) }),
      remount: async () => { await act(async () => root.unmount()); await mount() },
    })
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
}
const refuse = () => json({ detail: 'App updates are unavailable while the server restarts.' }, 503)

test('a first submission an older Möbius does not know falls back per app, and the App Store still installs last', async () => {
  let answerList
  const list = new Promise(resolve => { answerList = resolve })
  await withStoreFollow({
    batches: () => list.then(() => json({ detail: 'Not Found' }, 404)),
    submit: () => json({ detail: 'Not Found' }, 404),
  }, async ({ submitted, installed, updateAll, press }) => {
    await updateAll()
    await press('Confirm update')
    assert.equal(submitted.length, 1, 'the missing routes show only when the first request is refused')
    assert.deepEqual(installed(), [11, 999], 'Voice through the fallback, then the Store')
    answerList()
  })
})

test('a refused Try again keeps the App Store update that earlier finished work already confirmed', async () => {
  let memoryReady = false
  await withStoreFollow({
    apps: [voiceRow, memoryRow],
    memoryPreview: () => memoryReady ? json(candidate(12)) : json({ detail: 'The publisher is unreachable' }, 502),
    submit: payload => payload.updates.some(update => update.app_id === 12) ? refuse() : json(voiceBatch(payload.id, 'complete')),
  }, async ({ submitted, installed, review, click, updateAll, press }) => {
    await updateAll()
    await press('Confirm & update · 1')
    assert.match(review().textContent, /The App Store updates after you close this window/)
    memoryReady = true
    await click([...review().querySelectorAll('button')].find(button => button.textContent === 'Try again'))
    await press('Confirm & update · 1')
    assert.equal(submitted.length, 2)
    assert.match(review().textContent, /unavailable while the server restarts/, 'Memory was refused')
    assert.match(review().textContent, /The App Store updates after you close this window/, 'the Store still follows Voice')
    assert.deepEqual(installed(), [], 'not while Memory is still open')
    await press('Done')
    assert.deepEqual(installed(), [999])
  })
})

test('a refused confirmation where nothing ran leaves the App Store alone and offers it again', async () => {
  let restarting = true
  await withStoreFollow({
    submit: payload => restarting ? refuse() : json(voiceBatch(payload.id, 'complete')),
  }, async ({ doc, installed, review, storeSheet, updateAll, press }) => {
    await updateAll()
    await press('Confirm update')
    assert.match(review().textContent, /unavailable while the server restarts/)
    assert.match(review().textContent, /The App Store updates too, last/, 'the review offers it again')
    await press('Not now')
    assert.deepEqual(installed(), [])
    assert.ok(!storeSheet())
    assert.ok(doc.querySelector('button[aria-label="Update all 2 apps"]'), 'the Store still counts as waiting')
    restarting = false
    await updateAll()
    await press('Confirm update')
    assert.deepEqual(installed(), [999], 'a later confirmation installs it once')
  })
})

test('an App Store update confirmed with a lost submission waits until that approval is known', async () => {
  let arrived = false
  await withStoreFollow({
    submit: () => { throw new TypeError('Failed to fetch') },
    batches: () => json({ batches: arrived ? [voiceBatch(arrived, 'complete')] : [] }),
    readBatch: id => arrived ? json(voiceBatch(id, 'complete')) : json({ detail: 'App update batch not found.' }, 404),
  }, async ({ submitted, installed, review, storeSheet, updateAll, press, lookAgain }) => {
    await updateAll()
    await press('Confirm update')
    assert.match(review().textContent, /Could not confirm whether the updates started/)
    await press('Done')
    await lookAgain()
    assert.deepEqual(installed(), [], 'an unknown outcome is not a finished one')
    assert.ok(!storeSheet())
    arrived = submitted[0].id
    await lookAgain()
    assert.deepEqual(installed(), [999], 'the approval arrived and finished, so the Store follows')
  })
})

test('Update for the App Store alone reopens an approval that is still pending instead of reloading over it', async () => {
  await withStoreFollow({
    apps: [voiceRow, memoryRow], memoryCheck: { access_change: 'widens' },
    submit: () => { throw new TypeError('Failed to fetch') },
    readBatch: () => json({ detail: 'App update batch not found.' }, 404),
  }, async ({ doc, installed, review, click, press }) => {
    await click(doc.querySelector('button[aria-label="Update Voice"]'))
    await press('Confirm update')
    await press('Done')
    await click(doc.querySelector('button[aria-label="Review and update the app that keeps the same access"]'))
    assert.deepEqual(installed(), [], 'the Store does not reload while Voice may still start')
    assert.match(review().textContent, /may already be running/)
    assert.doesNotMatch(review().textContent, /App Store/, 'the pending approval does not take the Store on')
    await press('Done')
    assert.deepEqual(installed(), [])
  })
})

test('the App Store does not reload over a second review that is still open', async () => {
  let phase = 'applying'
  await withStoreFollow({
    apps: [voiceRow, memoryRow], batchPhase: () => phase, memoryPreview: () => json(candidate(12)), batches: null,
  }, async ({ doc, submitted, installed, review, click, updateAll, press, lookAgain }) => {
    await updateAll()
    await press('Confirm & update · 2')
    await press('Continue in background')
    await click(doc.querySelector('button[aria-label="Update Memory"]'))
    assert.doesNotMatch(review().textContent, /App Store/, 'the second review does not take the Store over')
    phase = 'complete'
    await lookAgain()
    assert.equal(submitted.length, 1)
    assert.deepEqual(installed(), [], 'the open review is not lost to the reload')
    assert.match(review().textContent, /The App Store updates after you close this window/)
    await press('Not now')
    assert.deepEqual(installed(), [999])
  })
})

test('the App Store follows its batch even when the batch list answers before the submission does', async () => {
  const streams = []
  let answerSubmit
  await withStoreFollow({
    batchPhase: () => 'applying', batches: null, onStream: stream => { streams.push(stream) },
    submit: payload => new Promise(resolve => { answerSubmit = () => resolve(json(voiceBatch(payload.id, 'applying'))) }),
  }, async ({ submitted, installed, updateAll, press, lookAgain }) => {
    await updateAll()
    await press('Confirm update')
    await lookAgain()
    await press('Continue in background')
    assert.equal(streams.length, 1)
    const finished = new TextEncoder().encode(`data: ${JSON.stringify(voiceBatch(submitted[0].id, 'complete'))}\n\n`)
    await act(async () => { streams[0].enqueue(finished); await wait(60) })
    await act(async () => { answerSubmit(); await wait(60) })
    assert.deepEqual(installed(), [999])
  })
})

test('reopening the Store follows the running batch but updates the App Store only when asked again', async () => {
  let phase = 'applying'
  await withStoreFollow({ batchPhase: () => phase, batches: null }, async ({ doc, installed, storeSheet, updateAll, press, lookAgain, remount }) => {
    await updateAll()
    await press('Confirm update')
    await remount()
    assert.ok(doc.querySelector('.st-update-batch-list'), 'the running batch is recovered')
    phase = 'complete'
    await lookAgain()
    assert.deepEqual(installed(), [], 'a recovered batch does not say what was confirmed for the Store')
    assert.ok(!storeSheet())
    assert.ok(doc.querySelector('.st-selfupd-row'), 'the Store update is still listed')
    assert.match(doc.querySelector('button[aria-label^="Update all"]').getAttribute('aria-label'), /Update all \d/)
  })
})

const restarted = id => json({ ...candidate(id), history_restart: { declared: true, reason: 'Cleaned up the repository.' } })

test('an App Store release that restarts its history is never installed without its own review', async () => {
  // Alone: Update all opens the sheet.
  await withStoreFollow({ apps: [], storePreview: () => restarted(999) }, async ({ installed, storeSheet, updateAll }) => {
    await updateAll()
    assert.deepEqual(installed(), [])
    assert.ok(storeSheet(), 'the sheet opens for review')
  })
  // With other apps: the review says so, and the sheet opens after them.
  await withStoreFollow({
    storeCheck: { access_change: 'unchanged' }, storePreview: () => restarted(999),
  }, async ({ installed, review, storeSheet, updateAll, press }) => {
    await updateAll()
    assert.match(review().textContent, /opens for you to review once these apps finish/)
    await press('Confirm update')
    assert.deepEqual(installed(), [])
    assert.ok(storeSheet(), 'the sheet opens for review')
  })
})

test('accepting another app’s new history first keeps the App Store in the review', async () => {
  await withStoreFollow({
    apps: [voiceRow, memoryRow], memoryPreview: () => restarted(12),
  }, async ({ submitted, installed, review, click, updateAll, press }) => {
    await updateAll()
    await click(review().querySelector('button[aria-label="Accept new history for Memory"]'))
    assert.deepEqual(installed(), [12], 'accepting covers Memory only')
    assert.match(review().textContent, /The App Store updates too, last/)
    await press('Confirm & update · 1')
    assert.equal(submitted.length, 1)
    assert.deepEqual(installed(), [12, 999])
  })
})

test('a retry whose check fails again keeps waiting for the App Store, without offering it twice', async () => {
  let voiceReachable = true
  await withStoreFollow({
    batches: () => json({ detail: 'Not Found' }, 404),
    voicePreview: () => voiceReachable ? json(candidate(11)) : json({ detail: 'The publisher is unreachable' }, 502),
    voiceInstall: () => json({ detail: { code: 'source_unavailable', message: 'The source could not be read.', retryable: true } }, 503),
  }, async ({ doc, installed, review, click, updateAll, press }) => {
    await updateAll()
    await press('Confirm update')
    voiceReachable = false
    await click([...review().querySelectorAll('button')].find(button => button.textContent === 'Try again'))
    assert.match(review().textContent, /The App Store updates after you close this window/)
    assert.ok(!reviewButton(doc, 'Update App Store'))
    await press('Not now')
    assert.deepEqual(installed(), [11, 999])
  })
})

// Confirms Voice and the Store, leaves the review, then opens `elsewhere`
// while Voice still runs. The Store must wait there and follow on `back`.
async function storeWaitsElsewhere(elsewhere, back) {
  let phase = 'applying'
  await withStoreFollow({ batchPhase: () => phase, batches: null }, async tools => {
    const { installed, review, updateAll, press, lookAgain } = tools
    await updateAll()
    assert.match(review().textContent, /it waits while you use other parts of it/)
    await press('Confirm update')
    await press('Continue in background')
    await elsewhere(tools)
    phase = 'complete'
    await lookAgain()
    assert.deepEqual(installed(), [], 'the Store does not reload over what is open')
    await back(tools)
    assert.deepEqual(installed(), [999], 'back on Updates, the Store follows once')
  })
}
const libraryPart = (doc, id) => doc.querySelector(`[data-library-tab="${id}"]`)

test('the App Store waits while another part of the Store is open, and follows back on Updates', async () => {
  await storeWaitsElsewhere(
    ({ doc, click }) => click(doc.querySelector('#st-tab-browse')),
    async ({ doc, click, installed }) => {
      await click(doc.querySelector('#st-tab-library'))
      assert.deepEqual(installed(), [], 'Library Home is not Updates')
      await click(libraryPart(doc, 'update'))
    })
  await storeWaitsElsewhere(
    ({ doc, click }) => click(libraryPart(doc, 'yours')),
    ({ doc, click }) => click(libraryPart(doc, 'update')))
})

test('the App Store waits while an app page or a question opened from Updates is open', async () => {
  const voiceMenu = async ({ doc, click }, label) => {
    await click(doc.querySelector('.st-rowmenu-btn[aria-label*="Voice"]'))
    await click(doc.querySelector(`[aria-label="${label}"]`))
  }
  await storeWaitsElsewhere(
    async tools => {
      tools.dom.window.mobius.nav = { open: () => ({ outcome: Promise.resolve({ status: 'owned' }), close() {} }) }
      await voiceMenu(tools, 'Voice details')
      assert.ok(tools.doc.querySelector('.st-detail-v2'), 'the app page is open')
    },
    ({ doc, click }) => click(doc.querySelector('.st-detail-v2 .st-backlink')))
  await storeWaitsElsewhere(
    async tools => {
      await voiceMenu(tools, 'Uninstall Voice')
      assert.ok(tools.doc.querySelector('#st-uninstall-title'), 'the uninstall question is open')
    },
    ({ doc, click }) => click([...doc.querySelectorAll('.st-sheet-actions button')].find(button => button.textContent === 'Cancel')))
})

test('on a Möbius without server batches an update warning stays readable until its results close', async () => {
  await withStoreFollow({
    batches: () => json({ detail: 'Not Found' }, 404),
    voiceInstall: () => json({ id: 11, version: '2.0.0', mode: 'update', divergence: 'fast_forward', warnings: ['Voice could not restore its schedule.'] }),
  }, async ({ installed, review, updateAll, press }) => {
    await updateAll()
    await press('Confirm update')
    assert.match(review().textContent, /could not restore its schedule/)
    assert.match(review().textContent, /The App Store updates after you close this window/)
    assert.deepEqual(installed(), [11], 'the Store does not reload over the warning')
    await press('Done')
    assert.deepEqual(installed(), [11, 999])
  })
})

test('a Store update whose access rows change is reviewed, even with an empty contract diff', async () => {
  const { dom, restore } = useDom()
  const installs = []
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/999\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      // The builder row comes from project_templates, outside the contract.
      if (/^\/api\/apps\/999\/update-candidate-preview/.test(path)) return json({ ...candidate(999), capability_preview: {
        ...capabilityPreview,
        access_rows: [{ id: 'project_builders', title: 'Build projects', text: 'Can start project builds.', level: null, rank: 1, critical: false }],
        installed_access_rows: [],
      } })
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: false, pending_update_state: 'none' })
      if (path === '/api/apps/install') { installs.push(JSON.parse(options.body)); return json({ id: 999, mode: 'updated' }) }
      return null
    })
    const doc = dom.window.document
    const group = doc.querySelector('.st-lib-accessgroup[aria-label="Changes access"]')
    assert.ok(group?.querySelector('.st-selfupd-row'), 'the Store is listed under Changes access')
    await act(async () => { doc.querySelector('button[aria-label="Update all 1 app"]').click(); await wait(30) })
    assert.equal(installs.length, 0, 'a changed access row is never installed without review')
    assert.match(doc.querySelector('.st-selfupd-sheet')?.textContent || '', /changes what the App Store can access/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a Store candidate without a pinned source is never installed without review', async () => {
  const { dom, restore } = useDom()
  const installs = []
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/999\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none', access_change: 'unchanged' })
      if (/^\/api\/apps\/999\/update-candidate-preview/.test(path)) return json({ ...candidate(999), source_digest: null })
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: false, pending_update_state: 'none' })
      if (path === '/api/apps/install') { installs.push(JSON.parse(options.body)); return json({ id: 999, mode: 'updated' }) }
      return null
    })
    const doc = dom.window.document
    assert.ok(!doc.querySelector('.st-lib-accessgroup[aria-label="Same access as now"]'), 'an unpinned candidate is not called same access')
    await act(async () => { doc.querySelector('button[aria-label="Update all 1 app"]').click(); await wait(30) })
    assert.equal(installs.length, 0)
    assert.ok(doc.querySelector('.st-selfupd-sheet'), 'the sheet opens instead')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('when the update check and the preview disagree, the Store row and the same-access count agree', async () => {
  const { dom, restore } = useDom()
  let root
  try {
    root = await mountApp(dom, (path) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      // A newer check reports a changed candidate; the preview is older.
      if (/^\/api\/apps\/999\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none', access_change: 'changed', candidate_source_digest: 'd'.repeat(64) })
      if (/^\/api\/apps\/999\/update-candidate-preview/.test(path)) return json(candidate(999))
      const id = Number(path.match(/^\/api\/apps\/(11|12)\//)?.[1])
      if (id && path.includes('/update-check')) return json({
        update_available: true, upstream_version: '2.0.0', pending_update_state: 'none',
        access_change: id === 11 ? 'unchanged' : 'widens',
      })
      if (id && path.includes('/update-candidate-preview')) return json(candidate(id))
      return null
    })
    const doc = dom.window.document
    const same = doc.querySelector('.st-lib-accessgroup[aria-label="Same access as now"]')
    assert.ok(!same.querySelector('.st-selfupd-row'), 'the Store is not listed as same access')
    assert.match(same.querySelector('.st-lib-grouptitle').textContent, /Same access as now 1/)
    assert.ok(same.querySelector('button[aria-label="Review and update the app that keeps the same access"]'), 'the shortcut counts the same apps as its group')
    assert.ok(doc.querySelector('.st-lib-accessgroup[aria-label="Changes access"] .st-selfupd-row'), 'the Store is listed where the check puts it')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a restarted history explains itself in plain words and only Accept new history applies it', async () => {
  const { dom, restore } = useDom()
  const { UpdateReviewModal } = await modalModule()
  const root = createRoot(dom.window.document.getElementById('root'))
  const calls = { confirm: 0, accept: [], retry: [], agent: [] }
  const props = { onClose() {}, onConfirm() { calls.confirm++ }, onAcceptHistory(id) { calls.accept.push(id) }, onRetry(id) { calls.retry.push(id) }, onAskAgent(entries) { calls.agent.push(entries) }, onResolveOne() {}, onOpenChat() {} }
  const doc = dom.window.document
  const sectionOf = id => [...doc.querySelectorAll('.st-update-review-section')].find(section => section.querySelector('h3').textContent === id)
  try {
    const review = { phase: 'review', entries: [
      entry('offered', 'history_restart', { historyRestart: { declared: true, reason: '<b>Rebuilt</b> from scratch' } }),
      entry('refused', 'failed', { error: 'History restarted.', retryable: false, errorCode: 'upstream_history_restarted', historyRestart: null }),
    ] }
    await act(async () => root.render(React.createElement(UpdateReviewModal, { ...props, review })))
    assert.equal(doc.querySelector('.st-update-review-actions button.st-btn-primary'), null, 'no ordinary Confirm for a restarted history')
    assert.match(doc.querySelector('.st-update-review-subtitle').textContent, /need your decision/)
    const offered = sectionOf('offered')
    assert.match(offered.textContent, /The publisher restarted this app’s history\./)
    assert.match(offered.textContent, /They say: <b>Rebuilt<\/b> from scratch/, 'the reason is plain text')
    assert.equal(offered.querySelector('b'), null)
    assert.match(offered.textContent, /Möbius can’t check this version against yours automatically\./)
    assert.equal(offered.querySelector('.st-update-status').textContent, 'New history')
    const refused = sectionOf('refused')
    assert.match(refused.textContent, /This version doesn’t continue the history of the one you have\./,
      'without a declaration it does not claim the publisher did it')
    assert.doesNotMatch(refused.textContent, /The publisher restarted/)
    assert.doesNotMatch(refused.textContent, /They say/)
    assert.deepEqual([...refused.querySelectorAll('button')].map(button => button.textContent), ['Accept new history'], 'no Try again or Ask agent pair')
    const accept = offered.querySelector('button[aria-label="Accept new history for offered"]')
    assert.ok(accept)
    await act(async () => accept.click())
    await act(async () => refused.querySelector('button').click())
    assert.deepEqual(calls.accept, ['offered'.length, 'refused'.length])
    assert.equal(calls.confirm, 0)
    assert.deepEqual([calls.retry, calls.agent], [[], []])
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('Store: a restarted history stays out of the batch; accepting sends the reviewed commit with the flag', async () => {
  const { dom, restore } = useDom()
  const submitted = [], installs = []
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') {
        const payload = JSON.parse(options.body)
        submitted.push(payload)
        return json({ id: payload.id, phase: 'complete', entries: payload.updates.map(update => ({ app_id: update.app_id, name: 'App', status: 'updated', error: '', warnings: [], version: '2.0.0' })) })
      }
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/(11|12)\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/^\/api\/apps\/11\/update-candidate-preview/.test(path)) return json({ ...candidate(11), history_restart: { declared: true, reason: 'Fresh start' } })
      if (/^\/api\/apps\/12\/update-candidate-preview/.test(path)) return json(candidate(12))
      if (path === '/api/apps/install') {
        installs.push(JSON.parse(options.body))
        return json({ id: 11, slug: 'voice', name: 'Voice', version: '2.0.0', mode: 'update' })
      }
      return null
    })
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label^="Update all"]').click(); await wait(30) })
    assert.match(doc.querySelector('.st-update-review').textContent, /They say: Fresh start/)
    assert.match(doc.querySelector('.st-update-review-actions button.st-btn-primary').textContent, /· 1$/, 'only the ordinary update is counted')
    await act(async () => { doc.querySelector('.st-update-review-actions button.st-btn-primary').click(); await wait(30) })
    assert.deepEqual(submitted.map(payload => payload.updates.map(update => update.app_id)), [[12]])
    assert.equal(installs.length, 0)
    await act(async () => { doc.querySelector('button[aria-label="Accept new history for Voice"]').click(); await wait(30) })
    assert.equal(submitted.length, 1, 'acceptance never goes through a batch')
    assert.equal(installs.length, 1)
    assert.equal(installs[0].update_app_id, 11)
    assert.equal(installs[0].reviewed_upstream_commit, 'b'.repeat(40))
    assert.equal(installs[0].accept_history_restart, true)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})
