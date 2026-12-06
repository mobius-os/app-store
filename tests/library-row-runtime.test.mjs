import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-library-row')

const builds = {}
function buildUi(file) {
  builds[file] ||= (async () => {
    const require = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
    const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href)
    await mkdir(buildDir, { recursive: true })
    const build = await rolldown({ input: join(here, '..', 'ui', file), platform: 'node', tsconfig: false,
      external: ['react', 'react/jsx-runtime'],
      resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
      transform: { jsx: 'react-jsx' } })
    const output = join(buildDir, file.replace(/\.jsx$/, '.mjs'))
    await build.write({ file: output, format: 'es' }); await build.close()
    return import(pathToFileURL(output).href)
  })()
  return builds[file]
}
const catalogCard = async () => (await buildUi('CatalogCard.jsx')).CatalogCard
test.after(() => rm(buildDir, { recursive: true, force: true }))

test('every Library row keeps Details in its More menu, only a ready app launches on tap, and only an app not installed yet keeps Get', async () => {
  const CatalogCard = await catalogCard()
  const dom = new JSDOM('<div id="root"></div>')
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT', 'fetch']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  const root = createRoot(dom.window.document.getElementById('root'))
  const doc = dom.window.document
  const item = { id: 'pocket', manifest_url: 'https://raw.githubusercontent.com/test/pocket/main/mobius.json',
    manifest: { id: 'pocket', name: 'Pocket', package_id: 'pkg.pocket' } }
  const installed = [{ id: 7, slug: 'pocket', name: 'Pocket', package_id: 'pkg.pocket', version: '1.0' }]
  let historyReads = 0
  globalThis.fetch = async () => {
    historyReads += 1
    return new Response(JSON.stringify({ total_commits: 1, commits: [{
      commit: { committer: { date: '2026-10-12T10:00:00Z' }, message: 'fix: improve sync' },
    }] }))
  }
  let calls = []
  const props = {
    item, installed, layout: 'list', pickOpensApp: true,
    onPick: picked => calls.push(['details', picked.id]),
    onOpenInstalled: id => calls.push(['open', id]),
    onUpdate: (picked, opts) => calls.push(['update', picked.id, opts.isUpdate]),
    onRateApp: picked => calls.push(['rate', picked.id]),
  }
  async function show(extra) {
    calls = []
    await act(async () => root.render(React.createElement(CatalogCard, { ...props, ...extra })))
  }
  const named = label => [...doc.querySelectorAll('button')].find(b => b.textContent.trim() === label)
  const tapRow = () => act(async () => doc.querySelector('.st-card-open').click())
  // Details and Review live behind the row's More menu.
  const menu = async (label) => {
    const more = doc.querySelector('.st-rowmenu-btn')
    if (!more) return undefined
    await act(async () => more.click())
    const item = named(label)
    if (!item) await act(async () => more.click())
    return item
  }
  try {
    await show({ item: { ...item, community: { id: 'app_pocket' } }, onUninstall() {} })
    const more = doc.querySelector('.st-rowmenu-btn')
    const press = async key => {
      const event = new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
      await act(async () => doc.activeElement.dispatchEvent(event))
      return event
    }
    more.focus()
    await act(async () => more.click()) // The browser's native Enter/Space activation is a click.
    assert.equal(doc.activeElement.textContent, 'Details')
    await press('ArrowDown')
    assert.equal(doc.activeElement.textContent, 'Review')
    await press('End')
    assert.equal(doc.activeElement.textContent, 'Uninstall')
    await press('ArrowDown')
    assert.equal(doc.activeElement.textContent, 'Details')
    await press('Escape')
    assert.equal(doc.activeElement, more)
    assert.equal(more.getAttribute('aria-expanded'), 'false')
    await press('ArrowUp')
    assert.equal(doc.activeElement.textContent, 'Uninstall')
    await press('Home')
    assert.equal(doc.activeElement.textContent, 'Details')
    assert.equal((await press('Tab')).defaultPrevented, false, 'the browser keeps normal tab navigation')
    assert.equal(more.getAttribute('aria-expanded'), 'false')

    // Safari (WebKit) does not focus a button on mouse press, so a second click
    // on More first blurs the open menu to the page and only then clicks.
    await act(async () => more.click())
    assert.equal(more.getAttribute('aria-expanded'), 'true')
    await act(async () => {
      more.dispatchEvent(new dom.window.MouseEvent('pointerdown', { bubbles: true }))
      doc.activeElement.blur()
    })
    await act(async () => more.click())
    assert.equal(more.getAttribute('aria-expanded'), 'false', 'a second click on More closes its menu in Safari')

    await show({})
    await tapRow()
    await act(async () => (await menu('Details')).click())
    assert.deepEqual(calls, [['open', 7], ['details', 'pocket']], 'a ready app launches; Details opens its page')
    assert.equal(await menu('Review'), undefined, 'an app without community ratings has no Review action')

    await show({ updateChecks: { 7: { available: true } } })
    await tapRow()
    await act(async () => named('Update').click())
    assert.deepEqual(calls, [['details', 'pocket'], ['update', 'pocket', true]],
      'a row with an update opens details instead of launching the old version')
    assert.ok(await menu('Details'))
    await act(async () => doc.querySelector('.st-rowmenu-btn').click())

    const check = { available: true, upstreamVersion: '1.0', installedSourceRevision: 'b'.repeat(40),
      candidateSourceDigest: 'a'.repeat(64), checkedAt: '2026-12-03T10:00:00Z' }
    await show({ listNote: 'installed', updateChecks: { 7: { ...check, accessChange: 'widens' } } })
    const row = doc.querySelector('[data-library-item="pocket"]')
    assert.equal(row.tabIndex, -1)
    assert.equal(row.querySelector('.st-lib-status').textContent, 'Update available')
    assert.equal(row.querySelector('.st-card-update-summary, .st-status-badge'), null)
    assert.equal(historyReads, 0, 'Installed does not request release notes')
    await show({ listNote: 'update', updateChecks: { 7: { ...check, accessChange: 'widens' } } })
    const summary = doc.querySelector('.st-card-update-line')
    assert.match(summary.textContent, /^Rebuilt · .+ · Improve sync$/)
    assert.equal(summary.querySelector('time').dateTime, '2026-10-12T10:00:00Z', 'the date comes from source history, not checkedAt')
    assert.equal(row.querySelectorAll('.st-status-badge').length, 1)
    assert.equal(row.querySelector('.st-status-badge.is-warning').textContent, 'Requests broader access')
    await show({ listNote: 'update', updateChecks: { 7: { ...check, installedSourceRevision: null, accessChange: 'unchanged' } } })
    assert.equal(row.querySelector('.st-card-update-line').textContent, 'Rebuilt')
    assert.equal(row.querySelector('time, .st-status-badge'), null, 'no guessed date or unchanged chip')
    await show({ listNote: 'update', updateChecks: { 7: { ...check, upstreamVersion: '1.2', accessChange: 'changed' } } })
    assert.match(row.querySelector('.st-card-update-line').textContent, /^v1\.0 → v1\.2 · Improve sync$/)
    assert.equal(row.querySelector('.st-status-badge.is-neutral').textContent, 'Changes app access')
    assert.equal(row.querySelector('.st-status-badge.is-warning'), null)
    assert.equal(historyReads, 1, 'source notes for the same candidate are cached')

    await show({ item: { ...item, setup: { required: true } } })
    await tapRow()
    assert.deepEqual(calls, [['details', 'pocket']], 'unfinished setup opens details')

    await show({ item: { ...item, community: { id: 'app_pocket' } } })
    await act(async () => (await menu('Review')).click())
    assert.deepEqual(calls, [['rate', 'pocket']])

    // A saved app that is not installed yet keeps Get on its Library row.
    await show({ installed: [] })
    await tapRow()
    await act(async () => named('Get').click())
    assert.deepEqual(calls, [['details', 'pocket'], ['update', 'pocket', false]], 'the row opens the page; Get installs')
    assert.equal(doc.querySelector('.st-installed-dot'), null)

    await show({ blocked: true })
    await tapRow()
    assert.deepEqual(calls, [['open', 7]], 'another app installing does not stop a launch')

    await show({ busy: true, busyActionKind: 'checking_update' })
    await tapRow()
    assert.deepEqual(calls, [['details', 'pocket']], 'an app busy with its own action opens its page')

    // Browse rows have no Get or Open button: a tap opens the app page, even
    // for an installed app, so its reviews and what's new stay one tap away.
    for (const layout of ['row', 'grid']) {
      await show({ pickOpensApp: false, layout })
      assert.equal(doc.querySelector('.st-card-open').getAttribute('aria-label'), 'Pocket — open details')
      await tapRow()
      assert.deepEqual(calls, [['details', 'pocket']], `an installed ${layout} card opens its page, not the app`)
      assert.equal(doc.querySelector('.st-card-action'), null, 'no Open button')
      assert.ok(doc.querySelector('.st-installed-dot'), 'installed apps carry the icon seal')
      assert.equal(doc.querySelector('.st-card-status-row'), null, 'and nothing at the end of the row')
      assert.equal(doc.querySelector('.st-rowmenu-btn'), null, 'Browse cards have no More menu')
      assert.equal(named('Details'), undefined)

      await show({ pickOpensApp: false, layout, installed: [] })
      await tapRow()
      assert.deepEqual(calls, [['details', 'pocket']], 'an app not yet installed opens its page, which owns Get')
      assert.equal(doc.querySelector('.st-card-action'), null, 'no Get button')
      assert.equal(doc.querySelector('.st-installed-dot'), null)
    }
  } finally {
    await act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, old)
  }
})

