import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-private-sharing')
const builds = {}
function bundle(input, name) {
  builds[name] ||= (async () => {
    const require = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
    const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href)
    await mkdir(buildDir, { recursive: true })
    const build = await rolldown({ input: join(here, '..', input), platform: 'node', tsconfig: false,
      external: ['react', 'react/jsx-runtime'],
      resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
      transform: { jsx: 'react-jsx' } })
    const output = join(buildDir, `${name}.mjs`)
    await build.write({ file: output, format: 'es' }); await build.close()
    return import(pathToFileURL(output).href)
  })()
  return builds[name]
}
test.after(() => rm(buildDir, { recursive: true, force: true }))

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
const settle = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 15)) })
const DAY = 86_400_000
const ago = days => new Date(Date.now() - days * DAY).toISOString()

function useDom() {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.test/' })
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT', 'fetch', 'ResizeObserver']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  const storage = new Map()
  const posted = []
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
  dom.window.ResizeObserver = globalThis.ResizeObserver
  dom.window.HTMLElement.prototype.scrollIntoView = () => {}
  Object.defineProperty(dom.window, 'parent', { value: { postMessage: message => posted.push(message) } })
  dom.window.mobius = {
    signal() {},
    nav: { location: null, setLocation() {}, open: () => ({ outcome: Promise.resolve({ status: 'owned' }), close() {} }) },
    storage: {
      get: async key => (storage.has(key) ? structuredClone(storage.get(key)) : null),
      set: async (key, value) => { storage.set(key, structuredClone(value)) },
    },
  }
  dom.window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
  return { dom, doc: dom.window.document, storage, posted, restore() { Object.assign(globalThis, old); dom.window.close() } }
}
// React DOM is loaded only once a document exists, so it listens for real
// typing (it checks for input-event support when it loads).
const createRoot = async container => (await import('react-dom/client')).createRoot(container)

const buttons = (root, label) => [...root.querySelectorAll('button')].filter(button => button.textContent.trim() === label)
const button = (root, label) => buttons(root, label)[0]
const click = node => act(async () => { node.click() })

// ── Invites list ────────────────────────────────────────────────────────────

const invite = (id, extra = {}) => ({
  id, repository: `maya-dev/app-${id}`, from: { login: 'maya-dev', avatarUrl: '' },
  appName: `App ${id}`, summary: 'Split costs on group trips.', invitedAt: ago(2), expired: false, ...extra,
})

test('Shared lists pending and expired invites, with one primary Accept and the same answers on every invite', async () => {
  const { PrivateInvitesPanel } = await bundle('ui/PrivateInvites.jsx', 'invites')
  const { doc, restore } = useDom()
  const root = await createRoot(doc.getElementById('root'))
  const calls = []
  try {
    await act(async () => root.render(React.createElement(PrivateInvitesPanel, {
      invites: [invite('1'), invite('2'), invite('3', { expired: true, from: { login: 'jonas-k' } })],
      pendingInstalls: [], privateAccess: true, busyId: null,
      onAccept: item => calls.push(['accept', item.id]), onDecline: item => calls.push(['decline', item.id]),
      onGet() {}, onLeave() {}, onOpenGithubSettings() {},
    })))
    const rows = [...doc.querySelectorAll('[data-private-invite]')]
    assert.equal(rows.length, 3)
    assert.match(rows[0].textContent, /From @maya-dev · 2 days ago/)
    assert.equal(doc.querySelectorAll('.st-btn-primary').length, 1, 'at most one primary button on the screen')
    assert.ok(rows[0].querySelector('.st-btn-primary'), 'the first invite gets the primary Accept')
    assert.equal(rows[1].querySelector('.st-btn-primary'), null)
    assert.ok(button(rows[1], 'Accept'), 'later invites offer the same answer')
    assert.match(rows[2].textContent, /From @jonas-k · expired/)
    assert.match(rows[2].textContent, /Ask @jonas-k to invite you again/)
    assert.equal(button(rows[2], 'Accept'), undefined, 'an expired invite cannot be accepted')
    await click(rows[0].querySelector('.st-btn-primary'))
    await click(button(rows[1], 'Decline'))
    await click(button(rows[2], 'Dismiss'))
    assert.deepEqual(calls, [['accept', '1'], ['decline', '2'], ['decline', '3']])
  } finally {
    await act(async () => root.unmount())
    restore()
  }
})

test('Invites explains private GitHub access when it is missing, and an accepted app waits with Get and Leave', async () => {
  const { PrivateInvitesPanel } = await bundle('ui/PrivateInvites.jsx', 'invites')
  const { doc, restore } = useDom()
  const root = await createRoot(doc.getElementById('root'))
  const calls = []
  try {
    const entry = { repository: 'maya-dev/mobius-trip', manifestUrl: 'https://raw.githubusercontent.com/maya-dev/mobius-trip/main/mobius.json', appName: 'Trip Splitter', from: { login: 'maya-dev' } }
    await act(async () => root.render(React.createElement(PrivateInvitesPanel, {
      invites: [invite('1')], pendingInstalls: [entry], privateAccess: false, busyId: null,
      onAccept() {}, onDecline() {}, onGet: item => calls.push(['get', item.repository]),
      onLeave: item => calls.push(['leave', item.repository]), onOpenGithubSettings: () => calls.push(['settings']),
    })))
    assert.match(doc.body.textContent, /Turn on private GitHub access to see invites/)
    const accepted = doc.querySelector('[data-private-accepted]')
    assert.match(accepted.textContent, /From @maya-dev · accepted/)
    assert.ok(accepted.querySelector('.st-btn-primary'), 'the accepted app takes the one primary button')
    assert.equal(doc.querySelectorAll('.st-btn-primary').length, 1)
    await click(accepted.querySelector('.st-btn-primary'))
    await click(button(accepted, 'Leave'))
    await click(button(doc, 'Open GitHub settings'))
    assert.deepEqual(calls, [['get', 'maya-dev/mobius-trip'], ['leave', 'maya-dev/mobius-trip'], ['settings']])
  } finally {
    await act(async () => root.unmount())
    restore()
  }
})

// ── Share privately sheet ───────────────────────────────────────────────────

function shareActions(failures = {}) {
  const calls = []
  const act = name => async (...args) => {
    calls.push([name, ...args])
    const failure = failures[name]
    if (failure) throw Object.assign(new Error(failure.message || 'failed'), failure)
    return null
  }
  return { calls, actions: { share: act('share'), invite: act('invite'), remove: act('remove'), stop: act('stop') } }
}

