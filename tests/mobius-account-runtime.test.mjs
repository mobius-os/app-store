import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-mobius-account-runtime')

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

const deferred = () => {
  let resolve
  const promise = new Promise(done => { resolve = done })
  return { promise, resolve }
}

async function until(check, description) {
  const deadline = Date.now() + 2000
  while (!check()) {
    assert.ok(Date.now() < deadline, `Timed out waiting for ${description}`)
    await act(async () => { await new Promise(resolve => setImmediate(resolve)) })
  }
}

// A shared listing whose review gate asks this owner for a Möbius account.
const gatedListing = {
  id: 'shared-notes', name: 'Shared Notes', categories: ['Productivity'],
  latest_revision: { id: 'rev-1', manifest_url: 'https://example.test/notes/mobius.json', raw_base: 'https://example.test/notes/' },
  manifest: { id: 'shared-notes', name: 'Shared Notes', version: '1.0.0', description: 'Notes to share.' },
}

// Mounts the whole Store (inside StrictMode with `account.strict`, and with
// `account.storage` as the app's own storage). `account` is the Möbius account (and GitHub
// connection, installed apps and the listing's review state) the platform
// reports right now; a test may change it between reads. Each response is what
// the platform said when the request arrived, even if the test holds it open
// with `account.hold` (identity), `account.holdListing` (the next listing read)
// or `account.holdSpotlight`. `account.identityFailures` fails that many
// identity reads. `account.listings` answers other listings read by id: a row,
// or `{ status, detail }` for a refusal.
async function mountStore(account) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.test/' })
  const keys = ['window', 'document', 'HTMLElement', 'ResizeObserver', 'fetch', 'IS_REACT_ACT_ENVIRONMENT']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  const posted = []
  const reads = []
  let visibility = 'visible'
  Object.defineProperty(dom.window.document, 'visibilityState', { get: () => visibility })
  Object.defineProperty(dom.window.document, 'hidden', { get: () => visibility === 'hidden' })
  Object.defineProperty(dom.window, 'parent', {
    value: { postMessage: (message, origin) => posted.push({ message, origin }) },
  })
  // The shell's history owns each detail page as soon as it opens.
  const nav = {
    location: null,
    setLocation() {},
    open: () => ({ outcome: Promise.resolve({ status: 'owned' }), close() {} }),
  }
  dom.window.mobius = { signal() {}, nav, ...(account.storage ? { storage: account.storage } : {}) }
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (url, options = {}) => {
      const path = String(url)
      const listingRow = () => ({
        ...gatedListing, review_eligibility: account.eligibility, has_verified_install: !!account.verified,
      })
      if (path === '/api/apps/') return json(account.installed || [])
      if (path === '/api/apps/uninstalled') return json([])
      if (path === '/api/community/identity') {
        reads.push(path)
        if (account.identityFailures > 0) {
          account.identityFailures -= 1
          return json({ detail: 'The account service is unavailable.' }, 503)
        }
        const identity = { linked: account.linked, issuer: 'iss', subject: 'owner', instance_id: 'inst' }
        if (account.hold) await account.hold.promise
        return json(identity)
      }
      if (path.startsWith('/api/community/publications?')) {
        reads.push('/api/community/publications')
        return json({ items: [], viewer: account.handle ? { handle: account.handle } : null })
      }
      if (path === '/api/community/github-status') {
        reads.push(path)
        return json({ connected: account.github !== false, login: 'example-dev' })
      }
      if (path === '/api/community/editorial/spotlight') {
        if (account.holdSpotlight) await account.holdSpotlight.promise
        return json({}, 404)
      }
      if (path.startsWith('/api/community/apps?')) return json({ items: [listingRow()] })
      if (path === `/api/community/apps/${gatedListing.id}/revisions/rev-1/installs` && options.method === 'POST') {
        reads.push('receipt')
        account.eligibility = 'eligible'
        account.verified = true
        return json({ recorded: true })
      }
      if (path === `/api/community/apps/${gatedListing.id}`) {
        reads.push(path)
        const row = listingRow()
        const hold = account.holdListing
        account.holdListing = null
        if (hold) await hold.promise
        return json(row)
      }
      if (path === `/api/community/apps/${gatedListing.id}/reviews`) return json({ items: [] })
      const listingId = path.match(/^\/api\/community\/apps\/([^/?]+)$/)?.[1]
      const listing = account.listings?.[listingId]
      if (listing) {
        reads.push(path)
        return listing.status ? json({ detail: listing.detail }, listing.status) : json(listing)
      }
      return json({}, 404)
    },
  })
  const root = createRoot(dom.window.document.getElementById('root'))
  const { default: App } = await appModule()
  const app = React.createElement(App, { appId: 999, token: 'tok' })
  await act(async () => root.render(account.strict ? React.createElement(React.StrictMode, null, app) : app))
  const doc = dom.window.document
  const setVisibility = async (state) => {
    visibility = state
    await act(async () => doc.dispatchEvent(new dom.window.Event('visibilitychange')))
  }
  return {
    doc, posted, reads,
    signInButtons: () => [...doc.querySelectorAll('button')].filter(button => button.textContent === 'Sign in to Möbius'),
    canRate: () => doc.querySelector('[aria-label="5 stars"]')?.disabled === false,
    // Lets every settled response commit, so a late one has had its chance.
    async settle() {
      for (let turn = 0; turn < 10; turn += 1) {
        await act(async () => { await new Promise(resolve => setImmediate(resolve)) })
      }
    },
    // The shell hides the Store's frame while Settings is open and shows it
    // again on the way back; the frame sees only visibilitychange, no focus.
    async leaveForSettings() { await setVisibility('hidden') },
    async returnToStore() { await setVisibility('visible') },
    async focusWindow() {
      await act(async () => dom.window.dispatchEvent(new dom.window.Event('focus')))
    },
    async close() {
      await act(async () => root.unmount())
      dom.window.close()
      Object.assign(globalThis, old)
    },
  }
}

