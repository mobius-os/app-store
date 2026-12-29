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
import { appStatus, openLibrary, pressSpot, spotOf, spotText, updateAll, updateButton, updateOne, updatesTitle } from './update-flow-helpers.mjs'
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

test('the first open never waits for the sidebar count; the startup round after it still claims before its read', async () => {
  const { dom, restore } = useDom()
  let reads = 0
  let root
  try {
    let openOfficial, openCount
    const official = new Promise(resolve => { openOfficial = resolve })
    const count = new Promise(resolve => { openCount = resolve })
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') { reads += 1; return json([voiceRow]) }
      if (path.endsWith('/store/library-updates.json')) {
        await count
        return options.method === 'PUT' ? json({}) : json({}, 404)
      }
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (isOfficialRead(path)) { await official; return json({ items: OFFICIAL_ROWS }) }
      return null
    })
    assert.equal(reads, 1, 'the installed list loads while the count is stuck')
    await act(async () => { openOfficial(); await wait(20) })
    assert.equal(reads, 1, 'the startup round reads its list only under a claim')
    await act(async () => { openCount(); await wait(40) })
    assert.equal(reads, 2)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
  }
})

test('a found update shows while a slow app is still being checked, and the last round\'s updates are checked first', async () => {
  const { dom, restore } = useDom()
  const doc = dom.window.document
  const checked = []
  let saved = { generation: 4, apps: { 11: { place: 'ready', generation: 4 } }, listings: {}, membership: null }
  let answerMemory, root
  const memory = new Promise(resolve => { answerMemory = resolve })
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([memoryRow, voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (path.endsWith('/store/library-updates.json')) {
        if (options.method === 'PUT') saved = JSON.parse(options.body)
        return json(saved)
      }
      const id = Number(path.match(/^\/api\/apps\/(11|12)\/update-check/)?.[1])
      if (id) checked.push(id)
      if (id === 12) await memory
      if (id) return json({ update_available: id === 11, pending_update_state: 'none', upstream_version: '2.0.0' })
      return null
    })
    await act(async () => { await wait(60) })
    assert.deepEqual(checked, [11, 12])
    assert.equal(updatesTitle(doc), '1 update ready')
    assert.match(doc.querySelector('.st-up-head').textContent, /Still checking your other apps/)
    assert.equal(doc.querySelector('[data-library-tab="update"]').textContent, 'Updates', 'no count until every app answered')
    await act(async () => { answerMemory(); await wait(40) })
    assert.equal(updatesTitle(doc), '1 update ready')
    assert.doesNotMatch(doc.querySelector('.st-up-head').textContent, /Still checking/)
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
  }
})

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

test('a publish whose status read fails is followed by its banner from the next read that works', async () => {
  const { dom, restore } = useDom()
  const doc = dom.window.document
  const commit = 'a'.repeat(40)
  const pocket = { id: 42, slug: 'pocket-list', name: 'Pocket List', source_dir: '/data/apps/pocket-list', manifest: { id: 'pocket-list', name: 'Pocket List', version: '1.0.0' } }
  const listing = { tagline: 'Lists', description: 'A list app', screenshots: [] }
  const click = async label => {
    const target = [...doc.querySelectorAll('button')].find(button => button.textContent.trim() === label)
    assert.ok(target, `${label} in: ${doc.body.textContent}`)
    await act(async () => { target.click(); await wait(20) })
  }
  let sent = false, offline = false, root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([pocket])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (path === '/api/community/identity') return json({ linked: true, issuer: 'iss', subject: 'owner', instance_id: 'inst' })
      if (path === '/api/community/github-status') return json({ connected: true, login: 'owner' })
      if (path.startsWith('/api/community/publications/github/preview?')) {
        return json({ ready: true, accepted_commit: commit, name: 'Pocket List', repository_name: 'pocket-list', listing, draft: listing, checklist: [] })
      }
      if (path === '/api/community/publications/github' && options.method === 'POST') {
        sent = offline = true
        return json({ status: 'in_review', manifest: { name: 'Pocket List' }, accepted_commit: commit })
      }
      if (path.startsWith('/api/community/publications?')) {
        if (offline) return json({ detail: 'offline' }, 503)
        return json({ viewer: { handle: 'owner' }, items: sent ? [{ id: 'pub-1', local_app_id: 'app:42', status: 'rejected',
          review: { status: 'rejected', name: 'Pocket List', version: '1.0.0', note: 'No icon.', commit_sha: commit, started_at: null } }] : [] })
      }
      return null
    })
    await act(async () => doc.querySelector('[data-library-tab="yours"]').click())
    await click('Publish an app')
    await click('Prepare listing')
    await act(async () => doc.querySelector('.st-publish-consent input').click())
    await click('Publish app')
    assert.match(doc.body.textContent, /Pocket List is submitted/)
    offline = false
    await click('Try again')
    assert.match(doc.body.textContent, /Pocket List 1\.0\.0 was not approved/)
    assert.doesNotMatch(doc.body.textContent, /Pocket List is submitted/)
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
      assert.equal(doc.querySelector('.st-agent-choice'), null)
      const fixes = posts.filter(post => /conflict-resolver/.test(post.path)).sort((a, b) => a.path.localeCompare(b.path))
      const store = { path: '/api/apps/999/conflict-resolver-chat', body: { resolution_policy: 'preserve_local' } }
      assert.deepEqual(fixes, all
        ? [store, { path: '/api/apps/conflict-resolver-batch', body: { app_ids: [12, 11], resolution_policy: 'preserve_local' } }] : [store])
      for (const id of all ? ['store', 'voice', 'memory'] : ['store']) assert.ok(spotOf(doc, id).querySelector('.st-lines'), `${id} keeps its row while Möbius works`)
      if (all) assert.match(doc.querySelector('.st-up-head').textContent, /Updating \d apps[\s\S]*You changed these apps yourself/)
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

