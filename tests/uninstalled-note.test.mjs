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
import { recoveryNote } from '../domain.js'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-uninstalled-note')
const frontend = process.env.MOBIUS_FRONTEND_NODE_MODULES

const uninstalled = { id: 5, name: 'Maps', deleted_at: '2026-10-27T10:00:00Z', expires_at: '2026-11-03T10:00:00Z' }

test('the note stops at the deadline: shown before it, gone at and after it', () => {
  const before = new Date('2026-11-03T09:59:59Z')
  assert.ok(recoveryNote(uninstalled, before))
  assert.equal(recoveryNote(uninstalled, new Date('2026-11-03T10:00:00Z')), null)
  assert.equal(recoveryNote(uninstalled, new Date('2026-11-04T00:00:00Z')), null)
})

test('the note is a full sentence with the dates written out, and the year only when it is not this year', () => {
  const now = new Date('2026-10-28T09:00:00Z')
  const note = recoveryNote(uninstalled, now)
  assert.match(note.detail, /^You uninstalled it on .+\. Reinstall by .+ to bring its data back\.$/)
  assert.doesNotMatch(note.detail, /\b(Oct|Nov)\b\.?\s/, 'the month is written out, not abbreviated')
  assert.doesNotMatch(note.detail, /;/)
  assert.doesNotMatch(note.detail, /2026/, 'no year within the same year')
  const newYear = new Date('2026-01-02T09:00:00Z')
  const lastYear = recoveryNote({ deleted_at: '2025-12-30T10:00:00Z', expires_at: '2026-01-06T10:00:00Z' }, newYear)
  assert.match(lastYear.detail, /2025/, 'a date from another year carries its year')
  assert.equal(recoveryNote(null), null)
  assert.equal(recoveryNote({ deleted_at: 'nonsense', expires_at: 'nonsense' }), null)
})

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

test('the app page shows Reinstall with its note below only for an app that can still be recovered', async () => {
  const { dom, restore } = useDom()
  const { DetailView } = await bundleDetailView()
  const root = createRoot(dom.window.document.getElementById('root'))
  const reviewed = { status: 'ready', preview: {
    capability_digest: 'c'.repeat(64), capability_contract: {}, access_rows: [], installed_access_rows: [],
  } }
  const render = (uninstalledApp, capabilityReview = reviewed) => act(async () => root.render(React.createElement(DetailView, {
    item: { ...item, manifest_url: undefined }, installed: [], uninstalledApp, capabilityReview, onBack() {}, onInstall() {}, token: 't',
  })))
  // Dates relative to now, because the page reads the real clock: a fixed date would start failing at its deadline.
  const day = 24 * 60 * 60 * 1000
  const recoverable = { id: 5, name: 'Maps', deleted_at: new Date(Date.now() - day).toISOString(), expires_at: new Date(Date.now() + 6 * day).toISOString() }
  try {
    await render(recoverable, { status: 'loading' })
    assert.equal(dom.window.document.querySelector('.st-dh-acts .st-dbtn.is-primary').disabled, true,
      'recovery does not bypass the access check')
    await render(recoverable)
    const note = dom.window.document.querySelector('.st-detail-note.is-recovery')
    assert.ok(note, 'the note renders')
    const cta = dom.window.document.querySelector('.st-dh-acts .st-dbtn.is-primary')
    assert.equal(cta.textContent.trim(), 'Reinstall')
    assert.ok(cta.compareDocumentPosition(note) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, 'the Reinstall action comes first and the one-line note follows it')
    assert.match(note.textContent, /^You uninstalled it on .+\. Reinstall by .+ to bring its data back\.$/)
    await render(null)
    assert.equal(dom.window.document.querySelector('.st-detail-note.is-recovery'), null)

    // Data that arrives after the page opened, already past its deadline, must not show the note: the
    // deadline falls between the page opening and the data arriving.
    const opened = Date.now()
    await new Promise(resolve => setTimeout(resolve, 300))
    await render({ ...recoverable, expires_at: new Date(opened + 100).toISOString() })
    assert.equal(dom.window.document.querySelector('.st-detail-note.is-recovery'), null)
  } finally {
    await act(async () => root.unmount()); restore()
    await rm(buildDir, { recursive: true, force: true })
  }
})
