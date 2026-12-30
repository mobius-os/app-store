import assert from 'node:assert/strict'
import test from 'node:test'

import {
  acceptPrivateInvite,
  declinePrivateInvite,
  invitePrivatePerson,
  leavePrivateApp,
  loadPrivateInvites,
  loadPrivateShares,
  loadReceivedPrivateApps,
  privateRoutesMissing,
  privateSharingError,
  removePrivatePerson,
  sharePrivately,
  stopPrivateShare,
} from '../api.js'
import {
  acceptedNotInstalled,
  githubLogin,
  inviteAgeText,
  invitesWaiting,
  personRow,
  privateSharingProblem,
  shareStatusLine,
  sharedByIndex,
  sharedByText,
} from '../private-sharing.js'
import { storeDestinationFromIntent } from '../domain.js'
import { restoredStoreLocation } from '../store-location.js'

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
const NOW = Date.parse('2026-12-07T12:00:00Z')
const daysAgo = days => new Date(NOW - days * 86_400_000).toISOString()

// Every request the code under test makes, answered by `answer`.
async function withFetch(answer, run) {
  const calls = []
  const old = globalThis.fetch
  globalThis.fetch = async (url, options = {}) => {
    const call = { url: String(url), method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : undefined, headers: options.headers }
    calls.push(call)
    return answer(call)
  }
  try {
    return { result: await run(), calls }
  } finally {
    globalThis.fetch = old
  }
}

const rawInvite = (id, extra = {}) => ({
  id, repository: 'maya-dev/mobius-trip', from: { login: 'maya-dev', avatar_url: 'https://avatars.githubusercontent.com/u/1' },
  app_name: 'Trip Splitter', summary: 'Split costs on group trips.', invited_at: daysAgo(2), expired: false, ...extra,
})

test('the invite list is read into the Store’s own shape, expired invites included', async () => {
  const { result, calls } = await withFetch(() => json({ invites: [rawInvite(7), rawInvite(8, { expired: true, app_name: '' })] }),
    () => loadPrivateInvites('tok'))
  assert.equal(calls[0].url, '/api/private-invites')
  assert.equal(calls[0].headers.Authorization, 'Bearer tok')
  assert.equal(result.available, true)
  assert.equal(result.privateAccess, true)
  assert.deepEqual(result.invites[0], {
    id: '7', repository: 'maya-dev/mobius-trip',
    from: { login: 'maya-dev', avatarUrl: 'https://avatars.githubusercontent.com/u/1' },
    appName: 'Trip Splitter', summary: 'Split costs on group trips.', invitedAt: daysAgo(2), expired: false,
  })
  assert.equal(result.invites[1].expired, true)
  assert.equal(result.invites[1].appName, 'mobius-trip', 'a missing app name falls back to the repository name')
})

test('a Möbius without the private-sharing routes hides them instead of failing', async () => {
  const generic = [
    () => json({ detail: 'Not Found' }, 404),
    () => json({}, 404),
    () => json({ detail: 'Method Not Allowed' }, 405),
    () => new Response('<!doctype html><title>Möbius</title>', { status: 200, headers: { 'content-type': 'text/html' } }),
  ]
  for (const answer of generic) {
    for (const load of [loadPrivateInvites, loadReceivedPrivateApps, loadPrivateShares]) {
      const { result } = await withFetch(answer, () => load('tok'))
      assert.deepEqual(result, { available: false }, `${load.name} reads absence`)
    }
  }
})

test('a real answer from routes that exist is never read as absence', async () => {
  const blocked = () => json({ detail: 'Private GitHub access is required.', code: 'github_private_access_required' }, 409)
  assert.deepEqual((await withFetch(blocked, () => loadPrivateInvites('tok'))).result,
    { available: true, privateAccess: false, invites: [] })
  // The received list is answered from the platform's own records whatever
  // GitHub says, so a refusal there is a failed read: it throws and the Store
  // keeps the shared apps it last knew (they never leak into Discover).
  await assert.rejects(withFetch(blocked, () => loadReceivedPrivateApps('tok')), /Private GitHub access/)
  const shares = (await withFetch(blocked, () => loadPrivateShares('tok'))).result
  assert.equal(shares.available, true)
  assert.equal(shares.github.privateAccess, false)
  // A server failure keeps whatever the Store last knew: the read throws.
  await assert.rejects(withFetch(() => json({ detail: 'boom' }, 500), () => loadPrivateInvites('tok')), /boom/)
  // So do GitHub's own failures, which the Invites tab shows with Try again.
  for (const [status, code] of [[409, 'github_reconnect_required'], [429, 'github_rate_limited'], [502, 'github_unavailable']]) {
    const failure = () => json({ detail: 'GitHub said no.', code }, status)
    for (const load of [loadPrivateInvites, loadReceivedPrivateApps]) {
      await assert.rejects(withFetch(failure, () => load('tok')), error => error.code === code && error.status === status,
        `${load.name} throws ${code}`)
    }
  }
  assert.equal(privateRoutesMissing({ status: 404, code: 'github_user_not_found' }), false)
  assert.equal(privateRoutesMissing({ status: 409, code: null }), false)
  assert.equal(privateRoutesMissing({ status: 404, code: null }), true)
})

