import assert from 'node:assert/strict'
import test from 'node:test'
import { APP_OUTDATED, NEEDS_NEWER_MOBIUS, mismatchCode, missingAdditions, missingAdditionsText, missingInstalledAdditions, mobiusUpdatesSection } from '../compatibility.js'
import { responseError } from '../api.js'
import { appLifecycleFor, libraryCollections } from '../domain.js'

const refusal = (detail, status = 400) => responseError(status, JSON.stringify({ detail }), 'failed')

test('a refusal from a Möbius that sends no code still says which side is behind', () => {
  assert.equal(refusal('Unknown capability `chat.draft.read`.').code, NEEDS_NEWER_MOBIUS)
  assert.equal(refusal('This app requires capabilities this Möbius build does not provide: take_payments. Update Möbius, then install.').code, NEEDS_NEWER_MOBIUS)
  assert.equal(refusal('Manifest permission `permissions.job_secret_read` has been removed; apps never read key values.').code, APP_OUTDATED)
})

test('a coded refusal is trusted over its words, and unrelated failures stay ordinary', () => {
  assert.equal(refusal({ code: NEEDS_NEWER_MOBIUS, message: 'Anything' }).code, NEEDS_NEWER_MOBIUS)
  assert.equal(refusal({ code: 'repository_moved', message: 'Unknown capability `x`.' }, 409).code, 'repository_moved')
  assert.equal(refusal('Manifest `permissions.cross_app_access` must be one of none/read/write.').code, null)
  assert.equal(mismatchCode(null, 'www.mobius.you rate-limited this app request.'), null)
})

const contributes = {
  actions: [{ id: 'save', title: 'Save to Notes', in: ['message', 'chat'], opens: 'saver' }],
  components: [{ id: 'saver', title: 'Save to Notes' }, { id: 'pet', title: 'Dragon', in: ['new-chat'] }],
}
const manifest = { version: '1.4.0', contributes }

test('additions this Möbius left out are named once; ones that still show somewhere are not', () => {
  assert.deepEqual(missingAdditions(manifest, {}), ['Save to Notes', 'Dragon'])
  assert.deepEqual(missingAdditions(manifest, { contributes: {
    actions: [{ id: 'save', in: ['message'] }], components: [{ id: 'saver', in: [] }, { id: 'pet', in: [] }],
  } }), ['Dragon'])
  assert.deepEqual(missingAdditions({ version: '1' }, {}), [])
  assert.equal(missingAdditionsText(['Save to Notes']), '“Save to Notes” needs a newer Möbius. Everything else works.')
  assert.equal(missingAdditionsText(['A', 'B', 'C']), '“A”, “B” and “C” need a newer Möbius. Everything else works.')
})

test('an installed app is measured by what this Möbius accepts today, not by what it accepted at install', () => {
  const lacksPlace = { contributes: { actions: [{ id: 'save', in: ['message', 'chat'] }], components: [{ id: 'saver', in: [] }, { id: 'pet', in: [] }] } }
  const knowsPlace = { contributes: { ...lacksPlace.contributes, components: [{ id: 'saver', in: [] }, { id: 'pet', in: ['new-chat'] }] } }
  const app = { version: '1.4.0', capability_contract: lacksPlace }
  const missing = (contract, row = app) => missingInstalledAdditions({ manifest, capability_contract: contract }, row)
  assert.deepEqual(missing({}), ['Save to Notes', 'Dragon'], 'a Möbius without additions')
  assert.deepEqual(missing(lacksPlace), ['Dragon'], 'a Möbius without that place')
  assert.deepEqual(missing(knowsPlace), [], 'Möbius was updated since the app was installed')
  assert.deepEqual(missing({}, { ...app, version: '1.3.0' }), [], 'the listing describes another release')
  assert.deepEqual(missing({}, null), [])
  assert.deepEqual(missingInstalledAdditions(null, app), [], 'not read yet')
  assert.deepEqual(missingInstalledAdditions(null, {}), [], 'nor a version')
})

const item = { id: 'notes', manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-notes/main/mobius.json', manifest: { id: 'notes', name: 'Notes', version: '2.0.0' } }
const installed = [{ id: 7, slug: 'notes', name: 'Notes', version: '1.0.0', manifest_url: item.manifest_url }]
const lifecycle = code => appLifecycleFor(item, { installed, updateChecks: { 7: { available: null, pendingUpdateState: 'none', candidateRejected: { code, message: 'raw words' } } } })

test('an update that needs a newer Möbius waits in Needs you; one only its maker can repair asks nothing', () => {
  const newer = lifecycle(NEEDS_NEWER_MOBIUS)
  assert.deepEqual([newer.key, newer.statusLabel, newer.statusDetail], ['rejected', 'Needs a newer Möbius', 'The new version needs a newer Möbius.'])
  const outdated = lifecycle(APP_OUTDATED)
  assert.deepEqual([outdated.key, outdated.statusLabel], ['installed', 'Installed'])
  assert.equal(outdated.hasUpdate, false)
  const needs = state => libraryCollections([item], new Map([[item.id, state]])).some(group => group.id === 'attention')
  assert.deepEqual([needs(newer), needs(outdated)], [true, false])
})

test('Update Möbius opens Updates where Settings can, and the group above it where it cannot', () => {
  assert.equal(mobiusUpdatesSection({ settingsUpdates: true }), 'updates')
  assert.equal(mobiusUpdatesSection({}), 'customization')
  assert.equal(mobiusUpdatesSection(undefined), 'customization')
})
