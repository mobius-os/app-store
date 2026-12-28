import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { inLibrary } from './publish-step-host.mjs'
import { PUBLISH_CHECK_TIMEOUT_MS } from '../domain.js'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-publish-check')
const COMMIT = 'a'.repeat(40)
const app = { id: 42, name: 'Pocket List', slug: 'pocket-list', source_dir: '/data/apps/pocket-list' }
const readyPreview = (commit = COMMIT, tagline = 'Lists', screenshots = []) => ({
  ready: true, accepted_commit: commit, name: 'Pocket List', icon_url: '', repository_name: 'pocket-list',
  listing: { tagline, description: 'A list app', screenshots },
  draft: { tagline, description: 'A list app', screenshots }, checklist: [],
})
const verdict = (result, issues = []) => ({ version: 1, local_app_id: '42', accepted_commit: COMMIT, result, issues })

let PublisherTab
let createRoot
test.before(async () => {
  // react-dom decides at import whether text inputs fire `input` events, so
  // load it with a DOM present; typing into the listing editor depends on it.
  const bootstrap = new JSDOM('')
  const previous = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: bootstrap.window, document: bootstrap.window.document })
  ;({ createRoot } = await import('react-dom/client'))
  Object.assign(globalThis, previous)
  bootstrap.window.close()
  const require = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
  const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const build = await rolldown({ input: join(here, '..', 'ui', 'PublisherTab.jsx'), platform: 'node', tsconfig: false,
    external: ['react', 'react/jsx-runtime'],
    resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
    transform: { jsx: 'react-jsx' } })
  const output = join(buildDir, 'publisher.mjs')
  await build.write({ file: output, format: 'es' }); await build.close()
  ;({ PublisherTab } = await import(pathToFileURL(output).href))
})
test.after(() => rm(buildDir, { recursive: true, force: true }))

// Renders the Publish tab at Your apps. `stored` is the Store storage the
// agent writes into; `storage: false` models a Möbius without app storage.
// With `keyboard`, the frame has focus and each click first focuses its
// control, as a keyboard user's activation does.
async function mountPublisher({ stored = {}, storage = true, read, keyboard = false, props = {} } = {}) {
  const dom = new JSDOM('<div id="root"></div>')
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  dom.window.mobius = storage ? { storage: { get: read || (async key => stored[key] ?? null) } } : {}
  const root = createRoot(dom.window.document.getElementById('root'))
  const calls = { publish: [], checks: [], saves: [] }
  const doc = dom.window.document
  if (keyboard) doc.hasFocus = () => true // This fixture stands in for the active Store frame.
  const buttons = () => [...doc.querySelectorAll('button')]
  const button = label => buttons().find(b => b.textContent.trim() === label)
  async function click(label) {
    const target = button(label)
    assert.ok(target, `${label} in: ${buttons().map(b => b.textContent.trim()).join(' | ')}`)
    await act(async () => { if (keyboard) target.focus(); target.click() })
  }
  const update = (next) => act(async () => root.render(React.createElement(inLibrary(PublisherTab), {
    installed: [app], identity: { linked: true }, viewer: { github: { connected: true, login: 'owner' } },
    onRefreshPublicationStates() {},
    onPreviewLocal: async () => readyPreview(),
    onPublishLocal: async (...args) => { calls.publish.push(args); return false },
    onRunCheck: async (...args) => { calls.checks.push(args); return true },
    ...props, ...next,
  })))
  await update()
  async function consent() {
    await act(async () => doc.querySelector('.st-publish-consent input').click())
  }
  async function close() {
    await act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, old)
  }
  async function settle() { await act(async () => { await new Promise(resolve => setImmediate(resolve)) }) }
  return { dom, doc, calls, click, button, consent, close, settle, update, text: () => doc.body.textContent }
}

// Renders the Publish tab at one app's ready release panel.
async function openReleasePanel(options) {
  const panel = await mountPublisher(options)
  await panel.click('Publish an app')
  await panel.click('Prepare listing')
  await panel.settle()
  return panel
}