test('the platform’s own error shape keeps its code and its problem list', () => {
  const check = privateSharingError(422, JSON.stringify({
    detail: 'Fix these problems before sharing this app.', code: 'publication_check_failed',
    problems: [{ code: 'secret_in_source', message: 'A key is committed in config.js.' }, { code: 'no_license', message: 'Choose a license.' }],
  }))
  assert.equal(check.code, 'publication_check_failed')
  assert.equal(check.message, 'Fix these problems before sharing this app.')
  assert.deepEqual(check.problems, ['A key is committed in config.js.', 'Choose a license.'])
  // Auth refusals stay plain {detail}: an error, never "routes missing".
  const auth = privateSharingError(403, JSON.stringify({ detail: 'Not allowed.' }))
  assert.equal(auth.code, null)
  assert.equal(privateRoutesMissing(auth), false)
})

test('platform errors keep their code and problem list in either JSON shape', () => {
  const flat = privateSharingError(409, JSON.stringify({ detail: 'Already public.', code: 'app_published_publicly' }))
  assert.equal(flat.code, 'app_published_publicly')
  assert.equal(flat.message, 'Already public.')
  const nested = privateSharingError(422, JSON.stringify({ detail: {
    code: 'publication_check_failed', message: 'Fix these first.',
    checklist: [{ label: 'License', message: 'Choose a license', done: false }, { label: 'Icon', done: true }, 'No secrets in source'],
  } }))
  assert.equal(nested.code, 'publication_check_failed')
  assert.equal(nested.message, 'Fix these first.')
  assert.deepEqual(nested.problems, ['License: Choose a license', 'No secrets in source'])
  assert.equal(privateSharingError(502, '<html>bad gateway</html>', 'Try again.').message, 'Try again.')
})

test('received apps read into Shared by entries keyed by installed app id', async () => {
  const { result } = await withFetch(() => json([
    { app_id: 21, repository: 'maya-dev/mobius-trip', from_login: 'maya-dev', access: 'removed' },
    { app_id: 22, repository: 'jonas-k/mobius-plants', from_login: 'jonas-k', access: 'surprise' },
    { repository: 'no/id' },
  ]), () => loadReceivedPrivateApps('tok'))
  assert.deepEqual(result.apps, [
    { appId: '21', repository: 'maya-dev/mobius-trip', fromLogin: 'maya-dev', access: 'removed' },
    { appId: '22', repository: 'jonas-k/mobius-plants', fromLogin: 'jonas-k', access: 'unknown' },
  ])
  assert.deepEqual(result.pending, [], 'an older bare list has no pending installs')
  const index = sharedByIndex(result.apps)
  assert.equal(sharedByText(index.get('21')), 'Shared by @maya-dev')
  assert.equal(sharedByText(index.get('99')), '')
})

test('accepted shares not installed yet come from the platform, including accepts made on GitHub', async () => {
  const manifestUrl = 'https://raw.githubusercontent.com/jonas-k/mobius-plants/main/mobius.json'
  const { result } = await withFetch(() => json({
    apps: [{ app_id: 21, repository: 'maya-dev/mobius-trip', from_login: 'maya-dev', access: 'unknown' }],
    pending: [
      { repository: 'jonas-k/mobius-plants', repository_id: 9, from_login: 'jonas-k', from_avatar_url: '', app_name: 'Plant Diary',
        accepted_at: daysAgo(1), manifest_url: manifestUrl, access: 'ok' },
      { repository: 'sara-p/mobius-old', from_login: 'sara-p', app_name: '', manifest_url: 'javascript:alert(1)' },
      { repository: 'sara-p/mobius-notes', from_login: 'sara-p', manifest_url: 'https://raw.githubusercontent.com/sara-p/mobius-notes/main/mobius.json' },
    ],
    github: 'ok',
  }), () => loadReceivedPrivateApps('tok'))
  assert.equal(result.apps[0].access, 'unknown')
  assert.deepEqual(result.pending, [
    { repository: 'jonas-k/mobius-plants', manifestUrl, appName: 'Plant Diary', from: { login: 'jonas-k', avatarUrl: '' }, acceptedAt: daysAgo(1), access: 'ok' },
    { repository: 'sara-p/mobius-notes', manifestUrl: 'https://raw.githubusercontent.com/sara-p/mobius-notes/main/mobius.json',
      appName: 'mobius-notes', from: { login: 'sara-p', avatarUrl: '' }, acceptedAt: '', access: 'unknown' },
  ], 'an unusable manifest address is dropped before anything can install it')
})

