import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cleanLibraryUpdates, createLibraryUpdates, libraryUpdatePlace, mergeLibraryUpdates, readyUpdateCount,
} from '../library-updates.js'

const READY = { available: true, pendingUpdateState: 'none' }
const CURRENT = { available: false, pendingUpdateState: 'none' }
const STATE_PATH = '/api/storage/apps/39/store/library-updates.json'

// The platform routes the open Store's writer uses: versioned storage and the
// badge's revision rule. `badgeStatus` answers badge writes when set;
// `badgeKinds: false` is a Möbius from before badge kinds, which drops `kind`.
function fakeMoebius() {
  const platform = {
    file: null, version: 0, badge: { count: 0, revision: null }, badgeWrites: [], badgeStatus: null,
    badgeKinds: true, conflicts: 0,
    async fetch(url, init = {}) {
      const method = init.method || 'GET'
      if (url === STATE_PATH && method === 'GET') {
        if (!platform.file) return new Response('', { status: 404 })
        return new Response(JSON.stringify(platform.file), { status: 200, headers: { ETag: `"${platform.version}"` } })
      }
      if (url === STATE_PATH && method === 'PUT') {
        const expected = platform.file ? `"${platform.version}"` : null
        const sent = init.headers['If-Match'] || null
        if (platform.conflicts > 0) {
          platform.conflicts -= 1
          return new Response('', { status: 412 })
        }
        if (sent !== expected || (!expected && init.headers['If-None-Match'] !== '*')) {
          return new Response('', { status: 412 })
        }
        platform.file = JSON.parse(init.body)
        platform.version += 1
        return new Response(null, { status: 204 })
      }
      if (url === '/api/apps/39/badge') {
        const body = JSON.parse(init.body)
        platform.badgeWrites.push(body)
        if (platform.badgeStatus) return new Response('', { status: platform.badgeStatus })
        const applied = platform.badge.revision === null || body.revision > platform.badge.revision
        if (applied) platform.badge = platform.badgeKinds ? body : { count: body.count, revision: body.revision }
        return new Response(JSON.stringify({ ...platform.badge, applied }), { status: 200 })
      }
      throw new Error(`unexpected ${method} ${url}`)
    },
  }
  return platform
}

async function withPlatform(platform, run) {
  const oldFetch = globalThis.fetch
  globalThis.fetch = platform.fetch
  try {
    return await run(createLibraryUpdates({ appId: 39, token: 'app-token' }))
  } finally {
    globalThis.fetch = oldFetch
  }
}

test('a round reports the Library\'s ready updates as the sidebar count', async () => {
  const platform = fakeMoebius()
  await withPlatform(platform, async (library) => {
    const generation = await library.claim()
    assert.equal(await library.record(generation, {
      checks: { 7: READY, 8: { ...READY, pendingUpdateState: 'needs_resolution' }, 9: CURRENT },
      present: [7, 8, 9, 39],
    }), 'reported')
  })

  assert.equal(platform.badge.count, 1)
  assert.equal(platform.badge.revision, platform.file.generation)
})

test('the sidebar count is announced as available updates, not unread items', async () => {
  const platform = fakeMoebius()
  await withPlatform(platform, async (library) => {
    await library.record(await library.claim(), { checks: { 7: READY }, present: [7] })
  })

  assert.equal(platform.badge.kind, 'updates')
})

test('a Möbius from before badge kinds still shows the count', async () => {
  const platform = fakeMoebius()
  platform.badgeKinds = false
  await withPlatform(platform, async (library) => {
    assert.equal(await library.record(await library.claim(), { checks: { 7: READY, 8: READY }, present: [7, 8] }), 'reported')
    assert.equal(await library.record(await library.claim(), { checks: { 7: CURRENT }, present: [7, 8] }), 'reported')
  })

  assert.deepEqual(platform.badge, { count: 1, revision: platform.file.generation })
})

test('a round claimed before an update never restores the count it cleared', async () => {
  const platform = fakeMoebius()
  await withPlatform(platform, async (library) => {
    const sweep = await library.claim()
    const afterUpdate = await library.claim()
    await library.record(afterUpdate, { checks: { 7: CURRENT }, present: [7] })
    await library.record(sweep, { checks: { 7: READY }, present: [7] })
  })

  assert.equal(platform.file.apps['7'].place, 'none')
  assert.equal(platform.badge.count, 0)
})

