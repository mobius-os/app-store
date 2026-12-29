import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React from 'react'
import { createRoot } from 'react-dom/client'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-progress-fill-runtime')

async function fillModule() {
  const requireFromFrontend = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
  const { rolldown } = await import(pathToFileURL(requireFromFrontend.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const build = await rolldown({
    input: join(here, '..', 'ui', 'ProgressFill.jsx'), platform: 'node', tsconfig: false,
    external: ['react', 'react/jsx-runtime'], transform: { jsx: 'react-jsx' },
  })
  const output = join(buildDir, 'fill.mjs')
  await build.write({ file: output, format: 'es' })
  await build.close()
  return import(pathToFileURL(output).href)
}

// The fill drives itself by frame clock; plain waits let it run as it does in
// the Store (an act() scope around a frame loop never settles).
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('a fast install still plays the fill for a moment, then hands back the button label', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.test/' })
  const old = { window: globalThis.window, document: globalThis.document, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: false })
  const { ProgressFill, MIN_VISIBLE_MS } = await fillModule()
  const root = createRoot(dom.window.document.getElementById('root'))
  const render = async (busy, children) => {
    root.render(React.createElement('button', null, React.createElement(ProgressFill, { busy, label: 'Installing' }, children)))
    await wait(30)
  }
  const doc = dom.window.document
  try {
    await render(false, 'Get')
    assert.equal(doc.querySelector('[role="progressbar"]'), null)
    await render(true, 'Get')
    assert.ok(doc.querySelector('[role="progressbar"][aria-label="Installing"]'))
    // The tap-time label keeps the button's width while the fill covers it.
    assert.equal(doc.querySelector('.st-fillp-hold').textContent, 'Get')
    // The work finishes almost at once: the fill keeps playing anyway.
    await render(false, 'Open')
    await wait(300)
    assert.ok(doc.querySelector('[role="progressbar"]'), 'the fill does not snap away on a fast install')
    assert.equal(doc.querySelector('button').textContent.includes('Open'), false)
    await wait(MIN_VISIBLE_MS + 900)
    assert.equal(doc.querySelector('[role="progressbar"]'), null)
    assert.equal(doc.querySelector('button').textContent, 'Open')
  } finally {
    root.unmount()
    await wait(30)
    Object.assign(globalThis, old)
    dom.window.close()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('when an agent takes over, the fill goes on from where it was and never goes back', async () => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://store.test/' })
  const old = { window: globalThis.window, document: globalThis.document, IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: false })
  const { ProgressFill } = await fillModule()
  let root = createRoot(dom.window.document.getElementById('root'))
  const render = async (props, ms) => {
    root.render(React.createElement('button', null, React.createElement(ProgressFill, { busy: true, label: 'Updating', ...props }, 'Update')))
    await wait(ms)
  }
  const bar = () => dom.window.document.querySelector('[role="progressbar"]')
  const share = () => Number(bar().style.getPropertyValue('--p'))
  try {
    await render({}, 400)
    const before = share()
    const layer = bar()
    await render({ long: true }, 1200)
    assert.equal(bar(), layer, 'the same fill, not a new one')
    const after = share()
    assert.ok(after > before && after < 0.85, `goes on slowly: ${before} to ${after}`)
    root.unmount()
    // Opened again an hour in: nearly there, but never shown as finished.
    root = createRoot(dom.window.document.getElementById('root'))
    await render({ long: true, since: Date.now() - 60 * 60_000 }, 60)
    assert.ok(share() > 0.9 && share() < 0.985, String(share()))
  } finally {
    root.unmount()
    await wait(30)
    Object.assign(globalThis, old)
    dom.window.close()
    await rm(buildDir, { recursive: true, force: true })
  }
})

test('the label changes colour at the fill edge, not on a sweep of its own', async () => {
  const { CSS } = await import('../theme.js')
  const rule = (selector) => CSS.split('\n').find((line) => line.startsWith(`${selector} {`)) || ''
  // Both edges are a percentage of --p, so they only meet when the label is as
  // wide as the bar: the whole button.
  assert.match(rule('.st-fillp-bar'), /inset: 0;.*scaleX\(var\(--p\)\)/)
  assert.match(rule('.st-fillp-text'), /inset: 0;.*grid-template-columns: minmax\(0, 1fr\)/)
  assert.match(rule('.st-fillp-text > span'), /box-sizing: border-box; width: 100%/)
  assert.match(rule('.st-fillp-text > .is-on'), /clip-path: inset\(-2px calc\(\(1 - var\(--p\)\) \* 100%\)/)
})