async function renderShareSheet(props) {
  const { PrivateShareSheet } = await bundle('ui/PrivateShareSheet.jsx', 'share-sheet')
  const env = useDom()
  const root = await createRoot(env.doc.getElementById('root'))
  const toasts = []
  let changed = 0
  let closed = 0
  const render = extra => act(async () => root.render(React.createElement(PrivateShareSheet, {
    app: { id: 5, name: 'Budget Buddy' }, share: null,
    github: { connected: true, login: 'sam-sharer', privateAccess: true },
    onChanged: () => { changed += 1 }, onToast: message => toasts.push(message),
    onOpenGithubSettings() {}, onClose: () => { closed += 1 }, ...props, ...extra,
  })))
  await render()
  const type = value => act(async () => {
    const input = env.doc.querySelector('input[aria-label="GitHub username"]')
    const setter = Object.getOwnPropertyDescriptor(env.dom.window.HTMLInputElement.prototype, 'value').set
    setter.call(input, value)
    input.dispatchEvent(new env.dom.window.Event('input', { bubbles: true }))
  })
  const submit = () => act(async () => {
    env.doc.querySelector('.st-pv-field').dispatchEvent(new env.dom.window.Event('submit', { bubbles: true, cancelable: true }))
  })
  return {
    ...env, root, toasts, render, type, submit,
    get changed() { return changed }, get closed() { return closed },
    async done() { await act(async () => root.unmount()); env.restore() },
  }
}

test('the first invite creates the private copy, then invites; later invites only invite', async () => {
  const { calls, actions } = shareActions()
  const sheet = await renderShareSheet({ actions })
  try {
    const invite = button(sheet.doc, 'Invite')
    assert.equal(invite.disabled, true, 'nothing to invite yet')
    await sheet.type('@lena-codes')
    assert.equal(invite.disabled, false)
    await sheet.submit()
    assert.deepEqual(calls, [['share', 5], ['invite', 5, 'lena-codes']])
    assert.deepEqual(sheet.toasts, ['Invited @lena-codes · they’ll see it in Library › Shared'])
    assert.ok(sheet.changed > 0, 'the Store re-reads the share')
    assert.equal(sheet.doc.querySelector('input').value, '', 'the field clears for the next person')

    calls.length = 0
    await sheet.render({ share: { appId: '5', hasUnsentChanges: false, people: [] } })
    await sheet.type('sara-p')
    await sheet.submit()
    assert.deepEqual(calls, [['invite', 5, 'sara-p']])
  } finally {
    await sheet.done()
  }
})

test('people rows offer Remove, Cancel or Invite again; Send update only with unsent changes; Stop asks first', async () => {
  const { calls, actions } = shareActions()
  const share = {
    appId: '5', hasUnsentChanges: true,
    people: [
      { login: 'maya-dev', avatarUrl: '', status: 'joined', invitedAt: ago(6) },
      { login: 'jonas-k', avatarUrl: '', status: 'invited', invitedAt: ago(2) },
      { login: 'sara-p', avatarUrl: '', status: 'expired', invitedAt: ago(9) },
    ],
  }
  const sheet = await renderShareSheet({ actions, share })
  try {
    const people = [...sheet.doc.querySelectorAll('.st-pv-person')]
    assert.deepEqual(people.map(row => row.querySelector('.st-pv-status').textContent), ['Joined', 'Invited · expires in 5 days', 'Invite expired'])
    assert.deepEqual(people.map(row => row.querySelector('.st-lib-go').textContent), ['Remove', 'Cancel', 'Invite again'])
    assert.equal(sheet.doc.querySelectorAll('.st-btn-primary').length, 1, 'Invite is the only filled button')
    await click(people[0].querySelector('.st-lib-go'))
    await click(people[1].querySelector('.st-lib-go'))
    await click(people[2].querySelector('.st-lib-go'))
    await click(sheet.doc.querySelector('[aria-label="Send update"]'))
    assert.deepEqual(calls, [['remove', 5, 'maya-dev'], ['remove', 5, 'jonas-k'], ['invite', 5, 'sara-p'], ['share', 5]])
    assert.deepEqual(sheet.toasts, ['@maya-dev removed', 'Invite cancelled', 'Invited @sara-p again', 'Update sent · they’ll see it in Updates'])

    await click(sheet.doc.querySelector('[aria-label="Stop sharing"]'))
    assert.equal(calls.length, 4, 'Stop asks before removing everyone')
    assert.match(sheet.doc.body.textContent, /Stop sharing Budget Buddy\?/)
    await click(button(sheet.doc, 'Stop sharing'))
    assert.deepEqual(calls.at(-1), ['stop', 5])
    assert.equal(sheet.closed, 1)

    await sheet.render({ share: { ...share, hasUnsentChanges: false } })
    assert.equal(sheet.doc.querySelector('[aria-label="Send update"]'), null)
  } finally {
    await sheet.done()
  }
})

test('share errors read by code, with problems listed and GitHub settings where they help', async () => {
  const cases = [
    [{ share: { code: 'github_private_access_required' } }, /private GitHub repositories/, true],
    [{ share: { code: 'app_published_publicly' } }, /already public in the Store/, false],
    [{ share: { code: 'no_accepted_commit' } }, /no finished version/, false],
    [{ share: { code: 'publication_check_failed', problems: ['License: choose one', 'Icon: add one'] } }, /can’t be shared until/, false],
    [{ invite: { code: 'github_user_not_found', status: 404 } }, /no GitHub account called @ghost-user/, false],
    [{ invite: { code: 'cannot_invite_self' } }, /your own GitHub account/, false],
  ]
  for (const [failures, message, settings] of cases) {
    const { actions } = shareActions(failures)
    const sheet = await renderShareSheet({ actions })
    try {
      await sheet.type('ghost-user')
      await sheet.submit()
      const alert = sheet.doc.querySelector('[role="alert"]')
      assert.match(alert.textContent, message)
      assert.equal(!!button(alert, 'Open GitHub settings'), settings, `settings link for ${Object.values(failures)[0].code}`)
      if (failures.share?.problems) {
        assert.deepEqual([...alert.querySelectorAll('li')].map(item => item.textContent), failures.share.problems)
      }
      assert.deepEqual(sheet.toasts, [])
    } finally {
      await sheet.done()
    }
  }
})

test('without private GitHub access the sheet points to Settings and cannot invite', async () => {
  const { actions } = shareActions()
  const sheet = await renderShareSheet({ actions, github: { connected: true, login: 'sam-sharer', privateAccess: false } })
  try {
    assert.match(sheet.doc.body.textContent, /Turn on private GitHub access/)
    assert.equal(sheet.doc.querySelector('input').disabled, true)
    assert.equal(button(sheet.doc, 'Invite').disabled, true)
  } finally {
    await sheet.done()
  }
})

// ── The whole Store ─────────────────────────────────────────────────────────

const tripRow = {
  id: 21, slug: 'trip-splitter', name: 'Trip Splitter', version: '0.3.0', description: 'Split costs on group trips.',
  manifest_url: 'https://raw.githubusercontent.com/maya-dev/mobius-trip/main#manifest-id=trip-splitter',
  source_manifest: { id: 'trip-splitter', url: 'https://raw.githubusercontent.com/maya-dev/mobius-trip/main/mobius.json' },
}
const preview = {
  manifest: { id: 'plant-diary', name: 'Plant Diary', version: '0.2.0' },
  capability_digest: 'd'.repeat(64), capability_contract: { schema: 1 }, capability_diff: { unknown_previous: true, added: [], removed: [], changed: [] },
  access_rows: [{ id: 'storage', title: 'Its own saved data', text: 'Keeps its own saved data.', level: 'write' }], installed_access_rows: [],
}