// Publishing lives in Library's Your apps tab.
async function openPublish(account) {
  const view = await mountStore(account)
  await act(async () => view.doc.querySelector('#st-tab-library').click())
  await until(() => view.doc.querySelector('#st-libtab-yours'), 'the Your apps tab')
  await act(async () => view.doc.querySelector('#st-libtab-yours').click())
  return view
}

// Shared listings show in the Apps tab.
async function openSharedListing(view) {
  const tab = [...view.doc.querySelectorAll('button.st-tab')].find(button => button.textContent.startsWith('Apps'))
  await act(async () => tab.click())
  await until(() => view.doc.querySelector('[aria-label="Shared Notes — open details"]'), 'the shared listing')
  await act(async () => view.doc.querySelector('[aria-label="Shared Notes — open details"]').click())
}

test('publishing sends a signed-out owner to Settings › Accounts › Möbius', async () => {
  const view = await openPublish({ linked: false, handle: '' })
  try {
    assert.match(view.doc.body.textContent, /Sign in to your Möbius account in Settings to publish an app\./)
    assert.doesNotMatch(view.doc.body.textContent, /Möbius · You/)

    const signIn = view.signInButtons()
    assert.equal(signIn.length, 1, 'the remaining account notice offers sign-in')
    for (const button of signIn) await act(async () => button.click())
    assert.deepEqual(view.posted, [
      { message: { type: 'moebius:open-settings', section: 'mobius-account' }, origin: 'https://store.test' },
    ])
    assert.equal(view.doc.querySelector('#st-libtab-yours').getAttribute('aria-selected'), 'true',
      'the Store stays on Your apps instead of opening another listing')
  } finally {
    await view.close()
  }
})

test('coming back from Settings after signing in to Möbius clears the Publish prompt without a reload', async () => {
  const account = { linked: false, handle: '' }
  const view = await openPublish(account)
  try {
    assert.equal(view.signInButtons().length, 1)
    await view.leaveForSettings()
    account.linked = true
    account.handle = 'example'
    await view.returnToStore()
    assert.equal(view.signInButtons().length, 0, 'the sign-in prompt is gone')
    assert.doesNotMatch(view.doc.body.textContent, /Sign in to your Möbius account/)
    assert.doesNotMatch(view.doc.body.textContent, /Publishing as/)

    // Signed in with a handle: returning again reads nothing more.
    const settled = view.reads.length
    await view.leaveForSettings()
    await view.returnToStore()
    await view.focusWindow()
    assert.equal(view.reads.length, settled)
  } finally {
    await view.close()
  }
})

