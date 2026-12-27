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
const buildDir = join(here, '.build-icon-cover')

async function iconBox() {
  const require = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
  const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const build = await rolldown({ input: join(here, '..', 'ui', 'IconBox.jsx'), platform: 'node', tsconfig: false,
    external: ['react', 'react/jsx-runtime'], transform: { jsx: 'react-jsx' } })
  const output = join(buildDir, 'icon.mjs')
  await build.write({ file: output, format: 'es' }); await build.close()
  return (await import(pathToFileURL(output).href)).IconBox
}

test('a cover keeps the card’s small icon when its larger copy cannot load', async () => {
  const IconBox = await iconBox()
  const dom = new JSDOM('<div id="root"></div>')
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT', 'fetch']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  const createObjectURL = URL.createObjectURL
  URL.createObjectURL = () => 'blob:small'
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async url => (String(url).includes('512') ? { ok: false, status: 503 } : { ok: true, blob: async () => ({}) }) })
  const root = createRoot(dom.window.document.getElementById('root'))
  const item = id => ({ id, manifest: { name: id, icon: 'icon.png' }, raw_base: `https://raw.githubusercontent.com/example/${id}/main/` })
  const show = async (id, size) => {
    await act(async () => root.render(React.createElement(IconBox, { key: `${id}:${size}`, item: item(id), size })))
    return dom.window.document.querySelector('img')?.src ?? dom.window.document.body.textContent
  }
  try {
    assert.equal(await show('maps', 'normal'), 'blob:small')
    assert.equal(await show('maps', 'cover'), 'blob:small')
    assert.equal(await show('notes', 'cover'), 'N', 'the letter stands in only when there is no icon')
  } finally {
    await act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, old)
    URL.createObjectURL = createObjectURL
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('an updated app keeps its icon on screen until the new one has loaded', async () => {
  const IconBox = await iconBox()
  const dom = new JSDOM('<div id="root"></div>')
  const loading = []
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT', 'Image']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true, Image: class { constructor() { loading.push(this) } } })
  const root = createRoot(dom.window.document.getElementById('root'))
  const show = url => act(async () => root.render(React.createElement(IconBox, { item: { id: 'maps', name: 'Maps', installed_icon_url: url } })))
  const img = () => dom.window.document.querySelector('img')
  try {
    await show('/api/apps/5/icon?size=128&v=1')
    const first = img()
    await act(async () => first.dispatchEvent(new dom.window.Event('load')))
    await show('/api/apps/5/icon?size=128&v=2')
    assert.equal(img(), first, 'the picture is not taken away')
    assert.match(img().src, /v=1$/)
    assert.doesNotMatch(img().parentElement.className, /st-icon-loading/)
    await act(async () => loading.at(-1).onload())
    assert.match(img().src, /v=2$/)
    await show('/api/apps/6/icon?size=128&v=1')
    assert.match(img().src, /apps\/6\//, 'another app never borrows the old picture')
  } finally {
    await act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, old)
    await rm(buildDir, { recursive: true, force: true })
  }
})