test('shares read the sharer’s GitHub readiness and each person’s state', async () => {
  const { result } = await withFetch(() => json({
    github: { connected: true, login: 'sam-sharer', private_access: true },
    shares: [{
      app_id: 5, app_name: 'Budget Buddy', repository: 'sam-sharer/mobius-budget', repository_url: 'https://github.com/sam-sharer/mobius-budget',
      sent_commit: 'a'.repeat(40), accepted_commit: 'b'.repeat(40), has_unsent_changes: true, sent_at: daysAgo(3),
      people: [{ login: 'maya-dev', avatar_url: '', status: 'joined', invited_at: daysAgo(6) }, { status: 'joined' }],
    }],
  }), () => loadPrivateShares('tok'))
  assert.deepEqual(result.github, { connected: true, login: 'sam-sharer', privateAccess: true })
  assert.equal(result.shares[0].appId, '5')
  assert.equal(result.shares[0].hasUnsentChanges, true)
  assert.deepEqual(result.shares[0].people, [{ login: 'maya-dev', avatarUrl: '', status: 'joined', invitedAt: daysAgo(6), expiresAt: '' }])
  assert.equal(result.shares[0].peopleAvailable, true)
  assert.equal(shareStatusLine(result.shares[0]), 'Shared privately · 1 person')
  assert.equal(shareStatusLine(null), 'Not published')
})

test('each invite and share action calls exactly its contract route', async () => {
  const { calls } = await withFetch(({ url }) => {
    if (url.endsWith('/accept')) return json({ repository: 'maya-dev/mobius-trip', manifest_url: 'https://raw.githubusercontent.com/maya-dev/mobius-trip/main/mobius.json' })
    if (url === '/api/private-shares/5' ) return json({ app_id: 5, people: [] })
    if (url.endsWith('/people')) return json({ login: 'lena-codes', status: 'invited', invited_at: daysAgo(0) })
    return new Response(null, { status: 204 })
  }, async () => {
    const accepted = await acceptPrivateInvite('tok', 7)
    assert.deepEqual(accepted, { repository: 'maya-dev/mobius-trip', manifestUrl: 'https://raw.githubusercontent.com/maya-dev/mobius-trip/main/mobius.json' })
    await declinePrivateInvite('tok', 8)
    await leavePrivateApp('tok', 'maya-dev/mobius-trip')
    assert.equal((await sharePrivately('tok', 5)).appId, '5')
    assert.equal((await invitePrivatePerson('tok', 5, 'lena-codes')).login, 'lena-codes')
    await removePrivatePerson('tok', 5, 'jonas-k')
    await stopPrivateShare('tok', 5)
  })
  assert.deepEqual(calls.map(call => [call.method, call.url, call.body]), [
    ['POST', '/api/private-invites/7/accept', undefined],
    ['POST', '/api/private-invites/8/decline', undefined],
    ['POST', '/api/private-invites/leave', { repository: 'maya-dev/mobius-trip' }],
    ['POST', '/api/private-shares/5', {}],
    ['POST', '/api/private-shares/5/people', { login: 'lena-codes' }],
    ['DELETE', '/api/private-shares/5/people/jonas-k', undefined],
    ['DELETE', '/api/private-shares/5', undefined],
  ])
})

test('an accept answer without a usable manifest URL is refused before any install', async () => {
  await assert.rejects(withFetch(() => json({ repository: 'x/y', manifest_url: 'javascript:alert(1)' }),
    () => acceptPrivateInvite('tok', 7)), /http/)
})

test('people show how long an invite has left and offer the one action that fits', () => {
  assert.deepEqual(personRow({ status: 'joined' }, NOW), { status: 'Joined', tone: 'ok', action: 'remove', label: 'Remove' })
  assert.equal(personRow({ status: 'invited', invitedAt: daysAgo(2) }, NOW).status, 'Invited · expires in 5 days')
  assert.equal(personRow({ status: 'invited', invitedAt: daysAgo(6.5) }, NOW).status, 'Invited · expires today')
  assert.equal(personRow({ status: 'invited', invitedAt: daysAgo(2) }, NOW).label, 'Cancel')
  // The platform's own expiry wins over the seven-day estimate.
  assert.equal(personRow({ status: 'invited', invitedAt: daysAgo(2), expiresAt: new Date(NOW + 3 * 86_400_000).toISOString() }, NOW).status,
    'Invited · expires in 3 days')
  assert.deepEqual(personRow({ status: 'expired' }, NOW), { status: 'Invite expired', tone: '', action: 'again', label: 'Invite again' })
  assert.equal(inviteAgeText(daysAgo(2), NOW), '2 days ago')
  assert.equal(inviteAgeText(daysAgo(0.2), NOW), 'today')
  assert.equal(inviteAgeText('', NOW), '')
})