test('a listing review takes focus, and Back returns to the Prepare listing that opened it', async () => {
  const panel = await openReleasePanel({ keyboard: true })
  const { doc } = panel
  try {
    assert.equal(doc.activeElement, doc.querySelector('.st-listing-review'))
    await panel.settle()
    assert.equal(doc.activeElement, doc.querySelector('.st-listing-review'), 'the preview arriving is not another step')
    await panel.click('Back')
    assert.equal(doc.activeElement, panel.button('Prepare listing'))
    assert.equal(doc.activeElement.dataset.focusReturn, `publish:${app.id}`)
    assert.deepEqual(panel.calls.publish, [])
  } finally {
    await panel.close()
  }
})

test('Back from a listing review returns to Publish update on the published app page', async () => {
  const panel = await mountPublisher({ keyboard: true, props: {
    publicationStates: { [app.id]: { id: 'pub-1', status: 'live', community_app_id: 'pocket-list' } },
    onLoadReviews: async () => [],
  } })
  const { doc } = panel
  try {
    // Library owns focus for opening the page (see focus-return-runtime).
    await act(async () => doc.querySelector('.st-mine-row').click())
    await panel.click('Publish update')
    await panel.settle()
    assert.equal(doc.activeElement, doc.querySelector('.st-listing-review'))
    await panel.click('Back')
    assert.equal(doc.activeElement, panel.button('Publish update'))
  } finally {
    await panel.close()
  }
})

test('with nothing new to publish, the page offers a quiet Edit listing until the app changes', async () => {
  const tree = '1'.repeat(40)
  const states = accepted => ({ [app.id]: { id: 'pub-1', status: 'live', community_app_id: 'pocket-list', accepted_tree_sha: accepted } })
  const panel = await mountPublisher({ props: {
    publicationStates: states(tree),
    publicationListings: { 'pocket-list': { status: 'ready', tree_sha: tree } },
    onLoadReviews: async () => [],
  } })
  const { doc } = panel
  try {
    await act(async () => doc.querySelector('.st-mine-row').click())
    assert.match(doc.querySelector('.st-mine-head').textContent, /Up to date/)
    assert.ok(!panel.button('Publish update'), 'nothing to publish, so no publish button')
    assert.match(panel.button('Edit listing').className, /st-btn-secondary/)
    await panel.click('Edit listing')
    await panel.settle()
    assert.ok(doc.querySelector('.st-listing-work'), 'the editor opens, not the publish review')
    assert.deepEqual(panel.calls.publish, [])
    await panel.click('Back')

    await panel.update({ publicationStates: states('2'.repeat(40)) })
    assert.match(doc.querySelector('.st-mine-head').textContent, /Changes not published yet/)
    assert.match(panel.button('Publish update').className, /st-btn-primary/)
  } finally {
    await panel.close()
  }
})

test('the publish step never offers a version the Store already has, and says what Publish waits for', async () => {
  const tree = '1'.repeat(40)
  const states = (accepted, status = 'approved') => ({ [app.id]: { id: 'pub-1', status: 'live', community_app_id: 'pocket-list',
    accepted_tree_sha: accepted, review: { status, version: '1.1.0', note: 'No.', commit_sha: COMMIT, tree_sha: tree } } })
  const panel = await mountPublisher({ props: { view: 'choose', publicationStates: states(tree), onLoadReviews: async () => [] } })
  const { doc } = panel
  const panelText = () => doc.querySelector('.st-listing-release-panel').textContent
  try {
    assert.match(doc.querySelector('.st-publish-row').textContent, /Live · Up to date/)
    await panel.click('Edit listing')
    await panel.settle()
    await panel.click('Back to publishing')
    assert.match(panelText(), /The Store already has this version/)
    assert.ok(!panel.button('Publish…') && !doc.querySelector('.st-publish-consent'))
    await panel.update({ publicationStates: states(tree, 'rejected') })
    assert.match(panelText(), /Version 1\.1\.0 was not approved, and the app hasn’t changed since/)

    // Saved or changed since: publishing is offered, and it says what it needs.
    await panel.update({ publicationStates: states('2'.repeat(40)) })
    const needs = () => doc.getElementById(panel.button('Publish…').getAttribute('aria-describedby'))?.textContent
    assert.equal(needs(), 'Tick the box above to publish.')
    await panel.consent()
    assert.equal(panel.button('Publish…').disabled, false)
    assert.equal(doc.querySelector('.st-publish-needs'), null)
    await panel.update({ publicationStates: states('2'.repeat(40)), viewer: { github: { connected: false } } })
    assert.equal(needs(), 'Connect GitHub to publish.')
  } finally {
    await panel.close()
  }
})