test('a check without an answer keeps the last confirmed place', async () => {
  const platform = fakeMoebius()
  await withPlatform(platform, async (library) => {
    await library.record(await library.claim(), { checks: { 7: READY }, present: [7] })
    await library.record(await library.claim(), { checks: { 7: { available: null } }, present: [7] })
  })

  assert.equal(platform.badge.count, 1)
})

test('a failed badge write is reported again by the next round, unchanged count and all', async () => {
  const platform = fakeMoebius()
  platform.badge = { count: 2, revision: null }
  await withPlatform(platform, async (library) => {
    platform.badgeStatus = 503
    assert.equal(await library.record(await library.claim(), { checks: { 7: CURRENT }, present: [7] }), 'failed')
    platform.badgeStatus = null
    assert.equal(await library.record(await library.claim(), { checks: { 7: CURRENT }, present: [7] }), 'reported')
  })

  assert.deepEqual(platform.badgeWrites.map(write => write.count), [0, 0])
  assert.equal(platform.badge.count, 0)
})

test('a Möbius without badges stops the Store reporting', async () => {
  const platform = fakeMoebius()
  platform.badgeStatus = 404
  await withPlatform(platform, async (library) => {
    assert.equal(await library.record(await library.claim(), { checks: { 7: READY }, present: [7] }), 'unsupported')
    assert.equal(await library.claim(), null)
  })
})

test('a concurrent write is read and applied again', async () => {
  const platform = fakeMoebius()
  platform.conflicts = 1
  await withPlatform(platform, async (library) => {
    assert.equal(await library.claim(), 1)
  })

  assert.equal(platform.file.generation, 1)
})

test('an unclassified receipt keeps a known conflict; replay-pending updates are ready', () => {
  assert.equal(libraryUpdatePlace({ ...READY, pendingUpdateState: 'unknown' }, 'waiting'), 'waiting')
  assert.equal(libraryUpdatePlace({ ...READY, pendingUpdateState: 'unknown' }, 'none'), 'ready')
  assert.equal(libraryUpdatePlace({ ...READY, pendingUpdateState: 'replay_pending' }, null), 'ready')
  assert.equal(libraryUpdatePlace({ available: null, candidateRejected: { code: 'repository_moved', message: 'Moved' } }, 'ready'), 'none')
  assert.equal(libraryUpdatePlace(null, 'ready'), null)
})

test('apps that left the Library stop counting, and a few-row round removes nobody', () => {
  const state = cleanLibraryUpdates({
    generation: 4,
    apps: { 7: { place: 'ready', generation: 3 }, 8: { place: 'ready', generation: 3 } },
    listings: { 7: 'app_seven', 8: 'app_eight' },
  })

  const partial = mergeLibraryUpdates(state, { generation: 5, checks: { 7: READY } })
  assert.equal(readyUpdateCount(partial), 2)

  const full = mergeLibraryUpdates(state, { generation: 5, checks: { 7: READY }, present: [7, 39] })
  assert.equal(readyUpdateCount(full), 1)
  assert.deepEqual(full.listings, { 7: 'app_seven' })
})

test('the Library records the listing each pinned install updates from', () => {
  const state = cleanLibraryUpdates({ generation: 1, listings: { 7: 'app_old' } })

  const next = mergeLibraryUpdates(state, { generation: 2, listings: { 7: null, 8: 'app_trip', 9: 'not a listing' } })

  assert.deepEqual(next.listings, { 8: 'app_trip' })
})

test('a record restored behind the badge reports the latest record past it', async () => {
  const platform = fakeMoebius()
  platform.badge = { count: 4, revision: 50 }
  platform.file = { generation: 2, apps: { 7: { place: 'ready', generation: 1 } } }
  await withPlatform(platform, async (library) => {
    assert.equal(await library.record(await library.claim(), { checks: { 7: CURRENT }, present: [7] }), 'reported')
  })

  assert.equal(platform.badge.count, 0)
  assert.ok(platform.file.generation > 50)
})
