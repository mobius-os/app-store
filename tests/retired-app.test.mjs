import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { otherInstalledCatalogItems, retiredNote } from '../domain.js'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-retired-app')
const NOTE = 'Its schedules are in Settings, under Scheduled tasks.'

const app = {
  id: 7, slug: 'tasks', name: 'Tasks', version: '1.0.12', created_at: '2026-11-01T10:00:00Z',
  source_manifest: { id: 'tasks', url: 'https://raw.githubusercontent.com/mobius-os/app-tasks/main/mobius.json' },
}
// An installed app the server no longer lists, once its repository's manifest was read.
function installedItem(retired) {
  const [item] = otherInstalledCatalogItems([app], [{ id: 'maps', manifest_url: 'https://x.test/mobius.json', manifest: { id: 'maps' } }])
  return { ...item, manifest: { ...item.manifest, store: { tagline: 'See every check-in.', ...(retired === undefined ? {} : { retired }) } } }
}

async function screens() {
  const require = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
  const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const entry = join(buildDir, 'entry.mjs')
  await writeFile(entry, `export { LibraryHero, LibraryHome, LibraryAppPage } from ${JSON.stringify(join(here, '..', 'ui', 'LibraryHome.jsx'))}\n`
    + `export { DetailView } from ${JSON.stringify(join(here, '..', 'ui', 'DetailView.jsx'))}\n`)
  const build = await rolldown({ input: entry, platform: 'node', tsconfig: false,
    external: ['react', 'react/jsx-runtime'],
    resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
    transform: { jsx: 'react-jsx' } })
  const output = join(buildDir, 'screens.mjs')
  await build.write({ file: output, format: 'es' }); await build.close()
  return import(pathToFileURL(output).href)
}

test('only a written note retires an app', () => {
  assert.equal(retiredNote(installedItem(`  ${NOTE} `)), NOTE)
  for (const value of [undefined, '', '  ', true, 3, { text: NOTE }, [NOTE]]) assert.equal(retiredNote(installedItem(value)), '')
  assert.equal(retiredNote(null), '')
  assert.equal(retiredNote(installedItem('x'.repeat(5000))).length, 400)
})

test('someone who still has a retired app sees it in Library and reads where it went on its pages', async () => {
  const { LibraryHero, LibraryHome, LibraryAppPage, DetailView } = await screens()
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.test/' })
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT', 'ResizeObserver', 'fetch']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  const observer = class { observe() {} unobserve() {} disconnect() {} }
  dom.window.ResizeObserver = observer
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} })
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true, ResizeObserver: observer, fetch: async () => new Response('{}') })
  const doc = dom.window.document
  const root = createRoot(doc.getElementById('root'))
  const uninstalled = []
  const onUninstall = picked => uninstalled.push(picked.id)
  const draw = (Screen, item, props = {}) => act(async () => root.render(React.createElement(Screen, {
    item, items: [item], token: 't', onUninstall, lifecycleById: new Map([[item.id, { installedApp: app }]]),
    routeFor: () => null, ownCollections: [], suggested: [], needs: [], installed: [app],
    onBack() {}, onInstall() {}, onOpen() {}, onSelect() {}, ...props,
  })))
  try {
    await draw(LibraryHome, installedItem(NOTE))
    assert.equal(doc.querySelector('.st-lib-row-sub').textContent, 'Retired')
    await draw(LibraryHome, installedItem())
    assert.equal(doc.querySelector('.st-lib-row-sub').textContent, 'Not opened yet')
    // The note itself reaches people as an update, which must not hide it.
    const waiting = { routeFor: () => ({ category: 'update' }) }
    await draw(LibraryHome, installedItem(NOTE), waiting)
    assert.equal(doc.querySelector('.st-lib-row-sub').textContent, 'Retired')
    await draw(LibraryHome, installedItem(), waiting)
    assert.equal(doc.querySelector('.st-lib-row-sub').textContent, 'Update ready')
    // The app opened last is the page's cover, not a row.
    await draw(LibraryHero, installedItem(NOTE))
    assert.equal(doc.querySelector('.st-lib-hero p').textContent, 'Retired')

    for (const Screen of [LibraryAppPage, DetailView]) {
      await draw(Screen, installedItem())
      assert.equal(doc.querySelector('.st-lib-notice'), null)
      await draw(Screen, installedItem(NOTE))
      const notice = doc.querySelector('.st-lib-notice')
      assert.equal(notice.querySelector('strong').textContent, 'This app is retired.')
      assert.equal(notice.querySelector('strong + span').textContent, `${NOTE} It stays on your Möbius until you uninstall it.`)
      // The Store page has Uninstall beside Open already.
      if (Screen === LibraryAppPage) await act(async () => notice.querySelector('button').click())
      else assert.equal(notice.querySelector('button'), null)
    }
    assert.deepEqual(uninstalled, [7])
  } finally {
    await act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, old)
    await rm(buildDir, { recursive: true, force: true })
  }
})