test('the publish step shows the description as written and no empty artwork', async () => {
  const listing = { ...readyPreview().listing, description: 'One line.\n\n- First\n- Second' }
  const panel = await mountPublisher({ props: { onPreviewLocal: async () => ({ ...readyPreview(), asset_root: '/a/', listing }) } })
  const { doc } = panel
  try {
    await panel.click('Publish an app')
    await panel.click('Prepare listing')
    await panel.settle()
    assert.deepEqual([...doc.querySelectorAll('.st-listing-body li')].map(item => item.textContent), ['First', 'Second'])
    assert.equal(doc.querySelector('.st-listing-hero').hasAttribute('data-plain'), true)
    await panel.update({ onPreviewLocal: async () => ({ ...readyPreview(), asset_root: '/a/', listing: { ...listing, hero: { path: 'hero.png' } } }) })
    await panel.click('Back')
    await panel.click('Prepare listing')
    await panel.settle()
    assert.equal(doc.querySelector('.st-listing-hero').hasAttribute('data-plain'), false)
    await act(async () => doc.querySelector('.st-listing-hero > img').dispatchEvent(new panel.dom.window.Event('error')))
    assert.equal(doc.querySelector('.st-listing-hero').hasAttribute('data-plain'), true, 'artwork that fails to load leaves no block')
  } finally {
    await panel.close()
  }
})

test('the outcome of a publish is dismissed once the owner moves on', async () => {
  let dismissed = 0
  const panel = await mountPublisher({ props: { onDismissPublication: () => { dismissed += 1 } } })
  try {
    await panel.click('Publish an app')
    const before = dismissed
    await panel.update({ publication: { name: 'Pocket List', status: 'live' } })
    assert.match(panel.text(), /Pocket List is live/)
    assert.equal(dismissed, before, 'it is shown first')
    await panel.click('Prepare listing')
    assert.equal(dismissed, before + 1)
    await panel.click('Back')
    await panel.click('Your apps')
    assert.equal(dismissed, before + 2)
  } finally {
    await panel.close()
  }
})

test('the outcome of a publish waits for an owner who left, and moves no other page', async () => {
  let dismissed = 0, finish
  const views = []
  const props = { onDismissPublication: () => { dismissed += 1 }, onViewChange: next => views.push(next) }
  const panel = await openReleasePanel({ props: { ...props, onPublishLocal: () => new Promise((resolve) => { finish = resolve }) } })
  await panel.consent()
  await panel.click('Publish…')
  await panel.click('Publish')
  await panel.update({ publishingId: app.id })
  const before = [dismissed, views.length]
  await panel.close()
  finish(true)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual([dismissed, views.length], before)

  const publication = { name: 'Pocket List', status: 'in_review', followed: true, revision_moved: true }
  const back = await mountPublisher({ props: { ...props, publication } })
  try {
    assert.equal(dismissed, before[0])
    assert.match(back.text(), /Pocket List is submitted/)
    assert.match(back.text(), /a newer version than the one you reviewed was submitted/)
  } finally {
    await back.close()
  }
})