test('a typed GitHub username forgives @ and profile links but nothing else', () => {
  assert.equal(githubLogin(' @lena-codes '), 'lena-codes')
  assert.equal(githubLogin('https://github.com/lena-codes/'), 'lena-codes')
  for (const bad of ['', 'two words', '-lead', 'trail-', 'a--b', 'x'.repeat(40), '../etc']) assert.equal(githubLogin(bad), '')
})

test('every share error code reads as plain words, with GitHub settings only where they help', () => {
  const problem = code => privateSharingProblem({ code, message: 'raw', problems: ['License: choose one'] }, { login: 'lena-codes' })
  assert.equal(problem('github_private_access_required').settings, true)
  assert.match(problem('github_private_access_required').message, /Settings › GitHub/)
  assert.match(problem('app_published_publicly').message, /already public/)
  assert.match(problem('no_accepted_commit').message, /no finished version/)
  assert.deepEqual(problem('publication_check_failed').problems, ['License: choose one'])
  assert.equal(problem('github_user_not_found').message, 'There’s no GitHub account called @lena-codes.')
  assert.match(problem('cannot_invite_self').message, /your own GitHub account/)
  assert.equal(problem('something_new').message, 'raw')
  assert.equal(problem('github_reconnect_required').settings, true)
  assert.equal(problem('github_account_changed').settings, true)
  assert.equal(problem('github_account_changed').message, 'raw', 'Möbius says which account change it was')
  assert.match(problem('github_rate_limited').message, /GitHub is busy/)
  assert.match(problem('github_unavailable').message, /GitHub didn’t answer/)
  assert.match(problem('github_request_failed').message, /GitHub didn’t answer/)
  assert.match(problem('invite_expired').message, /expired/)
  assert.match(problem('invite_not_found').message, /no longer open/)
  assert.match(problem('repository_unavailable').message, /can’t be reached/)
  assert.match(problem('github_invite_refused').message, /wouldn’t invite @lena-codes/)
  assert.match(problem('share_not_found').message, /isn’t shared yet/)
  for (const code of ['app_published_publicly', 'no_accepted_commit', 'github_user_not_found', 'cannot_invite_self']) {
    assert.equal(problem(code).settings, undefined)
  }
})

test('only invites you can act on count as waiting; accepted apps leave once installed', () => {
  const invites = [{ id: '1', expired: false }, { id: '2', expired: true }]
  assert.equal(invitesWaiting(invites), 1)
  assert.equal(invitesWaiting([{ id: '2', expired: true }]), 0)
  const url = repository => `https://raw.githubusercontent.com/${repository}/main/mobius.json`
  const pending = [
    { repository: 'maya-dev/mobius-trip', manifestUrl: url('maya-dev/mobius-trip') },
    { repository: 'jonas-k/mobius-plants', manifestUrl: url('jonas-k/mobius-plants'), access: 'ok' },
    { repository: 'sara-p/mobius-gone', manifestUrl: url('sara-p/mobius-gone'), access: 'removed' },
    { repository: 'broken' },
  ]
  // An accept from this session the platform has not listed yet still waits,
  // once; one it already lists is not repeated.
  const justAccepted = [
    { repository: 'Jonas-K/mobius-plants', manifestUrl: url('jonas-k/mobius-plants') },
    { repository: 'lee-r/mobius-new', manifestUrl: url('lee-r/mobius-new') },
  ]
  const waiting = acceptedNotInstalled(pending, [{ appId: '21', repository: 'Maya-Dev/mobius-trip' }], justAccepted)
  assert.deepEqual(waiting.map(entry => entry.repository), ['jonas-k/mobius-plants', 'lee-r/mobius-new'])
  assert.equal(invitesWaiting(invites, waiting), 3)
})

test('the invite push opens Library › Shared, and that place survives a reload', () => {
  assert.deepEqual(storeDestinationFromIntent('invites'), { kind: 'invites' })
  assert.deepEqual(storeDestinationFromIntent(' Invites '), { kind: 'invites' })
  assert.equal(restoredStoreLocation({ tab: 'library', category: 'invites' }).category, 'invites')
})

test('an update check that finds the private source closed reports it for Access removed', async () => {
  const { fetchUpdateCheck } = await import('../api.js')
  const { result } = await withFetch(() => json({ update_available: null, source_access: 'removed', pending_update_state: 'none' }),
    () => fetchUpdateCheck(21, 'tok'))
  assert.equal(result.sourceAccess, 'removed')
  assert.equal(result.available, null)
  const open = await withFetch(() => json({ update_available: false, source_access: null }), () => fetchUpdateCheck(21, 'tok'))
  assert.equal('sourceAccess' in open.result, false)
})