test('a featured card and a browse row agree on what a tap does, whether a button shows and the installed seal', async () => {
  const CatalogCard = await catalogCard()
  const { FeatureCard } = await buildUi('StoreSections.jsx')
  const dom = new JSDOM('<div id="root"></div>')
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  const root = createRoot(dom.window.document.getElementById('root'))
  const doc = dom.window.document
  const item = { id: 'pocket', manifest: { id: 'pocket', name: 'Pocket', package_id: 'pkg.pocket' } }
  const ready = [{ id: 7, slug: 'pocket', name: 'Pocket', package_id: 'pkg.pocket' }]
  let calls = []
  const handlers = {
    onOpenInstalled: id => calls.push(['open', id]),
    onUpdate: picked => calls.push(['update', picked.id]),
    onReviewUpdate: () => calls.push(['resolve']),
  }
  const onPick = picked => calls.push(['details', picked.id])
  // What a person sees and gets on one surface: the tap's result, a button, the seal.
  async function observe(surface, state) {
    calls = []
    const props = { installed: ready, updateChecks: {}, ...handlers, ...state }
    await act(async () => root.render(surface === 'row'
      ? React.createElement(CatalogCard, { item, layout: 'row', onPick, ...props })
      : React.createElement(FeatureCard, { item, kicker: 'Pick', appId: 1, token: 't', onPick, actionProps: props })))
    const open = doc.querySelector(surface === 'row' ? '.st-card-open' : '.st-fcard-open')
    const label = open.getAttribute('aria-label')
    const seal = doc.querySelector('.st-installed-dot')
    if (seal) {
      assert.equal(seal.getAttribute('role'), 'img')
      assert.equal(seal.getAttribute('aria-label'), 'Installed')
      assert.equal(seal.closest('[aria-hidden="true"]'), null, 'the installed seal is exposed to assistive technology')
    }
    await act(async () => open.click())
    return {
      tap: label.replace('Pocket — ', ''), calls,
      button: !!doc.querySelector(surface === 'row' ? '.st-card-action' : '.st-pill'),
      seal: !!doc.querySelector('.st-installed-dot'),
    }
  }
  const states = {
    // Browse surfaces never launch: an installed app opens its page and keeps the seal.
    ready: [{}, { tap: 'open details', calls: [['details', 'pocket']], button: false, seal: true }],
    'ready while another app installs': [{ blocked: true }, { tap: 'open details', calls: [['details', 'pocket']], button: false, seal: true }],
    'busy with its own action': [{ busy: true, busyActionKind: 'checking_update' },
      { tap: 'open details', calls: [['details', 'pocket']], button: true, seal: true }],
    // Updates and merges belong to Library: browse surfaces show a Library
    // status link there instead of their own Update or Fix button.
    'with an update': [{ updateChecks: { 7: { available: true } } },
      { tap: 'open details', calls: [['details', 'pocket']], button: false, seal: true }],
    'in conflict': [{ updateChecks: { 7: { available: true, pendingUpdateState: 'needs_resolution' } } },
      { tap: 'open details', calls: [['details', 'pocket']], button: false, seal: true }],
    'not installed': [{ installed: [] }, { tap: 'open details', calls: [['details', 'pocket']], button: false, seal: false }],
  }
  try {
    for (const [name, [state, expected]] of Object.entries(states)) {
      assert.deepEqual(await observe('row', state), expected, `row, ${name}`)
      assert.deepEqual(await observe('feature', state), expected, `featured card, ${name}`)
    }
  } finally {
    await act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, old)
  }
})