test('a submitted app whose status cannot be read still says that it was submitted', async () => {
  const publication = { local_app_id: app.id, name: 'Pocket List', status: 'in_review', revision_moved: true }
  const garden = { id: 43, name: 'Garden Log', slug: 'garden-log', source_dir: '/data/apps/garden-log' }
  const inReview = (name, commit) => ({ id: `pub-${name}`, status: 'in_review',
    review: { status: 'in_review', version: '1.0.0', name, commit_sha: commit, note: '' } })
  const panel = await openReleasePanel({ props: { onPublishLocal: async () => true, onLoadReviews: async () => [] } })
  try {
    await panel.consent()
    await panel.click('Publish…')
    await panel.click('Publish')
    await panel.update({ publication, publicationStatesError: 'offline' })
    assert.match(panel.text(), /Pocket List is submitted/)
    const followed = { publication: { ...publication, followed: true }, installed: [app, garden],
      publicationStates: { [app.id]: inReview('Pocket List', COMMIT), [garden.id]: inReview('Garden Log', 'b'.repeat(40)) } }
    await panel.update(followed)
    assert.doesNotMatch(panel.text(), /Pocket List is submitted/)
    assert.match(panel.text(), /1\.0\.0 submitted for review/)
    assert.match(panel.text(), /a newer version than the one you reviewed was submitted/)
    await panel.update({ ...followed, openRequest: { appId: garden.id } })
    assert.match(panel.text(), /Garden Log 1\.0\.0 submitted for review/)
    assert.match(panel.text(), /Pocket List is submitted/, 'on another app\'s page, the outcome names its own app')
  } finally {
    await panel.close()
  }
})

test('No matching apps is announced from a mounted status while focus stays in the search field', async () => {
  const panel = await mountPublisher({ keyboard: true })
  const { doc } = panel
  try {
    await panel.click('Publish an app')
    const field = doc.querySelector('.st-publish-search input')
    const status = doc.querySelector('.st-publisher [role="status"].st-sr-only')
    assert.ok(status)
    assert.equal(status.textContent, '')
    const change = value => act(async () => {
      Object.getOwnPropertyDescriptor(panel.dom.window.HTMLInputElement.prototype, 'value').set.call(field, value)
      field.dispatchEvent(new panel.dom.window.Event('input', { bubbles: true }))
    })
    field.focus()
    await change('no matches here')
    assert.equal(status.textContent, 'No matching apps')
    assert.equal(doc.activeElement, field)
    await change('')
    assert.equal(status.textContent, '')
  } finally {
    await panel.close()
  }
})

test('an older Möbius asks for a category without holding publishing back, also without app storage', async () => {
  const preview = readyPreview()
  const view = await openReleasePanel({
    storage: false,
    props: { onPreviewLocal: async () => ({
      ...preview, icon_url: '/preview/icon.png', draft: { ...preview.draft, category: '' },
    }) },
  })
  try {
    assert.match(view.text(), /Agent checks aren’t available on this Möbius/)
    assert.match(view.text(), /Choose a category so people can find your app/)
    await view.click('Choose category')
    assert.ok(view.doc.querySelector('.st-edit-category'))
    await view.click('Back to publishing')
    assert.equal(view.button('Check with agent'), undefined)
    await view.consent()
    await view.click('Publish…')
    assert.match(view.text(), /Publish without a check\?/)
    await view.click('Publish')
    assert.deepEqual(view.calls.publish, [[42, 'pocket-list', COMMIT]])
  } finally { await view.close() }
})

test('an unchecked version is published through a plain "without a check" step', async () => {
  const view = await openReleasePanel()
  try {
    assert.equal(view.button('Publish anyway…'), undefined, 'a never-checked app is not called risky')
    await view.consent()
    await view.click('Publish…')
    assert.match(view.text(), /Publish without a check\?/)
    assert.match(view.text(), /Your agent hasn’t checked this version/)
    await view.click('Publish')
    assert.equal(view.calls.publish.length, 1)
  } finally { await view.close() }
})

