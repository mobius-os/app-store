import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const publisher = readFileSync(new URL('../ui/PublisherTab.jsx', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../theme.js', import.meta.url), 'utf8')

test('Your apps rows match the other Library rows: icon, facts, one action', () => {
  for (const row of ['\\.st-mine-row', '\\.st-libpane \\.st-card\\.is-list']) {
    assert.match(theme, new RegExp(`${row} \\{[^}]*grid-template-columns: 52px minmax\\(0, 1fr\\) auto`))
    assert.match(theme, new RegExp(`${row} \\{[^}]*min-height: 68px`))
  }
  // A longer status must not push the installs and rating out of a narrow row.
  assert.doesNotMatch(theme, /\.st-mine-facts \{[^}]*(?:nowrap|overflow: hidden)/)
})

test('phone publishing puts the release decision before the long listing details', () => {
  const page = publisher.slice(publisher.indexOf('function ListingPage('), publisher.indexOf('// Fields where the agent'))
  const order = ['<AppCover', '{actions}', '{children}', 'st-listing-body'].map(part => page.indexOf(part))
  assert.ok(order.every(at => at >= 0))
  assert.deepEqual(order, [...order].sort((a, b) => a - b))
  // Back's larger tap area belongs to a positioned button: on its own it would
  // cover the page and turn every tap into Back.
  for (const [, selector] of theme.matchAll(/^([^\n{]*\.st-back-btn)::before \{[^}]*position: absolute/gm)) {
    assert.ok(theme.includes(`${selector} { position: relative;`), selector)
  }
  // Two columns on a computer; one, in that same order, on a phone.
  assert.match(theme, /\.st-listing-columns \{ grid-template-columns: minmax\(0, 1fr\);/)
  assert.match(theme, /\.st-review-rows, \.st-listing-body \{ grid-area: auto;/)
})
