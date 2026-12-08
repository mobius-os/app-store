import assert from 'node:assert/strict'
import test from 'node:test'
import { COMMUNITY_CATEGORIES } from '../constants.js'
import {
  catalogCategory, communityCatalogItems, dedupeCatalogDiscovery, filterCatalog, withAssignedCategories,
} from '../domain.js'

function bridge(id, repo, overrides = {}) {
  const [item] = communityCatalogItems([{
    id,
    repository: repo,
    repository_url: `https://github.com/${repo}`,
    latest_revision: { manifest_url: `https://www.mobius.you/source/${id}/mobius.json`, raw_base: `https://www.mobius.you/source/${id}/` },
    manifest: { id: 'slack-bridge', name: 'Slack Bridge' },
    ...overrides,
  }])
  return item
}

const archived = bridge('archived', 'alenbrkic-cod/slack-bridge')
const maintained = bridge('maintained', 'Mobius-Agent/slack-bridge')

test('browse and search keep the maintained Slack Bridge and its own listing', () => {
  for (const items of [[archived, maintained], [maintained, archived]]) {
    const browse = dedupeCatalogDiscovery(items)
    assert.deepEqual(browse, [maintained])
    assert.equal(browse[0], maintained, 'do not combine feedback, metadata, or install sources')
    assert.deepEqual(filterCatalog(browse, { query: 'Slack Bridge' }), [maintained])
    assert.equal(items.length, 2, 'Library and exact listing links keep their original rows')
  }
  assert.deepEqual(dedupeCatalogDiscovery([archived]), [archived], 'partial pages keep a result')
})

test('a same-name or unverified listing cannot join the known migration', () => {
  const sameTitleAndId = bridge('remix', 'alice/slack-remix')
  const fakeSource = bridge('spoof', 'mobius-agent/slack-bridge', { repository_url: '' })
  const differentPackage = bridge('different', 'mobius-agent/slack-bridge', {
    manifest: { ...maintained.manifest, package_id: 'urn:uuid:11111111-2222-4333-8444-555555555555' },
  })
  assert.deepEqual(dedupeCatalogDiscovery([archived, sameTitleAndId, fakeSource, differentPackage]),
    [archived, sameTitleAndId, fakeSource, differentPackage])
  assert.deepEqual(dedupeCatalogDiscovery([archived, maintained, sameTitleAndId]), [maintained, sameTitleAndId])
})

test('the category backfill is a repository default, not the creator choice', () => {
  const [assigned, creatorChoice] = withAssignedCategories(
    [maintained, { ...maintained, manifest: { ...maintained.manifest, store: { category: 'utilities' } } }],
    COMMUNITY_CATEGORIES,
  )
  assert.equal(catalogCategory(assigned), 'agent')
  assert.equal(catalogCategory(creatorChoice), 'utilities')
  assert.equal(maintained.assigned_category, undefined)
})

test('installed community apps find their own listing by id or repository, never a fork or a curated app', async () => {
  const { installedCommunityListingLookups, resolveInstalledCommunityListings, mergeInstalledCommunityListings, communityListingForInstalled } = await import('../domain.js')
  const raw = (repo, sha) => `https://raw.githubusercontent.com/${repo}/${sha}/mobius.json`
  const installed = [
    // Installed from the Host's preserved source: the URL names the listing.
    { id: 1, source_manifest: { id: 'notes', url: 'https://www.mobius.you/v1/community/source/app_notes/rev_1/mobius.json' } },
    // Installed at a commit: found by repository through the manifest id.
    { id: 2, manifest_url: `${raw('pub/timer', 'a'.repeat(40)).replace('/mobius.json', '')}#manifest-id=timer`, source_manifest: { id: 'timer', url: raw('pub/timer', 'a'.repeat(40)) } },
    // Represented by the curated catalog: its own locator stays in charge.
    { id: 3, manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-voice/main#manifest-id=voice', source_manifest: { id: 'voice', url: 'https://raw.githubusercontent.com/mobius-os/app-voice/main/mobius.json' } },
    // Tracking a branch: the platform's fallback follows the branch, and the
    // listing may lag behind it, so it is never looked up.
    { id: 4, manifest_url: 'https://raw.githubusercontent.com/pub/bridge/main#manifest-id=bridge', source_manifest: { id: 'bridge', url: raw('pub/bridge', 'main') } },
    // The Host's mutable current source is likewise followed by the platform.
    { id: 5, source_manifest: { id: 'clock', url: 'https://www.mobius.you/v1/community/source/app_clock/current/mobius.json' } },
  ]
  const curated = [{ id: 'voice', manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-voice/main/mobius.json', manifest: { id: 'voice' } }]
  // This device's install records name listings for the branch-tracking and
  // current-source installs too; that alone does not make them pinned.
  const records = JSON.stringify({ 4: { community_id: 'app_bridge' }, 5: { community_id: 'app_clock' } })
  const storage = { getItem: () => records }
  const lookups = installedCommunityListingLookups(installed, curated, { storage })
  assert.deepEqual(lookups, [
    { appId: 1, listingId: 'app_notes', repository: '', manifestId: 'notes' },
    { appId: 2, listingId: '', repository: 'pub/timer', manifestId: 'timer' },
  ])
  const row = (id, repo, sha, manifestId) => ({
    id, repository: repo, manifest: { id: manifestId },
    latest_revision: { manifest_url: raw(repo, sha), raw_base: raw(repo, sha).replace('/mobius.json', '') },
  })
  const resolved = await resolveInstalledCommunityListings(lookups, installed, {
    loadListing: async id => { assert.equal(id, 'app_notes'); return row('app_notes', 'pub/notes', 'c'.repeat(40), 'notes') },
    // A fork with the same manifest id comes first; only the installed repository counts.
    searchListings: async query => { assert.equal(query, 'timer'); return { items: [row('app_fork', 'fork/timer', 'f'.repeat(40), 'timer'), row('app_timer', 'pub/timer', 'b'.repeat(40), 'timer')] } },
  })
  assert.equal(resolved[1].manifest_url, raw('pub/notes', 'c'.repeat(40)))
  assert.equal(resolved[2].manifest_url, raw('pub/timer', 'b'.repeat(40)))

  // A failed lookup keeps the last known listing; a listing that is gone is dropped.
  const failed = await resolveInstalledCommunityListings(lookups, installed, {
    loadListing: async () => { throw Object.assign(new Error('gone'), { status: 404 }) },
    searchListings: async () => { throw new Error('registry down') },
  })
  assert.deepEqual(failed, { 1: null })
  const merged = mergeInstalledCommunityListings(resolved, failed)
  assert.deepEqual(Object.keys(merged), ['2'])
  assert.equal(merged[2], resolved[2])
  assert.equal(mergeInstalledCommunityListings(merged, { 2: { ...resolved[2] } }), merged, 'an unchanged listing keeps its identity')

  // A listing remembered for an app that now tracks a branch is never used.
  assert.equal(communityListingForInstalled({ 2: resolved[2] }, installed[1]), resolved[2])
  assert.equal(communityListingForInstalled({ 4: resolved[2] }, installed[3]), null)
  assert.equal(communityListingForInstalled({ 5: resolved[2] }, installed[4]), null)
})