test('a flagged version needs one explicit confirmation that takes and returns keyboard focus', async () => {
  const view = await openReleasePanel({ stored: { 'publish-checks/42.json': verdict('must_fix', [
    { severity: 'must_fix', title: 'Sends data to an unlisted server' },
  ]) } })
  try {
    assert.match(view.text(), /Your agent flagged 1 thing to fix/)
    assert.match(view.text(), /AI opinion/)
    assert.equal(view.button('Publish app'), undefined, 'no plain publish without a passing check')
    assert.equal(view.button('Publish anyway…').disabled, true, 'consent is still required')
    await view.consent()
    await view.click('Publish anyway…')
    const heading = view.doc.getElementById('st-publish-anyway-title')
    assert.equal(heading.textContent, 'Publish without fixing it?')
    assert.equal(view.doc.activeElement, heading, 'focus moves into the confirmation')
    assert.match(view.doc.querySelector('.st-publish-anyway').getAttribute('aria-describedby'), /st-publish-anyway-reason/)
    assert.equal(view.calls.publish.length, 0, 'opening the confirmation publishes nothing')
    await view.click('Keep reviewing')
    assert.equal(view.button('Publish anyway'), undefined)
    assert.equal(view.doc.activeElement, view.button('Publish anyway…'), 'focus returns to the Publish button')
    await view.click('Publish anyway…')
    await view.click('Publish anyway')
    assert.deepEqual(view.calls.publish, [[42, 'pocket-list', COMMIT]])
  } finally { await view.close() }
})

test('a passing check is labelled as the agent’s opinion and publishes directly', async () => {
  const view = await openReleasePanel({ stored: { 'publish-checks/42.json': verdict('ready') } })
  try {
    assert.match(view.text(), /Your agent found nothing that needs fixing/)
    assert.match(view.text(), /not a Store review or a guarantee/)
    assert.doesNotMatch(view.text(), /Agent check passed/)
    await view.consent()
    await view.click('Publish app')
    assert.equal(view.calls.publish.length, 1)
  } finally { await view.close() }
})

test('a check that never reports times out into a retryable error, not the older verdict', async () => {
  const view = await openReleasePanel({ stored: { 'publish-checks/42.json': verdict('ready') } })
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() })
  try {
    await view.click('Check again')
    assert.deepEqual(view.calls.checks.map(([target, commit]) => [target.id, commit]), [[42, COMMIT]])
    assert.match(view.text(), /Your agent is checking the app/)
    assert.equal(view.button('Check again'), undefined, 'no duplicate request while waiting')
    await act(async () => { mock.timers.tick(PUBLISH_CHECK_TIMEOUT_MS - 1000) })
    assert.match(view.text(), /Your agent is checking the app/)
    await act(async () => { mock.timers.tick(2000) })
    assert.match(view.text(), /The agent check didn’t finish/)
    assert.doesNotMatch(view.text(), /found nothing that needs fixing/, 'the older verdict is not restored as current')
    assert.ok(view.button('Publish…'), 'publishing still asks for confirmation')
    await view.click('Check again')
    assert.equal(view.calls.checks.length, 2)
    assert.match(view.text(), /Your agent is checking the app/)
    await view.click('Stop waiting')
    assert.match(view.text(), /The agent check didn’t finish/)
  } finally { mock.timers.reset(); await view.close() }
})

test('reopening an app mid-check keeps waiting instead of flashing an error', async () => {
  let release = null
  const older = verdict('ready')
  const view = await openReleasePanel({ read: async () => {
    if (release) await new Promise(resolve => { release = resolve })
    return older
  } })
  try {
    await view.click('Check again')
    assert.match(view.text(), /Your agent is checking the app/)
    await view.click('Back')
    release = true // storage answers slowly after reopening
    await view.click('Prepare listing')
    await view.settle()
    assert.doesNotMatch(view.text(), /didn’t finish/)
    assert.match(view.text(), /Your agent is checking the app/)
    await act(async () => { release() })
    await view.settle()
    assert.match(view.text(), /Your agent is checking the app/, 'the unchanged older verdict still is not the answer')
  } finally { await view.close() }
})

