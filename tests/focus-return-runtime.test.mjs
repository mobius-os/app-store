// The whole Store, mounted: each view swap moves focus once, into the new
// view, and Back returns it to the control that opened the view.
import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { isOfficialRead, OFFICIAL_ROWS } from './official-apps.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-focus-return-runtime')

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
test.after(() => rm(buildDir, { recursive: true, force: true }))

const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'content-type': 'application/json' },
})

async function until(check, description) {
  const deadline = Date.now() + 5000
  while (!check()) {
    assert.ok(Date.now() < deadline, `Timed out waiting for ${description}`)
    await act(async () => { await new Promise(resolve => setImmediate(resolve)) })
  }
}

const sharedListing = {
  id: 'shared-notes', name: 'Shared Notes', categories: ['Productivity'],
  latest_revision: { id: 'rev-1', manifest_url: 'https://example.test/notes/mobius.json', raw_base: 'https://example.test/notes/' },
  manifest: { id: 'shared-notes', name: 'Shared Notes', version: '1.0.0', description: 'Notes to share.' },
}

// Enough newly published apps for a New arrivals shelf.
const newListings = ['One', 'Two', 'Three', 'Four'].map((name, day) => ({
  ...sharedListing, id: `new-${name}`, name, created_at: `2026-12-0${day + 1}T10:00:00Z`,
  latest_revision: { ...sharedListing.latest_revision, id: `rev-${name}`, manifest_url: `https://example.test/${name}/mobius.json` },
  manifest: { ...sharedListing.manifest, id: `new-${name.toLowerCase()}`, name },
}))

// `reviews` holds the shared listing's reviews read until the test resolves it.
// `installed` and `publications` are this Möbius's apps and what it has published.
// `manifests` holds the app files the Store can read, by address.
async function mountStore({ reviews = null, installed = [], publications = [], listings = [sharedListing], manifests = {} } = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.test/', pretendToBeVisual: true })
  const keys = ['window', 'document', 'HTMLElement', 'ResizeObserver', 'fetch', 'IS_REACT_ACT_ENVIRONMENT']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  // The shell's history owns every entry at once; tests call its callbacks.
  const entries = []
  const nav = {
    location: null,
    setLocation() {},
    open(label, callbacks) {
      const entry = { label, callbacks, closed: false, outcome: Promise.resolve({ status: 'owned' }), close() { entry.closed = true } }
      entries.push(entry)
      return entry
    },
  }
  dom.window.mobius = { signal() {}, nav }
  dom.window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}
  // jsdom reports the frame unfocused once the focused node is removed; a
  // browser keeps the frame focused, which is what a view swap relies on.
  let frameFocused = true
  dom.window.document.hasFocus = () => frameFocused
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url) => {
      const path = String(url)
      if (path === '/api/apps/') return json(installed)
      if (path.startsWith('/api/community/publications?')) return json({ items: publications, viewer: { handle: 'owner-handle' } })
      if (isOfficialRead(path)) return json({ items: OFFICIAL_ROWS })
      if (path.startsWith('/api/community/apps?')) return json({ items: listings })
      if (path === `/api/community/apps/${sharedListing.id}/reviews`) {
        if (reviews) await reviews.promise
        return json({ items: [{ id: 'r1', stars: 5, review_text: 'Useful.', author_handle: 'someone' }] })
      }
      if (path === `/api/community/apps/${sharedListing.id}`) return json(sharedListing)
      const read = path.startsWith('/api/proxy?') && new URL(path, dom.window.location.href).searchParams.get('url')
      if (read && manifests[read]) return json(manifests[read])
      return json({}, 404)
    },
  })
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.window.document.getElementById('root'))
  const { default: App } = await appModule()
  await act(async () => root.render(React.createElement(App, { appId: 39, token: 'tok' })))
  const doc = dom.window.document
  const find = (selector, description) => until(() => doc.querySelector(selector), description).then(() => doc.querySelector(selector))
  return {
    doc, entries, find,
    focused: () => doc.activeElement,
    // The person is in the shell (a host Back gesture), not in the Store.
    leaveFrame() { frameFocused = false },
    // A keyboard user moves focus to a control, then activates it.
    async activate(element) {
      await act(async () => { element.focus(); element.click() })
    },
    async hostBack(label) {
      const entry = entries.findLast(candidate => candidate.label === label && !candidate.closed)
      await act(async () => { entry.closed = true; entry.callbacks.onBack() })
    },
    async hostForward(label) {
      const entry = entries.findLast(candidate => candidate.label === label && candidate.closed)
      await act(async () => { entry.closed = false; entry.callbacks.onForward() })
    },
    async settle() {
      for (let turn = 0; turn < 10; turn += 1) {
        await act(async () => { await new Promise(resolve => setImmediate(resolve)) })
      }
    },
    async close() {
      await act(async () => root.unmount())
      dom.window.close()
      Object.assign(globalThis, old)
    },
  }
}

