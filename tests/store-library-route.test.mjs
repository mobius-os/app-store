import test from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { highlightLibraryRow, libraryRoutesFor, libraryStatusLabel } from '../store-library-route.js'

test('routing uses real row membership, and attention wins across aliases and overlap', () => {
  const update = { id: 'public-update', manifest: {} }
  const attention = { id: 'curated-update', manifest: {} }
  const unresolved = { id: 'missing-manifest' }
  const onlyUpdate = { id: 'other-update', manifest: {} }
  const byId = new Map([
    [update.id, { installedApp: { id: 7 } }],
    [attention.id, { installedApp: { id: 7 } }],
    [unresolved.id, { installedApp: { id: 9 } }],
  ])
  const routeFor = libraryRoutesFor([attention, unresolved], [update, attention, onlyUpdate], byId)
  assert.deepEqual(routeFor(update.id), { itemId: attention.id, category: 'needs' })
  assert.deepEqual(routeFor(attention.id), { itemId: attention.id, category: 'needs' })
  assert.deepEqual(routeFor(onlyUpdate.id), { itemId: onlyUpdate.id, category: 'update' })
  assert.equal(routeFor(unresolved.id), null)
  assert.equal(routeFor('unknown'), null)
  assert.equal(libraryStatusLabel(routeFor(attention.id), 'applying'), 'Needs your attention')
  assert.equal(libraryStatusLabel(routeFor(onlyUpdate.id)), 'New Update Ready')
})

test('the exact row is focused and scrolled, and its temporary highlight lasts two seconds', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { window } = new JSDOM('<div data-library-item="voice" tabindex="-1"></div><div data-library-item="other:voice" tabindex="-1"></div>')
  const [, row] = window.document.querySelectorAll('[data-library-item]')
  let options
  row.scrollIntoView = value => { options = value }
  const cleanup = highlightLibraryRow(window.document, { itemId: 'other:voice', category: 'update' })
  assert.equal(row.dataset.libraryHighlight, 'update')
  assert.equal(window.document.querySelectorAll('[data-library-highlight]').length, 1)
  assert.equal(window.document.activeElement, row)
  assert.equal(options.block, 'center')
  t.mock.timers.tick(1999)
  assert.equal(row.dataset.libraryHighlight, 'update')
  t.mock.timers.tick(1)
  assert.equal(row.hasAttribute('data-library-highlight'), false)
  cleanup()
  assert.equal(highlightLibraryRow(window.document, { itemId: 'missing', category: 'needs' }), undefined)
  window.close()
})
