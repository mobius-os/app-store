import assert from 'node:assert/strict'
import test from 'node:test'
import { createStoredList } from '../stored-list.js'

// Owner collections as Library keeps them: id, name and the app ids inside.
const clean = value => (Array.isArray(value) ? value.filter(entry => entry && typeof entry.id === 'string') : [])
const PATH = 'library-collections.json'

// One server copy shared by every device, with the runtime's version rules:
// If-Match must name the current version and If-None-Match only creates.
function server(initial) {
  const state = { value: initial, version: initial == null ? 0 : 1, writes: 0 }
  const tag = () => `"v${state.version}"`
  const conflict = () => Object.assign(new Error('412'), { code: 'conflict', status: 412 })
  function device({ failReads = 0, gate = null, beforeWrite = null, offline = false } = {}) {
    let failures = failReads
    return {
      async get() { return state.value == null ? null : structuredClone(state.value) },
      async set() { throw new Error('a version-checked list never writes blindly') },
      async getWithVersion(path) {
        assert.equal(path, PATH)
        if (gate) await gate
        if (offline) return { value: null, version: null, offline: true }
        if (failures > 0) { failures -= 1; throw new Error('HTTP 503') }
        return state.value == null
          ? { value: null, version: undefined }
          : { value: structuredClone(state.value), version: tag() }
      },
      async durableWrite(path, value, opts) {
        assert.equal(path, PATH)
        if (beforeWrite) { const run = beforeWrite; beforeWrite = null; await run() }
        if (opts.ifNoneMatch && state.value != null) throw conflict()
        if (opts.ifMatch && opts.ifMatch !== tag()) throw conflict()
        if (!opts.ifMatch && !opts.ifNoneMatch) throw new Error('unconditional write')
        state.value = structuredClone(value)
        state.version += 1
        state.writes += 1
        return { durability: 'synced', path, version: tag() }
      },
    }
  }
  return { state, device }
}

const own = (id, items = []) => ({ id, name: id, items })
const add = entry => list => [...list.filter(c => c.id !== entry.id), entry]
const ids = list => list.map(c => c.id)

test('a failed first read on a cold cache is not an empty list: the next create keeps every stored collection', async () => {
  const host = server([own('own:trips'), own('own:work')])
  const views = []
  const list = createStoredList({ storage: host.device({ failReads: 1 }), path: PATH, clean, onChange: view => views.push(view) })
  await list.loaded
  assert.deepEqual(list.current(), { value: [], status: 'error' })
  assert.equal(host.state.writes, 0, 'a failed read writes nothing')

  await list.update(add(own('own:new')))
  assert.deepEqual(ids(host.state.value), ['own:trips', 'own:work', 'own:new'])
  assert.deepEqual(ids(list.current().value), ['own:trips', 'own:work', 'own:new'])
  assert.equal(list.current().status, 'ready')
})

test('an edit whose fresh read fails is refused and the shown list goes back to the stored one', async () => {
  const host = server([own('own:trips')])
  const list = createStoredList({ storage: host.device({ failReads: 2 }), path: PATH, clean })
  await list.loaded
  await assert.rejects(list.update(list => list.filter(c => c.id !== 'own:trips')), /HTTP 503/)
  assert.deepEqual(ids(host.state.value), ['own:trips'])
  assert.equal(host.state.writes, 0)
  assert.deepEqual(list.current().value, [], 'nothing was confirmed yet, so nothing is shown as stored')
})

test('a create before the first read settles waits for it and keeps the stored collections', async () => {
  const host = server([own('own:trips')])
  let release
  const gate = new Promise(resolve => { release = resolve })
  const list = createStoredList({ storage: host.device({ gate }), path: PATH, clean })
  const saving = list.update(add(own('own:new')))
  assert.deepEqual(ids(list.current().value), ['own:new'], 'the edit shows at once')
  assert.equal(host.state.writes, 0)
  release()
  await saving
  assert.deepEqual(ids(host.state.value), ['own:trips', 'own:new'])
  assert.deepEqual(ids(list.current().value), ['own:trips', 'own:new'])
})

test('concurrent edits from two devices are both kept', async () => {
  const host = server([own('own:trips')])
  const phone = createStoredList({ storage: host.device(), path: PATH, clean })
  // The desktop's write lands between the phone's read and its write.
  const phoneDevice = host.device({ beforeWrite: () => desktop.update(add(own('own:desktop'))) })
  const desktop = createStoredList({ storage: host.device(), path: PATH, clean })
  await Promise.all([phone.loaded, desktop.loaded])
  const racing = createStoredList({ storage: phoneDevice, path: PATH, clean })
  await racing.loaded
  await racing.update(add(own('own:phone')))
  assert.deepEqual(ids(host.state.value), ['own:trips', 'own:desktop', 'own:phone'])

  // A device that loaded before both edits still keeps them.
  await phone.update(list => list.map(c => c.id === 'own:trips' ? { ...c, items: ['voice'] } : c))
  assert.deepEqual(ids(host.state.value), ['own:trips', 'own:desktop', 'own:phone'])
  assert.deepEqual(host.state.value[0].items, ['voice'])
})

test('a first-ever list is created only if no other device created one meanwhile', async () => {
  const host = server(null)
  const first = createStoredList({ storage: host.device({ beforeWrite: () => other.update(add(own('own:other'))) }), path: PATH, clean })
  const other = createStoredList({ storage: host.device(), path: PATH, clean })
  await Promise.all([first.loaded, other.loaded])
  assert.equal(first.current().status, 'ready')
  await first.update(add(own('own:first')))
  assert.deepEqual(ids(host.state.value), ['own:other', 'own:first'])
})

test('offline, the cached copy is no base for a write', async () => {
  const host = server([own('own:trips')])
  const list = createStoredList({ storage: host.device({ offline: true }), path: PATH, clean })
  await list.loaded
  assert.equal(list.current().status, 'error')
  await assert.rejects(list.update(add(own('own:new'))), /cannot be changed/)
  assert.deepEqual(ids(host.state.value), ['own:trips'])
})

test('a stored change pushed to this device replaces the shown list, and a null never clears it', async () => {
  const host = server([own('own:trips')])
  let push
  const storage = { ...host.device(), subscribe(path, cb) { push = cb; return () => { push = null } } }
  const list = createStoredList({ storage, path: PATH, clean })
  await list.loaded
  push(null)
  assert.deepEqual(ids(list.current().value), ['own:trips'])
  push([own('own:trips'), own('own:elsewhere')])
  assert.deepEqual(ids(list.current().value), ['own:trips', 'own:elsewhere'])
  list.dispose()
  assert.equal(push, null)
})