const tabNamed = (doc, name) => [...doc.querySelectorAll('button.st-tab')].find(button => button.textContent.startsWith(name))

test('an app page takes focus once, so reviews arriving later leave focus where the person moved it', async () => {
  let release
  const reviews = { promise: new Promise(resolve => { release = resolve }) }
  const view = await mountStore({ reviews })
  try {
    await act(async () => tabNamed(view.doc, 'Apps').click())
    const card = await view.find('[aria-label="Shared Notes — open details"]', 'the shared listing')
    const key = card.dataset.focusReturn
    await view.activate(card)
    await until(() => view.focused()?.id === 'st-detail-name', 'the app title to take focus')
    const back = view.doc.querySelector('.st-detail-v2 .st-backlink')
    back.focus()
    await act(async () => release())
    await until(() => /Useful\./.test(view.doc.body.textContent), 'the reviews to arrive')
    await view.settle()
    assert.equal(view.focused(), back, 'updating the open page does not pull focus back to the title')

    await view.hostBack('app-store-detail')
    assert.equal(view.focused()?.dataset.focusReturn, key, 'Back returns to the card that opened the page')
    assert.equal(view.focused()?.getAttribute('aria-label'), 'Shared Notes — open details')
  } finally { await view.close() }
})

test('See all opens a collection at its title, and either Back returns to that See all', async () => {
  const view = await mountStore({ listings: newListings })
  try {
    const seeAll = await view.find('[aria-label="See all New arrivals"]', 'the New arrivals shelf')
    await view.activate(seeAll)
    await until(() => view.focused()?.matches('.st-collection-view h1'), 'the collection title to take focus')
    assert.equal(view.focused().textContent, 'New arrivals')

    await view.hostBack('app-store-collection')
    assert.equal(view.focused()?.getAttribute('aria-label'), 'See all New arrivals', 'host Back')

    await view.activate(view.doc.querySelector('[aria-label="See all New arrivals"]'))
    await until(() => view.focused()?.matches('.st-collection-view h1'), 'the collection title again')
    await act(async () => view.doc.querySelector('.st-collection-view .st-backlink').click())
    assert.equal(view.focused()?.getAttribute('aria-label'), 'See all New arrivals', 'the page Back link')
  } finally { await view.close() }
})

test('a category page takes focus at its title and Back returns to the category row', async () => {
  const view = await mountStore()
  try {
    await act(async () => tabNamed(view.doc, 'Apps').click())
    const row = await view.find('.st-catrow', 'a category row')
    const key = row.dataset.focusReturn
    await view.activate(row)
    await until(() => view.focused()?.matches('h1.st-pagehead-title'), 'the category title to take focus')
    await act(async () => view.doc.querySelector('.st-backlink').click())
    assert.equal(view.focused()?.dataset.focusReturn, key)
  } finally { await view.close() }
})

test('a creator page opened from an app page returns focus to the developer link', async () => {
  const view = await mountStore()
  try {
    await act(async () => tabNamed(view.doc, 'Apps').click())
    await view.activate(await view.find('[aria-label="Shared Notes — open details"]', 'the shared listing'))
    const developer = await view.find('.st-dh-dev[data-focus-return]', 'the developer link')
    await view.activate(developer)
    await until(() => view.focused()?.matches('.st-creator h1'), 'the creator name to take focus')
    await view.hostBack('app-store-creator')
    await until(() => view.doc.querySelector('#st-detail-name'), 'the app page to return')
    assert.ok(view.focused()?.matches('.st-dh-dev'), 'focus is back on the developer link in the header')
  } finally { await view.close() }
})

