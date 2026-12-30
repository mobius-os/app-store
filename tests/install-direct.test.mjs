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

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-install-direct')
const frontend = process.env.MOBIUS_FRONTEND_NODE_MODULES

async function bundleDetailView() {
  const requireFromFrontend = createRequire(join(frontend, 'package.json'))
  const { rolldown } = await import(pathToFileURL(requireFromFrontend.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const build = await rolldown({
    input: join(here, '..', 'ui', 'DetailView.jsx'),
    platform: 'node',
    tsconfig: false,
    external: ['react', 'react/jsx-runtime'],
    resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
    transform: { jsx: 'react-jsx' },
  })
  const output = join(buildDir, 'detail.mjs')
  await build.write({ file: output, format: 'es' })
  await build.close()
  return import(pathToFileURL(output).href)
}

function useDom() {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.test/' })
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT', 'ResizeObserver']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  dom.window.ResizeObserver = globalThis.ResizeObserver
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}
  dom.window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
  return { dom, restore() { Object.assign(globalThis, old); dom.window.close() } }
}

const item = {
  id: 'maps',
  manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-maps/main/mobius.json',
  manifest: { id: 'maps', name: 'Maps', version: '1.0.0', description: 'Find places.', author: 'mobius-os', license: 'MIT' },
}
// Listing pictures of an installed app load straight from its own package.
const withPictures = { ...item, manifest_url: undefined, local_asset_base: '/app-assets/by-id/7/static/' }

test('a pending update check reserves the detail action without flashing Open', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const root = createRoot(dom.window.document.getElementById('root'))
  const document = dom.window.document
  const show = actionsLoading => act(async () => root.render(React.createElement(DetailView, {
    item: { ...item, manifest_url: undefined, manifest: { ...item.manifest, package_id: 'maps-package' } },
    installed: [{ id: 8, slug: 'maps', name: 'Maps', version: '1.0.0', package_id: 'maps-package' }],
    onBack() {}, onOpenInstalled() {}, actionsLoading,
  })))
  try {
    await show(true)
    assert.equal(document.querySelector('.st-dh-acts')?.getAttribute('aria-busy'), 'true')
    assert.ok(document.querySelector('.st-detail-action-skeleton'))
    assert.ok(!document.querySelector('.st-dh-acts .st-dbtn.is-primary'))
    await show(false)
    assert.ok(!document.querySelector('.st-detail-action-skeleton'))
    assert.equal(document.querySelector('.st-dh-acts .st-dbtn.is-primary')?.textContent, 'Open')
  } finally {
    await act(async () => root.unmount())
    restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('the install button waits for access, supports retry, and binds the checked digest to a one-tap install', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const installs = []
  let retries = 0
  const root = createRoot(dom.window.document.getElementById('root'))
  const show = review => act(async () => root.render(React.createElement(DetailView, {
    item: { ...item, manifest_url: undefined }, installed: [], capabilityReview: review, onBack() {},
    onInstall: (...args) => installs.push(args), onRetryCapabilityReview: () => retries++, token: 't',
  })))
  try {
    await show(undefined)
    const cta = dom.window.document.querySelector('.st-dh-acts .st-dbtn.is-primary')
    assert.equal(cta.disabled, true)
    assert.equal(cta.textContent, 'Checking access…')
    await act(async () => cta.click())
    assert.equal(installs.length, 0)
    await show({ status: 'error' })
    assert.equal(cta.textContent, 'Retry access check')
    await act(async () => cta.click())
    assert.deepEqual([retries, installs.length], [1, 0])
    await show({ status: 'ready', preview: { capability_digest: 'a'.repeat(64), access_rows: [] } })
    assert.equal(cta.textContent, 'Retry access check', 'incomplete preview does not certify zero access')
    await show({ status: 'ready', preview: {
      capability_digest: 'a'.repeat(64), capability_contract: {}, access_rows: [], installed_access_rows: [],
    } })
    assert.equal(cta.textContent, 'Add to Möbius')
    assert.equal(cta.disabled, false)
    await act(async () => cta.click())
    assert.deepEqual(installs.map(([, opts]) => opts), [{ capabilityDigest: 'a'.repeat(64) }])
    assert.equal(dom.window.document.querySelector('[aria-modal]'), null)
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('an app this Möbius is too old for offers updating Möbius; one Möbius has outgrown offers nothing to press', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const doc = dom.window.document
  const calls = []
  const root = createRoot(doc.getElementById('root'))
  const show = (props) => act(async () => root.render(React.createElement(DetailView, {
    item: { ...item, manifest_url: undefined }, installed: [], onBack() {}, onInstall: () => calls.push('install'),
    onRetryCapabilityReview: () => calls.push('retry'), onUpdateMobius: () => calls.push('mobius'), token: 't', ...props,
  })))
  const cta = () => doc.querySelector('.st-dh-acts .st-dbtn.is-primary')
  const review = (code, error) => ({ status: 'error', preview: null, code, error })
  try {
    await show({ capabilityReview: review('needs_newer_mobius', 'Unknown capability `chat.draft.read`.') })
    assert.equal(cta().textContent, 'Update Möbius')
    assert.match(doc.querySelector('.st-dh .st-facts').textContent, /Needs a newer Möbius/)
    assert.doesNotMatch(doc.body.textContent, /verify access|Unknown capability/)
    await act(async () => cta().click())
    await show({ capabilityReview: review('app_outdated', 'Manifest permission has been removed.') })
    assert.equal(cta().disabled, true)
    assert.match(doc.querySelector('.st-detail-note').textContent, /Its maker needs to update it/)
    await act(async () => cta().click())
    assert.deepEqual(calls, ['mobius'])

    const manifest = { ...item.manifest, contributes: { actions: [{ id: 'save', title: 'Save it', in: ['message'], opens: 'x' }] } }
    await show({ item: { ...item, manifest_url: undefined, manifest }, capabilityReview: { status: 'ready', preview: {
      capability_digest: 'a'.repeat(64), capability_contract: {}, access_rows: [], installed_access_rows: [] } } })
    assert.equal(cta().textContent, 'Add to Möbius', 'a missing extra never blocks the app')
    assert.match(doc.querySelector('.st-missing').textContent, /“Save it” needs a newer Möbius\. Everything else works\./)
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('scheduled and broad access is summarized next to the install button and installs in one tap; first-open consent decides access', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const installs = []
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const daily = { id: 'background_job', title: 'Run on a schedule', text: 'Runs daily at 10:00.', critical: false }
  const show = (rows, background = null) => act(async () => root.render(React.createElement(DetailView, {
    item: { ...item, manifest_url: undefined }, installed: [], onBack() {}, onInstall: (...args) => installs.push(args),
    capabilityReview: { status: 'ready', preview: { capability_digest: 'c'.repeat(64), installed_access_rows: [],
      capability_contract: { background }, access_rows: rows } }, token: 't',
  })))
  const cta = () => doc.querySelector('.st-dh-acts .st-dbtn.is-primary')
  try {
    await show([daily, { id: 'agent_role', title: 'Run AI agents', text: 'Runs agents.' }], { job: 'report.py', cron: '0 10 * * *' })
    assert.match(doc.querySelector('.st-dh .st-facts').textContent, /Runs daily at 10:00 and can run AI agents/)
    assert.doesNotMatch(doc.body.textContent, /What it can access/, 'the page does not repeat the list the platform shows')
    // The Store adds no second confirmation of its own: the platform asks
    // which access to allow when the app first opens.
    await act(async () => cta().click())
    assert.equal(doc.querySelector('[aria-modal]'), null)
    assert.deepEqual(installs.map(([, opts]) => opts), [{ capabilityDigest: 'c'.repeat(64) }])
    await show([{ id: 'manage_apps', title: 'Install and remove apps', text: 'Can install apps.', critical: true }])
    assert.match(doc.querySelector('.st-dh .st-facts').textContent, /1 permission requested/)
    await act(async () => cta().click())
    assert.equal(doc.querySelector('[aria-modal]'), null)
    assert.equal(installs.length, 2)
    await show([{ id: 'storage', title: 'Use shared memory', text: 'Reads memory.', critical: false }])
    assert.match(doc.querySelector('.st-dh .st-facts').textContent, /1 permission requested/, 'a short plain list keeps its count too')
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('the page names the maker beside the button and shows only real ratings and release dates', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const opened = []
  const base = { ...item, manifest_url: undefined, repository: 'mobius-os/app-maps', manifest: { ...item.manifest, store: { category: 'create' } } }
  const props = { installed: [], onBack() {}, onInstall() {}, token: 't',
    onOpenDeveloper: developer => opened.push(['developer', developer]),
    onOpenCategory: category => opened.push(['category', category]) }
  const show = next => act(async () => root.render(React.createElement(DetailView, { ...props, item: next })))
  try {
    await show(base)
    const facts = () => doc.querySelector('.st-dh .st-facts').textContent
    assert.match(facts(), /By mobius-os/)
    assert.match(facts(), /Create/, 'the category sits beside the maker')
    assert.doesNotMatch(facts(), /rating|Updated|undefined|—/, 'missing facts leave no placeholder')
    const category = doc.querySelector('.st-dh .st-facts [data-focus-return="category"]')
    assert.equal(category.getAttribute('aria-label'), 'Category: Create')
    await act(async () => category.click())
    await act(async () => doc.querySelector('.st-dh-dev').click())
    assert.deepEqual(opened, [['category', 'create'], ['developer', 'mobius-os']])

    await show({ ...base, published_at: '2026-11-01T12:00:00Z' })
    assert.match(facts(), /Updated .*2026|Updated .*Nov/)

    await show({ ...base, community_feedback: { id: 'example', revision_id: 'v1', rating_count: 2, rating_average: 4.5, reviews: [] } })
    assert.match(doc.querySelector('.st-fact-rating').textContent, /4\.5 from 2 ratings/)
    await act(async () => doc.querySelector('.st-fact-rating').click())
    assert.equal(doc.activeElement.id, 'st-community-feedback-title', 'the next Tab continues in the reviews')
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('withdrawing a listing sits in Details and always asks first', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  let withdrawn = 0
  const props = { installed: [], onBack() {}, onInstall() {}, token: 't', item, onCommunityWithdraw: async () => { withdrawn += 1; return true } }
  const button = name => [...doc.querySelectorAll('.st-detail-foot button')].find(b => b.textContent === name)
  try {
    await act(async () => root.render(React.createElement(DetailView, props)))
    assert.equal(button('Withdraw from community'), undefined, 'only the maker sees it')
    await act(async () => root.render(React.createElement(DetailView, { ...props, canCommunityWithdraw: true })))
    await act(async () => button('Withdraw from community').click())
    assert.equal(withdrawn, 0, 'the first press only asks')
    await act(async () => button('Cancel').click())
    assert.equal(withdrawn, 0)
    await act(async () => button('Withdraw from community').click())
    await act(async () => button('Withdraw').click())
    assert.equal(withdrawn, 1)
    await act(async () => root.render(React.createElement(DetailView, { ...props, key: 'asked', canCommunityWithdraw: true, withdrawAskedInMobius: true })))
    await act(async () => button('Withdraw from community').click())
    assert.equal(withdrawn, 2, 'where Möbius asks, the Store does not ask first too')
    assert.equal(button('Withdraw'), undefined)
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('the cover is the listing banner, and falls back to the app icon when there is none or it cannot load', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const show = store => act(async () => root.render(React.createElement(DetailView, {
    item: { ...withPictures, manifest: { ...item.manifest, store } }, installed: [], storeAppId: 1, onBack() {}, onInstall() {}, token: 't',
  })))
  const event = type => new dom.window.Event(type)
  try {
    await show({ screenshots: ['screen.png'] })
    assert.ok(doc.querySelector('.st-cover.is-icon .st-cover-icon'), 'a screenshot never becomes the cover')
    await show({ hero: 'maps-hero.webp' })
    const art = doc.querySelector('.st-cover.is-art img')
    assert.match(art.getAttribute('src'), /^\/app-assets\/by-id\/7\/static\/maps-hero\.webp$/)
    await act(async () => art.dispatchEvent(event('load')))
    assert.equal(doc.querySelector('.st-cover').dataset.state, 'ready')
    await show({ hero: 'connect-hero.webp' })
    await act(async () => doc.querySelector('.st-cover.is-art img').dispatchEvent(event('error')))
    assert.ok(doc.querySelector('.st-cover.is-icon .st-cover-icon'))
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a long description opens as a few lines and expands into the maker’s own paragraphs and lists', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const show = (id, description) => act(async () => root.render(React.createElement(DetailView, {
    item: { ...item, id, manifest_url: undefined, manifest: { ...item.manifest, store: { tagline: 'Find places.', description } } }, installed: [], storeAppId: 1, onBack() {}, onInstall() {}, token: 't',
  })))
  const desc = () => doc.querySelector('#st-detail-desc')
  try {
    await show('one', 'First part.\n\nThings to do\n- Shake the tree\n- Ring the bell\n\nLast part.')
    assert.equal(desc().textContent, 'First part.')
    await act(async () => doc.querySelector('.st-detail-more').click())
    assert.deepEqual([...desc().children].map(node => node.tagName), ['P', 'P', 'UL', 'P'])
    assert.deepEqual([...desc().querySelectorAll('li')].map(node => node.textContent), ['Shake the tree', 'Ring the bell'])
    await show('two', 'Another app.\n\nWith more to say.')
    assert.equal(desc().textContent, 'Another app.', 'the next app starts folded')
    await show('three', 'Just one line.')
    assert.equal(doc.querySelector('.st-detail-more'), null)
    await show('four', 'Find places.')
    assert.equal(desc(), null, 'a description that only repeats the tagline is not shown twice')
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('a page that refreshes while open shows its description once', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const errors = []
  const oldError = console.error
  console.error = (...args) => { errors.push(args.join(' ')) }
  const listing = { tagline: 'Find places.', description: 'Keep the maps your agent makes.' }
  const show = repositoryUpdate => act(async () => root.render(React.createElement(DetailView, {
    item: { ...item, manifest_url: undefined, manifest: { ...item.manifest, store: listing },
      community: repositoryUpdate ? { repository_update: { commit_sha: '1234567890abcdef' } } : {} },
    installed: [], storeAppId: 1, onBack() {}, onInstall() {}, token: 't',
  })))
  try {
    for (const update of [false, true, false, true, false, true]) await show(update)
    assert.equal(doc.querySelectorAll('.st-detail-desc-wrap').length, 1)
    assert.equal(doc.querySelectorAll('.st-whats-new').length, 1)
    assert.deepEqual(errors.filter(text => /same key/.test(text)), [])
  } finally {
    console.error = oldError
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test("What's new starts folded, keeps the notes and history link, and resets for another app", async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const oldFetch = globalThis.fetch
  globalThis.fetch = async () => ({ ok: true, json: async () => [
    { parents: [{}], commit: { message: 'Improve screenshot proportions', committer: { date: '2026-11-18T10:00:00Z' } } },
  ] })
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const props = { installed: [], onBack() {}, onInstall() {}, token: 't' }
  const show = next => act(async () => root.render(React.createElement(DetailView, { ...props, item: next })))
  try {
    await show({ ...item, id: 'release-notes', manifest_url: 'https://raw.githubusercontent.com/mobius-os/release-notes-fixture/main/mobius.json' })
    let disclosure = doc.querySelector('.st-whats-new')
    assert.ok(disclosure)
    assert.equal(disclosure.open, false)
    assert.match(disclosure.querySelector('summary').textContent, /What.s new in v1\.0\.0/)
    await act(async () => disclosure.querySelector('summary').click())
    assert.equal(disclosure.open, true)
    assert.match(disclosure.querySelector('.st-wn-list').textContent, /Improve screenshot proportions/)
    assert.equal(disclosure.querySelector('.st-wn-all').href, 'https://github.com/mobius-os/release-notes-fixture/commits/main')
    await act(async () => disclosure.querySelector('summary').click())
    assert.equal(disclosure.open, false)
    await act(async () => disclosure.querySelector('summary').click())
    doc.querySelector('.st-scroll.is-detail').scrollTop = 900
    await show({ ...item, id: 'another-app', manifest_url: undefined,
      community: { repository_update: { commit_sha: '1234567890abcdef' } } })
    assert.equal(doc.querySelector('.st-scroll.is-detail').scrollTop, 0, 'a new app opens at its own cover')
    disclosure = doc.querySelector('.st-whats-new')
    assert.equal(disclosure.open, false, 'a new app does not inherit the previous app’s expanded section')
    assert.match(disclosure.querySelector('.st-wn-note').textContent, /1234567/)
    await show({ ...item, id: 'no-notes', manifest_url: undefined })
    assert.equal(doc.querySelector('.st-whats-new'), null, 'no empty dropdown when no release notes are available')
  } finally {
    await act(async () => root.unmount()); globalThis.fetch = oldFetch; restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('screenshot viewers keep keyboard focus inside and return it to the opening screenshot', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const press = async (element, key, shiftKey = false) => {
    const event = new dom.window.KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
    await act(async () => element.dispatchEvent(event))
    return event
  }
  try {
    for (const count of [1, 2]) {
      await act(async () => root.render(React.createElement(DetailView, {
        key: count, item: { ...withPictures, manifest: { ...item.manifest,
          store: { screenshots: Array.from({ length: count }, (_, n) => ({ src: 'screen-' + n + '.png', alt: 'Screen ' + (n + 1) })) } } },
        installed: [], storeAppId: 1, onBack() {}, onInstall() {}, token: 't',
      })))
      const opener = doc.querySelector('.st-shot')
      await act(async () => opener.querySelector('img').dispatchEvent(new dom.window.Event('load')))
      opener.focus()
      await act(async () => opener.click())
      const dialog = doc.querySelector('.st-viewer')
      const close = dialog.querySelector('.st-viewer-close')
      const last = [...dialog.querySelectorAll('button')].at(-1)
      assert.equal(doc.activeElement, close, 'Close is focused on open')
      assert.equal((await press(close, 'Tab', true)).defaultPrevented, true)
      assert.equal(doc.activeElement, last, 'Shift+Tab wraps inside the viewer')
      assert.equal((await press(last, 'Tab')).defaultPrevented, true)
      assert.equal(doc.activeElement, close, 'Tab wraps back to Close')
      if (count > 1) {
        const next = dialog.querySelector('[aria-label="Next screenshot"]')
        next.focus()
        await act(async () => next.click())
        assert.match(dialog.querySelector('.st-viewer-bar').textContent, /2 of 2/)
        assert.equal(doc.activeElement, next, 'changing screenshot does not reset focus')
        await press(next, 'ArrowLeft')
        assert.match(dialog.querySelector('.st-viewer-bar').textContent, /1 of 2/)
        assert.equal(doc.activeElement, next)
        // A mouse click on the image or counter leaves focus on the page body;
        // the arrow keys must still change screenshots.
        next.blur()
        assert.equal(doc.activeElement, doc.body)
        assert.equal((await press(doc.body, 'ArrowRight')).defaultPrevented, true)
        assert.match(dialog.querySelector('.st-viewer-bar').textContent, /2 of 2/)
        next.focus()
      }
      await press(doc.activeElement, 'Escape')
      assert.equal(doc.querySelector('.st-viewer'), null)
      assert.equal(doc.activeElement, opener, 'closing restores the opening screenshot')
    }
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('failed screenshots retry in place in the thumbnail and viewer without losing focus', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const imageEvent = (container, kind) => act(async () =>
    container.querySelector('img').dispatchEvent(new dom.window.Event(kind)))
  try {
    await act(async () => root.render(React.createElement(DetailView, {
      item: { ...withPictures, manifest: { ...item.manifest, store: { screenshots: ['one.png'] } } },
      storeAppId: 1, installed: [], onBack() {}, onInstall() {}, token: 't',
    })))
    const thumb = doc.querySelector('.st-shot')
    const viewer = () => doc.querySelector('.st-viewer')
    assert.equal(thumb.getAttribute('aria-disabled'), 'true')
    await act(async () => thumb.click())
    assert.equal(viewer(), null, 'loading does not open a blank viewer')
    await imageEvent(thumb, 'error')
    assert.equal(thumb.dataset.state, 'failed')
    assert.match(thumb.textContent, /Screenshot couldn’t load.*Try again/s)
    thumb.focus()
    await act(async () => thumb.click())
    assert.equal(thumb.dataset.state, 'loading')
    assert.match(thumb.querySelector('img').src, /one\.png\?image_retry=1$/)
    assert.equal(doc.activeElement, thumb)
    await imageEvent(thumb, 'load')
    assert.equal(thumb.dataset.state, 'ready')
    await act(async () => thumb.click())
    await imageEvent(viewer(), 'error')
    assert.match(viewer().querySelector('[role="status"]').textContent, /couldn’t load/)
    const retry = viewer().querySelector('.st-viewer-retry')
    retry.focus()
    await act(async () => retry.click())
    assert.equal(doc.activeElement, viewer().querySelector('.st-viewer-close'))
    assert.match(viewer().querySelector('img').src, /one\.png\?image_retry=1$/)
    await imageEvent(viewer(), 'load')
    assert.equal(viewer().querySelector('[data-state]').dataset.state, 'ready')
    await act(async () => viewer().querySelector('.st-viewer-close').click())
    assert.equal(viewer(), null)
    assert.equal(doc.activeElement, thumb)
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('retrying a proxied screenshot rechecks the source instead of reusing its failed response', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const calls = []
  const before = globalThis.fetch
  try {
    globalThis.fetch = async (url, options) => {
      calls.push({ source: new URL(url, 'https://store.test').searchParams.get('url'), cache: options.cache })
      return calls.length === 1 ? new Response(null, { status: 503 })
        : new Response('image fixture', { headers: { 'content-type': 'image/png' } })
    }
    await act(async () => root.render(React.createElement(DetailView, {
      item: { ...item, manifest_url: undefined, raw_base: 'https://example.com/sample/',
        manifest: { ...item.manifest, store: { screenshots: ['remote.png'] } } },
      storeAppId: 1, installed: [], onBack() {}, onInstall() {}, token: 't',
    })))
    const thumb = doc.querySelector('.st-shot')
    assert.equal(thumb.dataset.state, 'failed')
    await act(async () => thumb.click())
    assert.deepEqual(calls, [
      { source: 'https://example.com/sample/remote.png', cache: undefined },
      { source: 'https://example.com/sample/remote.png', cache: 'reload' },
    ])
    const loaded = thumb.querySelector('img')
    assert.match(loaded.src, /^blob:/)
    await act(async () => loaded.dispatchEvent(new dom.window.Event('load')))
    assert.equal(thumb.dataset.state, 'ready')
  } finally {
    await act(async () => root.unmount()); globalThis.fetch = before; restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})
