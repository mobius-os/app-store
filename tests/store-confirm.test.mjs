import assert from 'node:assert/strict'
import test from 'node:test'

import { confirmInMobius, storeConfirmOffered } from '../store-confirm.js'

function withShell(request, run) {
  const old = globalThis.window
  globalThis.window = { mobius: request ? { ownerGrant: { request } } : {} }
  return Promise.resolve(run()).finally(() => { globalThis.window = old })
}

test('the sheet is used only where Möbius advertises it and the shell can ask', () => withShell(async () => true, () => {
  assert.equal(storeConfirmOffered({ storeConfirm: true }), true)
  assert.equal(storeConfirmOffered({ storeConfirm: false }), false)
  assert.equal(storeConfirmOffered(null), false)
  window.mobius = {}
  assert.equal(storeConfirmOffered({ storeConfirm: true }), false, 'an older shell has no sheet')
}))

test('a confirmed change resolves; a closed sheet is a quiet cancel; a refusal keeps Möbius’s words', async () => {
  const asked = []
  await withShell(async (...args) => { asked.push(args); return true },
    () => confirmInMobius({ operation: 'stop', app_id: 5 }))
  assert.deepEqual(asked, [['store', {}, { operation: 'stop', app_id: 5 }]])
  await withShell(async () => false, () => assert.rejects(confirmInMobius({ operation: 'stop', app_id: 5 }),
    error => error.cancelled === true))
  await withShell(async () => { throw Object.assign(new Error('This app is not shared privately.'), { code: 'x' }) },
    () => assert.rejects(confirmInMobius({ operation: 'stop', app_id: 5 }),
      error => error.message === 'This app is not shared privately.' && error.code === 'x' && !error.cancelled))
})