test('the maker on a Library app page opens their creator page, and Back returns to that Library page', async () => {
  // The app opened last is the Library cover; the other one is a row with a menu.
  const official = (id, slug, name, opened) => ({ id, slug, name, version: '1.0.0', last_opened_at: opened,
    manifest_url: `https://raw.githubusercontent.com/mobius-os/app-${slug}/main#manifest-id=${slug}`,
    source_manifest: { id: slug, url: `https://raw.githubusercontent.com/mobius-os/app-${slug}/main/mobius.json` },
    manifest: { id: slug, name, version: '1.0.0' } })
  const view = await mountStore({ installed: [
    official(11, 'voice', 'Voice', '2026-12-01T10:00:00Z'), official(12, 'memory', 'Memory', '2026-12-02T10:00:00Z'),
  ] })
  try {
    await act(async () => tabNamed(view.doc, 'Library').click())
    await view.activate(await view.find('[aria-label="More for Voice"]', 'the app row menu'))
    await view.activate(await view.find('[aria-label="Voice page in Library"]', 'the App page item'))
    const list = () => view.doc.querySelector('.st-scroll:not(.is-detail)')
    list().scrollTop = 120
    await view.activate(await view.find('.st-lib-app button.st-dh-dev', 'the maker link'))
    await until(() => view.focused()?.matches('.st-official h1'), 'the official page title to take focus')
    assert.equal(list().scrollTop, 0, 'the official page opens at its top')
    list().scrollTop = 500
    await view.activate(await view.find('.st-official [aria-label$="open details"]', 'an app on the official page'))
    await view.hostBack('app-store-detail')
    await until(() => view.doc.querySelector('.st-official'), 'the official page to return')
    assert.equal(list().scrollTop, 500, 'Back from an app keeps the place on the official page')
    await view.hostBack('app-store-creator')
    await until(() => view.doc.querySelector('.st-lib-app'), 'the Library app page to return')
    assert.ok(view.focused()?.matches('.st-lib-app button.st-dh-dev'), 'focus is back on the maker link')
    assert.equal(list().scrollTop, 120, 'the Library app page is where it was left')
  } finally { await view.close() }
})

for (const author of ['mobius-os', ['mobius-os']]) test(`an app that only calls its author ${JSON.stringify(author)} never links to the official page`, async () => {
  const url = 'https://gitlab.com/someone/clock/-/raw/main/mobius.json'
  const manifest = { id: 'clock', name: 'Clock', version: '1.0.0', description: 'Tells the time.', author }
  const row = (id, slug, name, opened, source) => ({ id, slug, name, version: '1.0.0', last_opened_at: opened,
    manifest_url: source, source_manifest: { id: slug, url: source }, manifest: { id: slug, name, version: '1.0.0' } })
  const view = await mountStore({ manifests: { [url]: manifest }, installed: [
    row(21, 'clock', 'Clock', '2026-12-01T10:00:00Z', url),
    row(12, 'memory', 'Memory', '2026-12-02T10:00:00Z', 'https://raw.githubusercontent.com/mobius-os/app-memory/main/mobius.json'),
  ] })
  try {
    await act(async () => tabNamed(view.doc, 'Library').click())
    await view.activate(await view.find('[aria-label="More for Clock"]', 'the app row menu'))
    await view.activate(await view.find('[aria-label="Clock page in Library"]', 'the App page item'))
    await until(() => /Tells the time\./.test(view.doc.querySelector('.st-lib-app')?.textContent), "the app's own details to load")
    await view.activate(await view.find('.st-lib-app button.st-dh-dev', 'the maker link'))
    await until(() => view.doc.querySelector('.st-official, .st-creator'), 'the maker page')
    assert.ok(!view.doc.querySelector('.st-official'), 'the official page is not theirs')
    assert.match(view.doc.querySelector('.st-creator').textContent, /Clock/, 'their page lists their app')
  } finally { await view.close() }
})

test("a creator page opens at its top, and Back returns every page to where it was scrolled", async () => {
  const view = await mountStore()
  const list = () => view.doc.querySelector('.st-scroll:not(.is-detail)')
  try {
    await act(async () => tabNamed(view.doc, 'Apps').click())
    const card = await view.find('[aria-label="Shared Notes — open details"]', 'the shared listing')
    list().scrollTop = 900
    await view.activate(card)
    await view.activate(await view.find('.st-dh-dev[data-focus-return]', 'the developer link'))
    await until(() => view.doc.querySelector('.st-creator h1'), 'the creator page')
    assert.equal(list().scrollTop, 0, 'the creator page opens at its top')

    list().scrollTop = 300
    await view.activate(await view.find('[aria-label="Shared Notes — open details"]', 'the app on the creator page'))
    await view.hostBack('app-store-detail')
    await until(() => view.doc.querySelector('.st-creator h1'), 'the creator page to return')
    assert.equal(list().scrollTop, 300, 'Back from an app keeps the place on the creator page')

    await view.hostBack('app-store-creator')
    await until(() => view.doc.querySelector('#st-detail-name'), 'the app page to return')
    await view.hostBack('app-store-detail')
    await until(list, 'the list to return')
    assert.equal(list().scrollTop, 900, 'the list is where it was left')

    await view.hostForward('app-store-detail')
    await view.hostForward('app-store-creator')
    await until(() => view.doc.querySelector('.st-creator h1'), 'the creator page again')
    assert.equal(list().scrollTop, 0, 'Forward opens the creator page at its top too')
  } finally { await view.close() }
})