// `platform` answers the private-sharing routes (null: this Möbius has none).
async function mountStore(env, platform) {
  const requests = []
  globalThis.fetch = async (url, options = {}) => {
    const path = String(url)
    const method = options.method || 'GET'
    requests.push([method, path, options.body ? JSON.parse(options.body) : undefined])
    if (path === '/api/auth/providers/status') return json({ codex: { configured: true } })
    // Without `githubStatus`, a Möbius from before store_confirm: it names no capabilities.
    if (path === '/api/community/github-status') {
      const answer = platform?.githubStatus || { connected: true, login: 'owner' }
      return typeof answer === 'function' ? answer() : json(answer)
    }
    if (path === '/api/apps/') return json(platform?.installed || [])
    if (path.startsWith('/api/private-')) {
      const answer = platform?.routes?.(method, path)
      if (answer) return answer
      return json({ detail: 'Not Found' }, 404)
    }
    if (/^\/api\/apps\/\d+\/update-check/.test(path) && platform?.updateCheck) return platform.updateCheck(path)
    if (path === '/api/apps/preview') return json(preview)
    if (path === '/api/apps/install') return json({ id: 30, slug: 'plant-diary', name: 'Plant Diary', version: '0.2.0', mode: 'install' })
    return json({}, 404)
  }
  const { default: App } = await bundle('index.jsx', 'store')
  const root = await createRoot(env.doc.getElementById('root'))
  await act(async () => root.render(React.createElement(App, { appId: 999, token: 'tok' })))
  await settle()
  // A restored place may already be in Library; its tab would go back to Apps.
  if (!libraryTabs(env.doc).length) await click(env.doc.querySelector('#st-tab-library'))
  await settle()
  return { root, requests }
}
const libraryTabs = doc => [...doc.querySelectorAll('[role="tablist"][aria-label="Library"] [role="tab"]')].map(tab => tab.dataset.libraryTab)
const invitesCount = doc => doc.querySelector('[data-library-tab="invites"] .st-libtab-count')?.textContent || null
async function search(env, text) {
  await click(env.doc.querySelector('#st-tab-browse'))
  const input = env.doc.querySelector('#st-catalog-search')
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(env.dom.window.HTMLInputElement.prototype, 'value').set
    setter.call(input, text)
    input.dispatchEvent(new env.dom.window.Event('input', { bubbles: true }))
  })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)) })
  return env.doc.querySelector('.st-scroll').textContent
}
// Coming back to the Store a while later re-reads invites and shared apps.
async function returnLater(env) {
  const realNow = Date.now
  Date.now = () => realNow() + 120_000
  try {
    await act(async () => { env.dom.window.dispatchEvent(new env.dom.window.Event('focus')) })
    await settle()
  } finally {
    Date.now = realNow
  }
}