async function typeTagline(view, value) {
  await view.click('Edit listing')
  const input = view.doc.querySelector('.st-edit-field > input')
  const setValue = Object.getOwnPropertyDescriptor(view.dom.window.HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setValue.call(input, value)
    input.dispatchEvent(new view.dom.window.Event('input', { bubbles: true }))
  })
}

test('saving a listing never overwrites a revision accepted after the editor opened', async () => {
  let commit = COMMIT
  let tagline = 'Lists'
  const saves = []
  const view = await openReleasePanel({ props: {
    onPreviewLocal: async () => readyPreview(commit, tagline),
    onSaveListing: async (...args) => { saves.push(args); tagline = args[1].tagline; commit = 'c'.repeat(40) },
  } })
  try {
    await typeTagline(view, 'My new tagline')
    commit = 'b'.repeat(40) // An agent accepts another revision meanwhile.
    await view.click('Save listing')
    assert.equal(saves.length, 0, 'the older draft is not written onto the newer revision')
    assert.match(view.text(), /This app changed since you opened its listing/)
    assert.equal(view.doc.querySelector('.st-edit-field > input').value, 'My new tagline', 'the owner keeps their edits')
    await view.click('Save listing')
    assert.equal(saves.length, 1)
    assert.equal(saves[0][0], 42)
    assert.equal(saves[0][1].tagline, 'My new tagline')
    assert.equal('expected_commit' in saves[0][1], false, 'only fields the save route accepts are sent')
    assert.doesNotMatch(view.text(), /changed since you opened/, 'a clean save reports no conflict')
  } finally { await view.close() }
})

test('a save whose text did not survive a racing revision keeps the draft and says so', async () => {
  const saves = []
  const view = await openReleasePanel({ props: {
    // The write lands, but another revision replaces the listing text before
    // the Store reads it back.
    onPreviewLocal: async () => readyPreview(saves.length ? 'd'.repeat(40) : COMMIT, 'Lists'),
    onSaveListing: async (...args) => { saves.push(args) },
  } })
  try {
    await typeTagline(view, 'My new tagline')
    await view.click('Save listing')
    assert.equal(saves.length, 1)
    assert.match(view.text(), /This app changed since you opened its listing/)
    assert.equal(view.doc.querySelector('.st-edit-field > input').value, 'My new tagline')
  } finally { await view.close() }
})

test('a release that published a newer revision than the one reviewed says so', async () => {
  const view = await openReleasePanel({ props: { publication: { name: 'Pocket List', status: 'live', revision_moved: true } } })
  try {
    assert.match(view.text(), /a newer version than the one you reviewed was published/)
  } finally { await view.close() }
})

test('a save whose screenshots did not survive keeps the draft and says so', async () => {
  const shot = { src: 'static/store/0123456789abcdef.png', alt: 'The list screen', label: '' }
  let saved = null
  const view = await openReleasePanel({ props: {
    // The text survives, but another revision dropped the screenshot.
    onPreviewLocal: async () => readyPreview(saved ? 'd'.repeat(40) : COMMIT, saved?.tagline || 'Lists', saved ? [] : [shot]),
    onSaveListing: async (_id, payload) => { saved = payload },
  } })
  try {
    await typeTagline(view, 'My new tagline')
    await view.click('Save listing')
    assert.deepEqual(saved.screenshots, [{ path: shot.src, alt: shot.alt }])
    assert.match(view.text(), /This app changed since you opened its listing/)
    assert.equal(view.doc.querySelector('.st-edit-field > input').value, 'My new tagline')
  } finally { await view.close() }
})

