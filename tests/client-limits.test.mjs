import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import {
  fetchManifest, fetchUpdateCheck, loadInstalledApps, loadOfficialApps, loadProviderStatus,
  loadUpdateCandidatePreview, READ_DEADLINE_MS, UPDATE_CHECK_DEADLINE_MS,
} from '../api.js'
import { sleep } from '../sleep.js'

async function withFetch(impl, run) {
  const oldFetch = globalThis.fetch
  globalThis.fetch = impl
  try {
    return await run()
  } finally {
    globalThis.fetch = oldFetch
  }
}

function jsonResponse(body) {
  return new Response(JSON.stringify(body), {
    status: 200, headers: { 'Content-Type': 'application/json' },
  })
}

test('reviewing an update has no client deadline', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    const seen = []
    let respond
    const pending = withFetch((url, init) => {
      seen.push({ url, init })
      return new Promise(resolve => { respond = resolve })
    }, () => loadUpdateCandidatePreview(7, 'https://raw.example/apps/x/mobius.json', 'owner-token'))
    await Promise.resolve()
    assert.equal(seen[0].init.signal, undefined, 'no client-side abort signal without a caller')
    mock.timers.tick(30 * 60 * 1000)
    respond(jsonResponse({ source_digest: 'digest' }))
    assert.deepEqual(await pending, { source_digest: 'digest' })
  } finally {
    mock.timers.reset()
  }
})

test('a background update check that outlives its wall-clock deadline is unknown, not an error', async () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    let signal
    const pending = withFetch((url, init) => {
      signal = init.signal
      return new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })
    }, () => fetchUpdateCheck(7, 'owner-token'))
    await Promise.resolve()
    mock.timers.tick(UPDATE_CHECK_DEADLINE_MS - 1)
    assert.equal(signal.aborted, false)
    mock.timers.tick(1)
    assert.equal(signal.aborted, true)
    assert.equal(await pending, null)
  } finally {
    mock.timers.reset()
  }
})

// A connection that never answers: it settles only when its signal aborts.
function stalledFetch(seen = []) {
  return (url, init) => {
    seen.push(init.signal)
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
    })
  }
}

test('slow Store reads end at one shared deadline with a clear error', async () => {
  const signals = []
  await withFetch(stalledFetch(signals), async () => {
    await assert.rejects(
      loadInstalledApps('owner-token', { deadlineMs: 20 }),
      /Installed apps could not be reached/,
    )
    await assert.rejects(
      fetchManifest('https://raw.example/apps/x/mobius.json', 'owner-token', { deadlineMs: 20 }),
      /Manifest could not be reached/,
    )
    await assert.rejects(
      loadOfficialApps('owner-token', { deadlineMs: 20 }),
      { name: 'AbortError' },
    )
    assert.equal(await loadProviderStatus('owner-token', { deadlineMs: 20 }), null)
  })
  // A timed-out attempt is not retried: each read made exactly one request.
  assert.equal(signals.length, 4)
  assert.ok(signals.every(signal => signal.aborted))
  assert.ok(READ_DEADLINE_MS > 0 && READ_DEADLINE_MS <= 10_000)
})

test('a retry that cannot fit before the deadline reports the server answer at once', async () => {
  const started = Date.now()
  let answered = 0
  await withFetch(async (url, init) => {
    if (init.signal.aborted) throw init.signal.reason
    answered += 1
    return new Response('busy', { status: 503 })
  }, async () => {
    await assert.rejects(
      loadInstalledApps('owner-token', { deadlineMs: 5_000, retries: 2, retryDelayMs: 60_000 }),
      /Installed apps could not be loaded \(503\)/,
    )
    await assert.rejects(
      fetchManifest('https://raw.example/apps/x/mobius.json', 'owner-token', {
        deadlineMs: 5_000, retries: 2, retryDelayMs: 60_000,
      }),
      /Manifest fetch failed: 503/,
    )
    assert.equal(await loadProviderStatus('owner-token', { deadlineMs: 5_000, retryDelayMs: 60_000 }), null)
  })
  assert.equal(answered, 3, 'no read waited for a retry it could not make')
  assert.ok(Date.now() - started < 1_000)

  // A retry that fits still happens.
  let calls = 0
  await withFetch(async () => (++calls === 1 ? new Response('busy', { status: 503 }) : jsonResponse([])), async () => {
    assert.deepEqual(await loadInstalledApps('owner-token', { deadlineMs: 5_000, retryDelayMs: 1 }), [])
  })
  assert.equal(calls, 2)
})

test('a wait ends at once when its signal has already aborted, and early when it aborts', async () => {
  const started = Date.now()
  await sleep(60_000, AbortSignal.abort())
  const controller = new AbortController()
  const waiting = sleep(60_000, controller.signal)
  controller.abort()
  await waiting
  await sleep(1)
  assert.ok(Date.now() - started < 1_000)

  // A wait that finishes removes its abort listener: one long-lived signal
  // (a batch's watch) is shared by many waits.
  const shared = new AbortController()
  const added = [], removed = []
  const { addEventListener, removeEventListener } = shared.signal
  shared.signal.addEventListener = (type, listener, options) => { added.push(listener); addEventListener.call(shared.signal, type, listener, options) }
  shared.signal.removeEventListener = (type, listener, options) => { removed.push(listener); removeEventListener.call(shared.signal, type, listener, options) }
  for (let i = 0; i < 3; i++) await sleep(1, shared.signal)
  assert.equal(added.length, 3)
  assert.deepEqual(removed, added)
})

test('a response body that stalls past the deadline reads as unreachable', async () => {
  await withFetch(async (url, init) => new Response(new ReadableStream({
    start(controller) {
      init.signal.addEventListener('abort', () => controller.error(init.signal.reason), { once: true })
    },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } }), async () => {
    await assert.rejects(
      loadOfficialApps('owner-token', { deadlineMs: 20 }),
      { name: 'AbortError' },
    )
    await assert.rejects(
      loadInstalledApps('owner-token', { deadlineMs: 20, retries: 0 }),
      /Installed apps could not be reached/,
    )
  })
})