test('Shared shows both directions on one page; sent invites are read only once it opens, stay on one line per app until opened, and can refresh', async () => {
  const env = useDom()
  let store
  let replyStatus = 200
  const invites = [
    { login: 'closed', status: 'closed', invited_at: ago(5) },
    { login: 'pending', status: 'invited', invited_at: ago(0) },
    { login: 'joined', status: 'joined', invited_at: ago(1) },
    { login: 'expired', status: 'expired', invited_at: ago(8) },
  ]
  try {
    store = await mountStore(env, {
      installed: [{ id: 16, slug: 'pocket-list', name: 'Pocket List', version: '0.1.0' }],
      routes(method, path) {
        if (path === '/api/private-invites') return json({ invites: [] })
        if (path === '/api/private-invites/received') return json({ apps: [] })
        if (path === '/api/private-shares') return replyStatus === 200
          ? json({ github: { connected: true, private_access: true }, shares: [
              { app_id: 17, app_name: 'Old Notes', sent_invites: [{ login: 'pending', status: 'joined', invited_at: ago(30) }] },
              { app_id: 16, app_name: 'Pocket List', sent_invites: invites },
            ] })
          : json({ detail: 'GitHub unavailable' }, replyStatus)
      },
    })
    const sentReads = () => store.requests.filter(([, path]) => path === '/api/private-shares').length
    assert.equal(sentReads(), 0)
    await click(env.doc.querySelector('[data-library-tab="invites"]'))
    await settle()
    assert.equal(sentReads(), 1)
    assert.equal(env.doc.querySelector('#st-pv-received'), null, 'with no invites received, that section is left out')
    assert.match(env.doc.querySelector('#st-pv-sent').textContent, /Shared by you/)
    const list = env.doc.querySelector('[aria-label="Sent invitations"]')
    const groups = [...list.querySelectorAll('[role="listitem"]')]
    assert.deepEqual(groups.map(group => group.querySelector('.st-pv-sentapp .st-pv-copy').textContent),
      ['Pocket List1 of 4 accepted', 'Old Notes1 of 1 accepted'], 'each app is named once, the last one shared first')
    assert.equal(list.querySelector('.st-pv-sentperson'), null, 'people stay folded away until an app is opened')
    assert.doesNotMatch(env.doc.body.textContent, /doesn’t mean it was declined/)
    for (const group of groups) await click(group.querySelector('.st-pv-sentapp'))
    assert.equal(groups[0].querySelector('.st-pv-sentapp').getAttribute('aria-expanded'), 'true')
    const statuses = () => [...groups[0].querySelectorAll('.st-pv-status')].map(status => status.textContent)
    assert.deepEqual(statuses(), ['Pending · sent today', 'Accepted', 'No longer pending', 'Expired'])
    assert.match(groups[0].querySelector('.st-pv-sentperson').textContent, /@pending/)
    assert.match(env.doc.body.textContent, /doesn’t mean it was declined/)
    assert.deepEqual([...list.querySelectorAll('.st-lib-go')].map(node => node.textContent), ['Manage'],
      'only an app that is still installed can be managed')
    assert.equal(env.doc.querySelector('.st-tab-dot, .st-bottombar-dot'), null, 'sent invites do not raise a needs-you dot')
    replyStatus = 500
    await click(env.doc.querySelector('[aria-label="Refresh"]'))
    await settle()
    assert.match(env.doc.body.textContent, /Showing last known statuses/)
    replyStatus = 200
    invites[1].status = 'joined'
    await click(env.doc.querySelector('[aria-label="Refresh"]'))
    await settle()
    assert.deepEqual(statuses(), ['Accepted', 'Accepted', 'No longer pending', 'Expired'])
    await click(button(list, 'Manage'))
    assert.match(env.doc.querySelector('.st-pv-sheet').textContent, /Share Pocket List privately/)
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('on a Möbius without the routes there is no Shared tab, no dot and no Share privately', async () => {
  const env = useDom()
  let store
  try {
    store = await mountStore(env, { installed: [] })
    assert.deepEqual(libraryTabs(env.doc), ['home', 'update', 'saved', 'yours'])
    assert.equal(env.doc.querySelector('.st-tab-dot, .st-bottombar-dot'), null)
    await click(env.doc.querySelector('[data-library-tab="yours"]'))
    await settle()
    assert.doesNotMatch(env.doc.querySelector('.st-scroll').textContent, /Not in the Store|Share privately/)
    assert.ok(store.requests.some(([, path]) => path === '/api/private-invites'), 'the Store asked once')
    assert.equal(store.requests.filter(([method, path]) => method !== 'GET' && path.startsWith('/api/private-')).length, 0)
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('a refresh on Shared stays there while GitHub is still answering, and claims nothing until it has', async () => {
  const env = useDom()
  env.dom.window.mobius.nav.location = { tab: 'library', category: 'invites' }
  let store
  let answerInvites
  const invites = new Promise(resolve => { answerInvites = resolve })
  try {
    store = await mountStore(env, {
      routes(method, path) {
        if (path === '/api/private-invites') return invites
        if (path === '/api/private-invites/received') return json({ apps: [], pending: [] })
        if (path === '/api/private-shares') return json({ github: { connected: true, private_access: true }, shares: [
          { app_id: 16, app_name: 'Pocket List', sent_invites: [{ login: 'joined', status: 'joined', invited_at: ago(1) }] },
        ] })
        return null
      },
    })
    const page = () => env.doc.querySelector('.st-pv-invites').textContent
    assert.deepEqual(libraryTabs(env.doc), ['home', 'update', 'invites', 'saved', 'yours'])
    assert.equal(env.doc.querySelector('[data-library-tab="invites"]').getAttribute('aria-selected'), 'true')
    assert.equal(page(), 'Checking shared apps…')
    answerInvites(json({ invites: [{ id: 7, repository: 'jonas-k/mobius-plants', from: { login: 'jonas-k' }, app_name: 'Plant Diary', invited_at: ago(1), expired: false }] }))
    await settle()
    assert.match(page(), /Shared with you.*Plant Diary.*Shared by you.*Pocket List/)
    assert.equal(invitesCount(env.doc), '1')
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('Shared waits for accepted apps too before it lists anything, even when that read fails', async () => {
  const pending = [{ repository: 'maya-dev/mobius-trip', repository_id: 9, from_login: 'maya-dev', app_name: 'Trip Splitter', manifest_url: 'https://raw.githubusercontent.com/maya-dev/mobius-trip/main/mobius.json', access: 'ok' }]
  const outcomes = [
    [() => json({ apps: [], pending }), /^Shared with you.*Trip Splitter.*Plant Diary.*Shared by you.*Pocket List/],
    [() => json({ detail: 'Shared apps could not be checked.' }, 500), /^Shared with you.*Plant Diary.*Shared by you.*Pocket List/],
  ]
  for (const [answer, shown] of outcomes) {
    const env = useDom()
    env.dom.window.mobius.nav.location = { tab: 'library', category: 'invites' }
    let store
    let answerReceived
    const received = new Promise(resolve => { answerReceived = resolve })
    try {
      store = await mountStore(env, {
        routes(method, path) {
          if (path === '/api/private-invites') return json({ invites: [{ id: 7, repository: 'jonas-k/mobius-plants', from: { login: 'jonas-k' }, app_name: 'Plant Diary', invited_at: ago(1), expired: false }] })
          if (path === '/api/private-invites/received') return received
          if (path === '/api/private-shares') return json({ github: { connected: true, private_access: true }, shares: [
            { app_id: 16, app_name: 'Pocket List', sent_invites: [{ login: 'joined', status: 'joined', invited_at: ago(1) }] },
          ] })
          return null
        },
      })
      const page = () => env.doc.querySelector('.st-pv-invites').textContent
      assert.equal(page(), 'Checking shared apps…')
      answerReceived(answer())
      await settle()
      assert.match(page(), shown)
    } finally {
      if (store) await act(async () => store.root.unmount())
      env.restore()
    }
  }
})

test('a waiting invite counts on the Shared tab; Accept reviews access, then Get installs it', async () => {
  const env = useDom()
  let store
  let invites = [{ id: 7, repository: 'jonas-k/mobius-plants', from: { login: 'jonas-k', avatar_url: '' }, app_name: 'Plant Diary', summary: 'Water reminders.', invited_at: ago(1), expired: false }]
  const manifestUrl = 'https://raw.githubusercontent.com/jonas-k/mobius-plants/main/mobius.json'
  try {
    store = await mountStore(env, {
      installed: [],
      routes(method, path) {
        if (path === '/api/private-invites') return json({ invites })
        if (path === '/api/private-invites/received') return json([])
        if (path === '/api/private-invites/7/accept') { invites = []; return json({ repository: 'jonas-k/mobius-plants', manifest_url: manifestUrl }) }
        return null
      },
    })
    assert.deepEqual(libraryTabs(env.doc), ['home', 'update', 'invites', 'saved', 'yours'])
    assert.equal(env.doc.querySelector('.st-tab-dot'), null, 'an invite waits inside Library')
    await click(env.doc.querySelector('[data-library-tab="invites"]'))
    assert.match(env.doc.querySelector('[data-private-invite="7"]').textContent, /Plant Diary/)

    await click(env.doc.querySelector('[data-private-invite="7"] .st-btn-primary'))
    await settle()
    const sheet = env.doc.querySelector('.st-pv-sheet')
    assert.ok(sheet, 'accepting opens the install sheet')
    assert.match(sheet.textContent, /Shared privately by @jonas-k/)
    assert.match(sheet.textContent, /@jonas-k · version 0\.2\.0/)
    assert.match(sheet.textContent, /Its own saved data/)
    assert.deepEqual(store.requests.find(([, path]) => path === '/api/apps/preview')?.[2], { manifest_url: manifestUrl })

    await click(button(sheet, 'Get'))
    await settle()
    const install = store.requests.find(([, path]) => path === '/api/apps/install')
    assert.deepEqual(install[2], { manifest_url: manifestUrl, reviewed_capability_digest: 'd'.repeat(64) })
    assert.equal(env.doc.querySelector('.st-pv-sheet'), null, 'the sheet closes once installed')
    assert.match(env.doc.querySelector('.st-toast').textContent, /Plant Diary installed/)
    assert.equal(invitesCount(env.doc), null, 'nothing is waiting any more')
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('backing out after Accept leaves the app; closing the sheet keeps it waiting in Invites', async () => {
  const env = useDom()
  let store
  const manifestUrl = 'https://raw.githubusercontent.com/jonas-k/mobius-plants/main/mobius.json'
  let invites = [{ id: 7, repository: 'jonas-k/mobius-plants', from: { login: 'jonas-k' }, app_name: 'Plant Diary', invited_at: ago(1), expired: false }]
  // The platform records the accept and lists it until it is installed or left.
  let pending = []
  try {
    store = await mountStore(env, {
      routes(method, path) {
        if (path === '/api/private-invites') return json({ invites })
        if (path === '/api/private-invites/received') return json({ apps: [], pending })
        if (path === '/api/private-invites/7/accept') {
          invites = []
          pending = [{ repository: 'jonas-k/mobius-plants', from_login: 'jonas-k', app_name: 'Plant Diary', manifest_url: manifestUrl, access: 'ok' }]
          return json({ repository: 'jonas-k/mobius-plants', manifest_url: manifestUrl })
        }
        if (path === '/api/private-invites/leave') { pending = []; return new Response(null, { status: 204 }) }
        return null
      },
    })
    await click(env.doc.querySelector('[data-library-tab="invites"]'))
    await click(env.doc.querySelector('[data-private-invite="7"] .st-btn-primary'))
    await settle()
    await click(button(env.doc.querySelector('.st-pv-sheet'), 'Close'))
    const waiting = env.doc.querySelector('[data-private-accepted="jonas-k/mobius-plants"]')
    assert.ok(waiting, 'the accepted app waits in Invites')
    assert.equal(env.storage.has('private-accepted.json'), false, 'the platform keeps the accepted app, not the Store')
    assert.equal(invitesCount(env.doc), '1', 'it still waits for the owner')

    await click(waiting.querySelector('.st-btn-primary'))
    await settle()
    await click(button(env.doc.querySelector('.st-pv-sheet'), 'Not now — leave this app'))
    await settle()
    assert.deepEqual(store.requests.find(([, path]) => path === '/api/private-invites/leave')?.[2], { repository: 'jonas-k/mobius-plants' })
    assert.equal(env.doc.querySelector('.st-pv-sheet'), null)
    assert.equal(env.doc.querySelector('[data-private-accepted]'), null)
    assert.match(env.doc.querySelector('.st-toast').textContent, /You left Plant Diary\. @jonas-k can invite you again/)
    assert.equal(store.requests.some(([, path]) => path === '/api/apps/install'), false)
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('declining an invite, and dismissing an expired one, answers GitHub and clears the row', async () => {
  const env = useDom()
  let store
  try {
    store = await mountStore(env, {
      routes(method, path) {
        if (path === '/api/private-invites') return json({ invites: [
          { id: 7, repository: 'a/b', from: { login: 'jonas-k' }, app_name: 'Plant Diary', invited_at: ago(1), expired: false },
          { id: 8, repository: 'a/c', from: { login: 'sara-p' }, app_name: 'Old Thing', invited_at: ago(9), expired: true },
        ] })
        if (path === '/api/private-invites/received') return json([])
        if (path.endsWith('/decline')) return new Response(null, { status: 204 })
        return null
      },
    })
    await click(env.doc.querySelector('[data-library-tab="invites"]'))
    await click(button(env.doc.querySelector('[data-private-invite="7"]'), 'Decline'))
    await settle()
    assert.match(env.doc.querySelector('.st-toast').textContent, /Invite declined/)
    assert.equal(invitesCount(env.doc), null, 'an expired invite is not counted as waiting')
    await click(button(env.doc.querySelector('[data-private-invite="8"]'), 'Dismiss'))
    await settle()
    assert.deepEqual(store.requests.filter(([method]) => method === 'POST').map(([, path]) => path),
      ['/api/private-invites/7/decline', '/api/private-invites/8/decline'])
    assert.equal(env.doc.querySelector('[data-private-invite]'), null)
    assert.match(env.doc.body.textContent, /Nothing shared yet\./)
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('a shared app reads Shared by in Library, shows Access removed on its page, and never appears in Search', async () => {
  const env = useDom()
  let store
  try {
    store = await mountStore(env, {
      installed: [tripRow],
      routes(method, path) {
        if (path === '/api/private-invites') return json({ invites: [] })
        if (path === '/api/private-invites/received') return json([{ app_id: 21, repository: 'maya-dev/mobius-trip', from_login: 'maya-dev', access: 'removed' }])
        return null
      },
    })
    const row = [...env.doc.querySelectorAll('[data-lib-app]')].find(node => node.textContent.includes('Trip Splitter'))
    assert.ok(row, 'the shared app is in Apps')
    assert.equal(row.querySelector('.st-lib-row-sub').textContent, 'Shared by @maya-dev')
    await click(row.querySelector('.st-rowmenu-btn'))
    await click(button(row, 'App page'))
    await settle()
    const page = env.doc.querySelector('.st-lib-app')
    assert.match(page.querySelector('.st-dh-dev').textContent, /Shared by @maya-dev/)
    const removed = page.querySelector('.st-pv-removed')
    assert.match(removed.textContent, /@maya-dev stopped sharing this app\./)
    assert.match(removed.textContent, /keeps working with all your data, but won’t get updates/)
    await click(button(removed, 'Uninstall'))
    assert.match(env.doc.querySelector('#st-uninstall-title').textContent, /Uninstall Trip Splitter\?/)
    await click(button(env.doc, 'Cancel'))

    // Discovery search covers every other installed app, never a shared one.
    await click(env.doc.querySelector('#st-tab-browse'))
    const input = env.doc.querySelector('#st-catalog-search')
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(env.dom.window.HTMLInputElement.prototype, 'value').set
      setter.call(input, 'Trip')
      input.dispatchEvent(new env.dom.window.Event('input', { bubbles: true }))
    })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)) })
    assert.doesNotMatch(env.doc.querySelector('.st-scroll').textContent, /Trip Splitter/)
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('an update check reporting the source removed shows Access removed even before the received list knows', async () => {
  const env = useDom()
  let store
  try {
    store = await mountStore(env, {
      installed: [tripRow],
      routes(method, path) {
        if (path === '/api/private-invites') return json({ invites: [] })
        if (path === '/api/private-invites/received') return json([{ app_id: 21, repository: 'maya-dev/mobius-trip', from_login: 'maya-dev', access: 'ok' }])
        return null
      },
      updateCheck: () => json({ update_available: null, source_access: 'removed', pending_update_state: 'none' }),
    })
    const row = [...env.doc.querySelectorAll('[data-lib-app]')].find(node => node.textContent.includes('Trip Splitter'))
    await click(row.querySelector('.st-rowmenu-btn'))
    await click(button(row, 'App page'))
    await settle()
    assert.match(env.doc.querySelector('.st-lib-app .st-pv-removed').textContent, /@maya-dev stopped sharing this app\./)
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('the same installed app is searchable when nobody shared it privately', async () => {
  const env = useDom()
  let store
  try {
    store = await mountStore(env, { installed: [tripRow] })
    await click(env.doc.querySelector('#st-tab-browse'))
    const input = env.doc.querySelector('#st-catalog-search')
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(env.dom.window.HTMLInputElement.prototype, 'value').set
      setter.call(input, 'Trip')
      input.dispatchEvent(new env.dom.window.Event('input', { bubbles: true }))
    })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 300)) })
    assert.match(env.doc.querySelector('.st-scroll').textContent, /Trip Splitter/)
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('Your apps lists apps not in the Store with Share privately, which opens the sheet', async () => {
  const env = useDom()
  let store
  const budget = { id: 5, slug: 'budget-buddy', name: 'Budget Buddy', source_dir: '/data/apps/budget-buddy', updated_at: ago(1) }
  try {
    store = await mountStore(env, {
      installed: [budget],
      routes(method, path) {
        if (path === '/api/private-invites') return json({ invites: [] })
        if (path === '/api/private-invites/received') return json([])
        if (path === '/api/private-shares') return json({ github: { connected: true, login: 'sam-sharer', private_access: true }, shares: [
          { app_id: 5, app_name: 'Budget Buddy', repository: 'sam-sharer/mobius-budget-buddy', has_unsent_changes: true,
            people: [{ login: 'maya-dev', status: 'joined', invited_at: ago(3), expires_at: null }], people_available: true },
        ] })
        return null
      },
    })
    await click(env.doc.querySelector('[data-library-tab="yours"]'))
    await settle()
    const row = env.doc.querySelector('[data-focus-return="local:5"]')
    assert.ok(row, 'Budget Buddy is listed under Not in the Store')
    assert.match(row.textContent, /Shared privately · 1 person/)
    await click(row)
    await settle()
    await click(env.doc.querySelector('[data-focus-return="share:5"]'))
    const sheet = env.doc.querySelector('.st-pv-sheet')
    assert.match(sheet.textContent, /They can edit the shared copy, but Send update replaces their changes/)
    assert.match(sheet.textContent, /@maya-dev/)
    assert.ok(sheet.querySelector('[aria-label="Send update"]'))
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('Sent without private access rechecks on Refresh and on coming back from Settings', async () => {
  const env = useDom()
  let store
  let access = false
  const sharesRead = () => store.requests.filter(([, path]) => path === '/api/private-shares').length
  try {
    store = await mountStore(env, {
      routes(method, path) {
        if (path === '/api/private-invites') return json({ invites: [] })
        if (path === '/api/private-invites/received') return json({ apps: [] })
        if (path === '/api/private-shares') return json({
          github: { connected: true, private_access: access },
          shares: [{ app_id: 16, app_name: 'Pocket List', people_available: access,
            sent_invites: [{ login: 'pal', status: access ? 'invited' : 'unknown', invited_at: ago(1) }] }],
        })
      },
    })
    await click(env.doc.querySelector('[data-library-tab="invites"]'))
    await settle()
    assert.match(env.doc.body.textContent, /Turn on private GitHub access to see who accepted/)
    assert.equal(env.doc.querySelector('.st-pv-sentapp .st-lib-need-reason').textContent, 'Status unavailable',
      'a folded row never counts nobody as accepted when GitHub could not be asked')
    const before = sharesRead()
    await click(env.doc.querySelector('[aria-label="Refresh"]'))
    await settle()
    assert.equal(sharesRead(), before + 1, 'the owner can recheck after connecting')
    // Connecting happens in Settings, outside the Store; coming back rechecks.
    access = true
    await act(async () => { env.dom.window.dispatchEvent(new env.dom.window.Event('focus')) })
    await settle()
    assert.doesNotMatch(env.doc.body.textContent, /Turn on private GitHub access to see who accepted/)
    await click(env.doc.querySelector('.st-pv-sentapp'))
    const statuses = [...env.doc.querySelectorAll('[aria-label="Sent invitations"] .st-pv-status')]
    assert.deepEqual(statuses.map(status => status.textContent), ['Pending · sent yesterday'])
    // With access on, returning no longer re-reads without a throttle.
    const settled = sharesRead()
    await act(async () => { env.dom.window.dispatchEvent(new env.dom.window.Event('focus')) })
    await settle()
    assert.equal(sharesRead(), settled)
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('without private access on either side Shared says so once, and clears as soon as the owner is back', async () => {
  const env = useDom()
  let store
  let access = false
  try {
    store = await mountStore(env, {
      routes(method, path) {
        if (path === '/api/private-invites') return access
          ? json({ invites: [{ id: 7, repository: 'jonas-k/mobius-plants', from: { login: 'jonas-k' }, app_name: 'Plant Diary', invited_at: ago(1), expired: false }] })
          : json({ detail: 'Private access is off.', code: 'github_private_access_required' }, 409)
        if (path === '/api/private-invites/received') return json({ apps: [] })
        if (path === '/api/private-shares') return json({
          github: { connected: true, private_access: access },
          shares: [{ app_id: 16, app_name: 'Pocket List', people_available: access,
            sent_invites: [{ login: 'pal', status: access ? 'joined' : 'unknown', invited_at: ago(1) }] }],
        })
      },
    })
    await click(env.doc.querySelector('[data-library-tab="invites"]'))
    await settle()
    assert.match(env.doc.body.textContent, /Turn on private GitHub access to see invites/)
    assert.equal(buttons(env.doc, 'Open GitHub settings').length, 1, 'missing access is said once')
    // Back from Settings well within the usual minute between reads.
    access = true
    await act(async () => { env.dom.window.dispatchEvent(new env.dom.window.Event('focus')) })
    await settle()
    assert.doesNotMatch(env.doc.body.textContent, /private GitHub access/)
    assert.ok(env.doc.querySelector('[data-private-invite="7"]'))
    assert.equal(env.doc.querySelector('.st-pv-sentapp .st-lib-need-reason').textContent, '1 of 1 accepted')
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('an app shared with nobody yet stays on Shared to be managed, and someone added on GitHub is counted', async () => {
  const env = useDom()
  let store
  try {
    store = await mountStore(env, {
      installed: [{ id: 16, slug: 'pocket-list', name: 'Pocket List', version: '0.1.0' }],
      routes(method, path) {
        if (path === '/api/private-invites') return json({ invites: [] })
        if (path === '/api/private-invites/received') return json({ apps: [] })
        if (path === '/api/private-shares') return json({ github: { connected: true, private_access: true }, shares: [
          { app_id: 16, app_name: 'Pocket List', sent_at: ago(1), people: [], people_available: true, sent_invites: [] },
          // The platform lists a person added on github.com only in people, and
          // may spell a login differently in the two lists.
          { app_id: 17, app_name: 'Old Notes', sent_at: ago(3), people_available: true,
            people: [{ login: 'added-on-github', status: 'joined', invited_at: null }, { login: 'Maya-Dev', status: 'joined', invited_at: ago(3) }],
            sent_invites: [{ login: 'maya-dev', status: 'joined', invited_at: ago(3) }] },
        ] })
      },
    })
    await click(env.doc.querySelector('[data-library-tab="invites"]'))
    await settle()
    assert.doesNotMatch(env.doc.body.textContent, /Nothing shared yet/)
    const rows = [...env.doc.querySelectorAll('.st-pv-sentapp')]
    assert.deepEqual(rows.map(row => row.querySelector('.st-pv-copy').textContent),
      ['Pocket ListNobody yet', 'Old Notes2 of 2 accepted'])
    await click(rows[1])
    assert.deepEqual([...env.doc.querySelectorAll('.st-pv-sentperson strong')].map(name => name.textContent),
      ['@maya-dev', '@added-on-github'])
    await click(rows[0])
    await click(button(env.doc, 'Manage'))
    assert.match(env.doc.querySelector('.st-pv-sheet').textContent, /Share Pocket List privately/)
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('a GitHub failure at Store open keeps the Invites tab with Try again, and Settings for a reconnect', async () => {
  const env = useDom()
  let store
  let answer = () => json({ detail: 'GitHub no longer accepts the connected account. Reconnect GitHub.', code: 'github_reconnect_required' }, 409)
  try {
    store = await mountStore(env, {
      routes(method, path) {
        if (path === '/api/private-invites') return answer()
        if (path === '/api/private-invites/received') return json({ apps: [], pending: [] })
        return null
      },
    })
    assert.deepEqual(libraryTabs(env.doc), ['home', 'update', 'invites', 'saved', 'yours'],
      'a failed read is not a Möbius without the routes')
    await click(env.doc.querySelector('[data-library-tab="invites"]'))
    const notice = env.doc.querySelector('.st-pv-invites [role="alert"]')
    assert.match(notice.textContent, /Couldn’t load invites/)
    assert.match(notice.textContent, /Reconnect it in Settings › GitHub/)
    assert.ok(button(notice, 'Open GitHub settings'), 'a reconnect points to Settings › GitHub')
    assert.doesNotMatch(env.doc.body.textContent, /When someone shares an app with you/, 'a failed read never claims there are none')

    // Rate limited: Try again, but nothing in Settings would help.
    answer = () => json({ detail: 'GitHub is rate-limiting requests.', code: 'github_rate_limited' }, 429)
    await click(button(notice, 'Try again'))
    await settle()
    const limited = env.doc.querySelector('.st-pv-invites [role="alert"]')
    assert.match(limited.textContent, /GitHub is busy right now/)
    assert.equal(button(limited, 'Open GitHub settings'), undefined)

    // Coming back later retries by itself, and the invite appears.
    answer = () => json({ invites: [{ id: 7, repository: 'jonas-k/mobius-plants', from: { login: 'jonas-k' }, app_name: 'Plant Diary', invited_at: ago(1), expired: false }] })
    await returnLater(env)
    assert.equal(env.doc.querySelector('.st-pv-invites [role="alert"]'), null)
    assert.ok(env.doc.querySelector('[data-private-invite="7"]'))
    assert.equal(invitesCount(env.doc), '1')
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('a failed shared-apps read keeps the last list, so an installed shared app never leaks into Search', async () => {
  const env = useDom()
  let store
  let received = () => json({ apps: [{ app_id: 21, repository: 'maya-dev/mobius-trip', from_login: 'maya-dev', access: 'ok' }], pending: [] })
  try {
    store = await mountStore(env, {
      installed: [tripRow],
      routes(method, path) {
        if (path === '/api/private-invites') return json({ invites: [] })
        if (path === '/api/private-invites/received') return received()
        return null
      },
    })
    received = () => json({ detail: 'Shared apps could not be checked.' }, 500)
    await returnLater(env)
    assert.equal(store.requests.filter(([, path]) => path === '/api/private-invites/received').length, 2, 'the list was read again')
    assert.equal(env.doc.querySelector('.st-lib-row .st-lib-row-sub')?.textContent, 'Shared by @maya-dev')
    assert.doesNotMatch(await search(env, 'Trip'), /Trip Splitter/)
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('an app accepted on github.com waits in Invites with Get and Leave, from the platform’s list', async () => {
  const env = useDom()
  let store
  const manifestUrl = 'https://raw.githubusercontent.com/jonas-k/mobius-plants/main/mobius.json'
  try {
    store = await mountStore(env, {
      routes(method, path) {
        if (path === '/api/private-invites') return json({ invites: [] })
        if (path === '/api/private-invites/received') return json({ apps: [], pending: [
          { repository: 'jonas-k/mobius-plants', repository_id: 9, from_login: 'jonas-k', app_name: 'Plant Diary', manifest_url: manifestUrl, access: 'ok' },
        ] })
        return null
      },
    })
    assert.equal(invitesCount(env.doc), '1')
    await click(env.doc.querySelector('[data-library-tab="invites"]'))
    const waiting = env.doc.querySelector('[data-private-accepted="jonas-k/mobius-plants"]')
    assert.match(waiting.textContent, /Plant Diary/)
    assert.match(waiting.textContent, /From @jonas-k · accepted/)
    assert.ok(button(waiting, 'Leave'))
    await click(button(waiting, 'Get'))
    await settle()
    assert.match(env.doc.querySelector('.st-pv-sheet').textContent, /Shared privately by @jonas-k/)
    assert.deepEqual(store.requests.find(([, path]) => path === '/api/apps/preview')?.[2], { manifest_url: manifestUrl })
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('the invite push lands on Invites even when the first read failed', async () => {
  const env = useDom()
  let store
  try {
    store = await mountStore(env, {
      routes(method, path) {
        if (path === '/api/private-invites') return json({ detail: 'GitHub could not be reached.', code: 'github_unavailable' }, 502)
        if (path === '/api/private-invites/received') return json({ apps: [], pending: [] })
        return null
      },
    })
    await click(env.doc.querySelector('#st-tab-browse'))
    await act(async () => {
      const event = new env.dom.window.Event('message')
      Object.defineProperties(event, {
        data: { value: { type: 'moebius:app-intent', intent: 'invites' } },
        origin: { value: env.dom.window.location.origin },
        source: { value: env.dom.window.parent },
      })
      env.dom.window.dispatchEvent(event)
    })
    await settle()
    assert.equal(env.doc.querySelector('[data-library-tab="invites"]')?.getAttribute('aria-selected'), 'true')
    assert.match(env.doc.querySelector('.st-pv-invites [role="alert"]')?.textContent || '', /Couldn’t load invites/)
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

// ── Möbius's own confirmation (store_confirm) ───────────────────────────────

const NEW_MOBIUS = { connected: true, login: 'owner', capabilities: { store_confirm: true } }

// The shell's sheet: records each question and answers it as `answer` says (true: confirmed, false: closed).
function stubSheet(env, answer = () => true) {
  const asked = []
  env.dom.window.mobius.ownerGrant = { request: async (action, scope, body) => { asked.push([action, scope, body]); return answer(body) } }
  return asked
}

function declineInvites() {
  return {
    routes(method, path) {
      if (path === '/api/private-invites') return json({ invites: [
        { id: 7, repository: 'a/b', from: { login: 'jonas-k' }, app_name: 'Plant Diary', invited_at: ago(1), expired: false },
      ] })
      if (path === '/api/private-invites/received') return json([])
      if (path.endsWith('/decline')) return new Response(null, { status: 204 })
      return null
    },
  }
}

for (const [mobius, githubStatus, asks] of [['a Möbius with store_confirm', NEW_MOBIUS, true], ['an older Möbius', undefined, false]]) {
  test(`on ${mobius}, Decline ${asks ? 'is confirmed in Möbius first' : 'goes straight out, as before'}`, async () => {
    const env = useDom()
    const asked = stubSheet(env)
    let store
    try {
      store = await mountStore(env, { ...declineInvites(), githubStatus })
      await click(env.doc.querySelector('[data-library-tab="invites"]'))
      await click(button(env.doc.querySelector('[data-private-invite="7"]'), 'Decline'))
      await settle()
      assert.deepEqual(asked, asks ? [['store', {}, { operation: 'decline', invite_id: 7 }]] : [])
      assert.deepEqual(store.requests.filter(([method]) => method === 'POST').map(([, path]) => path), ['/api/private-invites/7/decline'])
      assert.match(env.doc.querySelector('.st-toast').textContent, /Invite declined/)
    } finally {
      if (store) await act(async () => store.root.unmount())
      env.restore()
    }
  })
}

test('closing Möbius’s sheet sends nothing and says nothing', async () => {
  const env = useDom()
  const asked = stubSheet(env, () => false)
  let store
  try {
    store = await mountStore(env, { ...declineInvites(), githubStatus: NEW_MOBIUS })
    await click(env.doc.querySelector('[data-library-tab="invites"]'))
    await click(button(env.doc.querySelector('[data-private-invite="7"]'), 'Decline'))
    await settle()
    assert.equal(asked.length, 1)
    assert.deepEqual(store.requests.filter(([method]) => method === 'POST'), [])
    assert.equal(env.doc.querySelector('.st-toast'), null)
    assert.ok(env.doc.querySelector('[data-private-invite="7"]'), 'the invite still waits')
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

test('where Möbius confirms, a first invite is one change with its share, and Stop asks only there', async () => {
  const { calls, actions } = shareActions()
  const sheet = await renderShareSheet({ actions: { ...actions, confirms: true, share: async (appId, invite) => { calls.push(['share', appId, invite]) } } })
  try {
    await sheet.type('lena-codes')
    await sheet.submit()
    assert.deepEqual(calls, [['share', 5, 'lena-codes']])
    await sheet.render({ share: { appId: '5', hasUnsentChanges: false, people: [] } })
    await click(sheet.doc.querySelector('[aria-label="Stop sharing"]'))
    assert.deepEqual(calls.at(-1), ['stop', 5], 'no second question in the Store')
    assert.doesNotMatch(sheet.doc.body.textContent, /Stop sharing Budget Buddy\?/)
  } finally {
    await sheet.done()
  }
})

test('a change the owner cancelled in Möbius shows no problem', async () => {
  const cancelled = Object.assign(new Error('Nothing was sent.'), { cancelled: true })
  const { calls, actions } = shareActions()
  const sheet = await renderShareSheet({ actions: { ...actions, confirms: true, remove: async () => { throw cancelled } },
    share: { appId: '5', hasUnsentChanges: false, people: [{ login: 'maya-dev', avatarUrl: '', status: 'joined', invitedAt: ago(6) }] } })
  try {
    await click(sheet.doc.querySelector('.st-pv-person .st-lib-go'))
    assert.equal(sheet.doc.querySelector('.st-pv-problem'), null)
    assert.deepEqual(sheet.toasts, [])
    assert.deepEqual(calls, [])
  } finally {
    await sheet.done()
  }
})

test('a share that went through shows even when the owner then cancels its first invite', async () => {
  const { calls, actions } = shareActions()
  const sheet = await renderShareSheet({ actions: { ...actions,
    invite: async () => { throw Object.assign(new Error('Nothing was sent.'), { cancelled: true }) } } })
  try {
    await sheet.type('lena-codes')
    await sheet.submit()
    assert.deepEqual(calls, [['share', 5]])
    assert.ok(sheet.changed > 0, 'the Store re-reads the share')
    assert.equal(sheet.doc.querySelector('.st-pv-problem'), null)
  } finally {
    await sheet.done()
  }
})

test('what Möbius asks to confirm, read late, is kept for the next change', async () => {
  const env = useDom()
  const asked = stubSheet(env)
  let store
  let reads = 0
  try {
    const routes = declineInvites().routes
    const invite = { from: { login: 'jonas-k' }, app_name: 'Plant Diary', invited_at: ago(1), expired: false }
    const githubStatus = () => { reads += 1; return reads === 1 ? json({ detail: 'Unavailable' }, 503) : json(NEW_MOBIUS) }
    store = await mountStore(env, { githubStatus, routes(method, path) {
      if (path === '/api/private-invites') return json({ invites: [{ ...invite, id: 7, repository: 'a/b' }, { ...invite, id: 8, repository: 'a/c' }] })
      return routes(method, path)
    } })
    await click(env.doc.querySelector('[data-library-tab="invites"]'))
    for (const id of [7, 8]) {
      await click(button(env.doc.querySelector(`[data-private-invite="${id}"]`), 'Decline'))
      await settle()
      assert.equal(reads, 2, 'read once more, then kept')
    }
    assert.deepEqual(asked.map(([, , body]) => body.invite_id), [7, 8])
  } finally {
    if (store) await act(async () => store.root.unmount())
    env.restore()
  }
})

for (const [mobius, githubStatus, shown] of [
  ['a tap Möbius refused after it was given', NEW_MOBIUS, /This changed after you confirmed it, so nothing was sent\./],
  ['an App Store too old for this Möbius', undefined, /Update or reopen App Store to confirm it there\./],
]) {
  test(`owner_grant_required reads right for ${mobius}`, async () => {
    const env = useDom()
    stubSheet(env)
    let store
    try {
      const routes = declineInvites().routes
      store = await mountStore(env, { githubStatus, routes: (method, path) => (path.endsWith('/decline')
        ? json({ detail: { code: 'owner_grant_required', message: 'This needs your confirmation in Möbius, so nothing was sent. Update or reopen App Store to confirm it there.' } }, 403)
        : routes(method, path)) })
      await click(env.doc.querySelector('[data-library-tab="invites"]'))
      await click(button(env.doc.querySelector('[data-private-invite="7"]'), 'Decline'))
      await settle()
      assert.match(env.doc.querySelector('.st-toast').textContent, shown)
    } finally {
      if (store) await act(async () => store.root.unmount())
      env.restore()
    }
  })
}