test('a return while the Möbius account is still being read does not read it again', async () => {
  const account = { linked: false, handle: '' }
  const view = await openPublish(account)
  try {
    account.hold = deferred()
    account.linked = true
    account.handle = 'example'
    const before = view.reads.filter(path => path === '/api/community/identity').length
    await view.leaveForSettings()
    await view.returnToStore()
    await view.focusWindow()
    await view.focusWindow()
    assert.equal(view.reads.filter(path => path === '/api/community/identity').length, before + 1)
    await act(async () => account.hold.resolve())
    await until(() => view.signInButtons().length === 0, 'the sign-in prompt to clear')
  } finally {
    await view.close()
  }
})

test('coming back from connecting GitHub re-reads the connection on Publish', async () => {
  const account = { linked: true, handle: 'example', github: false }
  const view = await openPublish(account)
  try {
    const githubReads = () => view.reads.filter(path => path === '/api/community/github-status').length
    const before = githubReads()
    account.github = true
    await view.leaveForSettings()
    await view.returnToStore()
    assert.equal(githubReads(), before + 1)
    await until(() => !view.doc.querySelector('.st-publish-setup'), 'GitHub to read as connected')
  } finally {
    await view.close()
  }
})

test('coming back from Settings re-reads a detail page review gate that asked for sign-in', async () => {
  const account = { linked: false, handle: '', eligibility: 'account_required' }
  const view = await mountStore(account)
  try {
    await openSharedListing(view)
    await until(() => view.signInButtons().length === 1, 'the review gate')
    assert.match(view.doc.body.textContent, /Sign in to your Möbius account in Settings to rate or review this app\./)
    await act(async () => view.signInButtons()[0].click())
    assert.deepEqual(view.posted.at(-1)?.message, { type: 'moebius:open-settings', section: 'mobius-account' })

    await view.leaveForSettings()
    account.linked = true
    account.handle = 'example'
    account.eligibility = 'install_required'
    await view.returnToStore()
    await until(() => view.signInButtons().length === 0, 'the review gate to update')
    assert.match(view.doc.body.textContent, /Install this app to leave verified feedback\./)
    assert.ok(view.reads.includes(`/api/community/apps/${gatedListing.id}`))
  } finally {
    await view.close()
  }
})

async function openSharedNotes(view) {
  await openSharedListing(view)
  await until(() => view.signInButtons().length === 1, 'the review gate')
}

test('a failed account check after signing in keeps the review gate retrying instead of asking for an install', async () => {
  const account = { linked: false, handle: '', eligibility: 'account_required' }
  const view = await mountStore(account)
  try {
    await openSharedNotes(view)
    await view.leaveForSettings()
    account.linked = true
    account.handle = 'example'
    account.eligibility = 'eligible'
    account.identityFailures = 1
    await view.returnToStore()
    await until(() => /couldn’t be checked/.test(view.doc.body.textContent), 'the failed account check')
    assert.equal(view.canRate(), false)
    assert.equal(view.signInButtons().length, 1, 'the gate still offers Settings')
    assert.doesNotMatch(view.doc.body.textContent, /Install this app to leave verified feedback\./)

    const identityReads = () => view.reads.filter(path => path === '/api/community/identity').length
    const before = identityReads()
    await view.leaveForSettings()
    await view.returnToStore()
    assert.equal(identityReads(), before + 1, 'the next return checks the account again')
    await until(() => view.canRate(), 'stars to open once the account reads as signed in')
    assert.equal(view.signInButtons().length, 0)
  } finally {
    await view.close()
  }
})