test('one app that did not update offers the action that can get past it', async () => {
  try {
    const { updateState } = await modalModule()
    const offers = (status, extra) => {
      const { kind, label, act: action } = updateState({ review: { phase: 'review', error: '', entries: [entry('a', status, extra)] } })
      return [kind, label, action]
    }
    assert.deepEqual(offers('failed', { error: 'Git transfer timed out', retryable: true, errorCode: 'git_transfer_timeout' }), ['failed', 'Try again', 'retry'])
    assert.deepEqual(offers('failed', { error: 'Repository not found', retryable: false, errorCode: 'git_update_unavailable' }), ['failed', 'Let Möbius fix it', 'ask'])
    assert.deepEqual(offers('failed', { error: 'Build failed', retryable: null }), ['failed', 'Try again', 'retry'], 'an older platform that does not say can be tried again')
    assert.deepEqual(offers('failed', { error: 'Not applied', retryable: false, errorCode: 'update_not_applied' }), ['failed', 'Try again', 'retry'], 'a release that never ran can be tried again')
    assert.deepEqual(offers('conflict', { error: 'Möbius is offline' }), ['failed', 'Try again', 'fix'])
    assert.equal(offers('conflict', { resolver: { chat_id: 'c' } })[0], 'fixing')
  } finally { await rm(buildDir, { recursive: true, force: true }) }
})

