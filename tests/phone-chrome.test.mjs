import assert from 'node:assert/strict'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { isPhoneScreen, useMobiusBars } from '../ui/phoneChrome.js'

// Mounts the hook on a phone-wide Store and returns every request it sent.
async function mountBars(t, { visible, immersiveMenu }) {
  const dom = new JSDOM('<main></main>')
  Object.defineProperty(dom.window, 'screen', { value: { width: 390, height: 844 } })
  const requests = []
  let onVisibility
  dom.window.mobius = {
    visible,
    runtimeFeatures: { immersiveMenu },
    immersive: { hidden: false, set: (value, options) => requests.push([value, options?.mode]), subscribe: () => () => {} },
    onVisibilityChange: (cb) => { onVisibility = cb; cb(visible); return () => {} },
  }
  const saved = { window: globalThis.window, document: globalThis.document }
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.window.document.querySelector('main'))
  const Bars = () => { useMobiusBars(true); return null }
  await act(async () => root.render(React.createElement(Bars)))
  t.after(async () => {
    await act(async () => root.unmount())
    Object.assign(globalThis, saved)
  })
  return { requests, show: () => onVisibility(true) }
}

test('the Store asks for its compact header while it still loads in the background', async (t) => {
  const { requests } = await mountBars(t, { visible: false, immersiveMenu: true })
  assert.deepEqual(requests, [[true, 'menu']])
})

test('a Möbius without the compact menu is only asked once the Store is on screen', async (t) => {
  const { requests, show } = await mountBars(t, { visible: false, immersiveMenu: false })
  assert.deepEqual(requests, [])
  show()
  assert.deepEqual(requests, [[true, undefined]])
})

test('a narrow desktop pane never asks Möbius to hide its bars', () => {
  // The Store frame can be phone-narrow inside a desktop split; the screen is not.
  assert.equal(isPhoneScreen({ width: 2560, height: 1440 }), false)
  assert.equal(isPhoneScreen({ width: 1280, height: 720 }), false)
})

test('a phone screen asks in either orientation', () => {
  assert.equal(isPhoneScreen({ width: 390, height: 844 }), true)
  assert.equal(isPhoneScreen({ width: 844, height: 390 }), true)
})

test('an unknown screen keeps the Möbius bars', () => {
  assert.equal(isPhoneScreen(null), false)
  assert.equal(isPhoneScreen({ width: 0, height: 0 }), false)
})