test('a category page opened from an app opens at its top, and Back returns the list to its place', async () => {
  const view = await mountStore()
  const list = () => view.doc.querySelector('.st-scroll:not(.is-detail)')
  try {
    await act(async () => tabNamed(view.doc, 'Apps').click())
    const card = await view.find('[aria-label="Shared Notes — open details"]', 'the shared listing')
    list().scrollTop = 900
    await view.activate(card)
    await view.activate(await view.find('[aria-label^="Category: "]', 'the category link'))
    await until(list, 'the category page')
    assert.equal(list().scrollTop, 0)
    await view.hostBack('app-store-category')
    await until(() => view.doc.querySelector('#st-detail-name'), 'the app page to return')
    await view.hostBack('app-store-detail')
    await until(list, 'the list to return')
    assert.equal(list().scrollTop, 900)
  } finally { await view.close() }
})

test('publishing steps open at their heading, and Back returns to the row or launcher that opened them', async () => {
  const notebook = { id: 42, name: 'Sample Notebook', slug: 'sample-notebook', source_dir: '/data/apps/sample-notebook' }
  const view = await mountStore({
    installed: [notebook],
    publications: [{ id: 'pub-1', local_app_id: 'app:42', status: 'live', community_app_id: 'sample-notebook' }],
  })
  try {
    await act(async () => tabNamed(view.doc, 'Library').click())
    await act(async () => view.doc.querySelector('#st-libtab-yours').click())
    const row = await view.find('.st-mine-row', 'the published app row')
    await view.activate(row)
    await until(() => view.focused()?.matches('.st-mine-page h2'), 'the published app name to take focus')
    assert.equal(view.focused().textContent, 'Sample Notebook')
    await act(async () => view.doc.querySelector('.st-mine-page .st-back-btn').click())
    assert.equal(view.focused()?.dataset.focusReturn, 'published:42', 'the page Back button returns to the row')

    await view.activate(view.doc.querySelector('.st-mine-row'))
    await until(() => view.focused()?.matches('.st-mine-page h2'), 'the published app name again')
    await view.hostBack('app-store-publish')
    assert.equal(view.focused()?.dataset.focusReturn, 'published:42', 'host Back returns to the row')

    const launcher = view.doc.querySelector('[data-focus-return="publish"]')
    await view.activate(launcher)
    await until(() => view.focused()?.matches('.st-publish-heading.is-choose h2'), 'the chooser heading to take focus')
    assert.ok(!view.doc.querySelector('[data-focus-return="publish"]'), 'the launcher does not repeat the page it opened')
    await act(async () => view.doc.querySelector('.st-publish-heading .st-back-btn').click())
    assert.equal(view.focused()?.dataset.focusReturn, 'publish', 'Your apps returns to the launcher')
  } finally { await view.close() }
})

test('the app chooser opens at its heading from the first-publish button, and Your apps returns to it', async () => {
  const view = await mountStore({
    installed: [{ id: 42, name: 'Sample Notebook', slug: 'sample-notebook', source_dir: '/data/apps/sample-notebook' }],
  })
  try {
    await act(async () => tabNamed(view.doc, 'Library').click())
    await act(async () => view.doc.querySelector('#st-libtab-yours').click())
    await view.activate(await view.find('[data-focus-return="publish-first"]', 'the first-publish button'))
    await until(() => view.focused()?.matches('.st-publish-heading h2'), 'the chooser heading to take focus')
    assert.equal(view.focused().textContent, 'Publish an app')
    await act(async () => view.doc.querySelector('.st-publish-heading .st-back-btn').click())
    assert.equal(view.focused()?.dataset.focusReturn, 'publish-first')
  } finally { await view.close() }
})
