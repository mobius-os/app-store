import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const publisher = readFileSync(new URL('../ui/PublisherTab.jsx', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../theme.js', import.meta.url), 'utf8')

test('Your apps rows match the other Library rows: icon, one line of facts, one action', () => {
  assert.match(theme, /\.st-mine-row \{[^}]*grid-template-columns: 48px minmax\(0, 1fr\) auto/)
  assert.match(theme, /\.st-mine-row \{[^}]*min-height: 76px/)
  assert.match(theme, /\.st-mine-facts \{[^}]*white-space: nowrap/)
  // A longer status must not push the installs and rating out of a phone row.
  assert.match(theme, /@media \(max-width: 480px\) \{[^@]*\.st-mine-facts \{ white-space: normal; \}/)
})

test('phone publishing puts the release decision before the long listing details', () => {
  const readyLayout = publisher.slice(
    publisher.indexOf('<div className="st-listing-ready-layout">'),
    publisher.indexOf('</section>', publisher.indexOf('<div className="st-listing-ready-layout">')),
  )

  assert.ok(readyLayout.indexOf('className="st-listing-hero"') >= 0)
  assert.ok(readyLayout.indexOf('className="st-listing-release-panel"') > readyLayout.indexOf('className="st-listing-hero"'))
  assert.ok(readyLayout.indexOf('className="st-listing-body"') > readyLayout.indexOf('className="st-listing-release-panel"'))
  assert.match(theme, /grid-template-areas:\s*"hero"\s*"release"\s*"body"/)
  // The release button keeps the compact question-card size on phones too.
  assert.doesNotMatch(theme, /\.st-listing-release-panel > \.st-btn-primary \{[^}]*(min-height|width)/)
})