test('focus returns to Publish when a verdict closes the confirmation', async () => {
  const stored = {}
  const view = await openReleasePanel({ stored })
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.now() })
  try {
    await view.click('Check with agent')
    await view.consent()
    await view.click('Publish…')
    assert.equal(view.doc.activeElement, view.doc.getElementById('st-publish-anyway-title'))
    stored['publish-checks/42.json'] = verdict('ready')
    await act(async () => { mock.timers.tick(5000) })
    await view.settle()
    assert.equal(view.doc.getElementById('st-publish-anyway-title'), null, 'the passing verdict closes the confirmation')
    assert.equal(view.doc.activeElement, view.button('Publish app'), 'focus moves to the Publish button, not the page')
  } finally { mock.timers.reset(); await view.close() }
})

// The "Already on GitHub?" release form, with `onRegisterRepository` answering
// each attempt from `outcomes` in turn.
async function openReleaseForm(outcomes) {
  const dom = new JSDOM('<div id="root"></div>')
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  dom.window.mobius = {}
  const root = createRoot(dom.window.document.getElementById('root'))
  const requests = []
  const doc = dom.window.document
  const button = label => [...doc.querySelectorAll('button')].find(b => b.textContent.trim() === label)
  const click = async label => { assert.ok(button(label), label); await act(async () => button(label).click()) }
  const type = async (field, value) => {
    const proto = field.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype
    await act(async () => {
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(field, value)
      field.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
  }
  await act(async () => root.render(React.createElement(inLibrary(PublisherTab), {
    installed: [app], identity: { linked: true }, viewer: { github: { connected: true, login: 'owner' } },
    onRefreshPublicationStates() {},
    onRegisterRepository: async request => { requests.push(request); return outcomes.shift() },
  })))
  await click('Publish an app')
  const [repo, commit] = doc.querySelectorAll('.st-publish-advanced input')
  await type(repo, 'example/notes')
  await type(commit, COMMIT.toUpperCase())
  async function close() { await act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, old) }
  return { doc, requests, button, click, type, close, text: () => doc.body.textContent }
}

test('a release that restarts the listing history asks for a reason, then resubmits the same revision with it', async () => {
  const view = await openReleaseForm([
    { ok: false, code: 'release_history_restarted', retryable: false },
    { ok: true },
  ])
  try {
    await view.click('Create proof & list')
    assert.match(view.text(), /This version doesn’t follow on from the one already in the Store/)
    assert.match(view.text(), /say why in a sentence and publish again/)
    assert.match(view.text(), /delete old copies that still hold it/)
    assert.equal(view.button('Try again'), undefined, 'a restart is not retried as it was')
    const publish = view.button('Publish as a history restart')
    assert.equal(publish.disabled, true, 'a reason is required')
    const reason = view.doc.querySelector('.st-publish-history textarea')
    assert.equal(reason.maxLength, 500)
    await view.type(reason, '   ')
    assert.equal(view.button('Publish as a history restart').disabled, true, 'blank is no reason')
    await view.type(reason, '  Removed a leaked key from every commit.  ')
    await view.click('Publish as a history restart')
    assert.deepEqual(view.requests, [
      { repository: 'example/notes', commitSha: COMMIT, publicIdentity: 'github' },
      { repository: 'example/notes', commitSha: COMMIT, publicIdentity: 'github', historyRestartReason: 'Removed a leaked key from every commit.' },
    ])
    assert.doesNotMatch(view.text(), /doesn’t follow on/, 'a listed release closes the explanation')
  } finally { await view.close() }
})

test('an unavailable previous-release lookup is an ordinary Try again of the same revision', async () => {
  const view = await openReleaseForm([
    { ok: false, code: 'release_history_unavailable', retryable: true },
    { ok: true },
  ])
  try {
    await view.click('Create proof & list')
    assert.doesNotMatch(view.text(), /doesn’t follow on/)
    await view.click('Try again')
    assert.equal(view.requests.length, 2)
    assert.deepEqual(view.requests[1], view.requests[0])
    assert.equal(view.button('Try again'), undefined)
  } finally { await view.close() }
})