test('a card for an app with a built-in agent shows a labelled Agent badge in every card layout', async () => {
  const CatalogCard = await catalogCard()
  const dom = new JSDOM('<div id="root"></div>')
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  const root = createRoot(dom.window.document.getElementById('root'))
  const doc = dom.window.document
  const app = embedsAgent => ({ id: 'brief', manifest: { id: 'brief', name: 'Brief', embeds_agent: embedsAgent } })
  try {
    for (const layout of ['row', 'list']) {
      await act(async () => root.render(React.createElement(CatalogCard, { item: app(true), installed: [], layout, onPick() {} })))
      const badge = doc.querySelector('.st-card-agent')
      assert.ok(badge, `a ${layout} card shows the Agent badge`)
      assert.equal(badge.textContent, 'Agent')
      assert.equal(badge.getAttribute('role'), 'img')
      assert.equal(badge.getAttribute('aria-label'), 'Includes an agent')
      await act(async () => root.render(React.createElement(CatalogCard, { item: app(false), installed: [], layout, onPick() {} })))
      assert.equal(doc.querySelector('.st-card-agent'), null, `a ${layout} card without an agent has no badge`)
    }
  } finally {
    await act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, old)
  }
  // No layout or screen width hides the badge or the line that carries it.
  const css = readFileSync(join(here, '..', 'theme.js'), 'utf8')
  const hiding = [...css.matchAll(/([^{}]*)\{[^{}]*display:\s*none[^{}]*\}/g)]
    .map(match => match[1].trim())
    .filter(selector => /st-card-agent|st-card-state-row(?!:empty)\b/.test(selector))
  assert.deepEqual(hiding, [])
})

