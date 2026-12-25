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
import { appStatus, flowButtons, flowOf, flowStep, flowText, labelOf, mainButton, openLibrary, press, pressSpot, spotText, updateButton, updateOne } from './update-flow-helpers.mjs'
import { ASSET_CACHE, MICROPHONE, platformContract, platformPreview } from './capability-fixtures.mjs'
import { isOfficialRead, OFFICIAL_ROWS } from './official-apps.mjs'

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
  dom.window.mobius = { signal() {}, nav: { open: () => ({ outcome: Promise.resolve({ status: 'owned' }), close() {} }) } }
  dom.window.matchMedia = query => ({ matches: /reduced-motion/.test(query), addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
  return {
    dom,
    restore() { Object.assign(globalThis, old); dom.window.close() },
  }
}

// The whole Store, against a fetch fixture. `routes` answers first; the registry
// lists Möbius's own apps.
async function mountApp(dom, routes) {
  globalThis.fetch = async (url, options = {}) => {
    const path = String(url)
    if (path === '/api/models') return json({ providers: { codex: [{ id: 'test', label: 'Test agent' }] } })
    if (path === '/api/owner/model-prefs') return json({ selected_agent: { provider: 'codex', model: 'test' } })
    if (path === '/api/auth/providers/status') return json({ codex: { configured: true } })
    const answer = await routes(path, options)
    if (answer) return answer
    if (isOfficialRead(path)) return json({ items: OFFICIAL_ROWS })
    return json({}, 404)
  }
  const { default: App } = await bundle('index.jsx', `app-${Math.random().toString(36).slice(2)}`)
  const root = createRoot(dom.window.document.getElementById('root'))
  await act(async () => root.render(React.createElement(App, { appId: 999, token: 'tok' })))
  await act(async () => { await wait(20) })
  await act(async () => dom.window.document.querySelector('#st-tab-library').click())
  // Update all and update results live on Library's Updates page.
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
    assert.deepEqual(tabs.map(tab => tab.textContent), ['Apps', 'Updates', 'Saved', 'Published'])
    assert.equal(tabs[0].dataset.libraryTab, 'home')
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
    assert.equal(doc.activeElement, tabs[0], 'arrow navigation wraps from Published to Apps')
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
    await openLibrary(doc, 'home')
    const voiceCard = () => [...doc.querySelectorAll('.st-card')].find(node => node.querySelector('.st-card-open')?.textContent === 'Voice')
    const row = doc.querySelector('[data-lib-app="voice"]')
    assert.ok(row, 'Apps lists Voice')
    const panel = doc.getElementById('st-library-panel')
    assert.ok(panel.contains(row))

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
    await openLibrary(doc, 'home')
    assert.equal(panel.getAttribute('aria-labelledby'), 'st-libtab-home', 'the tabs control the same panel again')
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

for (const blocked of ['every app', 'only the App Store']) {
  test(`Update all hands ${blocked} its owner changed to Möbius, with no agent to choose`, async () => {
    const { dom, restore } = useDom()
    const all = blocked === 'every app'
    const posts = []
    const settled = new Set()
    let root
    try {
      root = await mountApp(dom, async (path, options) => {
        if (options.method === 'POST') posts.push({ path, body: JSON.parse(options.body || '{}') })
        if (path === '/api/apps/') return json([voiceRow, memoryRow])
        if (path === '/api/apps/update-batches' && options.method === 'POST') {
          const { id, updates } = JSON.parse(options.body)
          updates.forEach(update => settled.add(update.app_id))
          return json({ id, phase: 'complete', entries: updates.map(({ app_id }) => ({ app_id, name: 'App', status: 'updated', error: '', warnings: [], version: '2.0.0' })) })
        }
        if (path === '/api/apps/update-batches') return json({ batches: [] })
        const id = Number(path.match(/^\/api\/apps\/(11|12|999)\//)?.[1])
        const state = all || id === 999 ? 'needs_resolution' : 'none'
        if (id && path.includes('/update-check')) return json({ update_available: !settled.has(id), pending_update_state: state, upstream_version: '2.0.0' })
        if (id && path.includes('/update-candidate-preview')) return json({ ...candidate(id), pending_update_state: state })
        if (/conflict-resolver/.test(path)) return json({ chat_id: `resolver-${posts.length}` })
        return null
      })
      const doc = dom.window.document
      assert.equal(doc.querySelector('[data-library-tab="update"] .st-libtab-count').textContent, '3')
      assert.match(spotText(doc, 'store'), /App StoreVersion 2\.0\.0/)
      assert.ok(!doc.querySelector('#st-tab-library .st-tab-dot'), 'an update Möbius can fit does not need the owner')
      await act(async () => { doc.querySelector('button[aria-label="Update all 3 apps"]').click(); await wait(40) })
      if (!all) {
        assert.deepEqual(posts, [], 'nothing starts before the owner confirms')
        assert.match(flowText(doc), /Möbius will fit App Store around your own changes/)
        await press(doc, 'Update 2 apps', () => wait(60))
      }
      assert.equal(doc.querySelector('.st-agent-choice'), null)
      const fixes = posts.filter(post => /conflict-resolver/.test(post.path)).sort((a, b) => a.path.localeCompare(b.path))
      const store = { path: '/api/apps/999/conflict-resolver-chat', body: { resolution_policy: 'preserve_local' } }
      assert.deepEqual(fixes, all
        ? [store, { path: '/api/apps/conflict-resolver-batch', body: { app_ids: [12, 11], resolution_policy: 'preserve_local' } }] : [store])
      assert.equal(flowStep(doc), 'fixing')
      await press(doc, 'Done')
      assert.match(doc.querySelector('.st-up-fixing').textContent, all ? /You changed these apps yourself[\s\S]*App Store[\s\S]*Voice/ : /You changed this app yourself[\s\S]*App Store/)
      assert.ok(!doc.querySelector('.st-lib-allset'), 'not all set while Möbius is still working')
    } finally {
      if (root) await act(async () => root.unmount())
      restore()
      await rm(buildDir, { recursive: true, force: true })
    }
  })
}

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
    assert.equal(count('update'), '1')
    assert.equal(tab('home').querySelector('.st-libtab-count'), null, 'the dot on Library already says an app needs you')
    // One app needs the owner, so the Library tab carries one quiet dot (no number).
    assert.equal(doc.querySelectorAll('#st-tab-library .st-tab-dot').length, 1)
    assert.equal(doc.querySelector('#st-tab-library .st-tab-dot').getAttribute('aria-label'), '1 app needs you in Library')
    assert.match(panel.textContent, /Contribute/)
    assert.doesNotMatch(panel.textContent, /same version label|Release notes unavailable/)
    assert.match(panel.querySelector('#st-up-access').closest('section').textContent, /This one asks for more access[\s\S]*Contribute/)
    assert.ok(updateButton(doc, 'contribute'))
    await openLibrary(doc, 'home')
    assert.equal(panel.querySelectorAll('[data-lib-app]').length, 1, 'Apps shows each app once')
    assert.doesNotMatch(panel.textContent, /Built-in tool/)
    assert.match(panel.querySelector('.st-lib-needsline').textContent, /Contribute needs you[\s\S]*Finish.*setup/i)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('one problem offers the action that can get past it, and only the owner confirms a checked release', async () => {
  const { dom, restore } = useDom()
  const { UpdateFlow } = await modalModule()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const calls = { confirm: 0, retry: [], agent: [], fix: [] }
  const props = { onClose() {}, onConfirm() { calls.confirm++ }, onRetry(entry) { calls.retry.push(entry.item.id) }, onAskAgent(entries) { calls.agent.push(entries.map(e => e.item.id)) }, onFix(entry) { calls.fix.push(entry.item.id) }, onDecide() {} }
  const render = entries => act(async () => root.render(React.createElement(UpdateFlow, { ...props, review: { phase: 'review', batchId: 'b', entries } })))
  const transient = entry('transient', 'failed', { error: 'Git transfer timed out', retryable: true, errorCode: 'git_transfer_timeout' })
  const permanent = entry('permanent', 'failed', { error: 'Repository not found', retryable: false, errorCode: 'git_update_unavailable' })
  try {
    await render([transient])
    assert.deepEqual(flowButtons(doc), ['Later', 'Try again'])
    await press(doc, 'Try again')
    await render([permanent])
    assert.deepEqual(flowButtons(doc), ['Later', 'Let Möbius fix it'])
    await press(doc, 'Let Möbius fix it')
    await render([entry('legacy', 'failed', { error: 'Build failed', retryable: null })])
    assert.deepEqual(flowButtons(doc), ['Later', 'Try again'], 'an older platform that does not say can be tried again')
    await render([entry('not-applied', 'failed', { error: 'Not applied', retryable: false, errorCode: 'update_not_applied' })])
    assert.deepEqual(flowButtons(doc), ['Later', 'Try again'], 'a release that never ran can be tried again')
    await render([entry('blocked', 'conflict', { error: 'Möbius is offline' })])
    assert.deepEqual(flowButtons(doc), ['Later', 'Try again'])
    await press(doc, 'Try again')
    assert.deepEqual(calls.fix, ['blocked'], 'a fix that could not start is started again')
    assert.deepEqual(calls.retry, ['transient'])
    assert.deepEqual(calls.agent, [['permanent']])
    await render([transient, permanent])
    assert.match(flowText(doc), /2 apps didn’t update[\s\S]*Git transfer timed out\.[\s\S]*Repository not found\./)
    await render([entry('transient'), permanent])
    assert.equal(flowStep(doc), 'ready')
    assert.equal(calls.confirm, 0, 'a retried check cannot apply a release')
    await press(doc, 'Update 1 app')
    assert.equal(calls.confirm, 1)
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('running updates show every app at once with how many are done, and offer nothing to press', async () => {
  const { dom, restore } = useDom()
  const { UpdateFlow } = await modalModule()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const render = review => act(async () => root.render(React.createElement(UpdateFlow, { review, onClose() {}, onConfirm() {}, onDecide() {} })))
  const icon = state => doc.querySelectorAll(`.st-flow-icon[data-state="${state}"]`).length
  try {
    const entries = [entry('one', 'updated'), entry('two', 'applying'), entry('three', 'queued'), entry('four', 'ready', { decision: 'skipped' }),
      entry('five', 'failed', { error: 'boom', retryable: true })]
    await render({ phase: 'applying', batchId: 'b', entries })
    assert.equal(flowStep(doc), 'go')
    assert.equal(flowOf(doc).querySelector('h2').textContent, 'Updating 4 apps')
    assert.match(flowText(doc), /1 of 4 done[\s\S]*You can leave, it keeps going/, 'a skipped app is not counted, a failed one is not done')
    assert.equal(icon('filling'), 2, 'one still in line fills like the one that runs')
    assert.equal(flowOf(doc).querySelectorAll('button').length, 0)
    await render({ phase: 'applying', local: true, entries })
    assert.match(flowText(doc), /Keep the Store open until this finishes/)
    await render({ phase: 'review', batchId: 'b', entries: entries.map(e => ['applying', 'queued'].includes(e.status) ? { ...e, status: 'updated' } : e) })
    assert.match(flowText(doc), /five didn’t update[\s\S]*boom\. Your version still works\.[\s\S]*The other 3 are updated/)
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('every app fills at once and lands with its own update, and the result waits for the last one', async () => {
  const { dom, restore } = useDom()
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  const { UpdateFlow, FILL_MS } = await modalModule()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const playing = []
  const ids = ['one', 'two', 'three', 'store']
  const render = (phase, statuses) => act(async () => root.render(React.createElement(UpdateFlow, {
    review: { phase, batchId: 'b', entries: ids.map((id, at) => entry(id, statuses[at], { error: statuses[at] === 'failed' ? 'boom' : '', store: id === 'store', retryable: true })) },
    onClose() {}, onConfirm() {}, onDecide() {}, onPlaying(value) { playing.push(value) },
  })))
  const pause = ms => act(async () => { await wait(ms) })
  const states = () => [...doc.querySelectorAll('.st-flow-icon')].map(icon => icon.dataset.state)
  const fills = () => [...doc.querySelectorAll('.st-flow-full')].map(layer => Number(layer.style.getPropertyValue('--fill')))
  try {
    await render('applying', ['applying', 'applying', 'queued', 'queued'])
    await pause(200)
    assert.deepEqual(states(), ['filling', 'filling', 'filling', 'filling'], 'none waits for another')
    assert.ok(fills().every(fill => fill > 0), String(fills()))
    await render('applying', ['applying', 'updated', 'applying', 'queued'])
    await pause(FILL_MS + 700)
    assert.deepEqual(states(), ['filling', 'landed', 'filling', 'filling'], 'the quick one lands first')
    assert.match(flowText(doc), /1 of 4 done/)
    await render('review', ['updated', 'updated', 'failed', 'queued'])
    assert.equal(flowStep(doc), 'go', 'the result waits for the icons')
    assert.equal(playing.at(-1), true, 'and so does the Store\'s own update')
    await pause(1400)
    assert.match(flowText(doc), /three didn’t update/, 'a problem is shown before the Store\'s own update, never stuck behind it')
    assert.equal(playing.at(-1), false)
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('an app Möbius took over keeps its colour while the others still update', async () => {
  const { dom, restore } = useDom()
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  const { UpdateFlow, FILL_MS } = await modalModule()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const render = entries => act(async () => root.render(React.createElement(UpdateFlow, { review: { phase: 'applying', batchId: 'b', entries }, onClose() {}, onConfirm() {}, onDecide() {} })))
  const states = () => [...doc.querySelectorAll('.st-flow-icon')].map(icon => icon.dataset.state)
  const fill = index => Number(doc.querySelectorAll('.st-flow-full')[index].style.getPropertyValue('--fill'))
  try {
    await render([entry('one', 'applying'), entry('two', 'applying'), entry('three', 'queued')])
    await render([entry('one', 'conflict', { handing: true }), entry('two', 'failed', { error: 'boom' }), entry('three', 'applying')])
    await act(async () => { await wait(FILL_MS + 700) })
    assert.deepEqual(states(), ['fixing', 'empty', 'filling'], 'only a failed one empties')
    assert.ok(fill(0) > 0.95 && fill(1) < 0.05, `${fill(0)} ${fill(1)}`)
    assert.match(flowText(doc), /0 of 3 done · Möbius has one/)
    assert.equal(flowStep(doc), 'go')
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('what changed is one tap away before confirming, with access and code kept collapsed', async () => {
  const { dom, restore } = useDom()
  const { UpdateFlow } = await modalModule()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const ready = entry('Pocket List')
  ready.prepared.preview.upstream_diff = 'diff --git a/index.jsx b/index.jsx\n--- a/index.jsx\n+++ b/index.jsx\n@@ -1 +1 @@\n-old\n+new\n'
  const asked = []
  const opened = []
  const props = { onClose() {}, onConfirm() {}, onDecide() {}, onOpenFix(fix) { opened.push(fix) }, onAskAgent(entries) { asked.push(entries.map(e => e.item.id)) } }
  const render = (entries, extra = {}) => act(async () => root.render(React.createElement(UpdateFlow, { ...props, review: { phase: 'review', entries, ...extra } })))
  try {
    await render([ready])
    assert.match(flowText(doc), /1 update ready/)
    assert.ok(!doc.querySelector('.st-flow-details'))
    await press(doc, 'See what changed')
    assert.match(flowText(doc), /Same access as now\./)
    const code = [...doc.querySelectorAll('.st-flow-details details')].find(node => /Code changes in 1 file/.test(node.textContent))
    assert.equal(code.open, false)
    await act(async () => doc.querySelector('.st-flow-details .st-lib-go').click())
    assert.deepEqual(asked, [['Pocket List']], 'an agent can read the change before the owner confirms it')
    await render([entry('Local edits', 'conflict')])
    assert.equal(flowStep(doc), 'problem')
    await render([entry('Local edits', 'conflict', { resolver: { chat_id: 'c' } })])
    assert.match(flowText(doc), /Möbius is working on it[\s\S]*You changed Local edits yourself[\s\S]*If Möbius has a question, it waits in the chat/)
    assert.deepEqual(flowButtons(doc), ['Done'], 'a fix that is under way leaves nothing to decide')
    const fix = { chatId: 'c', at: Date.now(), asking: false }
    await render([entry('Local edits', 'conflict', { resolver: { chat_id: 'c' }, fix })])
    assert.deepEqual(flowButtons(doc), ['See chat', 'Done'])
    await press(doc, 'See chat')
    await render([entry('Local edits', 'conflict', { resolver: { chat_id: 'c' }, fix: { ...fix, asking: true } })])
    assert.match(flowText(doc), /Möbius needs your answer[\s\S]*question about the Local edits update/)
    assert.deepEqual(flowButtons(doc), ['Later', 'Answer'])
    await press(doc, 'Answer')
    assert.deepEqual(opened.map(item => item.asking), [false, true])
    await render([entry('Pocket List', 'updated', { warnings: ['Its schedule could not be read.'] })], { batchId: 'b' })
    assert.match(flowText(doc), /Pocket List is updated[\s\S]*Its schedule could not be read/)
    assert.deepEqual(flowButtons(doc), ['Done'])
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('each app that wants more access asks one question, with the exact change one tap away', async () => {
  const { dom, restore } = useDom()
  const { UpdateFlow } = await modalModule()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const withAccess = (id, preview, extra) => {
    const result = entry(id, 'ready', extra)
    result.prepared.capabilityReview = { status: 'changed', preview }
    return result
  }
  const search = { name: 'search', description: 'Find notes.', input_schema: { type: 'object' } }
  const installed = platformContract({ tools: [search] })
  const decided = []
  const props = { onClose() { decided.push('closed') }, onConfirm() {}, onDecide(e, decision) { decided.push([e.item.id, decision]) }, onAskAgent() {} }
  const render = entries => act(async () => root.render(React.createElement(UpdateFlow, { ...props, review: { phase: 'review', entries } })))
  const asksMore = platformPreview(installed, platformContract({
    tools: [{ ...search, description: 'Find notes and tasks.' }],
    runtime: { 'media.microphone.capture': MICROPHONE },
  }))
  try {
    await render([withAccess('Planner', asksMore), withAccess('Notes', asksMore), entry('Same')])
    assert.equal(flowStep(doc), 'ask')
    assert.match(flowOf(doc).querySelector('h2').textContent, /Planner/)
    assert.match(flowText(doc), /2 questions left/)
    assert.deepEqual(flowButtons(doc), ['Skip', 'Allow'])
    assert.ok(!doc.querySelector('.st-flow-access'))
    await act(async () => doc.querySelector('.st-flow-more').click())
    assert.deepEqual([...doc.querySelectorAll('.st-capability-diff-row')].map(row => row.textContent), [
      'AddedRecord audioUse the device microphone while this app is visible.',
      'ChangedAgent tool “search”Agent tool · Find notes.→Agent tool · Find notes and tasks.',
    ])
    const full = doc.querySelector('details.st-capability-full-access')
    assert.equal(full.open, false)
    assert.match(full.textContent, /Show full resulting access[\s\S]*Record audio/)
    await press(doc, 'Skip')
    assert.deepEqual(decided, [['Planner', 'skipped']])

    await render([withAccess('Planner', asksMore, { decision: 'skipped' }), withAccess('Notes', asksMore), entry('Same')])
    assert.match(flowOf(doc).querySelector('h2').textContent, /Notes/)
    assert.doesNotMatch(flowText(doc), /question/, 'the last one is not counted')
    await render([withAccess('Planner', asksMore, { decision: 'skipped' }), withAccess('Notes', asksMore, { decision: 'allowed' }), entry('Same')])
    assert.match(flowText(doc), /2 updates ready[\s\S]*Planner will stay as it is/)
    assert.equal(labelOf(mainButton(doc)), 'Update 2 apps')

    // Access that changes without asking for more is not a question, but the
    // page never calls it the same.
    const reworded = platformPreview(installed, platformContract({ tools: [{ ...search, description: 'Find your notes.' }] }))
    await render([withAccess('Planner', { ...reworded, capability_diff: { ...reworded.capability_diff, widens: false } })])
    assert.equal(flowStep(doc), 'ready')
    await press(doc, 'See what changed')
    assert.match(flowText(doc), /Access changes/)
    assert.doesNotMatch(flowText(doc), /Same access as now/)

    // With no earlier record there is no difference to show: the whole
    // access is on the page before the owner answers.
    await render([withAccess('Older', { ...platformPreview(installed, platformContract({ data: { manage_apps: true } })), installed_contract: null,
      capability_diff: { unknown_previous: true, widens: true, added: [], removed: [], changed: [] } })])
    assert.equal(flowStep(doc), 'ask')
    assert.match(doc.querySelector('.st-flow-access').textContent, /Use manage_apps/)
    assert.ok(!doc.querySelector('.st-flow-more'))
    assert.doesNotMatch(flowText(doc), /Nothing was installed/)
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('the update page shows one step at a time', async () => {
  const { updateFlowStep } = await modalModule()
  const widening = { ...capabilityPreview, capability_diff: { unknown_previous: false, widens: true, added: ['data.manage_apps'], removed: [], changed: [] } }
  const asking = (id, extra = {}) => {
    const result = entry(id, 'ready', extra)
    result.prepared = { ...result.prepared, capabilityReview: { preview: widening } }
    return result
  }
  const step = review => updateFlowStep({ phase: 'review', ...review })
  assert.deepEqual(step({ phase: 'checking', entries: [entry('a', 'checking'), entry('b', 'checking')] }), { step: 'check', focus: null })
  assert.deepEqual(step({ entries: [entry('a'), asking('b')] }), { step: 'ask', focus: 'b' })
  assert.equal(step({ entries: [entry('a'), asking('b', { decision: 'allowed' })] }).step, 'ready')
  assert.equal(step({ entries: [asking('b', { decision: 'skipped' })] }).step, 'none', 'nothing is left to update')
  assert.equal(step({ entries: [entry('a')], error: 'Refused' }).step, 'stopped')
  assert.deepEqual(step({ entries: [entry('a'), asking('b')], error: 'Refused' }), { step: 'ask', focus: 'b' }, 'Try again would send an unanswered question along')
  assert.equal(step({ entries: [entry('a', 'failed', { fix: { chatId: 'c', failure: true } })] }).step, 'fixing')
  assert.equal(step({ entries: [entry('a', 'failed', { fix: { chatId: 'c' } })] }).step, 'problem')
  assert.deepEqual(step({ phase: 'submitting', entries: [asking('s', { decision: 'skipped' }), entry('a')] }), { step: 'go', focus: null })
  assert.deepEqual(step({ batchId: 'b', entries: [entry('a', 'updated'), entry('b', 'failed')] }), { step: 'problem', focus: 'b' })
  assert.equal(step({ batchId: 'b', entries: [entry('a', 'updated'), entry('b')] }).step, 'ready', 'a release checked again is confirmed again')
  assert.equal(step({ batchId: 'b', entries: [entry('a', 'updated')], error: 'List not refreshed' }).step, 'done')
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
    assert.ok(!doc.querySelector('[aria-modal=true]'))
    assert.equal(requests.length, 2)
    assert.deepEqual(requests[1], { ...requests[0], reviewed_capability_digest: nextDigest })
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('App submits one server batch despite repeated confirmation; a retry is a fresh check and its own batch', async () => {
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
    const updateAll = doc.querySelector('button[aria-label^="Update all"]')
    await act(async () => updateAll.click())
    assert.equal(flowStep(doc), 'ready')
    const confirm = mainButton(doc)
    assert.equal(labelOf(confirm), 'Update 2 apps')
    await act(async () => { confirm.click(); confirm.click(); await wait(20) })
    await act(async () => { await wait(30) })
    assert.equal(submitted.length, 1, 'one durable submission despite repeated confirmation')
    assert.deepEqual(submitted[0].updates.map(update => update.app_id).sort(), [11, 12])
    assert.deepEqual(Object.keys(submitted[0].updates[0]).sort(), ['app_id', 'capability_digest', 'manifest_url', 'source_digest', 'upstream_commit'])
    assert.match(submitted[0].id, /^[0-9a-f-]{36}$/)
    assert.match(flowText(doc), /voice timed out/)
    assert.match(flowText(doc), /memory failed/)
    assert.deepEqual([...flowOf(doc).querySelectorAll('.st-flow-problem button')].map(button => button.getAttribute('aria-label')).sort(),
      ['Let Möbius fix it: Memory', 'Try again: Voice'], 'a permanent failure is for an agent, not a retry')
    await press(doc, 'Try again: Voice', () => wait(20))
    assert.equal(submitted.length, 2, 'trying again checks the release again and sends it as a new batch')
    assert.deepEqual(submitted[1].updates.map(update => update.app_id), [11])
    assert.notEqual(submitted[1].id, submitted[0].id)
    assert.match(flowText(doc), /Memory didn’t update[\s\S]*memory failed[\s\S]*is updated\./)
    await press(doc, 'Later')
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
    assert.ok(!flowOf(doc))
    assert.match(doc.querySelector('.st-up-list').textContent, /Memory/, 'what didn’t update is still offered on the page')
    assert.equal(submitted.length, 2, 'leaving the results never resubmits them')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('leaving a running batch keeps it going; coming back shows it from the stream', async () => {
  const { dom, restore } = useDom()
  let submitted = 0
  let streamController
  let batch
  let listFails = true
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') {
        submitted++
        const { id } = JSON.parse(options.body)
        // An older platform: no error_code, no retryable, no queued state.
        batch = { id, phase: 'applying', entries: [11, 12].map(app_id => ({ app_id, name: app_id === 11 ? 'Voice' : 'Memory', status: 'pending', error: '', warnings: [], version: null })) }
        return json(batch)
      }
      if (path === '/api/apps/update-batches') return listFails
        ? json({ detail: 'App update progress is unavailable while the server restarts.' }, 503)
        : json({ batches: batch ? [batch] : [] })
      if (/^\/api\/apps\/update-batches\/[^/]+\/events$/.test(path)) {
        return new Response(new ReadableStream({ start(controller) { streamController = controller } }), { headers: { 'content-type': 'text/event-stream' } })
      }
      if (path.startsWith('/api/apps/update-batches/')) return json(batch)
      if (/\/1[12]\/update-check/.test(path)) return json({ update_available: batch?.phase !== 'complete', pending_update_state: 'none' })
      if (/\/1[12]\/update-candidate-preview/.test(path)) return json(candidate(Number(path.match(/apps\/(\d+)/)[1])))
      if (path === '/api/apps/install') throw new Error('Browser must not apply an accepted batch')
      return null
    })
    const doc = dom.window.document
    assert.match(doc.querySelector('[role="alert"]')?.textContent || '', /Update progress could not be read: App update progress is unavailable/)
    listFails = false
    await act(async () => { doc.querySelector('[role="alert"] button').click(); await wait(10) })
    assert.ok(!doc.querySelector('[role="alert"]'))
    await act(async () => doc.querySelector('button[aria-label^="Update all"]').click())
    await press(doc, 'Update 2 apps')
    await act(async () => { await wait(20) })
    assert.ok(streamController, 'progress is followed over the event stream')
    assert.equal(flowStep(doc), 'go', 'an older "pending" entry reads as running')
    assert.match(flowText(doc), /You can leave, it keeps going/)
    await openLibrary(doc, 'home')
    assert.ok(!flowOf(doc))
    assert.match(doc.querySelector('[data-lib-app="voice"]').textContent, /Updating/)
    const frame = value => new TextEncoder().encode(`data: ${JSON.stringify(value)}\n\n`)
    batch = { ...batch, entries: batch.entries.map(entry => ({ ...entry, status: 'applying' })) }
    // A keepalive comment, then a snapshot split across two chunks.
    await act(async () => {
      streamController.enqueue(new TextEncoder().encode(': keepalive\n\n'))
      const bytes = frame(batch)
      streamController.enqueue(bytes.slice(0, 9)); streamController.enqueue(bytes.slice(9))
      await wait(20)
    })
    assert.match(doc.querySelector('[data-lib-app="voice"]').textContent, /Updating/)
    await openLibrary(doc, 'update')
    await act(async () => { await wait(10) })
    assert.equal(flowStep(doc), 'go', 'coming back shows the running update again')
    batch = { ...batch, phase: 'complete', entries: batch.entries.map(entry => ({ ...entry, status: 'updated', version: '2.0.0' })) }
    await act(async () => { streamController.enqueue(frame(batch)); await wait(20) })
    assert.match(flowText(doc), /You’re all set/)
    assert.equal(submitted, 1)
    await press(doc, 'Done')
    assert.ok(!flowOf(doc))
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a stale update-check meets a conflict-blocked preview: Möbius fixes it without installing or opening a chat', async () => {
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
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: true, pending_update_state: posts.length ? 'needs_resolution' : 'none' })
      if (/^\/api\/apps\/11\/update-candidate-preview/.test(path)) return json({ ...candidate(11), pending_update_state: 'needs_resolution' })
      if (path === '/api/apps/conflict-resolver-batch') return json({ chat_id: 'resolver-chat', created: true })
      return null
    })
    const doc = dom.window.document
    await updateOne(doc, 'voice', () => wait(20))
    assert.ok(!doc.querySelector('[data-library-tab="update"] .st-libtab-count'), 'the conflict no longer counts as an update')
    assert.deepEqual(posts, ['/api/apps/conflict-resolver-batch'], 'only Möbius starts; nothing is installed')
    assert.deepEqual(openedChats, [])
    assert.ok(!doc.querySelector('[data-library-item="voice"]'), 'nor is it listed as one')
    assert.match(doc.querySelector('.st-up-fixing').textContent, /Möbius is working on it[\s\S]*Voice/)
    await openLibrary(doc, 'home')
    assert.ok(!doc.querySelector('.st-lib-needsline'), 'it does not need the owner')
    assert.match(spotText(doc, 'voice'), /Möbius is working on it/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('the chat fixing an update can be watched beside the Store, and its question stays up until it is answered', async () => {
  const { dom, restore } = useDom()
  const chats = []
  Object.defineProperty(dom.window.document, 'visibilityState', { value: 'visible', configurable: true })
  dom.window.addEventListener('message', event => { if (event.data?.type === 'moebius:open-chat') chats.push(event.data) })
  // Nothing here started this chat: only the update check names it.
  let resolver = { chat_id: 'fix-chat', running: true, awaiting_owner: false }
  let root
  try {
    root = await mountApp(dom, async path => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json(resolver
        ? { update_available: true, pending_update_state: 'needs_resolution', resolver } : { update_available: false, pending_update_state: 'none' })
      return null
    })
    const doc = dom.window.document
    const tap = async label => {
      await act(async () => doc.querySelector(`button[aria-label="${label}"]`).click())
      await act(async () => { await wait(20) })
    }
    const look = async () => {
      await act(async () => dom.window.dispatchEvent(new dom.window.Event('focus')))
      await act(async () => { await wait(20) })
    }
    assert.match(doc.querySelector('.st-up-fixing').textContent, /Möbius is working on it[\s\S]*Voice/)
    await tap('See the chat about Voice')
    assert.deepEqual(chats, [{ type: 'moebius:open-chat', chatId: 'fix-chat', preview: true }])

    resolver = { chat_id: 'fix-chat', running: false, awaiting_owner: true }
    await look()
    assert.match(doc.querySelector('.st-up').textContent, /^Möbius needs your answer[\s\S]*Voice[\s\S]*Needs your answer/)
    assert.equal(doc.querySelector('.st-lines'), null, 'nothing claims it is still at work')
    await tap('Answer Möbius about Voice')
    assert.deepEqual(chats[1], { type: 'moebius:open-chat', chatId: 'fix-chat' }, 'a question is answered in the chat itself')

    await openLibrary(doc, 'home')
    assert.match(doc.querySelector('.st-lib-needsline').textContent, /Möbius needs your answer[\s\S]*Voice update/)
    await act(async () => doc.querySelector('.st-lib-needsline').click())
    await act(async () => { await wait(20) })
    assert.equal(chats.length, 3)

    resolver = null
    await look()
    assert.doesNotMatch(doc.body.textContent, /needs your answer/i)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a paused fix sends the owner to its chat instead of claiming to work', async () => {
  const { dom, restore } = useDom()
  Object.defineProperty(dom.window.document, 'visibilityState', { value: 'visible', configurable: true })
  const chats = []
  dom.window.addEventListener('message', event => { if (event.data?.type === 'moebius:open-chat') chats.push(event.data) })
  const says = (handoff, flags = {}) => ({ chat_id: 'fix-chat', handoff, running: false, awaiting_owner: false, needs_owner: false, ...flags })
  let resolver = says('automatic')
  let root
  try {
    root = await mountApp(dom, async path => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'needs_resolution', resolver })
      return null
    })
    const doc = dom.window.document
    const look = async next => {
      resolver = next
      await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
      return doc.querySelector('.st-up').textContent
    }
    assert.match(doc.querySelector('.st-up').textContent, /Möbius is working on it/, 'it goes on by itself')
    // Out of usage, stopped for good, or a question the owner set aside.
    for (const paused of [says('recovery'), says('none'), says('owner_input', { awaiting_owner: true })]) {
      assert.match(await look(says('working', { running: true })), /Möbius is working on it/)
      const text = await look(paused)
      assert.match(text, /Möbius is paused[\s\S]*Voice/)
      assert.doesNotMatch(text, /working on it|needs your answer|ready/i)
      assert.equal(doc.querySelector('.st-lines'), null)
    }
    await act(async () => doc.querySelector('button[aria-label="Open the chat about Voice"]').click())
    await act(async () => { await wait(20) })
    assert.deepEqual(chats, [{ type: 'moebius:open-chat', chatId: 'fix-chat' }])
    await openLibrary(doc, 'home')
    assert.ok(!doc.querySelector('.st-lib-needsline'), 'a question set aside does not ask again')
    assert.match(spotText(doc, 'voice'), /Möbius is paused[\s\S]*Open chat/)
    await openLibrary(doc, 'update')
    assert.match(await look(says('owner_input', { awaiting_owner: true, needs_owner: true })), /Möbius needs your answer/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a fix is trusted for an hour, and for as long as Möbius works on it or waits for the owner', async () => {
  try {
    const { currentFixes } = await bundle(join('ui', 'LibraryUpdateInfo.jsx'), 'fixes')
    const now = Date.now()
    const old = { chatId: 'c', at: now - 2 * 3600_000 }
    const state = (kept, live) => currentFixes({ 11: kept }, live ? { 11: { chatId: 'c', running: false, asking: false, ...live } } : {}, now)[11]
    assert.equal(state(old), undefined)
    assert.equal(state({ ...old, at: now }).asking, false)
    assert.equal(state(old, { running: true }).at, old.at)
    assert.equal(state(old, { asking: true }).asking, true)
    assert.equal(state({ ...old, asking: true }).asking, true, 'a question the Store saw itself')
    assert.equal(state(old, {}), undefined, 'one that stopped is offered again')
    assert.equal(state({ at: 0 }), undefined)
    assert.equal(state({ ...old, at: now }, { chatId: 'newer', running: true }).chatId, 'newer')
  } finally { await rm(buildDir, { recursive: true, force: true }) }
})

test('all set counts only what the last check could look at', async () => {
  const { dom, restore } = useDom()
  Object.defineProperty(dom.window.document, 'visibilityState', { value: 'visible', configurable: true })
  const answers = { 11: { update_available: false, pending_update_state: 'none' }, 12: null }
  let root
  try {
    root = await mountApp(dom, async path => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      const id = path.match(/^\/api\/apps\/(11|12)\/update-check/)?.[1]
      if (id) return answers[id] ? json(answers[id]) : json({}, 502)
      return null
    })
    const said = () => dom.window.document.querySelector('.st-lib-allset').textContent
    assert.match(said(), /^No updates found1 app is up to date.*1 app couldn’t be checked$/)
    const { LibraryAllSet } = await bundle(join('ui', 'LibraryHome.jsx'), 'library-home')
    const { renderToStaticMarkup } = await import('react-dom/server')
    const text = props => renderToStaticMarkup(React.createElement(LibraryAllSet, props)).replace(/<[^>]+>/g, '')
    assert.equal(text({ count: 3 }), 'You’re all setAll 3 apps are up to date')
    assert.equal(text({ count: 0, unchecked: 3 }), 'Couldn’t check for updates3 apps couldn’t be checked. The Store tries again by itself.')
    assert.equal(text({ count: 0, checking: true }), 'Checking for updates')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a fix that stopped without finishing offers the update again', async () => {
  const { dom, restore } = useDom()
  Object.defineProperty(dom.window.document, 'visibilityState', { value: 'visible', configurable: true })
  const realNow = Date.now
  const posts = []
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (options.method === 'POST') posts.push(path)
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: true, pending_update_state: posts.length ? 'needs_resolution' : 'none' })
      if (/^\/api\/apps\/11\/update-candidate-preview/.test(path)) return json({ ...candidate(11), pending_update_state: 'needs_resolution' })
      if (path === '/api/apps/conflict-resolver-batch') return json({ chat_id: 'resolver-chat', created: true })
      return null
    })
    const doc = dom.window.document
    await updateOne(doc, 'voice', () => wait(20))
    assert.match(doc.querySelector('.st-up-fixing').textContent, /Voice/)
    Date.now = () => realNow() + 2 * 3600_000
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
    assert.equal(doc.querySelector('.st-up-fixing'), null)
    assert.equal(updateButton(doc, 'voice').textContent, 'Update')
    await updateOne(doc, 'voice', () => wait(20))
    assert.equal(posts.filter(path => /conflict-resolver/.test(path)).length, 2)
    assert.match(doc.querySelector('.st-up-fixing').textContent, /Voice/)
  } finally {
    Date.now = realNow
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a fix that stopped while its results are still open can be started again there', async () => {
  const { dom, restore } = useDom()
  Object.defineProperty(dom.window.document, 'visibilityState', { value: 'visible', configurable: true })
  const realNow = Date.now
  const fixes = []
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      const id = Number(path.match(/^\/api\/apps\/(11|12)\//)?.[1])
      if (id && path.includes('/update-check')) return json({ update_available: true, pending_update_state: 'needs_resolution' })
      if (id && path.includes('/update-candidate-preview')) return json({ ...candidate(id), pending_update_state: 'needs_resolution' })
      if (path === '/api/apps/conflict-resolver-batch') { fixes.push(JSON.parse(options.body).app_ids); return json({ chat_id: 'resolver-chat' }) }
      return null
    })
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label^="Update all"]').click(); await wait(60) })
    assert.equal(flowStep(doc), 'fixing')
    Date.now = () => realNow() + 2 * 3600_000
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
    assert.equal(flowStep(doc), 'problem')
    assert.match(flowText(doc), /Möbius stopped before the update was finished/)
    await press(doc, 'Try again: Voice', () => wait(40))
    assert.deepEqual(fixes, [[12, 11], [11]])
  } finally {
    Date.now = realNow
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

for (const refused of ['at the check', 'by the server']) {
  test(`Möbius fixes an update refused ${refused} once, and says so without blaming the owner’s changes`, async () => {
    const { dom, restore } = useDom()
    const chats = []
    let tried = false
    let root
    try {
      root = await mountApp(dom, async (path, options) => {
        if (path === '/api/apps/') return json([voiceRow, memoryRow])
        if (path === '/api/apps/update-batches' && options.method === 'POST') {
          const { id, updates } = JSON.parse(options.body)
          return json({ id, phase: 'complete', entries: updates.map(({ app_id }) => ({ app_id, name: 'App', warnings: [], version: null,
            ...(app_id === 11 ? { status: 'failed', error: 'Build failed', error_code: 'invalid_package', retryable: false } : { status: 'updated', error: '' }) })) })
        }
        if (path === '/api/apps/update-batches') return json({ batches: [] })
        const id = Number(path.match(/^\/api\/apps\/(11|12)\//)?.[1])
        // Once looked at closely, the release is known not to fit this app.
        if (id && path.includes('/update-check')) return json(id === 11 && tried
          ? { update_available: null, pending_update_state: 'none', candidate_rejected: { code: 'identity_mismatch', message: 'This release is a different app.' } }
          : { update_available: !(id === 12 && tried), pending_update_state: 'none' })
        if (id === 11 && refused === 'at the check' && path.includes('/update-candidate-preview')) {
          tried = true
          return json({ detail: { code: 'identity_mismatch', message: 'This release is a different app.' } }, 409)
        }
        if (id && path.includes('/update-candidate-preview')) return json(candidate(id))
        if (/^\/api\/(app-chats|chats)/.test(path) && options.method === 'POST') { chats.push(path); return json({ id: 'fix-chat' }) }
        return null
      })
      const doc = dom.window.document
      await act(async () => { doc.querySelector('button[aria-label^="Update all"]').click(); await wait(40) })
      await press(doc, mainButton(doc).querySelector('.st-fillp-hold')?.textContent || mainButton(doc).textContent, () => wait(60))
      tried = true
      assert.equal(flowStep(doc), 'problem')
      await press(doc, 'Let Möbius fix it', () => {})
      assert.equal(flowStep(doc), 'fixing', 'the tap is answered at once')
      await act(() => wait(60))
      const started = chats.length
      assert.ok(started > 0)
      assert.equal(flowStep(doc), 'fixing', 'the page does not offer the same fix twice')
      assert.match(flowText(doc), /Voice didn’t update, so Möbius is finding out why/)
      assert.doesNotMatch(flowText(doc), /You changed/)
      await press(doc, 'Done')
      await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(40) })
      const fixing = doc.querySelector('.st-up-fixing').textContent
      assert.match(fixing, /This update didn’t go through, so Möbius is finding out why and fixing it[\s\S]*Voice/)
      assert.equal(chats.length, started)
    } finally {
      if (root) await act(async () => root.unmount())
      restore()
      await rm(buildDir, { recursive: true, force: true })
    }
  })
}

test('a candidate the platform would not apply says why where the owner tapped', async () => {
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
    await openLibrary(doc, 'needs')
    const card = name => [...doc.querySelectorAll('.st-card')].find(node => node.querySelector('.st-card-open')?.textContent === name)
    assert.match(card('Voice').textContent, /another repository/)
    assert.ok(!card('Voice').querySelector('.st-card-action'), 'a rejected candidate leaves no update action')
    assert.equal(card('Voice').querySelector('.st-card-open').getAttribute('aria-label'), 'Voice — open app')
    await openLibrary(doc, 'update')
    await updateOne(doc, 'memory', () => wait(20))
    assert.match(spotText(doc, 'memory'), /Didn’t update[\s\S]*different app than the one installed\. Your version still works/)
    assert.equal(updateButton(doc, 'memory').textContent, 'Let Möbius fix it')
    assert.ok(!doc.querySelector('.st-toast-msg'), 'the row shows the error once, without a toast')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a card error the same action may get past offers Try again; others let Möbius fix it', async () => {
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
    assert.deepEqual(errorButtons(), ['Let Möbius fix it'])
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a refused update says so in its row and can be tapped again', async () => {
  const { dom, restore } = useDom()
  let answer
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') return new Promise(resolve => { answer = resolve })
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (path.includes('/11/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (path.includes('/11/update-candidate-preview')) return json(candidate(11))
      return null
    })
    const doc = dom.window.document
    await updateOne(doc, 'voice')
    assert.ok(answer, 'the submission is in flight')
    await openLibrary(doc, 'home')
    await openLibrary(doc, 'update')
    assert.equal(updateButton(doc, 'voice').disabled, true, 'possibly accepted: shown as updating')
    await act(async () => { answer(json({ detail: { code: 'app_update_running', batch_id: 'other', message: 'Already running.' } }, 409)); await wait(20) })
    assert.match(spotText(doc, 'voice'), /Already running\./)
    assert.equal(updateButton(doc, 'voice').disabled, false, 'the app is free to update again')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a lost answer says so in the row, and Update all keeps its possibly running batch in Library', async () => {
  const { dom, restore } = useDom()
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') throw new TypeError('Failed to fetch')
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (path.startsWith('/api/apps/update-batches/')) throw new TypeError('Failed to fetch')
      if (/\/1[12]\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/\/1[12]\/update-candidate-preview/.test(path)) return json(candidate(Number(path.match(/apps\/(\d+)/)[1])))
      return null
    })
    const doc = dom.window.document
    await updateOne(doc, 'voice', () => wait(20))
    assert.match(spotText(doc, 'voice'), /Could not confirm whether the updates started/)
    await openLibrary(doc, 'update')
    await act(async () => { doc.querySelector('button[aria-label^="Update all"]').click(); await wait(20) })
    await act(async () => { mainButton(doc).click(); await wait(20) })
    assert.equal(flowStep(doc), 'stopped')
    assert.match(flowText(doc), /Could not confirm whether the updates started/)
    await press(doc, 'Not now')
    assert.match(doc.querySelector('.st-up').textContent, /Check whether your last update started/)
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
      if (path.includes('/11/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (path.includes('/update-candidate-preview')) return json({ detail: { code: 'git_transfer_timeout', message: 'The app\'s Git transfer timed out.', retryable: true } }, 409)
      return null
    })
    const doc = dom.window.document
    await updateOne(doc, 'voice', () => wait(20))
    assert.match(spotText(doc, 'voice'), /Git transfer timed out\. Your version still works/)
    assert.equal(updateButton(doc, 'voice').textContent, 'Try again')
    assert.doesNotMatch(doc.body.textContent, /Update not offered|Repository moved/)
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
      if (path.includes('/11/update-check')) return json({ update_available: !updated, pending_update_state: 'none' })
      if (path.includes('/11/update-candidate-preview')) return json(candidate(11))
      if (path === '/api/apps/install') {
        installs.push(JSON.parse(options.body))
        return new Promise(resolve => { releaseInstall = () => { updated = true; resolve(json({ id: 11, slug: 'voice', name: 'Voice', version: '2.0.0', mode: 'update', divergence: 'fast_forward' })) } })
      }
      return null
    })
    const doc = dom.window.document
    await act(async () => doc.querySelector('[data-library-tab="update"]').click())
    assert.ok(!doc.querySelector('[role="alert"]'), 'a missing batch list is not an error')
    await updateOne(doc, 'voice', () => wait(20))
    assert.equal(installs.length, 1)
    assert.equal(batchPosts, 0, 'the batch list already showed no batch routes')
    assert.deepEqual(installs[0], {
      manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-voice/main/mobius.json',
      reviewed_capability_digest: 'c'.repeat(64), reviewed_source_digest: 'a'.repeat(64),
      update_app_id: 11, reviewed_upstream_commit: 'b'.repeat(40),
    })
    assert.match(spotText(doc, 'voice'), /Updating/)
    await openLibrary(doc, 'home')
    await openLibrary(doc, 'update')
    assert.match(spotText(doc, 'voice'), /Updating/, 'moving around the Store keeps this update')
    await act(async () => { releaseInstall(); await wait(20) })
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'Voice is updated')
    await openLibrary(doc, 'home')
    assert.equal(appStatus(doc, 'voice'), 'ready', 'the updated app is ready again, with nothing waiting')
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
      if (path.includes('/11/update-check')) return json({ update_available: installs.length === 0, pending_update_state: 'none' })
      if (path.includes('/11/update-candidate-preview')) return json(candidate(11))
      if (path === '/api/apps/install') {
        installs.push(JSON.parse(options.body))
        return json({ id: 11, slug: 'voice', name: 'Voice', version: '2.0.0', mode: 'update', divergence: 'fast_forward' })
      }
      return null
    })
    const doc = dom.window.document
    assert.ok(!doc.querySelector('[role="alert"]'), 'no "Update progress could not be read" warning')
    await updateOne(doc, 'voice', () => wait(20))
    assert.equal(installs.length, 1, 'the per-app fallback applied the reviewed update')
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'Voice is updated')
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
      if (path.includes('/11/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (path.includes('/11/update-candidate-preview')) return json(candidate(11))
      if (path === '/api/apps/install') { installs++; return json({}, 500) }
      return null
    })
    const doc = dom.window.document
    await updateOne(doc, 'voice', () => wait(20))
    assert.equal(installs, 0)
    assert.match(spotText(doc, 'voice'), /App not found\./)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('Update all sends nothing until confirmed; one app updates on the tap that asked for it', async () => {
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
    await act(async () => { doc.querySelector('button[aria-label^="Update all"]').click(); await wait(30) })
    assert.equal(submitted.length, 0, 'Update all sends nothing before the review')
    assert.equal(flowStep(doc), 'ready')
    assert.match(flowText(doc), /See what changed/, 'the changes can be read before confirming')
    await press(doc, 'Not now')
    assert.ok(!flowOf(doc))
    assert.equal(submitted.length, 0, 'closing the review sends nothing')

    await updateOne(doc, 'voice', () => wait(30))
    assert.ok(!flowOf(doc), 'the list stays; no other page opens')
    assert.match(spotText(doc, 'voice'), /Updating/)
    assert.equal(submitted.length, 1, 'the same access as now needs no second question')
    assert.deepEqual(submitted[0].updates.map(update => update.app_id), [11])
    assert.deepEqual(Object.keys(submitted[0].updates[0]).sort(), ['app_id', 'capability_digest', 'manifest_url', 'source_digest', 'upstream_commit'])
    assert.equal(submitted[0].updates[0].source_digest, 'a'.repeat(64), 'the exact checked source')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('Update all starts with the apps that ask for more access; a skipped app is never sent', async () => {
  const { dom, restore } = useDom()
  const submitted = []
  let root
  try {
    root = await mountApp(dom, (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') {
        const payload = JSON.parse(options.body)
        submitted.push(payload)
        return json({ id: payload.id, phase: 'complete', entries: payload.updates.map(update => ({ app_id: update.app_id, name: 'Voice', status: 'updated', error: '', warnings: [], version: '2.0.0' })) })
      }
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      const id = Number(path.match(/^\/api\/apps\/(11|12)\//)?.[1])
      if (id && path.includes('/update-check')) return json({
        update_available: true, upstream_version: '2.0.0', pending_update_state: 'none',
        access_change: id === 11 ? 'unchanged' : 'widens',
      })
      if (id && path.includes('/update-candidate-preview')) return json(id === 11 ? candidate(id)
        : { ...candidate(id), capability_preview: platformPreview(platformContract(), platformContract({ data: { manage_apps: true } })) })
      return null
    })
    const doc = dom.window.document
    const section = doc.querySelector('#st-up-access').closest('section')
    assert.match(section.textContent, /This one asks for more access[\s\S]*Memory/)
    assert.doesNotMatch(section.textContent, /Voice/)
    await act(async () => { doc.querySelector('button[aria-label="Update all 2 apps"]').click(); await wait(20) })
    assert.equal(flowStep(doc), 'ask')
    assert.match(flowOf(doc).querySelector('h2').textContent, /Memory/)
    await press(doc, 'Skip')
    assert.match(flowText(doc), /Memory will stay as it is/)
    assert.deepEqual(submitted, [], 'answering installs nothing')
    await press(doc, 'Update 1 app', () => wait(20))
    assert.deepEqual(submitted.map(batch => batch.updates.map(update => update.app_id)), [[11]])
    assert.match(flowText(doc), /1 app updated[\s\S]*Memory can wait in Updates/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('one app that wants more access asks in its row; Not now sends nothing', async () => {
  const { dom, restore } = useDom()
  const submitted = []
  let root
  try {
    root = await mountApp(dom, (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') {
        const payload = JSON.parse(options.body)
        submitted.push(payload.updates.map(update => update.app_id))
        return json({ id: payload.id, phase: 'complete', entries: payload.updates.map(update => ({ app_id: update.app_id, name: 'Memory', status: 'updated', error: '', warnings: [], version: '2.0.0' })) })
      }
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      const id = Number(path.match(/^\/api\/apps\/(11|12)\//)?.[1])
      if (id && path.includes('/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (id && path.includes('/update-candidate-preview')) return json(id === 11 ? candidate(id)
        : { ...candidate(id), capability_preview: platformPreview(platformContract(), platformContract({ data: { manage_apps: true } })) })
      return null
    })
    const doc = dom.window.document
    await openLibrary(doc, 'home')
    await updateOne(doc, 'memory', () => wait(20))
    assert.match(spotText(doc, 'memory'), /Memory wants more access/)
    assert.deepEqual(submitted, [])
    await pressSpot(doc, 'memory', 'Not now')
    assert.equal(updateButton(doc, 'memory').textContent, 'Update')
    assert.deepEqual(submitted, [])
    await updateOne(doc, 'memory', () => wait(20))
    await pressSpot(doc, 'memory', 'Allow and update', () => wait(20))
    assert.deepEqual(submitted, [[12]])
    assert.equal(updateButton(doc, 'memory').getAttribute('aria-label'), 'Memory is updated')
    assert.equal(doc.querySelector('[data-library-tab][aria-selected="true"]').dataset.libraryTab, 'home', 'the owner never left Apps')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('access the contract comparison leaves out still asks before one tap updates the app', async () => {
  const { dom, restore } = useDom()
  const submitted = []
  const same = platformPreview(platformContract(), platformContract())
  const withBuilderRow = { ...same, capability_diff: { ...same.capability_diff, widens: false }, access_rows: [...same.access_rows, { id: 'project_builders', title: 'Build projects', text: 'Can build your projects.' }] }
  let root
  try {
    root = await mountApp(dom, (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') {
        const payload = JSON.parse(options.body)
        submitted.push(payload.updates.map(update => update.app_id))
        return json({ id: payload.id, phase: 'complete', entries: payload.updates.map(update => ({ app_id: update.app_id, name: 'Memory', status: 'updated', error: '', warnings: [], version: '2.0.0' })) })
      }
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      const id = Number(path.match(/^\/api\/apps\/(11|12)\//)?.[1])
      if (id && path.includes('/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (id && path.includes('/update-candidate-preview')) return json(id === 11 ? candidate(id)
        : { ...candidate(id), capability_preview: withBuilderRow })
      return null
    })
    const doc = dom.window.document
    await openLibrary(doc, 'home')
    await updateOne(doc, 'memory', () => wait(20))
    assert.match(spotText(doc, 'memory'), /Memory wants more access/)
    assert.match(spotText(doc, 'memory'), /Build projects/)
    assert.deepEqual(submitted, [])
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('leaving Updates before confirming Update all drops the review and sends nothing', async () => {
  const { dom, restore } = useDom()
  let posts = 0
  let root
  try {
    root = await mountApp(dom, (path, options) => {
      if (options.method === 'POST') posts++
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/\/1[12]\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/\/1[12]\/update-candidate-preview/.test(path)) return json(candidate(Number(path.match(/apps\/(\d+)/)[1])))
      return null
    })
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 2 apps"]').click(); await wait(20) })
    assert.equal(flowStep(doc), 'ready')
    await openLibrary(doc, 'home')
    await openLibrary(doc, 'update')
    assert.ok(!flowOf(doc))
    assert.ok(updateButton(doc, 'voice'))
    assert.equal(posts, 0)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

const storeRoutes = ({ installs, access = capabilityPreview, voice = false, submitted = [], fail = () => null }) => async (path, options) => {
  const done = { app_id: 11, name: 'Voice', status: 'updated', error: '', warnings: [], version: '2.0.0' }
  if (path === '/api/apps/') return json([voiceRow])
  if (path === '/api/apps/update-batches' && options?.method === 'POST') {
    const payload = JSON.parse(options.body)
    submitted.push(payload)
    return json({ id: payload.id, phase: 'complete', entries: [{ ...done, ...fail() }] })
  }
  if (path === '/api/apps/update-batches') return json({ batches: [] })
  if (/^\/api\/apps\/update-batches\/[^/]+$/.test(path)) return json({ id: path.split('/').pop(), phase: 'complete', entries: [{ ...done, ...fail() }] })
  if (/^\/api\/apps\/999\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
  if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: voice, pending_update_state: 'none' })
  if (/^\/api\/apps\/11\/update-candidate-preview/.test(path)) return json(candidate(11))
  if (/^\/api\/apps\/999\/update-candidate-preview/.test(path)) return json({ ...candidate(999), capability_preview: { ...access, manifest: { version: '9.9.9' } } })
  if (path === '/api/apps/install') { installs.push(JSON.parse(options.body)); return json({ id: 999, mode: 'updated' }) }
  return null
}

test("the App Store updates in its own row, like any other app", async () => {
  const { dom, restore } = useDom()
  const installs = []
  let root
  try {
    root = await mountApp(dom, storeRoutes({ installs }))
    const doc = dom.window.document
    assert.equal(installs.length, 0, 'nothing installs before the owner taps')
    await updateOne(doc, 'store', () => wait(30))
    assert.equal(installs.length, 1)
    assert.equal(installs[0].reviewed_upstream_commit, 'b'.repeat(40), 'it installs the exact previewed commit')
    assert.equal(updateButton(doc, 'store').getAttribute('aria-label'), 'App Store is updated')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test("a wider App Store update asks its question, and Not now installs nothing", async () => {
  const { dom, restore } = useDom()
  const installs = []
  let root
  try {
    root = await mountApp(dom, storeRoutes({ installs, access: platformPreview(platformContract(), platformContract({ data: { manage_apps: true } })) }))
    const doc = dom.window.document
    await updateOne(doc, 'store', () => wait(30))
    assert.match(spotText(doc, 'store'), /App Store wants/)
    await pressSpot(doc, 'store', 'Not now')
    assert.equal(installs.length, 0, 'wider access is never installed without an answer')
    await updateOne(doc, 'store', () => wait(30))
    await pressSpot(doc, 'store', 'Allow and update', () => wait(30))
    assert.equal(installs.length, 1)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('Update all sends the other apps first and installs the App Store last, by itself', async () => {
  const { dom, restore } = useDom()
  const installs = []
  const submitted = []
  let root
  try {
    root = await mountApp(dom, storeRoutes({ installs, submitted, voice: true }))
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 2 apps"]').click(); await wait(30) })
    assert.equal(labelOf(mainButton(doc)), 'Update 2 apps')
    assert.equal(installs.length, 0, 'the Store waits for the other apps')
    await press(doc, 'Update 2 apps', () => wait(60))
    assert.equal(submitted.length, 1, 'the other apps go to the server batch')
    assert.deepEqual(submitted[0].updates.map(update => update.app_id), [11], 'the Store is not part of the server batch')
    assert.equal(installs.length, 1, 'the Store installs after the batch, without another review')
    assert.match(flowText(doc), /You’re all set/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('the App Store waits while another app still needs the owner', async () => {
  const { dom, restore } = useDom()
  const installs = []
  let root
  try {
    root = await mountApp(dom, storeRoutes({ installs, voice: true, fail: () => ({ status: 'failed', error: 'Build failed', retryable: true }) }))
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 2 apps"]').click(); await wait(30) })
    await press(doc, 'Update 2 apps', () => wait(60))
    assert.match(flowText(doc), /Voice didn’t update/)
    assert.equal(installs.length, 0, 'reloading the Store now would hide what went wrong')
    await press(doc, 'Later', () => wait(60))
    assert.equal(installs.length, 1, 'the confirmed Store update follows once that is settled')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('the App Store never reloads over an app Möbius is working on; it follows when that page is closed', async () => {
  const { dom, restore } = useDom()
  const installs = [], asks = []
  const answer = { resolve: null }
  const base = storeRoutes({ installs, voice: true, fail: () => ({ status: 'conflict' }) })
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/conflict-resolver-batch') {
        asks.push(JSON.parse(options.body).app_ids)
        await new Promise(resolve => { answer.resolve = resolve })
        return json({ chat_id: 'resolver-chat' })
      }
      if (asks.length && /^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'needs_resolution' })
      return base(path, options)
    })
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label="Update all 2 apps"]').click(); await wait(30) })
    await press(doc, 'Update 2 apps', () => wait(60))
    assert.deepEqual(asks, [[11]])
    assert.match(flowText(doc), /Möbius is working on it/, 'said before its chat has even started')
    await act(async () => { answer.resolve(); await wait(60) })
    assert.match(flowText(doc), /The App Store updates when you close this/)
    assert.equal(installs.length, 0)
    await press(doc, 'Done', () => wait(60))
    assert.equal(installs.length, 1)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

// Update all with Voice and the App Store (and Memory, when `apps` lists it).
// `batchPhase`: whether Voice's server batch is still 'applying' or 'complete'.
// `batches: null` lists what was submitted.
const voiceBatch = (id, phase) => ({ id, phase, entries: [{ app_id: 11, name: 'Voice', status: phase === 'complete' ? 'updated' : 'applying', error: '', warnings: [], version: '2.0.0' }] })
const missing = () => json({ detail: 'Not Found' }, 404)
const refuse = () => json({ detail: 'App updates are unavailable while the server restarts.' }, 503)
const restarted = id => json({ ...candidate(id), history_restart: { declared: true, reason: 'Cleaned up the repository.' } })
async function withStoreFollow({
  apps = [voiceRow], batchPhase = () => 'complete', batches = null, storeCheck = {},
  storePreview = () => json(candidate(999)), memoryPreview = () => json(candidate(12)), voiceInstall = null,
  submit = payload => json(voiceBatch(payload.id, batchPhase())), readBatch = id => json(voiceBatch(id, batchPhase())),
}, steps) {
  const { dom, restore } = useDom()
  const installs = []
  const submitted = []
  const doc = dom.window.document
  const settle = () => wait(60)
  let root
  const mount = async () => {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json(apps)
      if (path === '/api/apps/update-batches' && options?.method === 'POST') {
        const payload = JSON.parse(options.body)
        submitted.push(payload)
        return submit(payload)
      }
      if (path === '/api/apps/update-batches') return batches ? batches() : json({ batches: submitted.map(payload => voiceBatch(payload.id, batchPhase())) })
      if (/^\/api\/apps\/update-batches\/[^/]+\/events$/.test(path)) return new Response(new ReadableStream({ start() {} }), { headers: { 'content-type': 'text/event-stream' } })
      if (/^\/api\/apps\/update-batches\/[^/]+$/.test(path)) return readBatch(path.split('/').pop())
      if (/^\/api\/apps\/999\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none', ...storeCheck })
      if (/^\/api\/apps\/(11|12)\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/^\/api\/apps\/999\/update-candidate-preview/.test(path)) return storePreview()
      if (/^\/api\/apps\/11\/update-candidate-preview/.test(path)) return json(candidate(11))
      if (/^\/api\/apps\/12\/update-candidate-preview/.test(path)) return memoryPreview()
      if (path === '/api/apps/install') {
        const body = JSON.parse(options.body)
        installs.push(body)
        if (body.update_app_id === 11 && voiceInstall) return voiceInstall()
        return json({ id: body.update_app_id, version: '2.0.0', mode: 'update' })
      }
      return null
    })
  }
  const click = node => act(async () => { node.click(); await settle() })
  try {
    await mount()
    await steps({
      doc, submitted, installs, click,
      installed: () => installs.map(body => body.update_app_id),
      updateAll: () => click(doc.querySelector('button[aria-label^="Update all"]')),
      confirm: () => click(mainButton(doc)),
      tap: label => press(doc, label, settle),
      tapRow: (id, label) => (label ? pressSpot(doc, id, label, settle) : updateOne(doc, id, settle)),
      // The Store re-reads update batches when it comes back into view.
      lookAgain: () => act(async () => {
        Object.defineProperty(doc, 'visibilityState', { configurable: true, value: 'visible' })
        dom.window.dispatchEvent(new dom.window.Event('focus')); await settle()
      }),
      remount: async () => { await act(async () => root.unmount()); await mount() },
    })
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
}

test('the App Store does not reload while another part of the Store is open, and follows back on Updates', async () => {
  let phase = 'applying'
  await withStoreFollow({ batchPhase: () => phase }, async ({ doc, installed, click, updateAll, confirm, lookAgain }) => {
    await updateAll()
    await confirm()
    await click(doc.querySelector('#st-tab-browse'))
    phase = 'complete'
    await lookAgain()
    assert.deepEqual(installed(), [], 'the Store does not reload over what is open')
    await click(doc.querySelector('#st-tab-library'))
    await click(doc.querySelector('[data-library-tab="home"]'))
    assert.deepEqual(installed(), [], 'the Apps list is not Updates')
    await click(doc.querySelector('[data-library-tab="update"]'))
    assert.deepEqual(installed(), [999], 'back on Updates, the Store follows once')
  })
})

test('a refused confirmation where nothing ran leaves the App Store alone and offers it again', async () => {
  let restarting = true
  await withStoreFollow({
    submit: payload => restarting ? refuse() : json(voiceBatch(payload.id, 'complete')), batches: () => json({ batches: [] }),
  }, async ({ doc, installed, updateAll, confirm, tap }) => {
    await updateAll()
    await confirm()
    assert.equal(flowStep(doc), 'stopped')
    await tap('Not now')
    assert.deepEqual(installed(), [], 'nothing ran, so the Store does not follow')
    assert.ok(updateButton(doc, 'store'), 'the Store is still offered')
    await updateAll()
    await confirm()
    restarting = false
    await tap('Try again')
    assert.deepEqual(installed(), [999], 'confirming again covers the Store too')
  })
})

test('a refused Try again keeps the App Store update that earlier finished work already confirmed', async () => {
  await withStoreFollow({
    apps: [voiceRow, memoryRow], batches: () => json({ batches: [] }),
    submit: payload => payload.updates.length === 1 ? refuse() : json({ id: payload.id, phase: 'complete', entries: [
      ...voiceBatch(payload.id, 'complete').entries,
      { app_id: 12, name: 'Memory', status: 'failed', error: 'Build failed', retryable: true, warnings: [] },
    ] }),
  }, async ({ doc, submitted, installed, updateAll, confirm, tap }) => {
    await updateAll()
    await confirm()
    assert.match(flowText(doc), /Memory didn’t update[\s\S]*The App Store updates when you close this/)
    await tap('Try again')
    assert.equal(submitted.length, 2)
    assert.equal(flowStep(doc), 'stopped')
    assert.deepEqual(installed(), [], 'not while Memory is still open')
    await tap('Not now')
    assert.deepEqual(installed(), [999])
  })
})

test('an App Store update confirmed with a lost submission waits in the list until that approval is known', async () => {
  let arrived = null
  await withStoreFollow({
    submit: () => { throw new TypeError('Failed to fetch') },
    batches: () => json({ batches: arrived ? [voiceBatch(arrived, 'complete')] : [] }),
    readBatch: id => arrived ? json(voiceBatch(id, 'complete')) : json({ detail: 'App update batch not found.' }, 404),
  }, async ({ doc, submitted, installed, updateAll, confirm, tap, lookAgain }) => {
    await updateAll()
    await confirm()
    await tap('Not now')
    await lookAgain()
    assert.deepEqual(installed(), [], 'an unknown outcome is not a finished one')
    assert.match(doc.querySelector('.st-up').textContent, /Check whether your last update started/, 'the approval can still be reached')
    assert.match(spotText(doc, 'store'), /Waiting/)
    arrived = submitted[0].id
    await lookAgain()
    assert.deepEqual(installed(), [999], 'the approval arrived and finished, so the Store follows')
  })
})

test('updating the App Store alone reopens an approval that is still pending instead of reloading over it', async () => {
  let online = false
  await withStoreFollow({
    submit: payload => { if (!online) throw new TypeError('Failed to fetch'); return json(voiceBatch(payload.id, 'complete')) },
    batches: () => json({ batches: [] }), readBatch: () => json({ detail: 'App update batch not found.' }, 404),
  }, async ({ doc, submitted, installed, tapRow, tap }) => {
    await tapRow('voice')
    await tapRow('store')
    assert.deepEqual(installed(), [], 'the Store does not reload while Voice may still start')
    assert.match(flowText(doc), /may already be running/)
    assert.doesNotMatch(flowText(doc), /App Store/, 'the pending approval does not take the Store on')
    online = true
    await tap('Try again')
    assert.deepEqual(submitted[1], submitted[0], 'the same request again')
    assert.match(flowText(doc), /Voice is updated/, 'the page follows it to its result')
    assert.deepEqual(installed(), [])
  })
})

test('an update warning stays readable until its results close, then the App Store follows', async () => {
  await withStoreFollow({
    batches: missing,
    voiceInstall: () => json({ id: 11, version: '2.0.0', mode: 'update', warnings: ['Voice could not restore its schedule.'] }),
  }, async ({ doc, installed, updateAll, confirm, tap }) => {
    await updateAll()
    await confirm()
    assert.match(flowText(doc), /could not restore its schedule[\s\S]*The App Store updates when you close this/)
    assert.deepEqual(installed(), [11], 'the Store does not reload over the warning')
    await tap('Done')
    assert.deepEqual(installed(), [11, 999])
  })
})

test('a first submission an older Möbius does not know falls back per app, and the App Store still installs last', async () => {
  let answerList
  const list = new Promise(resolve => { answerList = resolve })
  await withStoreFollow({ batches: () => list.then(missing), submit: missing }, async ({ submitted, installed, updateAll, confirm }) => {
    await updateAll()
    await confirm()
    assert.equal(submitted.length, 1, 'the missing routes show only when the first request is refused')
    assert.deepEqual(installed(), [11, 999], 'Voice through the fallback, then the Store')
    answerList()
  })
})

test('reopening the Store follows the running batch but updates the App Store only when asked again', async () => {
  let phase = 'applying'
  await withStoreFollow({ batchPhase: () => phase }, async ({ doc, installed, updateAll, confirm, lookAgain, remount }) => {
    await updateAll()
    await confirm()
    await remount()
    phase = 'complete'
    await lookAgain()
    assert.deepEqual(installed(), [], 'a recovered batch does not say what was confirmed for the Store')
    assert.ok(updateButton(doc, 'store'), 'the Store update is still listed')
  })
})

test('an App Store release that started its code over installs only after its own yes', async () => {
  // In its row.
  await withStoreFollow({ apps: [], storePreview: () => restarted(999) }, async ({ doc, installs, tapRow }) => {
    await tapRow('store')
    assert.match(spotText(doc, 'store'), /Update App Store anyway\?[\s\S]*Cleaned up the repository/)
    await tapRow('store', 'Not now')
    assert.equal(installs.length, 0)
    await tapRow('store')
    await tapRow('store', 'Update anyway')
    assert.equal(installs.length, 1)
    assert.equal(installs[0].accept_history_restart, true)
  })
  // With Update all: the confirmation covers the other apps only.
  for (const answer of ['Later', 'Update anyway']) {
    await withStoreFollow({ storePreview: () => restarted(999) }, async ({ doc, installs, updateAll, confirm, tap }) => {
      await updateAll()
      assert.match(flowText(doc), /You’ll be asked about App Store after that/)
      await confirm()
      assert.equal(installs.length, 0)
      assert.match(flowText(doc), /Update App Store anyway\?/)
      await tap(answer)
      assert.deepEqual(installs.map(body => body.accept_history_restart), answer === 'Later' ? [] : [true])
    })
  }
})

test('an App Store release without a pinned source is never installed', async () => {
  await withStoreFollow({ storeCheck: { access_change: 'unchanged' }, storePreview: () => json({ ...candidate(999), source_digest: null }) },
    async ({ doc, installed, tapRow }) => {
      await tapRow('store')
      assert.deepEqual(installed(), [])
      assert.match(spotText(doc, 'store'), /could not be checked/)
    })
})

test('wider access only the update check knows about still asks before the App Store updates', async () => {
  await withStoreFollow({ storeCheck: { access_change: 'widens' } }, async ({ doc, installed, tapRow }) => {
    await tapRow('store')
    assert.deepEqual(installed(), [])
    assert.match(spotText(doc, 'store'), /App Store wants more access/)
    await tapRow('store', 'Allow and update')
    assert.deepEqual(installed(), [999])
  })
})

// Voice restarted its history; Memory is an ordinary update.
const historyRoutes = ({ submitted, installs }) => async (path, options) => {
  if (path === '/api/apps/') return json([voiceRow, memoryRow])
  if (path === '/api/apps/update-batches' && options.method === 'POST') {
    const payload = JSON.parse(options.body)
    submitted.push(payload)
    return json({ id: payload.id, phase: 'complete', entries: payload.updates.map(update => ({ app_id: update.app_id, name: 'App', status: 'updated', error: '', warnings: [], version: '2.0.0' })) })
  }
  if (path === '/api/apps/update-batches') return json({ batches: [] })
  if (/^\/api\/apps\/(11|12)\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
  if (/^\/api\/apps\/11\/update-candidate-preview/.test(path)) return json({ ...candidate(11), history_restart: { declared: true, reason: '<b>Fresh</b> start' } })
  if (/^\/api\/apps\/12\/update-candidate-preview/.test(path)) return json(candidate(12))
  if (path === '/api/apps/install') {
    installs.push(JSON.parse(options.body))
    return json({ id: 11, slug: 'voice', name: 'Voice', version: '2.0.0', mode: 'update' })
  }
  return null
}

test('Update all leaves out an app that started its code over, then asks about it on its own', async () => {
  const { dom, restore } = useDom()
  const submitted = [], installs = []
  let root
  try {
    root = await mountApp(dom, historyRoutes({ submitted, installs }))
    const doc = dom.window.document
    await act(async () => { doc.querySelector('button[aria-label^="Update all"]').click(); await wait(30) })
    assert.match(flowText(doc), /1 update ready/)
    assert.match(flowText(doc), /You’ll be asked about Voice after that/)
    await act(async () => { mainButton(doc).click(); await wait(30) })
    assert.deepEqual(submitted.map(payload => payload.updates.map(update => update.app_id)), [[12]])
    assert.equal(installs.length, 0, 'nothing goes in before the owner says so')
    assert.equal(flowStep(doc), 'problem')
    assert.match(flowText(doc), /Update Voice anyway\?/)
    assert.match(flowText(doc), /They say: <b>Fresh<\/b> start/, 'the publisher’s words are shown as plain text')
    await press(doc, 'Update anyway', () => wait(30))
    assert.equal(submitted.length, 1, 'acceptance never goes through a batch')
    assert.equal(installs.length, 1)
    assert.equal(installs[0].update_app_id, 11)
    assert.equal(installs[0].reviewed_upstream_commit, 'b'.repeat(40))
    assert.equal(installs[0].accept_history_restart, true)
    assert.equal(flowStep(doc), 'done')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('one app that started its code over asks in its row; Not now installs nothing', async () => {
  const { dom, restore } = useDom()
  const submitted = [], installs = []
  let root
  try {
    root = await mountApp(dom, historyRoutes({ submitted, installs }))
    const doc = dom.window.document
    await updateOne(doc, 'voice', () => wait(30))
    assert.match(spotText(doc, 'voice'), /Update Voice anyway\?/)
    assert.doesNotMatch(spotText(doc, 'voice'), /more access/)
    await pressSpot(doc, 'voice', 'Not now', () => wait(10))
    assert.doesNotMatch(spotText(doc, 'voice'), /anyway/)
    assert.equal(installs.length + submitted.length, 0)
    await updateOne(doc, 'voice', () => wait(30))
    await pressSpot(doc, 'voice', 'Update anyway', () => wait(30))
    assert.equal(submitted.length, 0)
    assert.equal(installs[0]?.accept_history_restart, true)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

// The first submission's answer is lost and the server does not list it yet.
const lostRoutes = ({ submitted, previews, accepted }) => async (path, options) => {
  if (path === '/api/apps/') return json([voiceRow, memoryRow])
  if (path === '/api/apps/update-batches' && options.method === 'POST') {
    const payload = JSON.parse(options.body)
    submitted.push(payload)
    if (submitted.length === 1) throw new TypeError('Failed to fetch')
    const snapshot = { id: payload.id, phase: 'complete', updated_at: new Date().toISOString(), entries: payload.updates.map(update => ({
      app_id: update.app_id, name: 'App', status: 'updated', error: '', error_code: null, retryable: false, warnings: [], version: '2.0.0', resolver_chat_id: null,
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
}

test('Update all whose answer was lost waits in Updates and is sent again unchanged', async () => {
  const { dom, restore } = useDom()
  const submitted = [], previews = [], accepted = new Map()
  let root
  try {
    root = await mountApp(dom, lostRoutes({ submitted, previews, accepted }))
    const doc = dom.window.document
    const focus = () => act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
    await act(async () => { doc.querySelector('button[aria-label^="Update all"]').click(); await wait(20) })
    await act(async () => { mainButton(doc).click(); await wait(20) })
    assert.equal(flowStep(doc), 'stopped')
    await press(doc, 'Not now')
    // Later reads find nothing yet: the approval stays pending.
    await focus(); await focus()
    const check = () => [...doc.querySelectorAll('.st-up button')].find(node => /Check whether your last update started/.test(node.textContent))
    assert.ok(check(), 'Updates keeps the pending approval')
    previews.length = 0
    await act(async () => { check().click(); await wait(20) })
    assert.match(flowText(doc), /has not received these updates yet/)
    assert.equal(submitted.length, 1, 'reading its status never resubmits')
    await press(doc, 'Try again', () => wait(20))
    assert.equal(submitted.length, 2)
    assert.deepEqual(submitted[1], submitted[0], 'the same approval under the same id')
    assert.deepEqual(previews, [], 'no new check ran')
    assert.equal(flowStep(doc), 'done')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('one app whose answer was lost sends the same request on the next tap', async () => {
  const { dom, restore } = useDom()
  const submitted = [], previews = [], accepted = new Map()
  let root
  try {
    root = await mountApp(dom, lostRoutes({ submitted, previews, accepted }))
    const doc = dom.window.document
    await updateOne(doc, 'voice', () => wait(20))
    assert.match(spotText(doc, 'voice'), /Could not confirm whether the updates started/)
    await updateOne(doc, 'voice', () => wait(20))
    assert.equal(submitted.length, 2)
    assert.deepEqual(submitted[1], submitted[0])
    assert.deepEqual(previews, [11], 'checked once')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})