test('a question about more access shows the exact change one tap away', async () => {
  const { dom, restore } = useDom()
  const { UpdateNote, updateState } = await modalModule()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const search = { name: 'search', description: 'Find notes.', input_schema: { type: 'object' } }
  const installed = platformContract({ tools: [search] })
  const answers = []
  const render = async (preview, props = {}) => {
    const asking = entry('Planner')
    asking.prepared.capabilityReview = { status: 'changed', preview }
    const state = updateState({ review: { phase: 'review', error: '', entries: [asking] } })
    await act(async () => root.render(React.createElement(UpdateNote, { key: answers.length, name: 'Planner', state, onSkip: () => answers.push('skip'), onAllow: () => answers.push('allow'), ...props })))
    return state.kind
  }
  const asksMore = platformPreview(installed, platformContract({
    tools: [{ ...search, description: 'Find notes and tasks.' }],
    runtime: { 'media.microphone.capture': MICROPHONE },
  }))
  const buttons = () => [...doc.querySelectorAll('.st-flow-actions button')]
  try {
    assert.equal(await render(asksMore), 'ask')
    assert.match(doc.querySelector('.st-up-note b').textContent, /Planner/)
    assert.deepEqual(buttons().map(button => button.textContent), ['Not now', 'Allow and update'])
    assert.ok(!doc.querySelector('.st-flow-access'))
    await act(async () => doc.querySelector('.st-flow-more').click())
    assert.deepEqual([...doc.querySelectorAll('.st-capability-diff-row')].map(row => row.textContent), [
      'AddedRecord audioUse the device microphone while this app is visible.',
      'ChangedAgent tool “search”Agent tool · Find notes.→Agent tool · Find notes and tasks.',
    ])
    const full = doc.querySelector('details.st-capability-full-access')
    assert.equal(full.open, false)
    assert.match(full.textContent, /Show full resulting access[\s\S]*Record audio/)
    for (const button of buttons()) await act(async () => button.click())
    assert.deepEqual(answers, ['skip', 'allow'])
    await render(asksMore, { waits: true })
    assert.equal(doc.body.textContent, '', 'one question at a time')

    // Access that changes without asking for more is not a question.
    const reworded = platformPreview(installed, platformContract({ tools: [{ ...search, description: 'Find your notes.' }] }))
    assert.notEqual(await render({ ...reworded, capability_diff: { ...reworded.capability_diff, widens: false } }), 'ask')

    // With no earlier record there is no difference to show: the whole
    // access is there before the owner answers.
    answers.push('next')
    assert.equal(await render({ ...platformPreview(installed, platformContract({ data: { manage_apps: true } })), installed_contract: null,
      capability_diff: { unknown_previous: true, widens: true, added: [], removed: [], changed: [] } }), 'ask')
    assert.match(doc.querySelector('.st-flow-access').textContent, /Use manage_apps/)
    assert.ok(!doc.querySelector('.st-flow-more'))
    assert.doesNotMatch(doc.body.textContent, /Nothing was installed/)
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('Update all runs every button at once: each app ticks off, goes to Möbius or fails in its own row', async () => {
  const { dom, restore } = useDom()
  const doc = dom.window.document
  const chats = []
  dom.window.addEventListener('message', event => { if (event.data?.type === 'moebius:open-chat') chats.push(event.data.chatId) })
  const mapsRow = { ...voiceRow, id: 13, slug: 'maps', name: 'Maps', manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-maps/main#manifest-id=maps', source_manifest: { id: 'maps', url: 'https://raw.githubusercontent.com/mobius-os/app-maps/main/mobius.json' }, manifest: { id: 'maps', name: 'Maps', version: '1.0.0' } }
  let batch = null, stream, root
  const statuses = { 11: 'queued', 12: 'queued', 13: 'queued' }
  const snapshot = () => ({ ...batch, phase: Object.values(statuses).some(status => ['queued', 'applying'].includes(status)) ? 'applying' : 'complete',
    entries: Object.entries(statuses).map(([id, status]) => ({ app_id: Number(id), name: 'App', status, error: status === 'failed' ? 'Git transfer timed out' : '', retryable: true, warnings: [], version: '2.0.0' })) })
  const land = async change => {
    Object.assign(statuses, change)
    await act(async () => { stream.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(snapshot())}\n\n`)); await wait(40) })
  }
  const busy = id => /Updating/.test(spotText(doc, id)) && updateButton(doc, id).disabled
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow, mapsRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') { batch = { id: JSON.parse(options.body).id }; return json(snapshot()) }
      if (path === '/api/apps/update-batches') return json({ batches: batch ? [snapshot()] : [] })
      if (/\/events$/.test(path)) return new Response(new ReadableStream({ start(controller) { stream = controller } }), { headers: { 'content-type': 'text/event-stream' } })
      if (path.startsWith('/api/apps/update-batches/')) return json(snapshot())
      if (path === '/api/apps/conflict-resolver-batch') return json({ chat_id: 'resolver-chat', app_ids: [12] })
      const id = Number(path.match(/^\/api\/apps\/(1[123])\//)?.[1])
      if (id && path.includes('/update-check')) return json({ update_available: statuses[id] !== 'updated', pending_update_state: statuses[id] === 'conflict' ? 'needs_resolution' : 'none', upstream_version: '2.0.0' })
      if (id && path.includes('/update-candidate-preview')) return json(candidate(id))
      return null
    })
    assert.equal(updatesTitle(doc), '3 updates ready')
    await updateAll(doc, () => wait(40))
    assert.equal(updatesTitle(doc), 'Updating 3 apps')
    assert.ok(busy('voice') && busy('memory') && busy('maps'), 'none waits for another')
    assert.ok(!doc.querySelector('button[aria-label^="Update all"]'))
    await land({ 11: 'updated', 12: 'conflict', 13: 'applying' })
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'Voice is updated')
    assert.ok(busy('maps'), 'the others go on')
    assert.ok(spotOf(doc, 'memory').querySelector('.st-lines .is-now').textContent, 'the row says an agent is at work')
    assert.ok(updateButton(doc, 'memory').querySelector('[role="progressbar"]'), 'its button goes on filling')
    await act(async () => { doc.querySelector('button[aria-label="See the chat about Memory"]').click(); await wait(20) })
    assert.deepEqual(chats, ['resolver-chat'])
    assert.equal(updatesTitle(doc), 'Updating 2 apps', 'an app an agent has is still updating')
    await land({ 13: 'failed' })
    assert.match(spotText(doc, 'maps'), /Didn’t update[\s\S]*Git transfer timed out\. Your version still works/)
    assert.equal(updateButton(doc, 'maps').textContent, 'Try again')
    assert.equal(updatesTitle(doc), '1 app didn’t update')
    await act(async () => { await wait(2700) })
    assert.equal(spotOf(doc, 'voice'), null, 'an updated app leaves the list')
    assert.ok(spotOf(doc, 'memory'), 'one with Möbius keeps its row')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('an agent can check one update before the owner taps it', async () => {
  const { dom, restore } = useDom()
  const doc = dom.window.document
  const posts = []
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (path.includes('/11/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (path.includes('/11/update-candidate-preview')) return json({ ...candidate(11), upstream_diff: 'diff --git a/x b/x' })
      if (options.method === 'POST' && /^\/api\/(app-chats|chats)/.test(path)) { posts.push([path, String(options.body)]); return json({ id: 'review-chat' }) }
      return null
    })
    await act(async () => { spotOf(doc, 'voice').querySelector('.st-lib-row-open').click(); await wait(20) })
    const check = () => [...doc.querySelectorAll('.st-up-more button')].find(button => button.textContent === 'Have an agent check it first')
    await act(async () => { check().click(); await wait(20) })
    await act(async () => { doc.querySelector('.st-agent-choice-actions .st-btn-primary').click(); await wait(40) })
    assert.equal(posts.length, 2)
    assert.match(posts[1][1], /\/goal [\s\S]*Voice/)
    assert.equal(updateButton(doc, 'voice').textContent, 'Update', 'nothing was installed')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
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
    assert.ok(!doc.querySelector('[aria-modal=true]'))
    assert.equal(requests.length, 2)
    assert.deepEqual(requests[1], { ...requests[0], reviewed_capability_digest: nextDigest })
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('Update all submits one server batch however often it is tapped; a retry is a fresh check and its own batch', async () => {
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
    const all = doc.querySelector('button[aria-label^="Update all"]')
    await act(async () => { all.click(); all.click(); await wait(50) })
    assert.equal(submitted.length, 1, 'one durable submission despite repeated taps')
    assert.deepEqual(submitted[0].updates.map(update => update.app_id).sort(), [11, 12])
    assert.deepEqual(Object.keys(submitted[0].updates[0]).sort(), ['app_id', 'capability_digest', 'manifest_url', 'source_digest', 'upstream_commit'])
    assert.match(submitted[0].id, /^[0-9a-f-]{36}$/)
    assert.match(spotText(doc, 'voice'), /voice timed out/)
    assert.match(spotText(doc, 'memory'), /memory failed/)
    assert.equal(updateButton(doc, 'voice').textContent, 'Try again')
    assert.equal(updateButton(doc, 'memory').textContent, 'Let Möbius fix it', 'a permanent failure is for an agent, not a retry')
    await updateOne(doc, 'voice', () => wait(30))
    assert.equal(submitted.length, 2, 'trying again checks the release again and sends it as a new batch')
    assert.deepEqual(submitted[1].updates.map(update => update.app_id), [11])
    assert.notEqual(submitted[1].id, submitted[0].id)
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'Voice is updated')
    assert.match(spotText(doc, 'memory'), /memory failed/, 'the other row keeps what it says')
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
    assert.match(doc.querySelector('.st-up-list').textContent, /Memory/, 'what didn’t update is still offered on the page')
    assert.equal(submitted.length, 2, 'looking again never resubmits')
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
    await updateAll(doc, () => wait(40))
    assert.ok(streamController, 'progress is followed over the event stream')
    assert.match(spotText(doc, 'voice'), /Updating/, 'an older "pending" entry reads as running')
    await openLibrary(doc, 'home')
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
    assert.equal(updatesTitle(doc), 'Updating 2 apps', 'coming back shows the running updates again')
    batch = { ...batch, phase: 'complete', entries: batch.entries.map(entry => ({ ...entry, status: 'updated', version: '2.0.0' })) }
    await act(async () => { streamController.enqueue(frame(batch)); await wait(20) })
    assert.equal(updatesTitle(doc), 'Finishing up')
    assert.equal(updateButton(doc, 'memory').getAttribute('aria-label'), 'Memory is updated')
    assert.equal(submitted, 1)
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
    assert.match(doc.querySelector('.st-up').textContent, /Voice[\s\S]*Working with an agent/)
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'See the chat about Voice', 'nor can it be updated twice')
    assert.ok(updateButton(doc, 'voice').querySelector('[role="progressbar"]'), 'its button goes on filling')
    await openLibrary(doc, 'home')
    assert.ok(!doc.querySelector('.st-lib-needsline'), 'it does not need the owner')
    assert.match(spotText(doc, 'voice'), /Working with an agent/)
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
    assert.match(doc.querySelector('.st-up').textContent, /Voice[\s\S]*Working with an agent/)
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

test('an update an agent finished says Done in its row, also after the Store was reopened', async () => {
  const { dom, restore } = useDom()
  Object.defineProperty(dom.window.document, 'visibilityState', { value: 'visible', configurable: true })
  let done = false
  let root
  try {
    // Nothing on this page started it: only the update check names its chat.
    root = await mountApp(dom, async path => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json(done ? { update_available: false, pending_update_state: 'none' }
        : { update_available: true, pending_update_state: 'needs_resolution', resolver: { chat_id: 'fix-chat', running: true, awaiting_owner: false } })
      return null
    })
    const doc = dom.window.document
    const fill = updateButton(doc, 'voice').querySelector('[role="progressbar"]')
    assert.ok(fill)
    done = true
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(40) })
    assert.equal(updateButton(doc, 'voice').querySelector('[role="progressbar"]'), fill, 'the same fill runs to its end')
    for (let tries = 0; tries < 20 && updateButton(doc, 'voice').textContent !== 'Done'; tries++) await act(async () => { await wait(100) })
    assert.equal(updateButton(doc, 'voice').textContent, 'Done')
    await act(async () => { await wait(2700) })
    assert.ok(doc.querySelector('.st-lib-allset'), 'then its row leaves')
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
    assert.match(doc.querySelector('.st-up').textContent, /Working with an agent/, 'it goes on by itself')
    // Out of usage, stopped for good, or a question the owner set aside.
    for (const paused of [says('recovery'), says('none'), says('owner_input', { awaiting_owner: true })]) {
      assert.match(await look(says('working', { running: true })), /Working with an agent/)
      const text = await look(paused)
      assert.match(text, /Möbius is paused[\s\S]*Voice/)
      assert.doesNotMatch(text, /Working with an agent|needs your answer|ready/i)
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
    assert.equal(state({ ...old, failure: true }).failure, true, 'a failed update waits for a look at its chat')
    assert.equal(state({ ...old, failure: true }, { running: true }).failure, true)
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
    assert.equal(text({ count: 2, waiting: 1 }), 'No updates found2 apps are up to dateThe update for 1 app needs a newer Möbius')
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
    assert.match(doc.querySelector('.st-up').textContent, /Voice[\s\S]*Working with an agent/)
    Date.now = () => realNow() + 2 * 3600_000
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
    assert.doesNotMatch(doc.querySelector('.st-up').textContent, /Working with an agent/)
    assert.equal(updateButton(doc, 'voice').textContent, 'Update')
    await updateOne(doc, 'voice', () => wait(20))
    assert.equal(posts.filter(path => /conflict-resolver/.test(path)).length, 2)
    assert.match(doc.querySelector('.st-up').textContent, /Voice[\s\S]*Working with an agent/)
  } finally {
    Date.now = realNow
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a fix that stopped right after Update all can be started again in its row', async () => {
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
    await updateAll(doc, () => wait(60))
    assert.equal(updatesTitle(doc), 'Updating 2 apps')
    Date.now = () => realNow() + 2 * 3600_000
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(20) })
    assert.equal(updatesTitle(doc), '2 updates ready')
    await updateOne(doc, 'voice', () => wait(40))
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
        if (/^\/api\/(app-chats|chats)/.test(path) && options.method === 'POST') { chats.push(path); return json({ chat_id: 'fix-chat', outcome: 'started' }) }
        if (path.startsWith('/api/app-chats?')) return json(chats.length ? [{ id: 'fix-chat', scope: 'update-fix:11', running: true }] : [])
        return null
      })
      const doc = dom.window.document
      await updateAll(doc, () => wait(80))
      tried = true
      await pressSpot(doc, 'voice', 'Let Möbius fix it', () => {})
      await act(() => wait(60))
      const started = chats.length
      assert.ok(started > 0)
      assert.ok(spotOf(doc, 'voice').querySelector('.st-lines'), 'the row does not offer the same fix twice')
      await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(40) })
      await act(async () => { spotOf(doc, 'voice').querySelector('.st-lib-row-open').click() })
      assert.match(doc.querySelector('.st-up-more').textContent, /This update didn’t go through, so Möbius is finding out why and fixing it/)
      assert.doesNotMatch(doc.querySelector('.st-up').textContent, /You changed/)
      assert.deepEqual(chats, ['/api/app-chats/start'])
    } finally {
      if (root) await act(async () => root.unmount())
      restore()
      await rm(buildDir, { recursive: true, force: true })
    }
  })
}

test('a failed update shows what its chat is doing, and never gets a second one', async () => {
  const { dom, restore } = useDom()
  Object.defineProperty(dom.window.document, 'visibilityState', { value: 'visible', configurable: true })
  const now = Date.now
  let ahead = 0, chat = null, root
  const sent = [], opened = []
  dom.window.addEventListener('message', event => { if (event.data?.type === 'moebius:open-chat') opened.push(event.data.chatId) })
  try {
    Date.now = () => now() + ahead
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') {
        const { id } = JSON.parse(options.body)
        return json({ id, phase: 'complete', entries: [{ app_id: 11, name: 'Voice', warnings: [], version: null, status: 'failed', error: 'Build failed', error_code: 'invalid_package', retryable: false }] })
      }
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (path.includes('/11/update-check')) return json({ update_available: true, pending_update_state: 'none' })
      if (path.includes('/11/update-candidate-preview')) return json(candidate(11))
      if (path.startsWith('/api/app-chats?')) return json(chat ? [{ id: 'fix-chat', scope: 'update-fix:11', running: false, awaiting_owner: false, needs_owner: false, ...chat }] : [])
      if (options.method === 'POST' && /^\/api\/(app-chats|chats)/.test(path)) {
        sent.push([path, JSON.parse(options.body)])
        const outcome = chat ? 'reused' : 'started'
        chat = { running: true }
        return json({ chat_id: 'fix-chat', outcome })
      }
      return null
    })
    const doc = dom.window.document
    const look = async (next, minutes) => {
      chat = next
      ahead = minutes * 60_000
      await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(30) })
      return doc.querySelector('.st-up').textContent
    }
    const fail = async () => {
      await updateOne(doc, 'voice', () => wait(60))
      assert.equal(updatesTitle(doc), '1 app didn’t update')
      await pressSpot(doc, 'voice', 'Let Möbius fix it', () => {})
      await act(() => wait(60))
    }
    await fail()
    assert.deepEqual(sent.map(([path]) => path), ['/api/app-chats/start'])
    assert.equal(sent[0][1].scope, 'update-fix:11')
    assert.equal(sent[0][1].archive_on_goal_complete, true)
    assert.match(sent[0][1].content, /^\/goal [\s\S]*Voice/)
    assert.match(await look({ running: false }, 0.5), /Working with an agent/, 'a turn may take a moment to start')
    assert.match(await look({ running: true }, 61), /Working with an agent/, 'still at it after an hour')
    assert.match(await look({ running: false, awaiting_owner: true, needs_owner: true }, 61), /Möbius needs your answer/)
    assert.match(await look({ running: true }, 62), /Working with an agent/)
    assert.match(await look({ running: false }, 64), /Möbius is paused/, 'one that stopped says so')
    assert.doesNotMatch(spotText(doc, 'voice'), /Try again|Update$/, 'it is not offered as if nothing happened')
    await act(async () => { doc.querySelector('button[aria-label="Open the chat about Voice"]').click(); await wait(20) })
    assert.deepEqual(opened, ['fix-chat'])
    // What the chat found may have cleared the way: the update can be tried
    // again, and another failure goes to the same chat.
    await act(async () => { spotOf(doc, 'voice').querySelector('.st-lib-row-open').click() })
    const again = [...doc.querySelectorAll('.st-up-more button')].find(button => button.textContent === 'Try the update again')
    await act(async () => { again.click(); await wait(60) })
    assert.equal(updatesTitle(doc), '1 app didn’t update')
    await pressSpot(doc, 'voice', 'Let Möbius fix it', () => {})
    await act(() => wait(60))
    assert.deepEqual(sent.slice(1).map(([path]) => path), ['/api/app-chats/start', '/api/chats/fix-chat/messages'])
    // Work already open, here from another device, is followed as it is.
    await look({ running: false }, 70)
    await act(async () => { [...doc.querySelectorAll('.st-up-more button')].find(button => button.textContent === 'Try the update again').click(); await wait(60) })
    chat = { running: true }
    await pressSpot(doc, 'voice', 'Let Möbius fix it', () => {})
    await act(() => wait(60))
    assert.equal(sent.length, 3, 'nothing more is sent')
    assert.match(doc.querySelector('.st-up').textContent, /Working with an agent/)
    chat = null
    assert.match(await look(null, 71), /1 update ready/, 'a deleted chat gives the update back')
  } finally {
    Date.now = now
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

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

test('a release this Möbius cannot run names the side that has to act, and offers no retry or agent', async () => {
  const { dom, restore } = useDom()
  const settings = []
  // The Store posts to its host frame; here that is the page itself.
  Object.defineProperty(dom.window, 'parent', { value: { postMessage: message => settings.push(message) }, configurable: true })
  let root
  try {
    // A Möbius that sends no code, and whose update check offers the release.
    root = await mountApp(dom, async path => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/(11|12)\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/^\/api\/apps\/11\/update-candidate-preview/.test(path)) return json({ detail: 'Unknown capability `chat.draft.read`.' }, 400)
      if (/^\/api\/apps\/12\/update-candidate-preview/.test(path)) return json({ detail: 'Manifest permission `permissions.job_secret_read` has been removed; apps never read key values.' }, 400)
      return null
    })
    const doc = dom.window.document
    await openLibrary(doc, 'update')
    await updateOne(doc, 'voice', () => wait(20))
    await updateOne(doc, 'memory', () => wait(20))
    assert.doesNotMatch(doc.body.textContent, /Unknown capability|job_secret_read|Let Möbius fix it/)

    // Only the maker can repair Memory: its row says so and closes.
    assert.match(spotText(doc, 'memory'), /its maker needs to update it\. Your version still works/)
    await pressSpot(doc, 'memory', 'OK', () => {})

    await openLibrary(doc, 'home')
    assert.equal(appStatus(doc, 'memory'), 'ready', 'nothing about Memory waits for the owner')
    assert.match(spotText(doc, 'voice'), /Needs a newer Möbius/)
    await pressSpot(doc, 'voice', 'Update Möbius', () => {})
    assert.deepEqual(settings.filter(message => message.type === 'moebius:open-settings').map(message => message.section), ['customization'])

    await openLibrary(doc, 'needs')
    const card = [...doc.querySelectorAll('.st-card')].find(node => node.querySelector('.st-card-open')?.textContent === 'Voice')
    assert.equal(card.textContent.match(/needs a newer Möbius/gi).length, 1, 'the row says it once')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('Updates never says it is finishing up while an app waits for a newer Möbius', async () => {
  const { dom, restore } = useDom()
  let root
  try {
    root = await mountApp(dom, async path => {
      if (path === '/api/apps/') return json([voiceRow])
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'none' })
      if (/^\/api\/apps\/11\/update-candidate-preview/.test(path)) return json({ detail: 'Unknown capability `chat.draft.read`.' }, 400)
      return null
    })
    const doc = dom.window.document
    await openLibrary(doc, 'update')
    await updateOne(doc, 'voice', () => wait(20))
    assert.equal(updatesTitle(doc), '1 update needs a newer Möbius')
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

test('a lost answer says so in the row, and keeps saying so', async () => {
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
    await openLibrary(doc, 'home')
    await openLibrary(doc, 'update')
    assert.match(spotText(doc, 'voice'), /Could not confirm whether the updates started/)
    assert.equal(updateButton(doc, 'voice').textContent, 'Try again')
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

test('one app updates on the tap that asked for it, and only that one', async () => {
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
    await updateOne(doc, 'voice', () => wait(30))
    assert.match(spotText(doc, 'voice'), /Updating/)
    assert.equal(updateButton(doc, 'memory').textContent, 'Update')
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

test('Update all never waits for an app that asks for more access; Not now sends nothing for it', async () => {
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
    await updateAll(doc, () => wait(40))
    assert.deepEqual(submitted.map(batch => batch.updates.map(update => update.app_id)), [[11]], 'the others go on meanwhile')
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'Voice is updated')
    assert.match(spotText(doc, 'memory'), /Memory wants more access/)
    assert.equal(updatesTitle(doc), '1 app needs your answer')
    await pressSpot(doc, 'memory', 'Not now')
    assert.equal(updatesTitle(doc), '1 update ready')
    assert.equal(submitted.length, 1)
    await updateOne(doc, 'memory', () => wait(20))
    await pressSpot(doc, 'memory', 'Allow and update', () => wait(30))
    assert.deepEqual(submitted[1].updates.map(update => update.app_id), [12])
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('Update all hands a blocked app to Möbius when the only other app asks for more access', async () => {
  const { dom, restore } = useDom()
  const asks = [], submitted = []
  let root
  try {
    root = await mountApp(dom, (path, options) => {
      if (path === '/api/apps/') return json([voiceRow, memoryRow])
      if (path === '/api/apps/update-batches' && options.method === 'POST') { submitted.push(options.body); return json({}, 500) }
      if (path === '/api/apps/update-batches') return json({ batches: [] })
      if (path === '/api/apps/conflict-resolver-batch') { asks.push(JSON.parse(options.body).app_ids); return json({ chat_id: 'resolver-chat', app_ids: [11] }) }
      const id = Number(path.match(/^\/api\/apps\/(11|12)\//)?.[1])
      if (id && path.includes('/update-check')) return json({
        update_available: true, upstream_version: '2.0.0', pending_update_state: asks.length && id === 11 ? 'needs_resolution' : 'none',
        access_change: id === 11 ? 'unchanged' : 'widens',
      })
      // Only the release itself shows that the owner's changes block Voice.
      if (id && path.includes('/update-candidate-preview')) return json(id === 11 ? { ...candidate(id), pending_update_state: 'needs_resolution' }
        : { ...candidate(id), capability_preview: platformPreview(platformContract(), platformContract({ data: { manage_apps: true } })) })
      return null
    })
    const doc = dom.window.document
    await updateAll(doc, () => wait(40))
    assert.deepEqual(asks, [[11]], 'Möbius starts without another tap')
    assert.doesNotMatch(spotText(doc, 'voice'), /Didn’t update/)
    assert.ok(doc.querySelector('button[aria-label="See the chat about Voice"]'))
    assert.match(spotText(doc, 'memory'), /Memory wants more access/)
    assert.deepEqual(submitted, [])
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
    await updateAll(doc, () => wait(90))
    assert.equal(submitted.length, 1, 'the other apps go to the server batch')
    assert.deepEqual(submitted[0].updates.map(update => update.app_id), [11], 'the Store is not part of the server batch')
    assert.equal(installs.length, 1, 'the Store installs after the batch, without another tap')
    assert.equal(updatesTitle(doc), 'Finishing up')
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
    await updateAll(doc, () => wait(90))
    assert.match(spotText(doc, 'voice'), /Didn’t update/)
    assert.equal(installs.length, 0, 'reloading the Store now would hide what went wrong')
    assert.match(spotText(doc, 'store'), /Waiting for Voice/)
    await updateOne(doc, 'store', () => wait(60))
    assert.equal(installs.length, 1, 'the owner can have it now')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('the App Store waits only until an agent has started on a blocked app, not until it is done', async () => {
  const { dom, restore } = useDom()
  const installs = [], asks = []
  const answer = { resolve: null }
  const base = storeRoutes({ installs, voice: true, fail: () => ({ status: 'conflict' }) })
  Object.defineProperty(dom.window.document, 'visibilityState', { value: 'visible', configurable: true })
  let fixed = false
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/conflict-resolver-batch') {
        asks.push(JSON.parse(options.body).app_ids)
        await new Promise(resolve => { answer.resolve = resolve })
        return json({ chat_id: 'resolver-chat' })
      }
      if (asks.length && /^\/api\/apps\/11\/update-check/.test(path)) return json(fixed ? { update_available: false, pending_update_state: 'none' } : { update_available: true, pending_update_state: 'needs_resolution' })
      return base(path, options)
    })
    const doc = dom.window.document
    await updateAll(doc, () => wait(90))
    assert.deepEqual(asks, [[11]])
    assert.ok(spotOf(doc, 'voice').querySelector('.st-lines'), 'said before its chat has even started')
    assert.equal(installs.length, 0, 'a reload now could lose the start')
    assert.doesNotMatch(spotText(doc, 'store'), /Waiting/)
    await act(async () => { answer.resolve(); await wait(80) })
    assert.equal(installs.length, 1)
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'See the chat about Voice', 'its work goes on')
    fixed = true
    await act(async () => { dom.window.dispatchEvent(new dom.window.Event('focus')); await wait(80) })
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'Voice is updated')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('the App Store waits when no agent could start on an app that was already blocked', async () => {
  const { dom, restore } = useDom()
  const installs = []
  const base = storeRoutes({ installs, voice: true })
  let online = false
  let root
  try {
    root = await mountApp(dom, async (path, options) => {
      if (path === '/api/apps/conflict-resolver-batch') return online ? json({ chat_id: 'resolver-chat' }) : json({ detail: 'No agent is connected' }, 503)
      if (/^\/api\/apps\/11\/update-check/.test(path)) return json({ update_available: true, pending_update_state: 'needs_resolution' })
      return base(path, options)
    })
    const doc = dom.window.document
    await updateAll(doc, () => wait(90))
    assert.match(spotText(doc, 'voice'), /No agent is connected/)
    assert.equal(installs.length, 0, 'the reload would drop why nothing started')
    assert.match(spotText(doc, 'store'), /Waiting for Voice/)
    online = true
    await updateOne(doc, 'voice', () => wait(90))
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'See the chat about Voice')
    assert.equal(installs.length, 1, 'an agent has it now, so the Store goes ahead')
  } finally {
    if (root) await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

for (const [name, check, left] of [
  ['stops waiting for an app no agent could start on once it was updated somewhere else', { update_available: false, pending_update_state: 'none' }],
  ['stops waiting for an app no agent could start on once an agent was started somewhere else', { update_available: true, pending_update_state: 'needs_resolution', resolver: { chat_id: 'fix-chat', running: true, awaiting_owner: false } }],
  ['still waits for an app no agent could start on when a newer release only needs installing', { update_available: true, pending_update_state: 'none' }, 'No agent is connected'],
]) {
  test(`the App Store ${name}`, async () => {
    const { dom, restore } = useDom()
    Object.defineProperty(dom.window.document, 'visibilityState', { value: 'visible', configurable: true })
    const installs = []
    const base = storeRoutes({ installs, voice: true })
    let now = { update_available: true, pending_update_state: 'needs_resolution' }
    let root
    try {
      root = await mountApp(dom, async (path, options) => {
        if (path === '/api/apps/conflict-resolver-batch') return json({ detail: 'No agent is connected' }, 503)
        if (/^\/api\/apps\/11\/update-check/.test(path)) return json(now)
        return base(path, options)
      })
      const doc = dom.window.document
      await updateAll(doc, () => wait(90))
      assert.match(spotText(doc, 'store'), /Waiting for Voice/)
      now = check
      await act(async () => {
        dom.window.dispatchEvent(new dom.window.MessageEvent('message', { source: dom.window.parent, data: { type: 'moebius:managed-app-event', event: { type: 'app_updated', appId: '11' } } }))
        await wait(120)
      })
      assert.equal(installs.length, left ? 0 : 1, 'the App Store goes ahead only when nothing is left to wait for')
      assert.equal(spotText(doc, 'voice').includes('No agent is connected'), !!left)
      if (left) assert.match(spotText(doc, 'store'), /Waiting for Voice/)
      if (check.resolver) assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'See the chat about Voice')
    } finally {
      if (root) await act(async () => root.unmount())
      restore()
      await rm(buildDir, { recursive: true, force: true })
    }
  })
}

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
      updateAll: () => updateAll(doc, () => wait(90)),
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
  await withStoreFollow({ batchPhase: () => phase }, async ({ doc, installed, click, updateAll, lookAgain }) => {
    await updateAll()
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

test('a refused Update all where nothing ran leaves the App Store alone and offers it again', async () => {
  let restarting = true
  await withStoreFollow({
    submit: payload => restarting ? refuse() : json(voiceBatch(payload.id, 'complete')), batches: () => json({ batches: [] }),
  }, async ({ doc, installed, updateAll }) => {
    await updateAll()
    assert.match(spotText(doc, 'voice'), /unavailable while the server restarts/)
    assert.deepEqual(installed(), [], 'nothing ran, so the Store does not follow')
    assert.equal(updateButton(doc, 'store').textContent, 'Update', 'the Store is still offered')
    assert.equal(updateButton(doc, 'voice').disabled, false)
    restarting = false
    await updateAll()
    assert.deepEqual(installed(), [999], 'pressing it again covers the Store too')
  })
})

test('Update all the server refuses says so once and offers every app again', async () => {
  await withStoreFollow({ apps: [voiceRow, memoryRow], submit: refuse, batches: () => json({ batches: [] }) }, async ({ doc, installed, updateAll }) => {
    await updateAll()
    assert.match(doc.querySelector('.st-toast-msg').textContent, /The updates didn’t start\. App updates are unavailable/)
    for (const id of ['voice', 'memory', 'store']) assert.equal(updateButton(doc, id).textContent, 'Update')
    assert.equal(updatesTitle(doc), '3 updates ready')
    assert.deepEqual(installed(), [])
  })
})

test('a refused Try again keeps the App Store update that earlier finished work already confirmed', async () => {
  await withStoreFollow({
    apps: [voiceRow, memoryRow], batches: () => json({ batches: [] }),
    submit: payload => payload.updates.length === 1 ? refuse() : json({ id: payload.id, phase: 'complete', entries: [
      ...voiceBatch(payload.id, 'complete').entries,
      { app_id: 12, name: 'Memory', status: 'failed', error: 'Build failed', retryable: true, warnings: [] },
    ] }),
  }, async ({ doc, submitted, installed, updateAll, tapRow }) => {
    await updateAll()
    assert.match(spotText(doc, 'memory'), /Didn’t update/)
    await tapRow('memory')
    assert.equal(submitted.length, 2)
    assert.match(spotText(doc, 'memory'), /unavailable while the server restarts/)
    assert.deepEqual(installed(), [], 'not while Memory is still open')
    assert.match(spotText(doc, 'store'), /Waiting for Memory/)
    await tapRow('store')
    assert.deepEqual(installed(), [999])
  })
})

test('an App Store update confirmed with a lost submission waits in the list until that approval is known', async () => {
  let arrived = null
  const both = id => ({ ...voiceBatch(id, 'complete'), entries: [11, 12].map(app_id => ({ ...voiceBatch(id, 'complete').entries[0], app_id })) })
  await withStoreFollow({
    apps: [voiceRow, memoryRow],
    submit: () => { throw new TypeError('Failed to fetch') },
    batches: () => json({ batches: arrived ? [both(arrived)] : [] }),
    readBatch: id => arrived ? json(both(id)) : json({ detail: 'App update batch not found.' }, 404),
  }, async ({ doc, submitted, installed, updateAll, lookAgain }) => {
    await updateAll()
    await lookAgain()
    assert.deepEqual(installed(), [], 'an unknown outcome is not a finished one')
    assert.match(doc.querySelector('.st-up').textContent, /Your last updates may not have started/, 'the approval can still be reached')
    assert.match(spotText(doc, 'store'), /Waiting/)
    arrived = submitted[0].id
    await lookAgain()
    assert.deepEqual(installed(), [999], 'the approval arrived and finished, so the Store follows')
  })
})

test('updating the App Store alone settles an approval that is still pending instead of reloading over it', async () => {
  let online = false
  await withStoreFollow({
    submit: payload => { if (!online) throw new TypeError('Failed to fetch'); return json(voiceBatch(payload.id, 'complete')) },
    batches: () => json({ batches: [] }), readBatch: () => json({ detail: 'App update batch not found.' }, 404),
  }, async ({ doc, submitted, installed, tapRow }) => {
    await tapRow('voice')
    await tapRow('store')
    assert.deepEqual(installed(), [], 'the Store does not reload while Voice may still start')
    assert.match(doc.querySelector('.st-toast-msg').textContent, /so the App Store waits/)
    online = true
    await tapRow('store')
    assert.deepEqual(submitted.at(-1), submitted[0], 'the same request again')
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'Voice is updated')
    assert.deepEqual(installed(), [999])
  })
})

test('an update warning stays readable until it is closed, then the App Store follows', async () => {
  await withStoreFollow({
    batches: missing,
    voiceInstall: () => json({ id: 11, version: '2.0.0', mode: 'update', warnings: ['Voice could not restore its schedule.'] }),
  }, async ({ doc, installed, updateAll, tapRow }) => {
    await updateAll()
    assert.match(spotText(doc, 'voice'), /could not restore its schedule/)
    assert.equal(updatesTitle(doc), '1 app updated with a note', 'nothing says it is finishing while the note waits for its OK')
    assert.deepEqual(installed(), [11], 'the Store does not reload over the warning')
    await tapRow('voice', 'OK')
    assert.deepEqual(installed(), [11, 999])
  })
})

test('a first submission an older Möbius does not know falls back per app, and the App Store still installs last', async () => {
  let answerList
  const list = new Promise(resolve => { answerList = resolve })
  await withStoreFollow({ batches: () => list.then(missing), submit: missing }, async ({ submitted, installed, updateAll }) => {
    await updateAll()
    assert.equal(submitted.length, 1, 'the missing routes show only when the first request is refused')
    assert.deepEqual(installed(), [11, 999], 'Voice through the fallback, then the Store')
    answerList()
  })
})

test('reopening the Store follows the running batch but updates the App Store only when asked again', async () => {
  let phase = 'applying'
  await withStoreFollow({ batchPhase: () => phase }, async ({ doc, installed, updateAll, lookAgain, remount }) => {
    await updateAll()
    await remount()
    assert.match(spotText(doc, 'voice'), /Updating/)
    phase = 'complete'
    await lookAgain()
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'Voice is updated')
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
  // With Update all: it covers the other apps only.
  for (const answer of ['Not now', 'Update anyway']) {
    await withStoreFollow({ storePreview: () => restarted(999) }, async ({ doc, installs, updateAll, tapRow }) => {
      await updateAll()
      assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'Voice is updated')
      assert.equal(installs.length, 0)
      assert.match(spotText(doc, 'store'), /Update App Store anyway\?/)
      await tapRow('store', answer)
      assert.deepEqual(installs.map(body => body.accept_history_restart), answer === 'Not now' ? [] : [true])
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

test('an App Store release this Möbius cannot run says so instead of offering to try again', async () => {
  const refuse = detail => () => json({ detail }, 400)
  const needsNewer = { code: 'needs_newer_mobius', message: 'Unknown capability `chat.draft.read`.' }
  const outdated = { code: 'app_outdated', message: 'Manifest permission `permissions.job_secret_read` has been removed.' }
  // An older Möbius offers the release and sends no code; a newer one already refuses it in the check.
  for (const options of [
    { storePreview: refuse(needsNewer.message) },
    { storePreview: refuse(needsNewer), storeCheck: { update_available: null, candidate_rejected: needsNewer } },
  ]) {
    await withStoreFollow({ ...options, apps: [] }, async ({ doc, installed, tapRow }) => {
      const settings = []
      Object.defineProperty(doc.defaultView, 'parent', { value: { postMessage: message => settings.push(message) }, configurable: true })
      await openLibrary(doc, 'update')
      assert.equal(updatesTitle(doc), '1 update needs a newer Möbius')
      assert.doesNotMatch(doc.body.textContent, /could not be checked/)
      await tapRow('store', 'Update Möbius')
      assert.deepEqual(settings.filter(message => message.type === 'moebius:open-settings').map(message => message.section), ['customization'])
      assert.deepEqual(installed(), [])
    })
    await withStoreFollow(options, async ({ doc }) => {
      await openLibrary(doc, 'update')
      assert.equal(updatesTitle(doc), '1 update ready', 'another app can still update')
    })
  }
  await withStoreFollow({ apps: [], storePreview: refuse(outdated), storeCheck: { update_available: null, candidate_rejected: outdated } }, async ({ doc }) => {
    await openLibrary(doc, 'update')
    assert.equal(spotOf(doc, 'store'), null, 'a release only its maker can repair asks nothing')
  })
  await withStoreFollow({ storePreview: refuse('Manifest permission `permissions.job_secret_read` has been removed; apps never read key values.') }, async ({ doc, installed, tapRow }) => {
    await tapRow('store')
    assert.match(spotText(doc, 'store'), /its maker needs to update it/)
    await tapRow('store', 'OK')
    assert.doesNotMatch(spotText(doc, 'store') || '', /its maker/)
    assert.deepEqual(installed(), [])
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
    await updateAll(doc, () => wait(50))
    assert.deepEqual(submitted.map(payload => payload.updates.map(update => update.app_id)), [[12]])
    assert.equal(installs.length, 0, 'nothing goes in before the owner says so')
    assert.match(spotText(doc, 'voice'), /Update Voice anyway\?/)
    assert.match(spotText(doc, 'voice'), /They say: <b>Fresh<\/b> start/, 'the publisher’s words are shown as plain text')
    await pressSpot(doc, 'voice', 'Update anyway', () => wait(30))
    assert.equal(submitted.length, 1, 'acceptance never goes through a batch')
    assert.equal(installs.length, 1)
    assert.equal(installs[0].update_app_id, 11)
    assert.equal(installs[0].reviewed_upstream_commit, 'b'.repeat(40))
    assert.equal(installs[0].accept_history_restart, true)
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'Voice is updated')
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
    await updateAll(doc, () => wait(40))
    // Later reads find nothing yet: the approval stays pending.
    await focus(); await focus()
    const again = () => [...doc.querySelectorAll('.st-up button')].find(node => /Your last updates may not have started/.test(node.textContent))
    assert.ok(again(), 'Updates keeps the pending approval')
    assert.equal(updateButton(doc, 'voice').disabled, true)
    assert.equal(submitted.length, 1, 'looking again never resubmits')
    previews.length = 0
    await act(async () => { again().click(); await wait(40) })
    assert.equal(submitted.length, 2)
    assert.deepEqual(submitted[1], submitted[0], 'the same approval under the same id')
    assert.deepEqual(previews, [], 'no new check ran')
    assert.equal(updateButton(doc, 'voice').getAttribute('aria-label'), 'Voice is updated')
    assert.ok(!again())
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