test('a More menu item runs with focus back on More, so its page can return there', async () => {
  const CatalogCard = await catalogCard()
  const { focusReturnOf } = await import('../focus-return.js')
  const dom = new JSDOM('<div id="root"></div>')
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  const root = createRoot(dom.window.document.getElementById('root'))
  const doc = dom.window.document
  const item = { id: 'pocket', community: { id: 'app_pocket' }, manifest: { id: 'pocket', name: 'Pocket', package_id: 'pkg.pocket' } }
  const installed = [{ id: 7, slug: 'pocket', name: 'Pocket', package_id: 'pkg.pocket' }]
  const openers = []
  const record = () => openers.push(focusReturnOf(doc.activeElement))
  try {
    await act(async () => root.render(React.createElement(CatalogCard, {
      item, installed, layout: 'list', pickOpensApp: true,
      onPick: record, onRateApp: record, onOpenInstalled() {}, onUpdate() {},
    })))
    const more = doc.querySelector('.st-rowmenu-btn')
    for (const label of ['Details', 'Review']) {
      more.focus()
      await act(async () => more.click())
      const action = [...doc.querySelectorAll('[role=menuitem]')].find(button => button.textContent === label)
      await act(async () => action.click())
    }
    assert.deepEqual(openers, [{ key: 'more:pocket', scope: null }, { key: 'more:pocket', scope: null }])
  } finally {
    await act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, old)
  }
})

test('an Updates row and the app page share one GitHub read for what changed', async () => {
  // A Library row and the app page bundled together, so they share api.js's
  // per-session cache as they do in the Store.
  const require = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
  const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const entry = join(buildDir, 'shared-read-entry.mjs')
  await writeFile(entry, `export { CatalogCard } from ${JSON.stringify(join(here, '..', 'ui', 'CatalogCard.jsx'))}\n`
    + `export { fetchRecentChanges } from ${JSON.stringify(join(here, '..', 'api.js'))}\n`)
  const build = await rolldown({ input: entry, platform: 'node', tsconfig: false,
    external: ['react', 'react/jsx-runtime'],
    resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
    transform: { jsx: 'react-jsx' } })
  const output = join(buildDir, 'shared-read.mjs')
  await build.write({ file: output, format: 'es' }); await build.close()
  const { CatalogCard, fetchRecentChanges } = await import(pathToFileURL(output).href)

  const since = 'a'.repeat(40)
  const manifestUrl = 'https://raw.githubusercontent.com/example/pocket/main/mobius.json'
  const commits = ['Add tags', 'Fix sync', 'Speed up search']
    .map((message, index) => ({ parents: [{}], commit: { message, committer: { date: `2026-11-0${index + 1}T10:00:00Z` } } }))
  const reads = []
  const dom = new JSDOM('<div id="root"></div>')
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT', 'fetch']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url) => {
      reads.push(String(url))
      return new Response(JSON.stringify({ commits }), { status: 200, headers: { 'content-type': 'application/json' } })
    } })
  const root = createRoot(dom.window.document.getElementById('root'))
  try {
    await act(async () => root.render(React.createElement(CatalogCard, {
      item: { id: 'pocket', manifest_url: manifestUrl, manifest: { id: 'pocket', name: 'Pocket', package_id: 'pkg.pocket' } },
      installed: [{ id: 7, slug: 'pocket', name: 'Pocket', package_id: 'pkg.pocket', version: '1.0.0', upstream_commit: since }],
      updateChecks: { 7: { available: true, upstreamVersion: '1.1.0', installedSourceRevision: since } },
      layout: 'list', pickOpensApp: true, listNote: 'update', token: 't',
      onPick() {}, onOpenInstalled() {}, onUpdate() {},
    })))
    await act(async () => {})
    assert.match(dom.window.document.querySelector('.st-card-update-summary')?.textContent || '', /^v1\.0\.0 → v1\.1\.0 · Speed up search/,
      'the row shows the newest change')
    // The app page's What's new asks for the same changes with its own defaults.
    const page = await fetchRecentChanges({ manifestUrl, sinceCommit: since, token: 't' })
    assert.deepEqual(page.items.map(change => change.text), ['Speed up search', 'Fix sync', 'Add tags'])
    assert.equal(reads.length, 1, 'opening the app page reuses the row\'s read')
  } finally {
    await act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, old)
  }
})