test('a listing read issued before the install receipt cannot undo the eligibility the receipt confirmed', async () => {
  const account = {
    linked: false, handle: '', eligibility: 'account_required',
    installed: [{
      id: 7, slug: 'shared-notes', name: 'Shared Notes', updated_at: '2026-11-01T00:00:00Z',
      source_manifest: { url: gatedListing.latest_revision.manifest_url, id: 'shared-notes' },
    }],
  }
  const view = await mountStore(account)
  try {
    await openSharedNotes(view)
    await view.leaveForSettings()
    account.linked = true
    account.handle = 'example'
    account.eligibility = 'install_required'
    const olderRead = deferred()
    account.holdListing = olderRead
    await view.returnToStore()
    // The return's listing read answered install_required and is still open;
    // the signed-in account sends the receipt, whose own read says eligible.
    await until(() => view.reads.includes('receipt') && view.canRate(), 'the receipt to open the stars')
    await act(async () => olderRead.resolve())
    await view.settle()
    assert.equal(view.canRate(), true, 'the older install_required answer is dropped')
    assert.doesNotMatch(view.doc.body.textContent, /Install this app to leave verified feedback\./)
    assert.equal(view.reads.filter(path => path === 'receipt').length, 1)
  } finally {
    await view.close()
  }
})

test('a slow startup read cannot restore the signed-out account after a sign-in refresh', async () => {
  const account = { linked: false, handle: '', holdSpotlight: deferred() }
  const view = await openPublish(account)
  try {
    await until(() => view.signInButtons().length === 1, 'the signed-out Publish prompt')
    await view.leaveForSettings()
    account.linked = true
    account.handle = 'example'
    await view.returnToStore()
    await until(() => view.signInButtons().length === 0, 'the sign-in refresh')
    await act(async () => account.holdSpotlight.resolve())
    await view.settle()
    assert.equal(view.signInButtons().length, 0, 'the startup snapshot does not sign the owner out again')
    assert.doesNotMatch(view.doc.body.textContent, /Publishing as/)
  } finally {
    await view.close()
  }
})


test('signed-in Your apps keeps account-return state without displaying the removed header', async () => {
  const view = await openPublish({ linked: true, handle: 'example' })
  try {
    await view.settle()
    assert.equal(view.doc.querySelector('#st-libtab-yours').getAttribute('aria-selected'), 'true')
    assert.equal(view.doc.querySelector('.st-publish-heading.is-home'), null)
    assert.doesNotMatch(view.doc.body.textContent, /Publishing as|Open contributions/)
    assert.equal(view.signInButtons().length, 0)
    const settled = view.reads.length
    await view.leaveForSettings()
    await view.returnToStore()
    await view.focusWindow()
    assert.equal(view.reads.length, settled, 'a signed-in account with a handle needs no repeated identity reads')
  } finally {
    await view.close()
  }
})

test('saving an app for later writes storage and shows its toast once, even when React replays the update', async () => {
  const sets = []
  const storage = { get: async () => [], set: async (key, value) => { sets.push([key, value]) } }
  const view = await mountStore({ linked: true, handle: 'example', strict: true, storage })
  try {
    await openSharedListing(view)
    await until(() => view.doc.querySelector('[aria-label="Save for later"]'), 'the Save for later button')
    await act(async () => view.doc.querySelector('[aria-label="Save for later"]').click())
    assert.deepEqual(sets, [['saved.json', ['community:shared-notes']]])
    assert.equal(view.doc.querySelector('.st-toast-msg')?.textContent, 'Saved for later · find it in Library')

    await act(async () => view.doc.querySelector('[aria-label="Remove from saved"]').click())
    assert.deepEqual(sets.at(-1), ['saved.json', []])
    assert.equal(sets.length, 2)
    assert.equal(view.doc.querySelector('.st-toast-msg')?.textContent, 'Removed from Saved')
  } finally {
    await view.close()
  }
})

