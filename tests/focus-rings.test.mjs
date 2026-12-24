import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { installFocusRings } from '../focus-return.js'
import { CSS } from '../theme.js'

test('the focus ring follows the keyboard, never a click', () => {
  const { window } = new JSDOM('<h1 tabindex="-1">App</h1><button id="a">A</button><button id="b">B</button><input id="q">')
  const doc = window.document
  // jsdom treats every focus as visible, as a browser does when code moves focus.
  const matches = window.Element.prototype.matches
  window.Element.prototype.matches = function (selector) {
    return selector === ':focus-visible' ? this === doc.activeElement : matches.call(this, selector)
  }
  const remove = installFocusRings(doc)
  const [a, b, q] = ['a', 'b', 'q'].map(id => doc.getElementById(id))
  const quiet = node => node.hasAttribute('data-quiet-focus')
  const press = (node, key, init = {}) => node.dispatchEvent(new window.KeyboardEvent('keydown', { key, bubbles: true, ...init }))
  const click = node => { node.dispatchEvent(new window.Event('pointerdown', { bubbles: true })); node.focus() }

  a.focus()
  assert.equal(quiet(a), false, 'arriving from outside the page keeps the browser’s own answer')
  click(b)
  assert.equal(quiet(b), true)
  assert.equal(quiet(a), false, 'leaving a control clears its mark')
  a.focus()
  assert.equal(quiet(a), true, 'focus moved by the Store after a click stays quiet')
  press(a, 'Shift'); press(a, 'Escape'); press(a, 'Tab', { ctrlKey: true })
  assert.equal(quiet(a), true)
  press(a, 'Tab'); b.focus()
  assert.equal(quiet(b), false, 'Tab shows the ring')
  click(q)
  assert.equal(quiet(q), false, 'a text field always shows where typing goes')
  remove(); click(a)
  assert.equal(quiet(a), false)
})

test('Möbius owns the rule when its app page provides it', () => {
  const { window } = new JSDOM('<script data-mobius-focus-rings></script><button id="a">A</button>')
  const a = window.document.getElementById('a')
  installFocusRings(window.document)
  a.dispatchEvent(new window.Event('pointerdown', { bubbles: true })); a.focus()
  assert.equal(a.hasAttribute('data-quiet-focus'), false)
})

test('page titles draw no ring and quiet focus hides one everywhere', () => {
  assert.match(CSS, /:is\(h1, h2\)\[tabindex="-1"\]:focus-visible \{ outline: none; \}/)
  const quiet = CSS.match(/@media \(forced-colors: none\) \{([^{}]*)\{ outline-style: none !important; \}/)?.[1]
  assert.match(quiet, /\[data-quiet-focus\]:focus-visible,/)
  assert.match(quiet, /\.st-card-open\[data-quiet-focus\]:focus-visible::after,/)
  assert.match(CSS, /\.st-card-open:focus-visible::after \{\s*outline: 2px solid/, 'high contrast keeps the card outline')
})
