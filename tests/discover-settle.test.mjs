import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const app = readFileSync(new URL('../index.jsx', import.meta.url), 'utf8')

test('a stalled registry holds the Discover shelves for a few seconds at most', () => {
  const cap = Number(/const COMMUNITY_SETTLE_CAP_MS = ([\d_]+)/.exec(app)?.[1].replaceAll('_', ''))
  assert.ok(cap > 0 && cap <= 5_000, `cap is ${cap} ms`)
  assert.match(app, /setTimeout\(\(\) => setCommunitySettled\(true\), COMMUNITY_SETTLE_CAP_MS\)/)
  assert.match(app, /browsePending=\{discoveryTab && !query\.trim\(\) && !communitySettled\}/)
})