test('saving for later keeps an app another device saved since this Store read the list', async () => {
  let stored = { value: ['community:elsewhere'], version: '"v1"' }
  const writes = []
  const storage = {
    get: async () => ['community:elsewhere'],
    set: async () => { throw new Error('Saved is never written blindly') },
    getWithVersion: async () => ({ value: stored.value, version: stored.version }),
    durableWrite: async (path, value, opts) => {
      writes.push([path, value, opts.ifMatch])
      if (opts.ifMatch !== stored.version) throw Object.assign(new Error('412'), { code: 'conflict' })
      stored = { value, version: `"v${writes.length + 1}"` }
      return { durability: 'synced', version: stored.version }
    },
  }
  const view = await mountStore({ linked: true, handle: 'example', strict: true, storage })
  try {
    await openSharedListing(view)
    await until(() => view.doc.querySelector('[aria-label="Save for later"]'), 'the Save for later button')
    // Another device saves an app after this Store's first read.
    stored = { value: ['community:phone', 'community:elsewhere'], version: '"v9"' }
    await act(async () => view.doc.querySelector('[aria-label="Save for later"]').click())
    await until(() => writes.length === 1, 'the version-checked write')
    assert.deepEqual(writes[0], ['saved.json', ['community:shared-notes', 'community:phone', 'community:elsewhere'], '"v9"'])
  } finally {
    await view.close()
  }
})

// Library › Saved with these saved ids; the community window lists only
// Shared Notes, so every other saved listing is read by id.
async function openSaved(savedIds, listings) {
  const sets = []
  const storage = { get: async () => savedIds, set: async (key, value) => { sets.push([key, value]) } }
  const view = await mountStore({ linked: true, handle: 'example', storage, listings })
  await act(async () => view.doc.querySelector('#st-tab-library').click())
  await until(() => view.doc.querySelector('#st-libtab-saved'), 'the Saved tab')
  await act(async () => view.doc.querySelector('#st-libtab-saved').click())
  const pane = () => view.doc.querySelector('.st-libpane.is-saved')
  return {
    view, sets, pane,
    names: () => [...(pane()?.querySelectorAll('[aria-label$=" — open details"]') || [])]
      .map(node => node.getAttribute('aria-label').replace(' — open details', '')),
  }
}

const olderTool = {
  ...gatedListing, id: 'older-tool', name: 'Older Tool',
  latest_revision: { id: 'rev-2', manifest_url: 'https://example.test/older/mobius.json', raw_base: 'https://example.test/older/' },
  manifest: { id: 'older-tool', name: 'Older Tool', version: '1.0.0', description: 'An older tool.' },
}

test('Saved shows and counts every saved app whose listing resolves, reading ones outside the loaded window', async () => {
  const saved = await openSaved(
    ['community:shared-notes', 'community:older-tool', 'community:withdrawn', 'community:flaky'],
    { 'older-tool': olderTool, withdrawn: { status: 404, detail: 'App not found.' }, flaky: { status: 503, detail: 'Unavailable.' } },
  )
  try {
    await until(() => saved.names().length === 2, 'both resolvable saved apps')
    await saved.view.settle()
    assert.deepEqual(saved.names(), ['Shared Notes', 'Older Tool'])
    assert.doesNotMatch(saved.pane().textContent, /Finding your saved apps/)
    assert.deepEqual(saved.sets, [], 'unlisted and unreadable saved ids stay saved')
  } finally {
    await saved.view.close()
  }
})

test('a saved listing that is gone is not counted, so Saved does not wait for it forever', async () => {
  const saved = await openSaved(['community:withdrawn'], { withdrawn: { status: 404, detail: 'App not found.' } })
  try {
    await until(() => /Nothing saved yet/.test(saved.pane()?.textContent || ''), 'the empty Saved list')
    assert.deepEqual(saved.names(), [])
    assert.deepEqual(saved.sets, [])
  } finally {
    await saved.view.close()
  }
})

test('a saved listing that cannot be read right now says so instead of claiming nothing is saved', async () => {
  const saved = await openSaved(['community:flaky'], { flaky: { status: 503, detail: 'Unavailable.' } })
  try {
    await until(() => /Saved apps could not load/.test(saved.pane()?.textContent || ''), 'the could-not-load note')
    assert.deepEqual(saved.sets, [], 'a failed read never drops the saved id')
  } finally {
    await saved.view.close()
  }
})
