import { ACTIVE_ENTRY_STATUSES, mapWithConcurrency, createUpdateBatch, needsQuestion, newestBatchSnapshot, normalizeBatchSnapshot, offersNewHistory, reviewOf, startFixes } from './update-batch.js'
import { openDetailEntry, closeDetailEntry, backDetailEntry } from './store-navigation.js'
import { focusReturnOf, focusTransition, installFocusRings, viewHeading } from './focus-return.js'
import { restoredStoreLocation, storeLocation } from './store-location.js'
import { highlightLibraryRow, libraryRoutesFor } from './store-library-route.js'
import { watchCatalogFreshness, loadCommunityWindow } from './catalog-freshness.js'
import { useSemanticSearch, mergeSearchResults, searchHitLookup } from './semantic-search.js'
import { useStoredList } from './stored-list.js'
import { APP_OUTDATED, NEEDS_NEWER_MOBIUS, mismatchCode, mobiusUpdatesSection } from './compatibility.js'
// App Store — thin app shell. The module tree is declared in mobius.json's
// source_files; the multi-file installer fetches each path and Rolldown bundles
// from this entry, resolving the relative imports below at compile time.
//
//   constants.js  — self-update constants, categories, trusted hosts,
//                    and permission explanation tables
//   theme.js      — the single app stylesheet (CSS)
//   domain.js     — pure + DOM-level URL, version, schedule, and update-message logic
//   api.js        — app listings, install/update, app list, and chat API helpers
//   ui/*.jsx      — one React component per file
//
// Only App lives here: it owns top-level catalog/install/navigation state and
// mounts marketplace browsing, publishing, app details, update review, and toast.
import React, { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from 'react'
import { CSS } from './theme.js'
import {
  buildUpdateFailureMessage,
  buildUpdateReviewMessage,
  buildListingAgentMessage,
  listingAgentScope,
  updateFixScope,
  buildReviewFixMessage,
  reviewFixScope,
  listingDraftFromPreview,
  listingPayload,
  utf8Length,
  appLifecycleFor,
  busyLabelForAction,
  storeDestinationFromMessage,
  capabilityDiffNeedsReview,
  hasAccessRows,
  checkedInstallDigest,
  catalogUpdateItemForInstalled,
  collectCategories,
  sourceAvailabilityStatus,
  communityCatalogPage,
  communityRanking,
  COMMUNITY_RANKINGS,
  communityCatalogItems,
  communityPublicationStatus,
  communityPublicationsByLocalApp,
  publicationViewerHandle,
  communityRepositoryUrl,
  dedupeCatalogDiscovery,
  filterCatalog,
  findInstalled,
  isSystemCatalogItem,
  needsYouReason as libraryNeedsReason,
  storeCategory,
  storeDisplayName,
  libraryCollections,
  resolveSavedApps,
  libraryTabCounts,
  catalogCategory,
  catalogPublisher,
  OFFICIAL_CREATOR,
  mergeCommunityCatalog,
  mergeOfficialCommunityFeedback,
  otherInstalledCatalogItems,
  communityFeedbackOf,
  mobiusAccountStatus,
  reviewAccountAction,
  communityRatingAggregate,
  communityReceiptAfterInstall,
  communityReceiptToReconcile,
  rememberCommunityInstallRevision,
  installedCommunityRevision,
  attemptCommunityReceiptOnce,
  manifestCapabilityRows,
  resolveCatalogItemIntent,
  setInstalledMatchViewer,
  sourceBackedInstalledApps,
  sortCatalogForDisplay,
  storeShareLink,
  updateCandidateUrlsByInstalledId,
  installedCommunityListingLookups,
  resolveInstalledCommunityListings,
  mergeInstalledCommunityListings,
  withCommunityUpdateSource,
  communityListingForInstalled,
} from './domain.js'
import {
  createAppChat,
  latestScopedAppChat,
  sendToScopedAgentChat,
  createConflictResolverBatch,
  submitUpdateBatch,
  batchRoutesMissing,
  randomUuid,
  loadUpdateBatches,
  loadUpdateBatch,
  watchUpdateBatch,
  fetchManifest,
  fetchUninstalledApps,
  fetchUpdateCheck,
  hasConnectedProvider,
  installApp,
  loadOfficialApps,
  savedOfficialApps,
  loadCommunityApps,
  loadCommunityApp,
  loadCommunityReviews,
  loadCommunityIdentity,
  loadEditorialSpotlight,
  loadLocalGithubIdentity,
  loadCommunityPublications,
  loadLocalPublicationPreview,
  createPublicationListingReader,
  prepareListingImage,
  saveLocalListing,
  loadInstalledApps,
  loadProviderStatus,
  loadUpdateCandidatePreview,
  findPublishedSource,
  publishLocalAppToGithub,
  announceReviewWhenDecided,
  publishEditorialSpotlight,
  registerCommunityRevision,
  communityRevisionBody,
  saveCommunityReview,
  withdrawCommunityApp,
  recordCommunityInstall,
  uploadEditorialArtwork,
  openChat,
  openInstalledApp,
  openSystemSettings,
  previewApp,
  readErrorDetail,
  readSetupCompletions,
  readSystemSetupReady,
  seedChatMessage,
  SETUP_COMPLETIONS_KEY,
  SYSTEM_SETUP_READY_KEY,
  acceptPrivateInvite,
  declinePrivateInvite,
  leavePrivateApp,
  sharePrivately,
  invitePrivatePerson,
  removePrivatePerson,
  stopPrivateShare,
} from './api.js'
import { privateSharingProblem } from './private-sharing.js'
import { CONFIRMATION_LAPSED, confirmInMobius, storeConfirmOffered } from './store-confirm.js'
import { usePrivateSharing } from './ui/usePrivateSharing.js'
import { InviteInstallSheet, PrivateInvitesPanel } from './ui/PrivateInvites.jsx'
import { PrivateShareSheet } from './ui/PrivateShareSheet.jsx'
import { CatalogList } from './ui/CatalogList.jsx'
import { appPrimaryAction } from './ui/CatalogCard.jsx'
import { IconBox, installedIconUrl } from './ui/IconBox.jsx'
import { LibraryAppPage, LibraryCollectionPage, LibraryHero, LibraryHome, LibraryUpdates, byLastOpened, suggestedCollections, useLibraryCollections } from './ui/LibraryHome.jsx'
import { LibraryPanel, LibraryTabs, libraryTabFor, libraryTabsFor } from './ui/LibraryTabs.jsx'
import { CatalogSkeleton } from './ui/CatalogSkeleton.jsx'
import { DetailView } from './ui/DetailView.jsx'
import { PublisherTab, RELEASE_HISTORY_RESTARTED, publishStepHeading, publishedEntries, publishedOverview } from './ui/PublisherTab.jsx'
import { selfReview, selfUpdateEntry, useSelfUpdate } from './ui/SelfUpdate.jsx'
import { confirmsWithoutRelease, createLibraryUpdates } from './library-updates.js'
import { useFixWatch, useFixes } from './ui/LibraryUpdateInfo.jsx'
import { UninstallConfirmModal } from './ui/UninstallConfirmModal.jsx'
import { NEEDS_NEWER_STATE, UpdateAgentChooser, fixTitle, updateState } from './ui/UpdateReviewModal.jsx'
import { useCompactMenuLayout, useMobiusBars, usePhoneLayout } from './ui/phoneChrome.js'
import { ChevronLeft, Compass, Grid, Search, Stack, X } from '@openai/apps-sdk-ui/components/Icon'
import { CategoryIcon, Gamepad } from './ui/CategoryBrowse.jsx'

export {
  appLifecycleFor,
  buildListingAgentMessage,
  listingDraftFromPreview,
  listingPayload,
  savedListingSurvived,
  utf8Length,
  busyLabelForAction,
  catalogItemIdFromIntent,
  catalogItemIdFromMessage,
  storeDestinationFromIntent,
  storeDestinationFromMessage,
  capabilityDiffNeedsReview,
  hasAccessRows,
  accessRowsUnchanged,
  catalogUpdateItemForInstalled,
  canonicalIdentityKey,
  CARD_DESCRIPTION_LIMIT,
  catalogCardDescription,
  catalogCategory,
  catalogKind,
  installsLabel,
  rankedApps,
  recentlyUpdatedApps,
  recentUpdates,
  newArrivals,
  highestRated,
  needsYouReason,
  updatedAgo,
  sortCategoryApps,
  topRatedApps,
  communityRanking,
  collectCategories,
  sourceAvailabilityStatus,
  communityCatalogPage,
  communityCatalogItems,
  communityPublicationStatus,
  communityPublicationsByLocalApp,
  communityRepositoryUrl,
  filterCatalog,
  findInstalled,
  isSystemCatalogItem,
  mergeCommunityCatalog,
  mergeOfficialCommunityFeedback,
  otherInstalledCatalogItems,
  communityFeedbackOf,
  communityRatingAggregate,
  communityReceiptAfterInstall,
  communityReceiptToReconcile,
  rememberCommunityInstallRevision,
  installedCommunityRevision,
  attemptCommunityReceiptOnce,
  manifestCapabilityRows,
  resolveCatalogItemIntent,
  humanCron,
  isTrustedHost,
  scheduleSummary,
  sourceBackedInstalledApps,
  sortCatalogForDisplay,
  updateBatchDisposition,
  updateCandidateUrlsByInstalledId,
  validateManifestUrl,
} from './domain.js'
export { STORE_VERSION } from './constants.js'
export {
  fetchManifest,
  fetchUpdateCheck,
  installApp,
  loadCommunityApps,
  loadCommunityApp,
  loadCommunityReviews,
  loadCommunityIdentity,
  loadEditorialSpotlight,
  loadLocalGithubIdentity,
  loadCommunityPublications,
  loadLocalPublicationPreview,
  loadInstalledApps,
  findPublishedSource,
  publishLocalAppToGithub,
  publishEditorialSpotlight,
  registerCommunityRevision,
  saveCommunityReview,
  recordCommunityInstall,
  withdrawCommunityApp,
  uploadEditorialArtwork,
  previewApp,
  proxyUrl,
  readErrorDetail,
} from './api.js'
export { capabilityChangeRows, capabilityRows, changedCapabilityPaths } from './ui/CapabilityContract.jsx'
export { appIcon, installedIconUrl } from './ui/IconBox.jsx'
export { storeAssetSource, storeAssetUrl } from './ui/StoreImage.jsx'
export { createPublicationPreviewGate } from './ui/PublisherTab.jsx'

// How many installed apps have their manifest read, or their update checked, at once.
const MANIFEST_FETCH_CONCURRENCY = 6
const DISCOVERY_TABS = new Set(['browse', 'apps', 'games', 'search'])
// Bottom-bar icons for phones; the same sections as the header tabs. The SDK
// has no controller glyph, so Games reuses the Store's own Gamepad.
const TAB_ICONS = { browse: Compass, apps: Grid, games: Gamepad, library: Stack, search: Search }
const STORE_TABS = [
  { id: 'browse', label: 'Discover' },
  { id: 'apps', label: 'Apps' },
  { id: 'games', label: 'Games' },
  { id: 'library', label: 'Library' },
]
// Phones search from their own tab, like the iPhone App Store; wider screens
// keep the search field in the header.
const PHONE_TABS = [...STORE_TABS, { id: 'search', label: 'Search' }]
// The first window of community listings behind Discover, categories and the
// ranked shelves; their pages offer Load more for the rest.
const COMMUNITY_BROWSE_WINDOW = 96
// Discover holds its shelves for the first browse window so they do not
// reshuffle, but never longer than this: a slow or stalled registry (its proxy
// waits up to 45 s a page) must not keep the landing page blank. After the cap
// the saved shelves show and shared listings join them when they arrive.
const COMMUNITY_SETTLE_CAP_MS = 4_000
const SAVED_KEY = 'saved.json'
const cleanSavedIds = value => (Array.isArray(value)
  ? [...new Set(value.filter(id => typeof id === 'string' && id))]
  : [])
// How long an update round waits for installed community apps' registry
// listings before it checks with the listings it already knows.
const COMMUNITY_LISTING_LOOKUP_MS = 8_000
// How many apps each registry ranking returns for its shelf.
const RANKED_SHELF_SIZE = 50

function Toast({ toast, onDismiss }) {
  if (!toast) return null
  const className = `st-toast${toast.kind === 'success' ? ' is-success' : toast.kind === 'error' ? ' is-error' : ''}`
  return (
    <div
      className={className}
      role="status"
      aria-live={toast.kind === 'error' ? 'assertive' : 'polite'}
    >
      <div className="st-toast-msg">{toast.message}</div>
      <div className="st-toast-actions">
        {toast.action && (
          <button
            className="st-toast-btn st-toast-btn-primary"
            onClick={() => {
              onDismiss()
              toast.action.onClick?.()
            }}
          >
            {toast.action.label}
          </button>
        )}
        <button className="st-toast-btn st-toast-btn-secondary" onClick={onDismiss}>
          OK
        </button>
      </div>
    </div>
  )
}

// Why the platform refuses a candidate for an installed app (the update
// preview's refusal, as update-check's `candidate_rejected`).
const CANDIDATE_REJECTION_CODES = new Set(['identity_mismatch', 'repository_moved', NEEDS_NEWER_MOBIUS, APP_OUTDATED])

// Probe GET /api/apps/{id}/update-check for the given installed rows and return
// a { [numericAppId]: source-provenance facts } map.
// Use the same bounded pool as manifest refetches. fetchUpdateCheck never
// throws; callers merge answered ids and leave unavailable rows unknown. Every
// source-backed installed row shares this authority.
// Only the apps in `awaitsListing` wait for the registry: `listingsReady`
// resolves to { listings, releaseUnknown }, where `releaseUnknown` holds the
// pinned installs whose listing couldn't be read now or before. Those apps go
// last and `readyIds` (updates the last round found) first, and `onUpdate` gets
// each found update at once, so the list never waits for the slowest app.
async function fetchUpdateChecksFor(rows, token, {
  catalogItems = [], knownListings = {}, awaitsListing = new Set(), listingsReady, readyIds = new Set(), onUpdate,
}) {
  if (!rows.length) return {}
  const candidateUrls = updateCandidateUrlsByInstalledId(rows, catalogItems)
  const rank = app => (readyIds.has(String(app.id)) ? 0 : awaitsListing.has(String(app.id)) ? 2 : 1)
  const ordered = [...rows].sort((left, right) => rank(left) - rank(right))
  const results = await mapWithConcurrency(ordered, MANIFEST_FETCH_CONCURRENCY, async (app) => {
    const { listings, releaseUnknown } = awaitsListing.has(String(app.id))
      ? await listingsReady : { listings: knownListings, releaseUnknown: new Set() }
    const candidateUrl = candidateUrls[app.id] || communityListingForInstalled(listings, app)?.manifest_url
    const check = await fetchUpdateCheck(app.id, token, candidateUrl)
    const answers = !releaseUnknown.has(String(app.id)) || confirmsWithoutRelease(check)
    if (answers && check?.available === true) onUpdate?.(app.id, check)
    return { id: app.id, check: answers ? check : null }
  })
  const out = {}
  for (const r of results) {
    // A transport/404 failure is not a fresh state answer. Preserve any prior
    // durable conflict/replay state until a later successful check replaces it;
    // a first-load miss has no key and never invents an update from semver.
    if (r.check !== null) out[r.id] = r.check
  }
  return out
}

function sameUpdateCheck(left, right) {
  if (left === right) return true
  if (!left || !right || typeof left !== 'object' || typeof right !== 'object') {
    return false
  }
  return left.available === right.available &&
    left.pendingUpdateState === right.pendingUpdateState &&
    left.upstreamVersion === right.upstreamVersion &&
    left.localVersion === right.localVersion &&
    left.accessChange === right.accessChange &&
    left.installedSourceRevision === right.installedSourceRevision &&
    left.candidateSourceDigest === right.candidateSourceDigest &&
    left.candidateRejected?.code === right.candidateRejected?.code &&
    left.candidateRejected?.message === right.candidateRejected?.message &&
    left.checkedAt === right.checkedAt &&
    left.sourceAccess === right.sourceAccess &&
    ['chatId', 'running', 'asking', 'paused'].every(key => left.resolver?.[key] === right.resolver?.[key])
}

function knownPendingUpdateState(check) {
  if (!check || typeof check !== 'object') return null
  if (
    check.pendingUpdateState === 'needs_resolution' ||
    check.pendingUpdateState === 'replay_pending'
  ) return check.pendingUpdateState
  return null
}

// Merge fresh update-check answers into the prior map, but return the SAME
// reference when nothing changed so React bails out of the re-render — an
// up-to-date store must not re-render its grid on every focus regain (mirrors
// the manifest-refetch skip). Only newly-answered or flipped ids force a new
// object.
export function mergeUpdateChecks(prev, incoming) {
  let next = prev
  for (const k in incoming) {
    let value = incoming[k]
    if (value?.pendingUpdateState === 'unknown') {
      // Git could not classify the current receipt. Keep the new availability
      // and provenance facts, but never let uncertainty erase a previously known
      // durable resolution/replay phase.
      const priorState = knownPendingUpdateState(prev[k])
      if (priorState) value = { ...value, pendingUpdateState: priorState }
    }
    if (sameUpdateCheck(prev[k], value)) continue
    if (next === prev) next = { ...prev }
    next[k] = value
  }
  return next
}

function withoutKey(prev, key) {
  if (!key || !Object.prototype.hasOwnProperty.call(prev, key)) return prev
  const next = { ...prev }
  delete next[key]
  return next
}

function itemIdsSettledByChecks(items, apps, checks) {
  const settled = new Set()
  for (const item of items || []) {
    const app = findInstalled(apps || [], item)
    const check = app ? checks?.[app.id] : undefined
    const available = check?.available
    if (app && available === false) settled.add(item.id)
  }
  return settled
}

// Runs `recheck` each time the owner comes back to the Store while `active`.
// Inside the shell, returning from Settings or another app only makes the
// frame's document visible again (app-frame.html turns the shell's verdict
// into visibilitychange; the frame is not focused); a browser tab also gets
// focus. A return while a recheck is still running joins it.
function useOwnerReturn(active, recheck) {
  const recheckRef = useRef(recheck)
  useLayoutEffect(() => { recheckRef.current = recheck })
  useEffect(() => {
    if (!active) return undefined
    let running = null
    const onReturn = () => {
      if (document.visibilityState === 'hidden' || running) return
      running = Promise.resolve(recheckRef.current()).finally(() => { running = null })
    }
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => {
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [active])
}

// Newest read wins. Several readers refresh the same resource (startup, a
// return from Settings, an install receipt's follow-up read) and their
// responses can settle in any order. A read takes a turn for its resource when
// it is issued, and only the resource's latest turn may commit, so a response
// that settles late never overwrites a newer one.
function useNewestRead() {
  const latestRef = useRef(new Map())
  return useCallback((resource) => {
    const turn = {}
    latestRef.current.set(resource, turn)
    return () => latestRef.current.get(resource) === turn
  }, [])
}

export default function App({ appId, token }) {
  // The Library's update knowledge behind the sidebar count (library-updates.js).
  const libraryUpdates = useMemo(() => createLibraryUpdates({ appId, token }), [appId, token])
  useLayoutEffect(() => installFocusRings(), [])
  const [savedLocation] = useState(() => {
    const nav = window.mobius?.nav
    return typeof nav?.setLocation === 'function' ? restoredStoreLocation(nav.location) : null
  })
  const [tab, setTab] = useState(savedLocation?.tab || 'browse')
  // Which publishing step Library's Your apps tab shows: home, choose or app.
  const [publishView, setPublishView] = useState('home')
  // The app whose page a notification asked for; see PublisherTab's openRequest.
  const [publishedToOpen, setPublishedToOpen] = useState(null)
  const showPublishStepRef = useRef(null)
  // Discover, Apps and Games share one community window; Library never needs it.
  const discoveryTab = DISCOVERY_TABS.has(tab)
  const [query, setQuery] = useState(savedLocation?.query || '')
  const [activeCollection, setActiveCollection] = useState(null)
  const collectionNavRef = useRef(null)
  // A category or creator page opened from an app page is a layer above it.
  // The app's own Back step stays in place, so Back peels the layer off and the
  // app is still there; closing and reopening Back steps at once is unreliable.
  const overlaysRef = useRef([])        // [{ kind, handle, show, restore }]
  const [overlay, setOverlay] = useState(null)   // top layer, for its Back label
  // A category page, and a publishing step past Library's Your apps, are
  // Back steps too.
  const categoryNavRef = useRef(null)
  const publishNavRef = useRef(null)
  // The control that opened each of these Back steps, for focus on the way
  // back (see focus-return.js). App pages and layers keep theirs in the entry.
  const collectionReturnRef = useRef(null)
  const categoryReturnRef = useRef(null)
  const publishReturnRef = useRef(null)
  const leaveCategoryRef = useRef(null)
  const closeLayersRef = useRef(null)
  const closeTopLayerRef = useRef(null)
  const shelfScrollRef = useRef({})
  const homeScrollRef = useRef(0)
  const [category, setCategory] = useState(savedLocation?.tab === 'library' ? savedLocation.category : 'all')
  // Private sharing: Library › Shared, "Shared by" on shared apps, and Share
  // privately in Your apps. On a Möbius without the routes, Shared goes once
  // the first answer says so and the rest never shows (see usePrivateSharing).
  const privateSharing = usePrivateSharing({ token, sharesWanted: tab === 'library' && category === 'yours' })
  const [libraryHighlight, setLibraryHighlight] = useState(() =>
    savedLocation?.highlight ? { itemId: savedLocation.highlight } : null,
  )
  const [spotlightBackItem, setSpotlightBackItem] = useState(null)
  // Discover's Our picks / Top rated tab. See all and an app's page replace
  // the shelf, so it lives here for Back to return to the same tab.
  const [highlightTab, setHighlightTab] = useState(null)
  const pendingLibraryRouteRef = useRef(null)
  // Library home can show one app's page or one collection in place.
  const [libraryPick, setLibraryPick] = useState(null)
  useEffect(() => { if (tab !== 'library') setLibraryPick(null) }, [tab])
  const detailReturnScrollRef = useRef(null)
  const cancelPendingLibraryRoute = useCallback(() => pendingLibraryRouteRef.current?.(), [])
  useEffect(() => () => cancelPendingLibraryRoute(), [cancelPendingLibraryRoute])
  // The selected category in the Apps and Games tabs; each tab keeps its own.
  const [shelfCategories, setShelfCategories] = useState(() => ({
    apps: savedLocation?.tab === 'apps' ? savedLocation.category : 'all',
    games: savedLocation?.tab === 'games' ? savedLocation.category : 'all',
  }))
  const [categorySort, setCategorySort] = useState('top')
  const [creatorFilter, setCreatorFilter] = useState({ name: '', value: 'all' })
  // Möbius's own apps: the copy this device kept, until the registry answers.
  const [catalog, setCatalog] = useState(savedOfficialApps)
  const [communityCatalog, setCommunityCatalog] = useState([])
  const [communityRankings, setCommunityRankings] = useState({})
  const [communityError, setCommunityError] = useState('')
  const [communitySearch, setCommunitySearch] = useState(null)
  const [communityLoading, setCommunityLoading] = useState(false)
  // The first browse window answered (or failed): discovery shelves can show.
  const [communitySettled, setCommunitySettled] = useState(false)
  useEffect(() => {
    if (communitySettled) return undefined
    const timer = window.setTimeout(() => setCommunitySettled(true), COMMUNITY_SETTLE_CAP_MS)
    return () => window.clearTimeout(timer)
  }, [communitySettled])
  // An unsearched browse answered with no more pages: the community listings
  // loaded are the registry's whole catalogue, so semantic search may send its
  // complete set. (communitySettled also turns true on failure or after the cap.)
  const [communityBrowsed, setCommunityBrowsed] = useState(false)
  const [communityHasMore, setCommunityHasMore] = useState(false)
  const [communityOffset, setCommunityOffset] = useState(0)
  // The open category's community apps, once read past the browse window, and
  // how often that window was read, because each time the category is read again.
  const [categoryListings, setCategoryListings] = useState({ id: '', items: [] })
  const [communityReads, setCommunityReads] = useState(0)
  const [communityIdentity, setCommunityIdentity] = useState(null)
  const [communityIdentityError, setCommunityIdentityError] = useState('')
  const [spotlightFeed, setSpotlightFeed] = useState(null)
  const [githubIdentity, setGithubIdentity] = useState(null)
  const [githubIdentityError, setGithubIdentityError] = useState('')
  const [publishingId, setPublishingId] = useState(null)
  const [publication, setPublication] = useState(null)
  const [publicationError, setPublicationError] = useState('')
  const [publicationStates, setPublicationStates] = useState({})
  const [publicationStatesError, setPublicationStatesError] = useState('')
  const [publisherHandle, setPublisherHandle] = useState('')
  // Public listing facts (ratings, release) per community app id; see
  // createPublicationListingReader.
  const [publicationListings, setPublicationListings] = useState({})
  const [communityActionBusy, setCommunityActionBusy] = useState(false)
  const [communityActionError, setCommunityActionError] = useState({ key: '', message: '' })
  // Retry an old interrupted install receipt once when its detail opens.
  const communityReceiptAttemptsRef = useRef(new Set())
  const [otherInstalledCatalog, setOtherInstalledCatalog] = useState([])
  // Mirror of the official apps for foreground cleanup. Keeping it
  // out of the refresh callback's dependencies avoids rebinding browser event
  // listeners after every manifest refresh.
  const catalogRef = useRef(catalog)
  useEffect(() => { catalogRef.current = catalog }, [catalog])
  // Each installed community app's own registry listing, keyed by installed
  // app id and read directly every update round (see refreshUpdateChecks).
  const [installedCommunityListings, setInstalledCommunityListings] = useState({})
  const installedCommunityListingsRef = useRef(installedCommunityListings)
  const [installed, setInstalled] = useState([])
  const installedRef = useRef(installed)
  installedRef.current = installed
  const contributeApp = useMemo(
    () => installed.find((app) => app?.slug === 'contribute') || null,
    [installed],
  )
  // Git-native update state per installed app, keyed by numeric app id. Each
  // answered check carries availability and the pending resolution/replay
  // phase; a missing/null answer is unknown and never becomes a version-based
  // update guess.
  const [updateChecks, setUpdateChecks] = useState({})
  const [setupCompletions, setSetupCompletions] = useState(() => readSetupCompletions())
  const [systemSetupComplete, setSystemSetupComplete] = useState(() => readSystemSetupReady())
  const [providerStatus, setProviderStatus] = useState(null)
  const [detail, setDetail] = useState(null)  // {id, manifest, raw_base}
  // Apps still recoverable after an uninstall. Read together with the installed apps (see refreshInstalled), so
  // both lists change on the same triggers and a note never outlives its app.
  const [uninstalledApps, setUninstalledApps] = useState([])
  // A section the open detail should scroll to ('reviews'), owned by the
  // navigation entry that requested it; see openDetailEntry.
  const [detailFocus, setDetailFocus] = useState('')
  // Where focus goes after the current view swap (see focus-return.js). Each
  // transition sets a fresh request, applied once by the layout effect below,
  // so data refreshing the same view never moves focus again.
  const [focusRequest, setFocusRequest] = useState(null)
  const enterViewFocus = useCallback(() => setFocusRequest({ destination: viewHeading }), [])
  const returnViewFocus = useCallback((returnTo) => setFocusRequest({ destination: viewHeading, returnTo }), [])
  // Apps the owner saved for later, kept in this app's own storage. Edits
  // apply to a fresh, version-checked read, like Library collections.
  const savedFailed = useCallback(() => setToast({ kind: 'error', message: 'Saved could not be updated. Try again.' }), [])
  const { value: savedIds, update: updateSaved } = useStoredList(SAVED_KEY, cleanSavedIds, savedFailed)
  // Storage and the toast stay outside the state updater, which React may run
  // twice. The edit records what the owner chose, so a retry cannot flip it.
  const toggleSaved = useCallback((item) => {
    const saved = savedIds.includes(item.id)
    updateSaved(ids => saved
      ? ids.filter((id) => id !== item.id)
      : [item.id, ...ids.filter((id) => id !== item.id)])
    setToast({ kind: 'success', message: saved ? 'Removed from Saved' : 'Saved for later · find it in Library' })
  }, [savedIds, updateSaved])
  // iOS Safari applies :active press styles only once a touch listener exists.
  useEffect(() => {
    const noop = () => {}
    document.addEventListener('touchstart', noop, { passive: true })
    return () => document.removeEventListener('touchstart', noop)
  }, [])
  // Search suggestions: recent searches (kept in app storage) and top categories.
  const [searchFocused, setSearchFocused] = useState(false)
  const phone = usePhoneLayout()
  const compactMenuLayout = useCompactMenuLayout()
  const { barsHidden, menuVisible, showMobius } = useMobiusBars(phone, compactMenuLayout)
  // Search is a phone-only tab; a screen that grows past phone width lands on
  // Discover with the header search field.
  useEffect(() => { if (!phone && tab === 'search') setTab('browse') }, [phone, tab])
  const [recentSearches, setRecentSearches] = useState([])
  useEffect(() => {
    let live = true
    window.mobius?.storage?.get?.('recent-searches.json')
      ?.then((value) => { if (live && Array.isArray(value)) setRecentSearches(value.slice(0, 5)) })?.catch?.(() => {})
    return () => { live = false }
  }, [])
  const rememberSearch = useCallback((value) => {
    const text = String(value || '').trim()
    if (text.length < 2) return
    setRecentSearches((current) => {
      const next = [text, ...current.filter((entry) => entry !== text)].slice(0, 5)
      window.mobius?.storage?.set?.('recent-searches.json', next)?.catch?.(() => {})
      return next
    })
  }, [])
  const forgetSearch = useCallback((value) => {
    setRecentSearches((current) => {
      const next = value === null ? [] : current.filter((entry) => entry !== value)
      window.mobius?.storage?.set?.('recent-searches.json', next)?.catch?.(() => {})
      return next
    })
  }, [])
  // Coming back from an app page slides the store back in.
  const [returning, setReturning] = useState(false)
  // `returnTo` is set only when Back leaves a level (see store-navigation.js).
  const showDetail = useCallback((item, section = '', returnTo) => {
    const back = returnTo !== undefined
    if (!item) setReturning(true)
    setDetail(item)
    setDetailFocus(item && !back ? section : '')
    if (back) returnViewFocus(returnTo)
    // The reviews section moves focus to its own form (DetailView).
    else if (item && section !== 'reviews') enterViewFocus()
  }, [enterViewFocus, returnViewFocus])
  // Only nested destinations need data and host Back ownership. Scalars are
  // already restored on first paint, without waiting for network hydration.
  const [intentDestination, setIntentDestination] = useState(() =>
    savedLocation?.collection || savedLocation?.detail
      ? savedLocation.collection
        ? { kind: 'collection', collectionId: savedLocation.collection, itemId: savedLocation.detail, restored: true }
        : { kind: 'app', itemId: savedLocation.detail, restored: true } : null
  )
  // Cancel synchronously before an owner action can reuse a pending Back entry.
  const cancelDestinationRef = useRef(null)
  const cancelPendingDestination = useCallback(() => {
    const cancel = cancelDestinationRef.current
    cancelDestinationRef.current = null
    cancel?.()
    cancelPendingLibraryRoute()
    setIntentDestination(null)
  }, [cancelPendingLibraryRoute])
  const [capabilityReviews, setCapabilityReviews] = useState({})
  const navDetailRef = useRef(null)  // host-owned reversible detail entry
  // B1: preserve the catalog grid's scroll across opening a detail and coming
  // back — the grid unmounts while a detail shows, so it would otherwise
  // re-mount scrolled to the top.
  const gridScrollRef = useRef(null)
  const savedGridScrollRef = useRef(0)
  // A tab press always lands on that tab's own page, like a phone's tab bar:
  // pressing the current tab again leaves a category or collection open in it.
  const selectTab = useCallback((next) => {
    cancelPendingLibraryRoute()
    setLibraryHighlight(null)
    setSpotlightBackItem(null)
    if (next !== 'library') setCategory('all')
    closeLayersRef.current?.()
    collectionNavRef.current?.close()
    collectionNavRef.current = null
    categoryNavRef.current?.close()
    categoryNavRef.current = null
    publishNavRef.current?.close()
    publishNavRef.current = null
    setPublishView('home')
    setActiveCollection(null)
    setShelfCategories((current) => (current[next] && current[next] !== 'all' ? { ...current, [next]: 'all' } : current))
    savedGridScrollRef.current = 0
    if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0
    setTab(next)
  }, [cancelPendingLibraryRoute])
  const [pendingUninstall, setPendingUninstall] = useState(null)
  const [uninstallFailure, setUninstallFailure] = useState(null)
  // pendingUninstall: the installed app row from /api/apps/.
  // Browser modal dialogs are silently no-op'd inside the AppCanvas
  // iframe (sandbox lacks `allow-modals`), so we stage the
  // confirmation as in-app state and render our own modal.
  const [busy, setBusy] = useState(false)
  // `busy` only blocks after React re-renders; this ref also refuses a
  // second tap that arrives before then, so one review can't install twice.
  const freshInstallRef = useRef(false)
  const [busyItemId, setBusyItemId] = useState(null)
  const [busyActionKind, setBusyActionKind] = useState(null)
  const [toast, setToast] = useState(null)
  // Tapping Update is the go-ahead for exactly the release checked then: the app
  // updates where its button is, in a server-run batch. Update all is that for
  // every row at once. Each app's part of its batch, per item id; apps updated
  // together share one batch in `spotsRef`.
  const [spots, setSpots] = useState({})
  const spotsRef = useRef(new Map())
  // The Store's own update: null, or the owner's { decision, confirmed,
  // newHistory } for it. `auto`: go ahead once checked, unless it asks for more
  // access. `now`: tapped by itself; with Update all it goes last. `batch`: what
  // it was started with, and `finished` whether that work ended.
  const [selfStep, setSelfStep] = useState(null)
  // Recent server batches (running, or with results to act on) and every
  // controller following one, keyed by batch id.
  const [updateBatches, setUpdateBatches] = useState([])
  const [batchLoadError, setBatchLoadError] = useState(null)
  const reloadUpdateBatchesRef = useRef(null)
  const batchControllersRef = useRef(new Map())
  useEffect(() => () => {
    for (const controller of [...spotsRef.current.values(), ...batchControllersRef.current.values()]) controller.dispose()
  }, [])
  // Updates Möbius fits around the owner's changes in the background. A recent
  // server batch may name one this Store did not start itself.
  const batchFixes = useMemo(() => {
    const known = {}
    const seen = new Set()
    for (const batch of updateBatches) for (const entry of batch.entries) {
      if (seen.has(entry.app_id)) continue
      seen.add(entry.app_id)
      if (entry.status === 'conflict' && entry.resolver_chat_id) {
        known[entry.app_id] = { chatId: entry.resolver_chat_id, at: Date.parse(batch.updated_at || batch.created_at) || 0 }
      }
    }
    return known
  }, [updateBatches])
  const [selfFixChat, setSelfFixChat] = useState(null)
  const fixChats = useMemo(() => Object.fromEntries([
    ...Object.entries(updateChecks).map(([id, check]) => [id, check?.resolver]), [appId, selfFixChat],
  ].filter(([, chat]) => chat)), [updateChecks, selfFixChat, appId])
  const fixes = useFixes(batchFixes, fixChats)
  // Watching happens beside the Store; a question is answered, and paused work
  // resumed, in the chat itself.
  const openFix = fix => openChat(fix.chatId, { preview: !fix.asking && !fix.paused })
  // Per installed app id, while Möbius is being asked: { failure } for one that
  // failed rather than met the owner's changes. `error`: why it could not start.
  const [fixStarts, setFixStarts] = useState({})
  // Apps an agent just finished, by installed id, until their row has said so.
  const [landed, setLanded] = useState({})
  // What every place shows: an app is Möbius's from the moment it is handed
  // over, not from when its chat answers.
  const shownFixes = useMemo(() => {
    const starting = {}
    for (const [id, start] of Object.entries(fixStarts)) if (!start.error) starting[id] = { ...start, starting: true }
    for (const review of Object.values(spots)) for (const entry of review.entries) {
      if (entry.handing) starting[entry.prepared.installedApp.id] = { starting: true }
    }
    return { ...fixes.active, ...starting }
  }, [fixes.active, fixStarts, spots])
  const [agentCheckItemId, setAgentCheckItemId] = useState(null)
  const [updateAgentRequest, setUpdateAgentRequest] = useState(null)
  const chooseUpdateAgent = (title, run) => setUpdateAgentRequest({ title, run })
  const [agentErrorItemId, setAgentErrorItemId] = useState(null)
  const [cardErrors, setCardErrors] = useState({})
  // A card error the same action may get past offers "Try again" (keyed by
  // item id) instead of "Ask agent".
  const [cardErrorRetries, setCardErrorRetries] = useState({})
  // Covers every control, including assistive clicks, before it can reuse a
  // restore-owned Back entry. Programmatic restoration dispatches no DOM events.
  const ownerInteraction = {
    onPointerDownCapture: cancelPendingDestination,
    onKeyDownCapture: cancelPendingDestination,
    onClickCapture: cancelPendingDestination,
  }
  const searchInputRef = useRef(null)
  // A complete baked snapshot is usable on the very first render. Installed
  // state and the remote registry hydrate independently; neither should make a
  // healthy catalog flash a skeleton or feel network-bound. Catalog releases
  // are required to carry a snapshot for every entry (guarded in CI).
  // Do not expose catalog cards until installed identity has resolved. The
  // previous snapshot fast path rendered every app as "not installed" for one
  // pass, which selected the asynchronous remote-icon path and visibly painted
  // letters before the same-origin installed icons replaced them. A stable
  // skeleton for this one local read gives the first real card render its final,
  // browser-cached icon URL on its first meaningful paint.
  const [loadingCatalog, setLoadingCatalog] = useState(true)
  const [catalogHydrated, setCatalogHydrated] = useState(false)
  const [catalogLoadError, setCatalogLoadError] = useState(false)
  const [installedLoadError, setInstalledLoadError] = useState('')
  const [initialChecksSettled, setInitialChecksSettled] = useState(false)
  const [initialProviderSettled, setInitialProviderSettled] = useState(false)
  const initialCheckRoundsRef = useRef(new Set())
  const initialFullCheckDoneRef = useRef(false)
  // Seed the foreground debounce at mount so focus/pageshow cannot duplicate
  // the startup check before catalog hydration finishes.
  const lastUpdateCheckRef = useRef(Date.now())
  const installedReadGenerationRef = useRef(0)
  const latestInstalledReadRef = useRef(null)
  // Local mutations and targeted events supersede only their own check answers,
  // independently of installed reads and unrelated probes in a full round.
  const checkGenerationRef = useRef(0)
  const checkGenerationsRef = useRef(new Map())
  const fullCheckRoundRef = useRef(null)
  const catalogReadyRef = useRef(false)
  const pendingCheckIdsRef = useRef(new Set())
  const fullCheckPendingRef = useRef(false)

  useEffect(() => {
    function onIntent(event) {
      const destination = storeDestinationFromMessage(
        event,
        window.location.origin,
        window.parent,
      )
      if (destination) {
        cancelPendingDestination()
        setIntentDestination(destination)
      }
    }
    window.addEventListener('message', onIntent)
    return () => window.removeEventListener('message', onIntent)
  }, [cancelPendingDestination])

  const clearSettledUpdateArtifacts = useCallback((itemIds) => {
    if (!itemIds?.size) return
    const clear = prev => {
      let next = prev
      for (const id of itemIds) next = withoutKey(next, id)
      return next
    }
    setCardErrors(clear)
    setCardErrorRetries(clear)
  }, [])

  // `force` checks exactly `apps` now, for a caller that needs the answer
  // (a resolver that finished in its own chat). Otherwise `listClaim` is the
  // sidebar count's generation claimed before `apps` was read.
  const refreshUpdateChecks = useCallback((apps, { force = false, listClaim = null } = {}) => {
    const pendingIds = pendingCheckIdsRef.current
    const fullCheck = fullCheckPendingRef.current
    if (!catalogReadyRef.current || (!force && !fullCheck && document.visibilityState !== 'visible')) return
    // A forced check of a few apps leaves any due full round pending.
    if (!force) fullCheckPendingRef.current = false
    // Reuse a slow full round, but still let events replace only their own
    // probes immediately. Never invalidate unrelated answers in that round.
    const startFullCheck = !force && fullCheck && !fullCheckRoundRef.current
    if (!force && !startFullCheck && !pendingIds.size) return fullCheckRoundRef.current
    const rows = sourceBackedInstalledApps(apps, { excludeAppIds: [appId] })
      .filter(app => force || startFullCheck || pendingIds.has(String(app.id)))
    if (force) for (const app of rows) pendingIds.delete(String(app.id))
    else pendingIds.clear()
    const generation = ++checkGenerationRef.current
    for (const app of rows) checkGenerationsRef.current.set(String(app.id), generation)
    // A paginated/search-filtered discovery view must not decide which
    // candidate is checked. Curated listings have stable locators; an
    // installed community app's listing is read directly by its own identity;
    // otherwise the platform checks the installed app's own trusted source.
    const lookups = installedCommunityListingLookups(rows, catalogRef.current)
    const lookupDeadline = new AbortController()
    const lookupTimer = setTimeout(() => lookupDeadline.abort(), COMMUNITY_LISTING_LOOKUP_MS)
    const signal = lookupDeadline.signal
    // The sidebar count's generation is claimed before any check is read. A
    // round after an installed read uses the claim made before that read, so
    // the list it records can't be older than its generation; a forced round
    // checks a few rows, so it can't tell who left the Library.
    const badgeClaim = force ? libraryUpdates.claim() : Promise.resolve(listClaim)
    const present = force ? null : [...sourceBackedInstalledApps(apps).map(app => app.id), appId]
    const listingsReady = (lookups.length
      ? resolveInstalledCommunityListings(lookups, rows, {
        loadListing: id => loadCommunityApp(token, id, { signal }),
        searchListings: query => loadCommunityApps(token, { query, limit: 50, signal }),
      })
      : Promise.resolve({})
    ).then(resolved => {
      clearTimeout(lookupTimer)
      const listings = mergeInstalledCommunityListings(installedCommunityListingsRef.current, resolved)
      if (listings !== installedCommunityListingsRef.current) {
        installedCommunityListingsRef.current = listings
        setInstalledCommunityListings(listings)
      }
      const releaseUnknown = new Set(lookups.map(lookup => String(lookup.appId))
        .filter(id => !(id in resolved) && !listings[id]))
      return { resolved, listings, releaseUnknown }
    })
    const round = badgeClaim.then(async () => {
      const checks = await fetchUpdateChecksFor(rows, token, {
        catalogItems: catalogRef.current,
        knownListings: installedCommunityListingsRef.current,
        awaitsListing: new Set(lookups.map(lookup => String(lookup.appId))),
        listingsReady,
        readyIds: libraryUpdates.readyIds(),
        // The rest of the round lands together below.
        onUpdate: (id, check) => {
          if (checkGenerationsRef.current.get(String(id)) === generation) setUpdateChecks(prev => mergeUpdateChecks(prev, { [id]: check }))
        },
      })
      const { resolved: resolvedListings } = await listingsReady
      const currentChecks = Object.fromEntries(Object.entries(checks)
        .filter(([id]) => checkGenerationsRef.current.get(id) === generation))
      setUpdateChecks(prev => mergeUpdateChecks(prev, currentChecks))
      void badgeClaim.then(claimed => libraryUpdates.record(claimed, {
        checks: currentChecks,
        present,
        listings: Object.fromEntries(Object.entries(resolvedListings)
          .map(([id, item]) => [id, item?.community?.id || null])),
      }))
      clearSettledUpdateArtifacts(itemIdsSettledByChecks(
        [...catalogRef.current, ...otherInstalledCatalogItems(apps, catalogRef.current, { excludeAppIds: [appId] })],
        apps, currentChecks,
      ))
      return currentChecks
    }).finally(() => {
      if (fullCheckRoundRef.current === round) fullCheckRoundRef.current = null
      const startup = initialCheckRoundsRef.current
      if (startup.delete(round)) {
        if (startFullCheck) initialFullCheckDoneRef.current = true
        if (!startup.size && initialFullCheckDoneRef.current) setInitialChecksSettled(true)
      }
    })
    if (!initialFullCheckDoneRef.current || initialCheckRoundsRef.current.size) {
      initialCheckRoundsRef.current.add(round)
    }
    if (startFullCheck) {
      lastUpdateCheckRef.current = Date.now()
      fullCheckRoundRef.current = round
    }
    return round
  }, [appId, token, clearSettledUpdateArtifacts, libraryUpdates])

  // Every caller follows the latest authoritative read. Supersession is not a
  // failure, and a newer read never waits for an older read or background checks.
  const refreshInstalled = useCallback(({ checkAll = false } = {}) => {
    if (checkAll) fullCheckPendingRef.current = true
    const generation = ++installedReadGenerationRef.current
    const invalidation = ++checkGenerationRef.current
    for (const id of pendingCheckIdsRef.current) checkGenerationsRef.current.set(id, invalidation)
    const read = (async () => {
      // Only an update round uses the claim, and none runs before the catalog is
      // ready. The first read then holds the first paint and any linked app
      // page, so it must not wait for the claim's read and write. The startup
      // round after it makes its own claim.
      const listClaim = catalogReadyRef.current ? await libraryUpdates.claim() : null
      let apps
      try {
        apps = await loadInstalledApps(token)
      } catch (err) {
        if (generation !== installedReadGenerationRef.current) return latestInstalledReadRef.current
        setInstalledLoadError(err?.message || 'Installed apps could not be loaded.')
        return null
      }
      if (generation !== installedReadGenerationRef.current) return latestInstalledReadRef.current
      setInstalled(apps)
      setInstalledLoadError('')
      void fetchUninstalledApps(token).then(rows => {
        if (generation === installedReadGenerationRef.current) setUninstalledApps(rows)
      }).catch(() => {})
      void refreshUpdateChecks(apps, { listClaim })
      return apps
    })()
    latestInstalledReadRef.current = read
    return read
  }, [token, refreshUpdateChecks, libraryUpdates])

  // A failed read keeps the saved copy.
  const refreshOfficialApps = useCallback(async () => {
    const official = await loadOfficialApps(token).catch(() => null)
    setCatalogLoadError(!official)
    if (!official) return
    catalogRef.current = official
    setCatalog(official)
    // An app page opened from the saved copy takes the listing in place.
    const listed = new Map(official.map(({ id, manifest, picture_base }) => [id, { manifest, picture_base }]))
    setDetail(current => listed.has(current?.id) ? { ...current, ...listed.get(current.id) } : current)
  }, [token])

  // Initial fetch: Möbius's own apps + installed apps.
  // Every await is guarded so a single failing network call can't leave the
  // grid stuck on the skeleton: loadInstalledApps rejects (not just returns
  // []) on a transport-level error. The finally clears it unconditionally.
  useEffect(() => {
    let cancelled = false
    setInitialChecksSettled(false)
    setInitialProviderSettled(false)
    async function load() {
      try {
        // Start the registry read immediately, but keep it off the first-paint
        // path: the saved copy is complete and usable, so only the installed-app
        // list may delay the initial cards. Provider setup status decorates
        // actions after paint and must not hold the whole catalog behind its
        // retry path.
        const officialPromise = refreshOfficialApps()
        const providerStatusPromise = loadProviderStatus(token)
        await refreshInstalled()
        if (cancelled) return
        setSetupCompletions(readSetupCompletions())
        setSystemSetupComplete(readSystemSetupReady())
        if (catalogRef.current.length) setLoadingCatalog(false)
        providerStatusPromise.then((nextProviderStatus) => {
          if (cancelled) return
          if (nextProviderStatus) setProviderStatus(nextProviderStatus)
          setInitialProviderSettled(true)
        })
        await officialPromise
        if (cancelled) return
        catalogReadyRef.current = true
        lastUpdateCheckRef.current = Date.now()
        // Always run the startup check with the live catalog and a fresh
        // installed list, even if an event superseded the first-paint read.
        void refreshInstalled({ checkAll: true })
      } finally {
        if (!cancelled) {
          setLoadingCatalog(false)
          setCatalogHydrated(true)
        }
      }
    }
    load()
    return () => {
      cancelled = true
      installedReadGenerationRef.current += 1
      latestInstalledReadRef.current = null
      fullCheckRoundRef.current = null
      initialCheckRoundsRef.current.clear()
      initialFullCheckDoneRef.current = false
      checkGenerationsRef.current.clear()
      catalogReadyRef.current = false
      pendingCheckIdsRef.current.clear()
      fullCheckPendingRef.current = false
    }
  }, [appId, token, refreshInstalled, refreshOfficialApps])

  // Reflection counts real opens from app_ready, so it fires once the first
  // usable catalog has painted, not after the background registry refresh,
  // which a slow upstream can hold open long after the Store is in use.
  // It also fires after a failed installed-apps read: the Store is open and
  // shows its reconnect state, which is still a real open.
  const appReadySignalledRef = useRef(false)
  useEffect(() => {
    if (loadingCatalog || appReadySignalledRef.current) return
    appReadySignalledRef.current = true
    window.mobius?.signal?.('app_ready', { installed_count: installed.length })
  }, [loadingCatalog, installed.length])

  const communityRequestRef = useRef(0)
  const communityAbortRef = useRef(null)
  const communityBusyRef = useRef(false)
  const refreshCommunity = useCallback(async ({ append = false, background = false } = {}) => {
    if (background && communityBusyRef.current) return
    communityAbortRef.current?.abort()
    const controller = new AbortController()
    communityAbortRef.current = controller
    communityBusyRef.current = true
    const requestId = communityRequestRef.current + 1
    communityRequestRef.current = requestId
    const limit = 24
    const offset = append ? communityOffset : 0
    const term = query.trim()
    const answersSearch = !!term && !append
    if (!background) setCommunityLoading(true)
    if (answersSearch && !background) setCommunitySearch({ term, status: 'loading' })
    try {
      // Refresh the loaded window atomically: do not discard pages the owner
      // already loaded, or replace them with a partial failed refresh.
      // Category pages and shelves group whatever is loaded, so an unsearched
      // window starts wide; a search stays one page.
      const firstWindow = term ? limit : COMMUNITY_BROWSE_WINDOW
      const target = background ? Math.max(firstWindow, communityOffset) : firstWindow
      // The shelves' rankings refresh with the browse window. A failed
      // ranking keeps the last one rather than hiding its shelf.
      const rankingsRequest = append || term ? null : Promise.all(
        COMMUNITY_RANKINGS.map((sort) => loadCommunityApps(token, {
          sort, limit: RANKED_SHELF_SIZE, signal: controller.signal,
        }).then((payload) => [sort, communityRanking(payload, sort)], () => null)),
      )
      const page = await loadCommunityWindow(
        params => loadCommunityApps(token, { ...params, query: term, signal: controller.signal }),
        { offset, limit, target: append ? offset + limit : target },
      )
      const rankings = rankingsRequest ? (await rankingsRequest).filter(Boolean) : []
      if (communityRequestRef.current !== requestId) return
      if (rankings.length) {
        setCommunityRankings((current) => ({ ...current, ...Object.fromEntries(rankings) }))
      }
      setCommunityCatalog((current) => append
        ? mergeCommunityCatalog(current, page.items)
        : page.items)
      setCommunityOffset(page.nextOffset)
      setCommunityHasMore(page.hasMore)
      if (!append) setCommunityReads((count) => count + 1)
      setCommunityError('')
      if (!term) setCommunityBrowsed(!page.hasMore)
      if (answersSearch) setCommunitySearch({ term, status: 'ready' })
    } catch (error) {
      if (communityRequestRef.current !== requestId || controller.signal.aborted) return
      setCommunityError(error?.message || 'Community apps are unavailable right now.')
      if (answersSearch) setCommunitySearch({ term, status: 'unavailable' })
    } finally {
      if (communityRequestRef.current === requestId) {
        communityBusyRef.current = false
        setCommunityLoading(false)
        if (!term && !append && !controller.signal.aborted) setCommunitySettled(true)
      }
    }
  }, [token, query, communityOffset])

  const refreshPublicationListings = useMemo(() => createPublicationListingReader(
    token, (id, listing) => setPublicationListings((current) => ({ ...current, [id]: listing })),
  ), [token])

  const showPublications = useCallback((payload) => {
    setPublicationStates(communityPublicationsByLocalApp(payload))
    setPublisherHandle(publicationViewerHandle(payload))
    setPublicationStatesError('')
    // From here on, the page of the app just published can follow its review.
    setPublication(current => current && { ...current, followed: true })
    refreshPublicationListings(payload?.items)
  }, [refreshPublicationListings])

  const newestRead = useNewestRead()

  // The publications viewer also carries the owner's handle.
  const refreshPublicationStates = useCallback(async () => {
    const isNewest = newestRead('publications')
    try {
      const payload = await loadCommunityPublications(token)
      if (isNewest()) showPublications(payload)
    } catch (error) {
      if (!isNewest()) return
      setPublicationStatesError(error?.message || 'Publication status is unavailable right now.')
      // The app may have changed since the last answer, so nothing here can
      // say it is up to date until a read succeeds again.
      setPublicationStates(current => Object.fromEntries(Object.entries(current)
        .map(([id, state]) => [id, { ...state, accepted_tree_sha: '' }])))
    }
  }, [token, newestRead, showPublications])
  const handleSaveListing = useCallback(async (localAppId, listing) => {
    const saved = await saveLocalListing(token, localAppId, listing)
    // A saved listing is a new version: until the next read answers, nothing
    // here can say the app has nothing new to publish.
    setPublicationStates(current => (current[localAppId]
      ? { ...current, [localAppId]: { ...current[localAppId], accepted_tree_sha: '' } } : current))
    void refreshPublicationStates()
    return saved
  }, [token, refreshPublicationStates])
  // A new accepted version of a published app may leave something new to
  // publish. Library's home and Your apps both say so, so the read lives here.
  const publishedVersions = installed.filter(app => publicationStates[app.id])
    .map(app => `${app.id}:${app.updated_at || ''}`).join()
  // The first versions seen came with the first read; only a change needs another.
  const readVersionsRef = useRef('')
  useEffect(() => {
    if (!publishedVersions || readVersionsRef.current === publishedVersions) return
    const changed = readVersionsRef.current !== ''
    readVersionsRef.current = publishedVersions
    if (changed) void refreshPublicationStates()
  }, [publishedVersions, refreshPublicationStates])

  // A failed read keeps the last known account; see mobiusAccountStatus.
  const refreshCommunityIdentity = useCallback(async () => {
    const isNewest = newestRead('identity')
    try {
      const identity = await loadCommunityIdentity(token)
      if (!isNewest()) return
      setCommunityIdentity(identity)
      setCommunityIdentityError('')
    } catch (error) {
      if (isNewest()) setCommunityIdentityError(error?.message || 'Identity is unavailable right now.')
    }
  }, [token, newestRead])

  // Library › Saved also needs the community listings its saved apps come from,
  // and Your apps the categories that come with them.
  const savedOpen = tab === 'library' && category === 'saved' && savedIds.length > 0
  const yoursOpen = tab === 'library' && category === 'yours'
  useEffect(() => {
    if (!DISCOVERY_TABS.has(tab) && !savedOpen && !yoursOpen) return undefined
    if (query.trim()) setCommunitySearch({ term: query.trim(), status: 'loading' })
    const timer = window.setTimeout(() => {
      setCommunityOffset(0)
      refreshCommunity({ append: false })
    }, query ? 250 : 0)
    return () => {
      window.clearTimeout(timer)
      communityAbortRef.current?.abort()
      communityRequestRef.current += 1
      communityBusyRef.current = false
    }
  // Pagination state changes after a page arrives; only query changes, entering
  // discovery, or an explicit Load more action should issue another request.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [discoveryTab, savedOpen, yoursOpen, token, query])

  // A category page lists all of its apps, not only those in the browse window.
  // A Möbius or a Store server without this option keeps "Load more".
  const openCategory = (tab === 'apps' || tab === 'games') && !query.trim() ? storeCategory(shelfCategories[tab])?.id : ''
  useEffect(() => {
    if (!openCategory || !communityHasMore) return undefined
    const controller = new AbortController()
    loadCommunityWindow(async (params) => {
      const page = await loadCommunityApps(token, { ...params, category: openCategory, signal: controller.signal })
      if (page.category !== openCategory) throw new Error('This server cannot list one category.')
      return page
    }, { limit: 100, target: Infinity })
      .then(({ items }) => { if (!controller.signal.aborted) setCategoryListings({ id: openCategory, items }) }, () => {})
    return () => controller.abort()
  }, [openCategory, communityHasMore, communityReads, token])
  const wholeCategory = openCategory && communityHasMore && categoryListings.id === openCategory ? categoryListings.items : null

  // Our own apps could not be read and this device has no saved copy of them,
  // so one that is missing is unknown, not gone.
  const officialUnread = catalogLoadError && !catalog.length
  // Nothing from the Store at all: say so, rather than fill Discover with the
  // apps installed here.
  const storeUnreachable = discoveryTab && !query.trim() && officialUnread && !communityCatalog.length

  const refreshCommunityRef = useRef(refreshCommunity)
  useLayoutEffect(() => { refreshCommunityRef.current = refreshCommunity }, [refreshCommunity])
  useEffect(() => {
    return watchCatalogFreshness(() => {
      if (discoveryTab) refreshCommunityRef.current({ background: true })
      if (!catalogRef.current.length) refreshOfficialApps()
    })
  }, [discoveryTab, refreshOfficialApps])


  const refreshGithubIdentity = useCallback(async () => {
    const isNewest = newestRead('github')
    try {
      const identity = await loadLocalGithubIdentity(token)
      if (!isNewest()) return
      setGithubIdentity(identity)
      setGithubIdentityError('')
    } catch (error) {
      if (isNewest()) setGithubIdentityError(error?.message || 'GitHub connection is unavailable right now.')
    }
  }, [token, newestRead])

  // Contribute owns connection setup. Refresh the inherited status when the
  // owner comes back from it; App Store never starts a second OAuth flow.
  useOwnerReturn(tab === 'library' && category === 'yours' && !githubIdentity?.connected, refreshGithubIdentity)

  // Settings › Accounts › Möbius owns sign-in and the handle; the handle
  // arrives with the publications viewer, so a re-read takes both.
  const refreshMobiusAccount = useCallback(
    () => Promise.allSettled([refreshCommunityIdentity(), refreshPublicationStates()]),
    [refreshCommunityIdentity, refreshPublicationStates],
  )

  // Startup reads each resource through the same reader a later refresh uses,
  // so whichever was issued last wins; Spotlight holds nothing else back.
  useEffect(() => {
    void refreshMobiusAccount()
    void refreshGithubIdentity()
    let cancelled = false
    loadEditorialSpotlight(token).then((feed) => {
      if (!cancelled) setSpotlightFeed(feed)
    }, () => {})
    return () => { cancelled = true }
  }, [token, refreshMobiusAccount, refreshGithubIdentity])

  useEffect(() => {
    setInstalledMatchViewer(githubIdentity?.login || '')
  }, [githubIdentity])

  // Möbius's own sheet before a Store change, where Möbius has it (store-confirm.js). While its answer is still
  // unknown, this asks first, so no change goes out on a guess.
  const githubIdentityRef = useRef(githubIdentity)
  useLayoutEffect(() => { githubIdentityRef.current = githubIdentity }, [githubIdentity])
  // `send` runs once the owner confirmed `body` (or at once where Möbius does not ask). A refusal of a tap given
  // here means what was confirmed moved on; Möbius's own words are kept where nothing was asked.
  const confirmStore = useCallback(async (body, send) => {
    let known = githubIdentityRef.current
    if (!known) {
      const isNewest = newestRead('github')
      try { known = await loadLocalGithubIdentity(token) } catch {
        throw new Error('App Store could not check what Möbius asks you to confirm. Nothing was sent; try again.')
      }
      // Kept, so the Store's own questions know Möbius asks from here on.
      if (isNewest()) {
        setGithubIdentity(known)
        setGithubIdentityError('')
      }
    }
    const asked = storeConfirmOffered(known)
    if (asked) await confirmInMobius(body)
    try {
      return await send()
    } catch (error) {
      if (asked && error?.code === 'owner_grant_required') error.message = CONFIRMATION_LAPSED
      throw error
    }
  }, [token, newestRead])

  // Resolves { ok } and, on a refusal, its `code` and `retryable`, so the
  // release form can offer the history-restart step or Try again.
  const handleRegisterCommunity = useCallback(async (release) => {
    if (publishingId) return { ok: false, code: 'busy', retryable: false }
    setPublishingId('github-release')
    setPublication(null)
    setPublicationError('')
    try {
      const result = await confirmStore({ operation: 'list', revision: communityRevisionBody(release) },
        () => registerCommunityRevision(token, release))
      const listed = result?.app || result
      if (listed?.status === 'in_review') void announceReviewWhenDecided(token, appId)
      setPublication({
        ...listed,
        name: listed?.manifest?.name || release.repository,
        status: communityPublicationStatus(listed),
        repository_url: communityRepositoryUrl(
          listed?.repository_url || `https://github.com/${release.repository}`,
        ),
      })
      await Promise.allSettled([refreshCommunity(), refreshPublicationStates()])
      return { ok: true }
    } catch (error) {
      if (error?.cancelled) return { ok: false, code: 'cancelled', retryable: false }
      const code = typeof error?.code === 'string' ? error.code : null
      // The release form explains a restarted history itself, in place.
      if (code !== RELEASE_HISTORY_RESTARTED) setPublicationError(error?.message || 'This GitHub release could not be listed.')
      return { ok: false, code, retryable: error?.retryable === true || !error?.status }
    } finally {
      setPublishingId(null)
    }
  }, [appId, confirmStore, publishingId, refreshCommunity, refreshPublicationStates, token])

  const dismissPublication = useCallback(() => setPublication(null), [])

  const handlePublishLocal = useCallback(async (localAppId, repositoryName, reviewedCommit = '') => {
    if (publishingId) return false
    setPublishingId(localAppId)
    setPublication(null)
    setPublicationError('')
    try {
      const result = await confirmStore({ operation: 'publish', app_id: Number(localAppId), repository_name: repositoryName },
        () => publishLocalAppToGithub(token, localAppId, repositoryName))
      const listed = result?.app || result
      if (listed?.status === 'in_review') void announceReviewWhenDecided(token, appId)
      setPublication({
        ...listed,
        local_app_id: localAppId,
        name: listed?.manifest?.name || repositoryName,
        status: communityPublicationStatus(listed),
        repository_url: communityRepositoryUrl(listed?.repository_url || (
          githubIdentity?.login ? `https://github.com/${githubIdentity.login}/${repositoryName}` : ''
        )),
        // Publishing takes whatever revision is accepted at that moment.
        revision_moved: !!(reviewedCommit && result?.published_commit
          && result.published_commit !== String(reviewedCommit).toLowerCase()),
      })
      await Promise.allSettled([refreshCommunity(), refreshPublicationStates()])
      return true
    } catch (error) {
      if (!error?.cancelled) setPublicationError(error?.message || 'This local app could not be published.')
      return false
    } finally {
      setPublishingId(null)
    }
  }, [appId, confirmStore, githubIdentity, publishingId, refreshCommunity, refreshPublicationStates, token])

  const updateCommunityFeedback = useCallback((communityId, updater) => {
    const updateItem = (item) => {
      if (communityFeedbackOf(item)?.id !== communityId) return item
      const key = item.community_feedback ? 'community_feedback' : 'community'
      return { ...item, [key]: updater(item[key]) }
    }
    const update = (items) => items.map(updateItem)
    setCatalog(update)
    setCommunityCatalog(update)
    setCategoryListings((listing) => ({ ...listing, items: update(listing.items) }))
    setDetail(updateItem)
  }, [])

  // A listing's review eligibility for this owner. The return from Settings
  // and an install receipt both re-read it here; the newest read wins.
  const refreshReviewEligibility = useCallback(async (communityId) => {
    const isNewest = newestRead(`listing:${communityId}`)
    const row = await loadCommunityApp(token, communityId)
    if (!isNewest()) return
    updateCommunityFeedback(communityId, (current) => ({
      ...current,
      review_eligibility: String(row.review_eligibility || current.review_eligibility),
      has_verified_install: row.has_verified_install === true,
      user_review: row.user_review || null,
    }))
  }, [token, newestRead, updateCommunityFeedback])

  const confirmCommunityInstall = useCallback(async (item, installedApp, revisionId) => {
    const feedback = communityFeedbackOf(item)
    if (!feedback?.id || !revisionId || !installedApp?.id) return false
    const feedbackKey = `${feedback.id}:${feedback.revision_id}`
    try {
      await recordCommunityInstall(
        token,
        feedback.id,
        revisionId,
        `app:${installedApp.id}:${installedApp.slug || item.manifest?.id || 'community'}`,
      )
      // Read only after the receipt lands, so a read issued before it is older.
      await refreshReviewEligibility(feedback.id)
      setCommunityActionError((current) => (
        current.key === feedbackKey ? { key: feedbackKey, message: '' } : current
      ))
      return true
    } catch (error) {
      setCommunityActionError({
        key: feedbackKey,
        message: error?.message || 'Your installation could not be verified for rating.',
      })
      return false
    }
  }, [token, refreshReviewEligibility])

  // Reconcile a missed receipt when an installed app's detail opens; see
  // communityReceiptToReconcile for when one is due and which revision it names.
  useEffect(() => {
    const receipt = communityReceiptToReconcile(detail, installed, communityIdentity)
    if (!receipt) return
    void attemptCommunityReceiptOnce(
      communityReceiptAttemptsRef.current,
      receipt.attemptKey,
      () => confirmCommunityInstall(detail, receipt.installedApp, receipt.revisionId),
    )
  }, [communityIdentity, confirmCommunityInstall, detail, installed])

  useEffect(() => {
    const communityId = communityFeedbackOf(detail)?.id
    if (!communityId) return undefined
    let active = true
    loadCommunityReviews(token, communityId).then((result) => {
      if (!active) return
      updateCommunityFeedback(communityId, (current) => ({
        ...current,
        reviews: Array.isArray(result.items) ? result.items : [],
        reviews_loaded: true,
        reviews_error: '',
      }))
    }).catch((error) => {
      if (!active) return
      updateCommunityFeedback(communityId, (current) => ({
        ...current,
        reviews_loaded: true,
        reviews_error: error?.message || 'Ratings and reviews could not be loaded.',
      }))
    })
    return () => { active = false }
  }, [detail?.community?.id, detail?.community_feedback?.id, token, updateCommunityFeedback])

  // Publish without an account or handle, and a detail page's review gate,
  // both send the owner to Settings › Accounts › Möbius. Coming back re-reads
  // the account, and a gated listing's eligibility, until the prompt clears:
  // the gate stays while either reading still asks for the account.
  const mobiusAccount = mobiusAccountStatus(communityIdentity, communityIdentityError)
  const detailFeedback = communityFeedbackOf(detail)
  const reviewGateId = detailFeedback?.id
    && reviewAccountAction(detailFeedback.review_eligibility, mobiusAccount) ? detailFeedback.id : ''
  const mobiusAccountPending = tab === 'library' && category === 'yours' && !(mobiusAccount === 'signed_in' && publisherHandle)
  useOwnerReturn(mobiusAccountPending || !!reviewGateId, () => Promise.allSettled([
    refreshMobiusAccount(),
    reviewGateId && refreshReviewEligibility(reviewGateId),
  ]))

  const handleCommunityFeedback = useCallback(async (stars, body) => {
    const feedback = communityFeedbackOf(detail)
    if (!feedback
      || communityActionBusy
      || !communityIdentity?.linked
      || feedback.review_eligibility !== 'eligible'
      || !Number.isInteger(stars) || stars < 1 || stars > 5) {
      return false
    }
    const feedbackKey = `${feedback.id}:${feedback.revision_id}`
    setCommunityActionBusy(true)
    setCommunityActionError({ key: feedbackKey, message: '' })
    try {
      const result = await saveCommunityReview(token, feedback.id, stars, body)
      // Only this app's rating changed; re-read its listing if it is one of yours.
      if (Object.values(publicationStates).some((state) => state.community_app_id === feedback.id)) {
        refreshPublicationListings([{ status: 'live', community_app_id: feedback.id }], { force: true })
      }
      updateCommunityFeedback(feedback.id, (current) => ({
        ...current,
        user_review: result.user_review || null,
        // The registry may return the aggregate flat, nested under `rating`, or
        // not at all; never let a missing or nested shape render NaN.
        ...communityRatingAggregate(result, current),
        review_eligibility: String(result.review_eligibility || current.review_eligibility),
      }))
      try {
        const reviews = await loadCommunityReviews(token, feedback.id)
        updateCommunityFeedback(feedback.id, (current) => ({
          ...current,
          reviews: Array.isArray(reviews.items) ? reviews.items : [],
          reviews_loaded: true,
          reviews_error: '',
        }))
      } catch (readError) {
        updateCommunityFeedback(feedback.id, (current) => ({
          ...current,
          reviews_error: readError?.message || 'Review saved, but the list could not refresh.',
        }))
      }
      return true
    } catch (error) {
      setCommunityActionError({
        key: feedbackKey,
        message: error?.message || 'Your rating or review could not be saved.',
      })
      return false
    } finally {
      setCommunityActionBusy(false)
    }
  }, [communityActionBusy, communityIdentity, detail, token, updateCommunityFeedback, publicationStates, refreshPublicationListings])

  const handleUploadSpotlightArtwork = useCallback(
    (file) => uploadEditorialArtwork(token, file),
    [token],
  )

  const handlePublishSpotlight = useCallback(async (items) => {
    const next = await publishEditorialSpotlight(token, items)
    setSpotlightFeed(next)
    setToast({ kind: 'success', message: 'The shared Spotlight lineup is live.' })
    return next
  }, [token])

  const listedCatalog = useMemo(
    () => mergeOfficialCommunityFeedback(catalog, mergeCommunityCatalog(wholeCategory, communityCatalog)),
    [catalog, wholeCategory, communityCatalog],
  )

  // Library membership is installed identity + the curated catalog. It must
  // not depend on which discovery pages a tab, search, or viewport loaded.
  // Non-curated installs have an immediate, authoritative source fallback.
  // An installed community app's row previews and applies updates from its
  // directly read registry listing, the same candidate its update check used.
  const otherInstalledCatalogSources = useMemo(
    () => otherInstalledCatalogItems(installed, catalog, { excludeAppIds: [appId] }).map(item => (
      withCommunityUpdateSource(item, communityListingForInstalled(installedCommunityListings, findInstalled(installed, item)))
    )),
    [appId, installed, catalog, installedCommunityListings],
  )
  const stableLibraryCatalog = useMemo(() => {
    const hydrated = new Map(otherInstalledCatalog.map(item => [item.id, item]))
    const items = [...catalog, ...otherInstalledCatalogSources.map(item => {
      const current = hydrated.get(item.id)
      return current?.manifest_url === item.manifest_url ? current : item
    })]
    // Registry ratings may decorate an existing row, but registry results
    // never add/remove Library members or switch their update locators.
    return mergeOfficialCommunityFeedback(items, communityCatalog).slice(0, items.length)
  }, [catalog, otherInstalledCatalogSources, otherInstalledCatalog, communityCatalog])
  useEffect(() => {
    let cancelled = false
    if (!otherInstalledCatalogSources.length) {
      setOtherInstalledCatalog([])
      return () => { cancelled = true }
    }
    mapWithConcurrency(otherInstalledCatalogSources, MANIFEST_FETCH_CONCURRENCY, async (item) => {
      try {
        const manifest = await fetchManifest(item.manifest_url, token)
        return { ...item, manifest, error: null }
      } catch (error) {
        return { ...item, error: error.message || String(error) }
      }
    }).then((items) => {
      if (!cancelled) setOtherInstalledCatalog(items)
    })
    return () => { cancelled = true }
  }, [otherInstalledCatalogSources, token])

  const REHYDRATE_DEBOUNCE_MS = 50_000
  const handleRetryInstalled = useCallback(() => refreshInstalled({ checkAll: true }), [refreshInstalled])

  const refreshSetupState = useCallback(async () => {
    setSetupCompletions(readSetupCompletions())
    setSystemSetupComplete(readSystemSetupReady())
    const nextProviderStatus = await loadProviderStatus(token)
    if (nextProviderStatus) setProviderStatus(nextProviderStatus)
  }, [token])

  useEffect(() => {
    function onStorage(e) {
      if (e.key === SETUP_COMPLETIONS_KEY) setSetupCompletions(readSetupCompletions())
      if (e.key === SYSTEM_SETUP_READY_KEY) setSystemSetupComplete(readSystemSetupReady())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  // Parent events only invalidate IDs; installed state always comes from the
  // API. Coalesce a message burst in one microtask and defer hidden-frame work
  // until foreground return. No polling, and no waiting for older requests.
  useEffect(() => {
    let active = true
    let queued = false
    let foreground = false
    function scheduleRefresh() {
      if (queued || document.visibilityState !== 'visible') return
      queued = true
      queueMicrotask(() => {
        queued = false
        if (!active || document.visibilityState !== 'visible') return
        const checkAll = foreground
          && Date.now() - lastUpdateCheckRef.current >= REHYDRATE_DEBOUNCE_MS
        foreground = false
        void refreshInstalled({ checkAll })
      })
    }
    function onForeground() {
      if (document.visibilityState !== 'visible') return
      foreground = true
      refreshSetupState().catch(() => {})
      scheduleRefresh()
    }
    function onManagedAppEvent(event) {
      if (event.source !== window.parent || event.data?.type !== 'moebius:managed-app-event') return
      const id = event.data.event?.appId
      if (typeof id !== 'string' && typeof id !== 'number') return
      pendingCheckIdsRef.current.add(String(id))
      scheduleRefresh()
    }
    window.addEventListener('message', onManagedAppEvent)
    document.addEventListener('visibilitychange', onForeground)
    window.addEventListener('focus', onForeground)
    window.addEventListener('pageshow', onForeground)
    return () => {
      active = false
      window.removeEventListener('message', onManagedAppEvent)
      document.removeEventListener('visibilitychange', onForeground)
      window.removeEventListener('focus', onForeground)
      window.removeEventListener('pageshow', onForeground)
    }
  }, [refreshInstalled, refreshSetupState])

  // Wire the moebius:open-app postMessage with a toast fallback for
  // the (defensive) standalone case. The shell handler validates the
  // appId before navigating; we don't need an ack here.
  const handleOpenInstalled = useCallback((id) => {
    openInstalledApp(id, {
      onUnembedded: () => {
        setToast({
          kind: 'error',
          message: 'Open this app from the drawer.',
        })
      },
    })
  }, [])

  const openSettings = useCallback((section) => {
    openSystemSettings(section, () => {
      setToast({ kind: 'error', message: 'Open Settings from the drawer.' })
    })
  }, [])

  const handleSetup = useCallback((item, installedApp) => {
    const setup = item?.setup || {}
    if (setup.scope === 'system') {
      openSettings(setup.section || 'background-agents')
      return
    }
    if (installedApp?.id) {
      openInstalledApp(installedApp.id, {
        intent: 'setup',
        onUnembedded: () => {
          setToast({
            kind: 'error',
            message: 'Open this app from the drawer.',
          })
        },
      })
    }
  }, [openSettings])

  const reviewCapabilities = useCallback(async (item) => {
    if (!item?.id) return
    const checking = { status: 'loading', preview: null, error: '' }
    setCapabilityReviews(prev => ({
      ...prev,
      [item.id]: checking,
    }))
    const settle = review => setCapabilityReviews(prev => prev[item.id] === checking
      ? { ...prev, [item.id]: review } : prev)
    try {
      const preview = await previewApp({
        manifest_url: item.manifest_url,
        manifest: item.manifest,
        raw_base: item.raw_base,
        token,
      })
      settle({ status: 'ready', preview, error: '' })
    } catch (error) {
      settle({ status: 'error', preview: null, error: error.message || 'Capabilities could not be checked.', code: error.code || null })
    }
  }, [token])

  // Only DetailView's current, verified access is accepted for fresh installs.
  // Reviewed updates keep their own Git-bound, durable batch path.
  const handleInstall = async (item, { capabilityDigest } = {}) => {
    if (busy || freshInstallRef.current) return { ok: false, reason: 'busy' }
    const checkedDigest = checkedInstallDigest(capabilityReviews[item.id])
    if (detail?.id !== item.id || !checkedDigest || checkedDigest !== capabilityDigest) {
      return { ok: false, reason: 'review_required' }
    }
    freshInstallRef.current = true
    setBusy(true)
    setBusyItemId(item?.id || null)
    setBusyActionKind('install')
    setCardErrors(prev => withoutKey(prev, item.id))
    setCardErrorRetries(prev => withoutKey(prev, item.id))
    try {
      const result = await installApp({
        manifest_url: item.manifest_url,
        manifest: item.manifest,
        raw_base: item.raw_base,
        reviewed_capability_digest: checkedDigest,
        token,
      })
      // A local mutation is newer than any background probe already in flight.
      // Invalidate only this app's answer; unrelated checks can still finish.
      if (result.id) checkGenerationsRef.current.set(String(result.id), ++checkGenerationRef.current)

      if (result.id) {
        // A successful install/update just made this app current. The
        // git-native probe is authoritative over version strings, so leaving a
        // stale `true` here keeps the card/detail CTA on "Update" until the
        // next debounced recheck. Clear it optimistically; later focus checks
        // can flip it back if upstream moves again.
        setUpdateChecks(prev => mergeUpdateChecks(prev, {
          [result.id]: {
            available: false,
            pendingUpdateState: 'none',
            upstreamVersion: result.version || null,
          },
        }))
      }
      const communityFeedback = communityFeedbackOf(item)
      if (communityFeedback?.id && communityFeedback?.revision_id && result.id) {
        rememberCommunityInstallRevision(result, communityFeedback)
      }
      setCardErrors(prev => withoutKey(prev, item.id))
      await refreshInstalled()
      // Only a linked mobius.you identity gets a receipt (and its failure
      // message): an unlinked owner can still install a public listing.
      const receipt = communityReceiptAfterInstall(item, result, communityIdentity)
      if (receipt) {
        // Do not hold the completed install UI on an external community call.
        // The receipt request itself uses keepalive if the owner opens the app.
        void attemptCommunityReceiptOnce(
          communityReceiptAttemptsRef.current,
          receipt.attemptKey,
          () => confirmCommunityInstall(item, result, receipt.revisionId),
        )?.then((confirmed) => {
          if (!confirmed) setToast({
            kind: 'error',
            message: 'App installed, but rating access could not be verified. Reopen Store to retry.',
          })
        })
      }
      const openAction = result.id
        ? {
            label: 'Open App',
            onClick: () => handleOpenInstalled(result.id),
          }
        : null
      const appName = result.name || item.manifest?.name || item.id
      const versionText = result.version || item.manifest?.version

      const verb = result.mode === 'update' ? 'updated' : 'installed'
      const installNotes = result.warnings || []
      const warnSuffix = installNotes.length
        ? ` (with notes: ${installNotes.join('; ')})`
        : ''
      if (result.mode === 'update') {
        window.mobius?.signal?.('app_updated', { slug: result.id || item.id })
      } else {
        window.mobius?.signal?.('app_installed', { slug: result.id || item.id })
      }
      // No "reload to see it in the drawer" hint — the backend emits an
      // app_updated SSE event after install/update, and the shell listens
      // for that and refreshes its drawer automatically. The toast just
      // confirms what happened.
      setToast({
        kind: 'success',
        message: `${appName} ${verb}${warnSuffix}.`,
        action: openAction,
      })
      return { ok: true, result }
      // Stay on the detail view. Two reasons: (1) closing here would
      // bounce the user back to the catalog grid mid-action, which felt
      // like the app didn't acknowledge the tap. (2) after refreshInstalled
      // resolves the detail re-renders with the installed state — the
      // primary CTA flips from "Install" to "Open App", confirming the
      // commit on the same surface the user committed it from. The user
      // can use the back arrow / device-back to dismiss when ready.
    } catch (e) {
      if (e.code === 'capability_changed') {
        // The platform refused before installing. The page says access changed;
        // the new access is submitted only when the owner presses Get again.
        setCapabilityReviews(prev => ({ ...prev, [item.id]: { status: 'refused', preview: e.preview } }))
        return { ok: false, reason: 'access_changed' }
      }
      const message = e.message || String(e)
      // Retry from a catalog row returns to the gate; it cannot install itself.
      const retry = e?.retryable === true || !e?.status
        ? () => { void openDetail(item) }
        : null
      setCardErrors(prev => ({ ...prev, [item.id]: message }))
      setCardErrorRetries(prev => retry ? { ...prev, [item.id]: retry } : withoutKey(prev, item.id))
      window.mobius?.signal?.('error', { message, source: 'install' })
      // The detail page keeps the failure next to Get, even after a toast would disappear.
      return { ok: false, reason: 'error', error: message }
    } finally {
      freshInstallRef.current = false
      setBusy(false)
      setBusyItemId(null)
      setBusyActionKind(null)
    }
  }
  // Möbius fits blocked updates around the owner's own changes in the
  // background: no chat opens, and the app keeps working meanwhile.
  const fixUpdates = async (appIds) => {
    const ids = appIds.map(Number).filter(id => !fixStarts[id] || fixStarts[id].error)
    if (!ids.length) return { started: new Map(), failed: new Map() }
    setFixStarts(prev => ({ ...prev, ...Object.fromEntries(ids.map(id => [id, {}])) }))
    const result = await startFixes(ids, resolveConflicts)
    setFixStarts(prev => ({ ...Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(Number(id)))), ...Object.fromEntries([...result.failed].map(([id, error]) => [id, { error }])) }))
    return result
  }
  const resolveConflicts = async (ids) => {
    const resolver = await createConflictResolverBatch(ids, 'preserve_local', token)
    if (resolver?.chat_id) fixes.begin(resolver.app_ids?.length ? resolver.app_ids : ids, resolver.chat_id)
    return resolver
  }
  const handleReviewUpdate = notice => (notice?.appId != null ? fixUpdates([notice.appId]) : undefined)

  // Stage the uninstall — DetailView's Uninstall button calls this,
  // and the modal's Confirm calls confirmUninstall to actually run
  // the DELETE. Splitting these out is required because the iframe
  // sandbox blocks browser modal dialogs; see pendingUninstall comment.
  const handleUninstall = (app) => {
    setUninstallFailure(null)
    setPendingUninstall(app)
  }

  const finishUninstall = (app) => {
    window.mobius?.signal?.('app_uninstalled', { slug: app.slug || app.id })
    setToast({ kind: 'success', message: `${app.name} uninstalled.` })
    setPendingUninstall(null)
    setUninstallFailure(null)
    closeDetail()
  }

  const observeUninstall = async (app, detail) => {
    const apps = await refreshInstalled()
    if (!apps) setUninstallFailure({ outcome: 'unknown', detail })
    else if (apps.some(row => String(row.id) === String(app.id))) setUninstallFailure({ outcome: 'installed', detail })
    else finishUninstall(app)
  }

  const checkUninstallStatus = async () => {
    if (!pendingUninstall || busy) return
    setBusy(true)
    try {
      await observeUninstall(pendingUninstall, uninstallFailure?.detail)
    } finally {
      setBusy(false)
    }
  }

  const confirmUninstall = async () => {
    const app = pendingUninstall
    if (!app || busy || uninstallFailure?.outcome === 'unknown') return
    setUninstallFailure(null)
    setBusy(true)
    setBusyItemId(detail?.id || null)
    setBusyActionKind('uninstall')
    try {
      const r = await fetch(`/api/apps/${app.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!r.ok) throw new Error(await readErrorDetail(r, `HTTP ${r.status}`))
      checkGenerationsRef.current.set(String(app.id), ++checkGenerationRef.current)
      await refreshInstalled()
      finishUninstall(app)
    } catch (e) {
      // A lost response isn't evidence that the app is still installed. Retry
      // is a new explicit uninstall only after an installed list confirms it.
      await observeUninstall(app, e.message || String(e))
    } finally {
      setBusy(false)
      setBusyItemId(null)
      setBusyActionKind(null)
    }
  }

  // Toast auto-dismiss.
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 6000)
    return () => clearTimeout(t)
  }, [toast])

  // Where the list on screen is scrolled. An app page replaces the list, so
  // there is nothing to read then and the place already kept stands.
  const keepListPlace = useCallback(() => {
    if (gridScrollRef.current) savedGridScrollRef.current = gridScrollRef.current.scrollTop
    return savedGridScrollRef.current
  }, [])

  // Each nested level owns one reversible host entry. No iframe history or
  // timeout fallback: an unowned view would strand the device's Back gesture.
  const openDetail = useCallback((item, signal, { focus = '', push = false, below = null } = {}) => openDetailEntry(navDetailRef, item, {
    nav: window.mobius.nav,
    show: showDetail,
    signal,
    focus,
    push,
    below,
    opener: focusReturnOf(document.activeElement),
    cancelPendingDestination,
    prepare: target => {
      reviewCapabilities(target)
      keepListPlace()
    },
  }), [reviewCapabilities, cancelPendingDestination, showDetail, keepListPlace])

  const openCollection = useCallback(async (id, signal) => {
    if (collectionNavRef.current) return
    const fromTab = DISCOVERY_TABS.has(tab) ? tab : 'browse'
    homeScrollRef.current = gridScrollRef.current?.scrollTop || 0
    collectionReturnRef.current = focusReturnOf(document.activeElement)
    const leave = () => {
      cancelPendingDestination()
      collectionNavRef.current = null
      savedGridScrollRef.current = homeScrollRef.current
      setActiveCollection(null)
      returnViewFocus(collectionReturnRef.current)
    }
    let handle
    handle = window.mobius.nav.open('app-store-collection', {
      onBack: leave,
      onForward: () => {
        setTab(fromTab)
        cancelPendingDestination()
        setCategory('all')
        collectionNavRef.current = handle
        savedGridScrollRef.current = 0
        setActiveCollection(id)
        enterViewFocus()
      },
    })
    collectionNavRef.current = handle
    const cancel = () => {
      if (collectionNavRef.current === handle) collectionNavRef.current = null
      handle.close()
    }
    signal?.addEventListener('abort', cancel, { once: true })
    const {status} = await handle.outcome
    signal?.removeEventListener('abort', cancel)
    if (collectionNavRef.current !== handle) { handle.close(); return }
    if (status !== 'owned') { collectionNavRef.current = null; return }
    savedGridScrollRef.current = 0
    setActiveCollection(id)
    enterViewFocus()
  }, [cancelPendingDestination, tab, enterViewFocus, returnViewFocus])

  const closeCollection = useCallback(() => {
    if (closeTopLayerRef.current?.('creator')) return
    if (collectionNavRef.current) returnViewFocus(collectionReturnRef.current)
    collectionNavRef.current?.close()
    collectionNavRef.current = null
    savedGridScrollRef.current = homeScrollRef.current
    setActiveCollection(null)
  }, [returnViewFocus])

  useEffect(() => () => {
    cancelDestinationRef.current?.()
    cancelDestinationRef.current = null
    navDetailRef.current?.handle.close()
    collectionNavRef.current?.close()
  }, [])

  const prepareCatalogUpdate = useCallback(async (item, { signal } = {}) => {
    const installedApp = findInstalled(installed, item)
    if (!installedApp) throw new Error('Installed app could not be matched for review.')
    const updateItem = catalogUpdateItemForInstalled(item, installedApp)
    let candidate
    try {
      candidate = await loadUpdateCandidatePreview(
        installedApp.id, updateItem.manifest_url, token, { signal },
      )
    } catch (error) {
      if (CANDIDATE_REJECTION_CODES.has(error?.code)) {
        // The platform would not apply this candidate to the installed app (a
        // moved repository, another package, or a release this Möbius cannot
        // run). The card says why too.
        // Other coded 409s (a Git source that could not be read) are ordinary
        // failures, with Try again when they are retryable.
        checkGenerationsRef.current.set(String(installedApp.id), ++checkGenerationRef.current)
        setUpdateChecks(prev => mergeUpdateChecks(prev, {
          [installedApp.id]: {
            ...prev[installedApp.id],
            available: null,
            candidateRejected: { code: error.code, message: error.message },
          },
        }))
      }
      throw error
    }
    if (candidate?.pending_update_state === 'needs_resolution') {
      // The update-check that offered "Update" was stale. The preview is newer
      // than any probe in flight, so record the conflict and let the card
      // say so instead of offering another Update that hits it again.
      checkGenerationsRef.current.set(String(installedApp.id), ++checkGenerationRef.current)
      setUpdateChecks(prev => mergeUpdateChecks(prev, {
        [installedApp.id]: {
          ...prev[installedApp.id],
          available: true,
          pendingUpdateState: 'needs_resolution',
          upstreamVersion: candidate.upstream_version || null,
        },
      }))
    }
    const capabilityPreview = candidate.capability_preview
    const capabilityReview = {
      status: capabilityDiffNeedsReview(capabilityPreview?.capability_diff)
        ? 'changed'
        : 'ready',
      preview: capabilityPreview,
      error: '',
    }
    if (capabilityPreview) setCapabilityReviews(prev => ({ ...prev, [item.id]: capabilityReview }))
    return {
      item: updateItem,
      installedApp,
      preview: candidate,
      capabilityReview,
    }
  }, [installed, token])
  const prepareCatalogUpdateRef = useRef(prepareCatalogUpdate)
  prepareCatalogUpdateRef.current = prepareCatalogUpdate

  // A batch outcome updates its card only when this Store saw the entry
  // still running: an old finished batch must not hide a newer release.
  const runningBatchEntriesRef = useRef(new Set())
  const reportBatchOutcomes = useCallback((snapshot) => {
    const running = runningBatchEntriesRef.current
    const changes = {}
    for (const entry of snapshot.entries) {
      const key = `${snapshot.id}:${entry.app_id}`
      if (entry.status === 'queued' || entry.status === 'applying') { running.add(key); continue }
      if (!running.delete(key) || !['updated', 'conflict'].includes(entry.status)) continue
      // The server's outcome is newer than any check in flight for this app.
      checkGenerationsRef.current.set(String(entry.app_id), ++checkGenerationRef.current)
      changes[entry.app_id] = entry.status === 'updated'
        ? { available: false, pendingUpdateState: 'none', upstreamVersion: entry.version || null }
        : { available: true, pendingUpdateState: 'needs_resolution', upstreamVersion: entry.version || null }
    }
    if (!Object.keys(changes).length) return
    setUpdateChecks(prev => mergeUpdateChecks(prev, changes))
    void libraryUpdates.confirm(changes)
  }, [libraryUpdates])

  // A Möbius without server batches (no mobius#1843) gets the per-app
  // reviewed update the Store used before: the same /install request, bound
  // to the reviewed source and access digests, one app at a time.
  // It also applies an update whose restarted history the owner accepted:
  // that never goes through a server batch.
  const applyReviewedUpdate = async (entry, { acceptHistoryRestart = false } = {}) => {
    const { item, installedApp, preview, capabilityReview } = entry.prepared
    // A failure throws: the batch controller records it like any other.
    const result = await installApp({
      manifest_url: item.manifest_url,
      manifest: item.manifest,
      raw_base: item.raw_base,
      token,
      reviewed_capability_digest: capabilityReview.preview.capability_digest,
      reviewed_source_digest: preview.source_digest,
      update_app_id: installedApp.id,
      reviewed_upstream_commit: preview.upstream_commit,
      accept_history_restart: acceptHistoryRestart,
    })
    const conflict = result.mode === 'conflict'
    const id = result.id || installedApp.id
    checkGenerationsRef.current.set(String(id), ++checkGenerationRef.current)
    const outcome = {
      [id]: conflict
        ? { available: true, pendingUpdateState: 'needs_resolution', upstreamVersion: result.version || null }
        : { available: false, pendingUpdateState: 'none', upstreamVersion: result.version || null },
    }
    setUpdateChecks(prev => mergeUpdateChecks(prev, outcome))
    void libraryUpdates.confirm(outcome)
    if (!conflict) window.mobius?.signal?.('app_updated', { slug: id })
    return { status: conflict ? 'conflict' : 'updated', version: result.version || null, warnings: result.warnings || [] }
  }

  // Whether this Möbius has server batches, decided in one place: from the
  // batch list (or, before it answers, the same generic route-missing answer
  // on submit). 'unknown' | 'supported' | 'missing'.
  const batchSupportRef = useRef('unknown')
  const batchesMissing = (error) => {
    if (batchSupportRef.current === 'unknown' && batchRoutesMissing(error)) batchSupportRef.current = 'missing'
    return batchSupportRef.current === 'missing'
  }

  const createBatchController = (entries = []) => {
    const batch = createUpdateBatch({
      prepare: (item, options) => prepareCatalogUpdateRef.current(item, options),
      submit: payload => submitUpdateBatch(payload, token),
      read: (id, options) => loadUpdateBatch(id, token, options),
      watch: (id, onSnapshot, options) => watchUpdateBatch(id, token, onSnapshot, options),
      newId: randomUuid,
      resolve: resolveConflicts,
      refresh: () => refreshInstalled(),
      applyOne: applyReviewedUpdate,
      batchesMissing,
      // The platform refused this id, so nothing runs under it: drop the
      // Library placeholder left behind when the page was closed.
      onRefused: id => {
        if (batchControllersRef.current.get(id) === batch) batchControllersRef.current.delete(id)
        setUpdateBatches(previous => previous.filter(item => !(item.id === id && item.phase === 'unknown')))
      },
      // The first confirmed work to settle decides for the Store: it follows
      // finished work, and goes back to being offered when nothing ran. What
      // the same review does later never takes that back.
      onSettled: outcome => setSelfStep(step => {
        if (step?.batch !== batch || !step.confirmed || step.finished) return step
        if (outcome === 'finished') return { ...step, finished: true }
        return null
      }),
      onSnapshot: snapshot => {
        for (const [id, controller] of batchControllersRef.current) {
          if (controller === batch && id !== snapshot.id) batchControllersRef.current.delete(id)
        }
        const previous = batchControllersRef.current.get(snapshot.id)
        if (previous && previous !== batch) previous.dispose()
        batchControllersRef.current.set(snapshot.id, batch)
        reportBatchOutcomes(snapshot)
        setUpdateBatches(previous => {
          const current = previous.find(item => item.id === snapshot.id)
          return [newestBatchSnapshot(current, snapshot), ...previous.filter(item => item.id !== snapshot.id)]
        })
      },
      onChange: review => {
        if (review.phase === 'submitting' && review.batchId) {
          // Known by its id before the server lists it, so a list read during
          // the request follows this controller instead of starting another.
          batchControllersRef.current.set(review.batchId, batch)
          // This Store is submitting these entries: their outcome is news.
          for (const entry of review.entries) {
            if (entry.status === 'ready') runningBatchEntriesRef.current.add(`${review.batchId}:${entry.prepared.installedApp.id}`)
          }
        }
        showSpots(batch, review)
      },
    }, entries)
    return batch
  }

  const showUpdatesPage = () => {
    if (detail) closeDetail()
    selectTab('library')
    setLibraryHighlight(null)
    setLibraryPick(null)
    setQuery('')
    setCategory('update')
    if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0
  }

  // Confirmed updates whose answer was lost: they may be running.
  const lostBatch = () => [...batchControllersRef.current.values()].find(controller => controller.state.batchId && controller.uncertain)
  const approvalPending = () => !!lostBatch() || [...batchControllersRef.current.values()].some(controller => controller.state.phase === 'submitting')

  useEffect(() => {
    if (!token) return undefined
    let live = true
    let generation = 0
    // One read at a time: events that arrive during a read coalesce into one
    // more read after it.
    let inFlight = null
    let again = false
    const readOnce = () => {
      const requestGeneration = ++generation
      return loadUpdateBatches(token).then(result => {
        if (!live || requestGeneration !== generation) return
        batchSupportRef.current = 'supported'
        const batches = (Array.isArray(result?.batches) ? result.batches : []).map(normalizeBatchSnapshot).filter(Boolean)
        setBatchLoadError(null)
        setUpdateBatches(previous => [
          ...batches.map(snapshot => newestBatchSnapshot(previous.find(item => item.id === snapshot.id), snapshot)),
          // A placeholder stays only while its controller still holds that
          // possibly accepted id.
          ...previous.filter(item => item.phase === 'unknown' && !batches.some(current => current.id === item.id)
            && batchControllersRef.current.get(item.id)?.state.batchId === item.id),
        ])
        for (const snapshot of batches) reportBatchOutcomes(snapshot)
        // Only a submission that may or may not have started needs its own
        // read; listed batches already came with their snapshot.
        for (const [id, controller] of batchControllersRef.current) {
          if (controller.uncertain && !batches.some(item => item.id === id)) void controller.refreshSnapshot().catch(() => {})
        }
        for (const snapshot of batches) {
          const controller = batchControllersRef.current.get(snapshot.id)
          if (controller) {
            controller.offer(snapshot)
          } else if (snapshot.phase === 'applying') {
            // Started elsewhere or before this Store opened: follow it live.
            const background = createBatchController()
            batchControllersRef.current.set(snapshot.id, background)
            background.recover(snapshot)
          }
        }
      }).catch(error => {
        if (!live || requestGeneration !== generation) return
        if (batchRoutesMissing(error)) {
          // This Möbius predates server batches: nothing to show, and updates
          // use the per-app fallback.
          batchSupportRef.current = 'missing'
          setBatchLoadError(null)
          return
        }
        setBatchLoadError({ message: error?.message || 'Update progress is unavailable.', status: error?.status || 0 })
      })
    }
    const reload = () => {
      if (inFlight) { again = true; return inFlight }
      inFlight = readOnce().finally(() => {
        inFlight = null
        if (again && live) { again = false; void reload() }
      })
      return inFlight
    }
    reloadUpdateBatchesRef.current = reload
    void reload()
    const foreground = () => { if (document.visibilityState === 'visible') void reload() }
    const managed = event => {
      if (event.source !== window.parent || event.data?.type !== 'moebius:managed-app-event') return
      void reload()
    }
    window.addEventListener('focus', foreground)
    document.addEventListener('visibilitychange', foreground)
    window.addEventListener('message', managed)
    return () => {
      live = false
      if (reloadUpdateBatchesRef.current === reload) reloadUpdateBatchesRef.current = null
      window.removeEventListener('focus', foreground)
      document.removeEventListener('visibilitychange', foreground)
      window.removeEventListener('message', managed)
    }
  }, [token, reportBatchOutcomes])

  const catalogItemForAppId = (appId) => {
    const matches = candidate => lifecycleById.get(candidate.id)?.installedApp?.id === Number(appId)
    return stableLibraryCatalog.find(matches) || displayCatalog.find(matches)
  }

  // Individual and batch updates use the same read-only candidate contract.
  // A row's Get opens the app page the same way tapping its name does.
  const handleCatalogUpdate = async (item, opts = {}, openPage = openDetailFromPage) => {
    if (!opts.isUpdate) {
      openPage(item)
      return
    }
    await updateHere(item)
  }

  // Every app a batch updates shows its own part of it, where its button is.
  const showSpots = (batch, review = batch.state) => {
    const ids = [...spotsRef.current].filter(([, owner]) => owner === batch).map(([id]) => id)
    if (!ids.length) return
    const lost = batch.uncertain && review.entries.length > 1
    setSpots(prev => {
      const next = { ...prev }
      for (const id of ids) {
        const part = reviewOf(review, id, { lost })
        if (part) next[id] = part
        else delete next[id]
      }
      return next
    })
  }
  const endSpot = (itemId) => {
    const batch = spotsRef.current.get(itemId)
    spotsRef.current.delete(itemId)
    // Work the server has, or another row still shows, keeps its controller.
    if (batch && !batch.state.batchId && ![...spotsRef.current.values()].includes(batch)) batch.dispose()
    setSpots(prev => withoutKey(prev, itemId))
  }
  const spotBusy = itemId => ['checking', 'submitting', 'applying'].includes(reviewOf(spotsRef.current.get(itemId)?.state, itemId)?.phase)
  // An app that asks something goes on by itself, so the others need not wait
  // for the answer.
  const ownBatch = itemId => {
    const batch = spotsRef.current.get(itemId)
    if (!batch || batch.state.entries.length < 2) return batch
    const own = createBatchController(batch.take(itemId))
    spotsRef.current.set(itemId, own)
    showSpots(own)
    return own
  }
  const updateTogether = async (items, batch = createBatchController()) => {
    for (const item of items) {
      endSpot(item.id)
      spotsRef.current.set(item.id, batch)
    }
    const fresh = record => Object.fromEntries(Object.entries(record).filter(([id]) => !items.some(item => String(item.id) === id)))
    setCardErrors(fresh)
    setCardErrorRetries(fresh)
    await batch.check(items)
    for (const entry of batch.state.entries) if (needsQuestion(entry) || offersNewHistory(entry)) ownBatch(entry.item.id)
    if (batch.state.entries.some(entry => entry.status === 'ready') && !batch.state.entries.some(needsQuestion)) await sendBatch(batch)
  }
  const sendBatch = async batch => {
    await batch.confirm()
    const { batchId, error, entries } = batch.state
    // One app says what went wrong in its own row.
    if (entries.length < 2) return
    const waiting = entries.filter(entry => entry.status === 'ready')
    if (batch.uncertain) {
      // Accepted or not, these may be running: keep a placeholder until the
      // server lists them.
      setUpdateBatches(previous => previous.some(item => item.id === batchId) ? previous : [{
        id: batchId, phase: 'unknown', entries: waiting.map(entry => ({ app_id: entry.prepared.installedApp.id, status: 'queued' })),
      }, ...previous])
    } else if (error && !batchId && waiting.length) {
      for (const entry of waiting) endSpot(entry.item.id)
      setToast({ kind: 'error', message: `The updates didn’t start. ${error}` })
      void reloadUpdateBatchesRef.current?.()
    }
  }
  // Sends exactly the lost request again, which attaches to it if it did arrive.
  const resendLost = async (batch = lostBatch()) => {
    if (!batch) return
    await batch.refreshSnapshot().catch(() => {})
    if (batch.uncertain) await sendBatch(batch)
  }
  const updateHere = async (item) => {
    if (busy || installedLoadError || spotBusy(item.id)) return
    // The last tap may have reached the server although its answer was lost:
    // resend that same request rather than start another.
    const last = spotsRef.current.get(item.id)
    if (last?.uncertain) return sendBatch(last)
    await updateTogether([item])
  }

  // Möbius finishes a blocked update on its own, outside this page. Each look
  // reads the apps' shared update check: once an app is current, every place
  // that shows it says so.
  useFixWatch(fixes.key, async ids => {
    fixes.tick()
    const rows = installedRef.current.filter(app => ids.includes(app.id))
    const checks = { ...await refreshUpdateChecks(rows, { force: true }) }
    if (ids.includes(Number(appId))) checks[appId] = await selfUpdate.recheck()
    // A failed update's agent is the Store's own chat, so it is asked directly.
    await Promise.all(ids.filter(id => fixes.active[id]?.failure).map(async id => {
      const { chatId } = fixes.active[id]
      const chat = await latestScopedAppChat(updateFixScope(id), token).catch(() => undefined)
      if (chat !== undefined) fixes.see(id, chatId, chat)
    }))
    const settled = ids.filter(id => checks[id] && (checks[id].available === false || (checks[id].pendingUpdateState === 'none' && !fixes.active[id]?.failure)))
    if (!settled.length) return
    for (const batch of new Set(spotsRef.current.values())) batch.reconcile(checks)
    fixes.end(settled)
    const current = settled.filter(id => checks[id].available === false)
    const done = current.map(id => storeDisplayName(installedRef.current.find(app => app.id === id)?.name || 'The app'))
    // The Updates list ticks it off in its row; the Store's own row is not one of these.
    if (updatesListInView) setLanded(prev => ({ ...prev, ...Object.fromEntries(current.filter(id => id !== Number(appId)).map(id => [id, true])) }))
    else if (done.length) setToast({ kind: 'success', message: done.length === 1 ? `${done[0]} is updated.` : `${done.length} apps are updated.` })
    refreshInstalled().catch(() => {})
  })

  // One owner-visible chat reads the exact release before anything applies; its
  // answer is there, so it opens. A failed update is fixed in the background
  // instead.
  const handleAgentCheck = async (item, agent = null) => {
    if (agentCheckItemId) return
    if (!agent) return chooseUpdateAgent('Choose review agent', choice => handleAgentCheck(item, choice))
    setAgentCheckItemId(item.id)
    try {
      const { installedApp, preview } = await prepareCatalogUpdate(item)
      const chat = await createAppChat(`Review ${storeDisplayName(item.manifest?.name || item.id)} update`, token, { ownerVisible: true, agent, archiveOnGoalComplete: true })
      await seedChatMessage(chat.id, `/goal ${buildUpdateReviewMessage({ item, installedApp, preview })}`, token)
      openChat(chat.id)
    } catch (error) {
      setToast({ kind: 'error', message: error.message || 'Could not open an agent review.' })
    } finally {
      setAgentCheckItemId(null)
    }
  }

  // Publishing stays in the Store while an owner-visible agent works. The
  // conversation remains available as optional detail rather than navigation.
  // Each app's listing has one agent chat: later requests, for the same part
  // or another, continue it instead of starting a parallel agent.
  const handleListingAgent = useCallback(async (app, problem, focus = '') => {
    if (!app?.id) return null
    const name = app.name || app.slug
    const scope = listingAgentScope(app.id)
    try {
      const { chatId, reused } = await sendToScopedAgentChat(token, {
        title: `Get ${name} ready to publish`,
        scope,
        scopeLabel: name,
        first: buildListingAgentMessage({ app, problem, focus }),
        followUp: buildListingAgentMessage({ app, problem, focus, followUp: true }),
      })
      setToast({
        kind: 'success',
        message: reused
          ? `Sent to the agent for the ${name} listing. You can keep working here.`
          : `An agent is preparing ${name}. You can keep working here.`,
        action: { label: 'View work', onClick: () => openChat(chatId) },
      })
      return { chatId }
    } catch (error) {
      setToast({ kind: 'error', message: error.message || 'Could not open an agent chat.' })
      return null
    }
  }, [token])

  const handleListingAgentStatus = useCallback((app) => (
    app?.id ? latestScopedAppChat(listingAgentScope(app.id), token) : Promise.resolve(null)
  ), [token])

  // An agent fixes what the Store's review found; publishing stays the owner's.
  const handleReviewFix = useCallback(async (app, review) => {
    const name = app.name || app.slug
    const request = buildReviewFixMessage({ app, review })
    try {
      const { chatId } = await sendToScopedAgentChat(token, {
        title: `Fix ${name} for the Store`, scope: reviewFixScope(app.id, review.commit_sha), scopeLabel: name,
        first: request, followUp: request,
      })
      return { chatId }
    } catch (error) {
      setToast({ kind: 'error', message: error.message || 'Could not open an agent chat.' })
      return null
    }
  }, [token])

  const handleReviewFixStatus = useCallback((app, review) => (
    latestScopedAppChat(reviewFixScope(app.id, review.commit_sha), token)
  ), [token])

  const loadPublisherReviews = useCallback((communityAppId) => (
    loadCommunityReviews(token, communityAppId)
  ), [token])

  // An update that failed for its own reasons gets an agent in the background,
  // like a blocked one: the app says Möbius is working on it until it lands.
  const handleAskAgentAboutError = async (item, error, preview = null) => {
    const installedApp = item && findInstalled(installed, item)
    if (!installedApp || !error || agentErrorItemId || fixes.active[installedApp.id]) return
    setAgentErrorItemId(item.id)
    setFixStarts(prev => ({ ...prev, [installedApp.id]: { failure: true } }))
    try {
      // One chat per app: work still open in it, also from another device, is
      // followed, and one that finished gets this failure too.
      const scope = updateFixScope(installedApp.id)
      const open = await latestScopedAppChat(scope, token).catch(() => null)
      const request = `/goal ${buildUpdateFailureMessage({ item, installedApp, preview, error })}`
      const { chatId } = open?.running || open?.awaitingOwner ? { chatId: open.id }
        : await sendToScopedAgentChat(token, { title: `Fix the ${item.manifest?.name || item.id} update`, scope, first: request, followUp: request, archiveOnGoalComplete: true })
      setCardErrors(prev => withoutKey(prev, item.id))
      endSpot(item.id)
      fixes.begin([installedApp.id], chatId, true)
    } catch (askError) {
      setToast({ kind: 'error', message: askError.message || 'Möbius could not start on this update.' })
    } finally {
      setFixStarts(prev => withoutKey(prev, installedApp.id))
      setAgentErrorItemId(null)
    }
  }

  const closeDetail = useCallback(() => closeDetailEntry(navDetailRef, showDetail), [showDetail])
  const backDetail = useCallback(() => backDetailEntry(navDetailRef, showDetail), [showDetail])

  // Layers above an app page (see overlaysRef). `show` draws the layer,
  // `restore(returnTo)` returns to exactly what was beneath it, and to the
  // control that opened the layer. A layer opens at its top; leaving it gives
  // the list beneath its own place back.
  const openLayer = (kind, show, restore, label) => {
    let place = 0
    const layer = {
      kind, show, label, handle: null, opener: focusReturnOf(document.activeElement),
      restore: (returnTo) => { savedGridScrollRef.current = place; restore(returnTo) },
    }
    const enter = () => { place = keepListPlace(); savedGridScrollRef.current = 0; showDetail(null); show(); setOverlay({ kind, label }); enterViewFocus() }
    layer.handle = window.mobius.nav.open(`app-store-${kind}`, {
      onBack: () => {
        cancelPendingDestination()
        overlaysRef.current = overlaysRef.current.filter((entry) => entry !== layer)
        setOverlay(overlaysRef.current.at(-1) || null)
        layer.restore(layer.opener)
      },
      onForward: () => { cancelPendingDestination(); overlaysRef.current = [...overlaysRef.current, layer]; enter() },
    })
    overlaysRef.current = [...overlaysRef.current, layer]
    enter()
    layer.handle.outcome.then(({ status }) => {
      if (status === 'owned' || !overlaysRef.current.includes(layer)) return
      overlaysRef.current = overlaysRef.current.filter((entry) => entry !== layer)
      setOverlay(overlaysRef.current.at(-1) || null)
    })
  }
  // The on-screen Back of a layer page: peel the top layer off.
  closeTopLayerRef.current = (kind) => {
    const layer = overlaysRef.current.at(-1)
    if (!layer || (kind && layer.kind !== kind) || detail) return false
    overlaysRef.current = overlaysRef.current.slice(0, -1)
    setOverlay(overlaysRef.current.at(-1) || null)
    layer.handle.close()
    layer.restore(layer.opener)
    return true
  }
  // Moving to another tab leaves every layer and the app pages under them.
  closeLayersRef.current = () => {
    if (!overlaysRef.current.length) return
    for (const layer of [...overlaysRef.current].reverse()) layer.handle.close()
    overlaysRef.current = []
    setOverlay(null)
    closeDetailEntry(navDetailRef, showDetail)
  }
  // An app opened from a layer page goes above it, and Back returns to it.
  const openDetailFromPage = (item, focus = '') => {
    const layer = !detail ? overlaysRef.current.at(-1) : null
    return layer ? openDetail(item, undefined, { focus, push: true, below: () => { layer.show(); setOverlay({ kind: layer.kind, label: layer.label }) } })
      : openDetail(item, undefined, { focus })
  }

  useLayoutEffect(() => {
    if (!detail && gridScrollRef.current) {
      gridScrollRef.current.scrollTop = savedGridScrollRef.current
    }
  }, [detail, activeCollection])

  const detailOpen = Boolean(detail)
  // Möbius's own page colours its Back row until it scrolls.
  const [pageScrolled, setPageScrolled] = useState(false)

  // Back from a Library route returns an app page to where it was scrolled.
  useLayoutEffect(() => {
    if (!detailOpen || detailReturnScrollRef.current == null) return
    const scroller = document.querySelector('.st-scroll.is-detail')
    if (scroller) scroller.scrollTop = detailReturnScrollRef.current
    detailReturnScrollRef.current = null
  }, [detailOpen])

  // After the scroll restores above, so Back lands where the page was left.
  // Without focus in this frame (a host Back gesture) the request is dropped.
  useLayoutEffect(() => {
    if (!focusRequest || !document.hasFocus()) return
    focusTransition(document.querySelector('.st-root'), focusRequest)
  }, [focusRequest])

  // Roving tab navigation: ArrowLeft/ArrowRight move selection between the
  // tabs with wrap, and move DOM focus to the newly-selected tab (the
  // tablist's roving tabIndex keeps only the active tab in the Tab order).
  const onTabsKeyDown = (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    const order = ['browse', 'apps', 'games', 'library']
    const i = query.trim() ? -1 : order.indexOf(tab)
    const next = e.key === 'ArrowRight'
      ? order[(i + 1) % order.length]
      : order[(i <= 0 ? order.length : i) - 1]
    selectStoreTab(next)
    document.getElementById(`st-tab-${next}`)?.focus()
  }

  const displayCatalog = useMemo(() => {
    const listedIds = new Set(listedCatalog.map(item => item.id))
    return sortCatalogForDisplay([
      ...listedCatalog,
      ...stableLibraryCatalog.filter(item => !listedIds.has(item.id)),
    ])
  }, [listedCatalog, stableLibraryCatalog])
  // Keep the installed fallback addressable for Library; discovery prefers
  // the public listing for that app when the registry supplied one. Apps
  // shared privately with this owner live only in their Library: never in
  // Discover, Apps, Games or Search.
  const discoveryCatalog = useMemo(() => {
    const listedAppIds = new Set(listedCatalog.map(item => findInstalled(installed, item)?.id))
    const privateAppIds = new Set([...privateSharing.sharedBy.keys()].map(String))
    return dedupeCatalogDiscovery(displayCatalog.filter(item => (
      !privateAppIds.has(String(item.installed_app_id))
      && (item.collection !== 'other-installed' || !listedAppIds.has(findInstalled(installed, item)?.id))
    )))
  }, [displayCatalog, installed, listedCatalog, privateSharing.sharedBy])
  // The hook indexes and returns only public listings (isPublicListing):
  // privately shared and local-only apps stay in Library. It is asked only on
  // Discover, Apps and Games, the tabs that show its results.
  const semanticSearch = useSemanticSearch({
    token, items: discoveryCatalog, query: discoveryTab ? query : '', complete: communityBrowsed,
  })
  const forgetSearchListing = semanticSearch.forget

  const handleCommunityWithdraw = useCallback(async () => {
    const community = detail?.community
    if (!community?.id || communityActionBusy || !communityIdentity?.linked) {
      return false
    }
    setCommunityActionBusy(true)
    try {
      await confirmStore({ operation: 'withdraw', listing_id: community.id }, () => withdrawCommunityApp(token, community.id))
      forgetSearchListing(`community:${community.id}`)
      closeDetail()
      await refreshCommunity()
      setToast({
        kind: 'success',
        message: `${detail?.name || 'Your app'} was withdrawn from the community.`,
      })
      return true
    } catch (error) {
      if (!error?.cancelled) setToast({ kind: 'error', message: error?.message || 'This app could not be withdrawn.' })
      return false
    } finally {
      setCommunityActionBusy(false)
    }
  }, [communityActionBusy, communityIdentity, confirmStore, detail, token, closeDetail, refreshCommunity, forgetSearchListing])

  const detailCommunityFeedback = communityFeedbackOf(detail)
  const detailCommunityFeedbackKey = detailCommunityFeedback
    ? `${detailCommunityFeedback.id}:${detailCommunityFeedback.revision_id}`
    : ''
  const systemSetupReady = useMemo(
    () => systemSetupComplete || hasConnectedProvider(providerStatus),
    [systemSetupComplete, providerStatus],
  )
  const lifecycleById = useMemo(() => {
    const byId = new Map()
    for (const item of displayCatalog) {
      const state = appLifecycleFor(item, {
        installed,
        updateChecks,
        installedUnavailable: !!installedLoadError,
        setupCompletions,
        systemSetupReady,
      })
      // While Möbius fixes its update, the app is an ordinary installed app.
      byId.set(item.id, ['conflict', 'update', 'rejected'].includes(state.key) && shownFixes[state.installedApp?.id] ? {
        ...state, key: 'fixing', statusLabel: fixTitle(shownFixes[state.installedApp?.id]), actionLabel: 'Open', actionKind: 'open', cardVariant: 'installed', hasUpdate: false,
      } : state)
    }
    return byId
  }, [displayCatalog, installed, updateChecks, installedLoadError, setupCompletions, systemSetupReady, shownFixes])

  // The Store's own update: a Library row, counted in Update all.
  const selfUpdate = useSelfUpdate({
    appId, token, libraryUpdates, readLibraryNotes: tab === 'library' && ['all', 'update'].includes(category),
    fixing: !!fixes.active[appId], onFixing: chatId => fixes.begin([appId], chatId),
    onCheck: check => setSelfFixChat(check.resolver || null),
  })

  // Invites: Accept answers GitHub's invitation, then the accepted app goes
  // through the Store's ordinary access review and install. Closing that
  // sheet keeps the accepted app in Invites (Get or Leave) instead of
  // stranding it.
  const [inviteBusy, setInviteBusy] = useState(null)
  const [inviteInstall, setInviteInstall] = useState(null)  // { entry, review, busy, error }
  const [shareSheetApp, setShareSheetApp] = useState(null)
  const openGithubSettings = useCallback(() => openSettings('github'), [openSettings])
  const reviewInviteInstall = useCallback(async (entry) => {
    const checking = { status: 'loading', preview: null, error: '' }
    const current = state => state?.entry.repository === entry.repository
    setInviteInstall(state => current(state) ? { ...state, review: checking, error: '' } : state)
    let review
    try {
      review = { status: 'ready', preview: await previewApp({ manifest_url: entry.manifestUrl, token }), error: '' }
    } catch (error) {
      review = { status: 'error', preview: null, error: error.message || 'This app’s access could not be checked.', code: error.code || null }
    }
    setInviteInstall(state => current(state) && state.review === checking ? { ...state, review } : state)
  }, [token])
  const openInviteInstall = useCallback((entry) => {
    setInviteInstall({ entry, review: { status: 'loading', preview: null, error: '' }, busy: false, error: '' })
    void reviewInviteInstall(entry)
  }, [reviewInviteInstall])
  const handleAcceptInvite = async (invite) => {
    if (inviteBusy) return
    setInviteBusy(invite.id)
    try {
      const accepted = await confirmStore({ operation: 'accept', invite_id: Number(invite.id) },
        () => acceptPrivateInvite(token, invite.id))
      const entry = {
        repository: accepted.repository || invite.repository, manifestUrl: accepted.manifestUrl,
        appName: invite.appName, from: invite.from, acceptedAt: new Date().toISOString(),
      }
      privateSharing.rememberAccepted(entry)
      privateSharing.dropInvite(invite.id)
      openInviteInstall(entry)
      void privateSharing.refreshReceived()
    } catch (error) {
      if (error?.cancelled) return
      setToast({ kind: 'error', message: privateSharingProblem(error).message })
      // GitHub may have taken the accept even though no answer came back;
      // the platform then lists the app as accepted, with Get and Leave.
      void privateSharing.retry()
    } finally {
      setInviteBusy(null)
    }
  }
  const handleDeclineInvite = async (invite) => {
    if (inviteBusy) return
    setInviteBusy(invite.id)
    try {
      await confirmStore({ operation: 'decline', invite_id: Number(invite.id) }, () => declinePrivateInvite(token, invite.id))
      privateSharing.dropInvite(invite.id)
      setToast({ kind: 'success', message: invite.expired ? 'Invite removed' : 'Invite declined' })
    } catch (error) {
      if (error?.cancelled) return
      setToast({ kind: 'error', message: privateSharingProblem(error).message })
      void privateSharing.refreshInvites()
    } finally {
      setInviteBusy(null)
    }
  }
  const handleLeavePrivate = async (entry) => {
    if (inviteBusy) return
    const sheet = state => state?.entry.repository === entry.repository
    setInviteBusy(entry.repository)
    setInviteInstall(state => sheet(state) ? { ...state, busy: 'leave', error: '' } : state)
    try {
      await confirmStore({ operation: 'leave', repository: entry.repository }, () => leavePrivateApp(token, entry.repository))
      privateSharing.forgetAccepted(entry.repository)
      void privateSharing.refreshReceived()
      setInviteInstall(state => sheet(state) ? null : state)
      const who = entry.from?.login ? `@${entry.from.login}` : 'its owner'
      setToast({ kind: 'success', message: `You left ${entry.appName}. ${who} can invite you again.` })
    } catch (error) {
      if (error?.cancelled) {
        setInviteInstall(state => sheet(state) ? { ...state, busy: false } : state)
        return
      }
      const message = privateSharingProblem(error).message
      setInviteInstall(state => sheet(state) ? { ...state, busy: false, error: message } : state)
      if (inviteInstall?.entry.repository !== entry.repository) setToast({ kind: 'error', message })
    } finally {
      setInviteBusy(null)
    }
  }
  const handleGetPrivate = async () => {
    const current = inviteInstall
    const digest = checkedInstallDigest(current?.review)
    if (!current || !digest || current.busy || busy || freshInstallRef.current) return
    const { entry } = current
    const sheet = state => state?.entry === entry
    freshInstallRef.current = true
    setBusy(true)
    setInviteInstall(state => sheet(state) ? { ...state, busy: 'install', error: '' } : state)
    try {
      const result = await installApp({ manifest_url: entry.manifestUrl, reviewed_capability_digest: digest, token })
      if (result.id) {
        checkGenerationsRef.current.set(String(result.id), ++checkGenerationRef.current)
        setUpdateChecks(prev => mergeUpdateChecks(prev, {
          [result.id]: { available: false, pendingUpdateState: 'none', upstreamVersion: result.version || null },
        }))
      }
      privateSharing.forgetAccepted(entry.repository)
      setInviteInstall(state => sheet(state) ? null : state)
      window.mobius?.signal?.('app_installed', { slug: result.id || entry.repository })
      setToast({
        kind: 'success',
        message: `${result.name || entry.appName} installed.`,
        action: result.id ? { label: 'Open App', onClick: () => handleOpenInstalled(result.id) } : null,
      })
      await Promise.allSettled([refreshInstalled(), privateSharing.refreshReceived()])
    } catch (error) {
      setInviteInstall(state => !sheet(state) ? state : error.code === 'capability_changed'
        ? { ...state, busy: false, review: { status: 'refused', preview: error.preview } }
        : { ...state, busy: false, error: error.message || 'This app could not be installed.' })
      if (error.code !== 'capability_changed') window.mobius?.signal?.('error', { message: error.message || String(error), source: 'install' })
    } finally {
      freshInstallRef.current = false
      setBusy(false)
    }
  }
  // Each change asks Möbius's sheet first where it has one; `confirms` says so, so the share sheet drops its own
  // Stop question and sends a first share and its first invite as one change.
  const privateShareActions = useMemo(() => ({
    confirms: storeConfirmOffered(githubIdentity),
    share: (appId, invite = '') => confirmStore({ operation: 'share', app_id: Number(appId), ...(invite ? { login: invite } : {}) },
      () => sharePrivately(token, appId, { invite })),
    invite: (appId, login) => confirmStore({ operation: 'invite', app_id: Number(appId), login },
      () => invitePrivatePerson(token, appId, login)),
    remove: (appId, login) => confirmStore({ operation: 'remove', app_id: Number(appId), login },
      () => removePrivatePerson(token, appId, login)),
    stop: appId => confirmStore({ operation: 'stop', app_id: Number(appId) }, () => stopPrivateShare(token, appId)),
  }), [confirmStore, githubIdentity, token])
  // Publishing and reviews need a linked mobius.you account with a handle.
  // Signing in and choosing the handle happen in Settings › Accounts › Möbius.
  const openMobiusAccount = useCallback(() => openSettings('mobius-account'), [openSettings])
  const openMobiusUpdates = useCallback(() => openSettings(mobiusUpdatesSection(window.mobius?.runtimeFeatures)), [openSettings])

  // Apps a server batch is applying (or may be, for an unconfirmed
  // submission) show as updating and stay out of another "Update all".
  const runningBatches = useMemo(
    () => updateBatches.filter(batch => batch.phase === 'applying' || batch.phase === 'unknown'),
    [updateBatches],
  )
  const updatingItemIds = useMemo(() => {
    const appIds = new Set(runningBatches.flatMap(batch => batch.entries
      .filter(entry => entry.status === 'queued' || entry.status === 'applying')
      .map(entry => Number(entry.app_id))))
    return displayCatalog.filter(item => appIds.has(lifecycleById.get(item.id)?.installedApp?.id)).map(item => item.id)
  }, [runningBatches, displayCatalog, lifecycleById])
  // Per-app stage of a running server batch (queued or applying), for the
  // in-place progress bars on cards and the app page.
  const updateStages = useMemo(() => {
    const byAppId = new Map()
    for (const batch of runningBatches) for (const entry of batch.entries) {
      if (entry.status === 'queued' || entry.status === 'applying') byAppId.set(Number(entry.app_id), entry.status)
    }
    const stages = {}
    for (const item of displayCatalog) {
      const stage = byAppId.get(lifecycleById.get(item.id)?.installedApp?.id)
      if (stage) stages[item.id] = stage
    }
    return stages
  }, [runningBatches, displayCatalog, lifecycleById])
  // Updates that already ran when the Store opened show in their rows too, up to
  // their result.
  useEffect(() => {
    for (const batch of updateBatches) {
      const controller = batch.phase === 'applying' && batchControllersRef.current.get(batch.id)
      if (!controller) continue
      const seeds = batch.entries.filter(entry => ACTIVE_ENTRY_STATUSES.includes(entry.status)).flatMap(entry => {
        const item = catalogItemForAppId(entry.app_id)
        return item && !spotsRef.current.has(item.id) ? [{ item, prepared: { installedApp: { id: entry.app_id } } }] : []
      })
      if (!seeds.length) continue
      for (const seed of seeds) spotsRef.current.set(seed.item.id, controller)
      controller.seedEntries(seeds)
    }
  }, [updateBatches, lifecycleById])

  // The subsets can overlap (e.g. setup + update), but the main Library
  // badge counts each installed app only once.
  const libraryGroups = useMemo(
    () => libraryCollections(stableLibraryCatalog.filter(item => String(lifecycleById.get(item.id)?.installedApp?.id) !== String(appId)), lifecycleById),
    [stableLibraryCatalog, lifecycleById, appId],
  )
  const listedAttention = libraryGroups.find(group => group.id === 'attention')?.items || []
  const listedUpdates = libraryGroups.find(group => group.id === 'updates')?.items || []
  const updateItems = listedUpdates.filter(item => ['update', 'conflict'].includes(lifecycleById.get(item.id)?.key) && !updatingItemIds.includes(item.id))
  const fixingItems = displayCatalog.filter(item => lifecycleById.get(item.id)?.key === 'fixing')

  // Update all covers the App Store too, like any other app.
  const selfWaits = selfUpdate.pending && !(selfUpdate.kind === 'conflict' && selfUpdate.fixing)
  // Its own result still says Möbius took over, but that work has ended
  // without the update: the app is offered again.
  const fixStopped = entry => entry.status === 'conflict' && !!entry.resolver && !entry.handing && !shownFixes[entry.prepared?.installedApp?.id]
  const updatesDisabled = busy || !!installedLoadError
  const selfSpot = selfReview(selfUpdate, appId, selfStep)
  // With Update all the Store goes last: installing it reloads this page, so it
  // waits while another one updates, asks or failed. An agent's work goes on in
  // its own chat and its row comes back after the reload, so once that chat has
  // started the Store does not wait for it.
  const othersRun = runningBatches.length > 0 || approvalPending() || Object.values(shownFixes).some(fix => fix.starting)
    || Object.values(spots).some(spot => spot.phase !== 'review')
  // Why no agent could start is only on this page too. It counts while the app
  // still needs its update, not once that landed or an agent started elsewhere.
  const startError = lifecycle => ['conflict', 'update'].includes(lifecycle?.key) ? fixStarts[lifecycle.installedApp?.id]?.error : null
  const othersLeft = [...new Set([
    ...Object.keys(spots).filter(id => !spots[id].entries.some(fixStopped)
      && !['done', 'blocked', 'fixing'].includes(updateState({ review: spots[id], fixing: lifecycleById.get(id)?.key === 'fixing' }).kind)),
    ...displayCatalog.filter(item => startError(lifecycleById.get(item.id))).map(item => item.id),
  ])]
  const othersOpen = othersLeft.length > 0
  const onlyLeft = othersLeft.length === 1 ? displayCatalog.find(item => item.id === othersLeft[0]) : null
  const waitsFor = onlyLeft ? `Waiting for ${storeDisplayName(onlyLeft.manifest?.name || onlyLeft.id)}` : othersLeft.length > 1 ? `Waiting for ${othersLeft.length} apps` : ''
  const selfReady = selfUpdate.kind === 'update' || selfUpdate.kind === 'conflict'
  // One app's update, for the button and note that run it in place.
  const updateFor = item => {
    const lifecycle = lifecycleById.get(item?.id)
    const app = lifecycle?.installedApp
    if (!app) return null
    const spot = spots[item.id]
    const review = spot && !(spot.phase === 'review' && spot.entries.some(fixStopped)) ? spot : null
    const noStart = !review && startError(lifecycle)
    const blocked = lifecycle.key === 'conflict'
    const state = landed[app.id] ? { kind: 'done', label: 'Done' } : !review && lifecycle.candidateRejected?.code === NEEDS_NEWER_MOBIUS ? NEEDS_NEWER_STATE : noStart ? { kind: 'failed', text: noStart, label: 'Try again' } : updateState({
      review, stage: updateStages[item.id], fixing: lifecycle.key === 'fixing', ready: blocked || lifecycle.key === 'update',
    })
    return state && {
      state, fix: shownFixes[app.id] || null, onOpenFix: openFix,
      // The chat may have settled what went wrong; only trying again tells.
      onRetry: fixes.active[app.id]?.failure && fixes.active[app.id].paused && updateChecks[app.id]?.available === true
        ? () => { fixes.end([app.id]); void updateHere(item) } : null,
      disabled: updatesDisabled || (state.act === 'ask' && agentErrorItemId === item.id),
      onUpdate: () => {
        if (state.kind === 'blocked') return openMobiusUpdates()
        if (state.act === 'close') return endSpot(item.id)
        if (state.act === 'ask') return handleAskAgentAboutError(item, state.text, review.entries[0].prepared?.preview || null)
        return blocked ? fixUpdates([app.id]) : updateHere(item)
      },
      onAllow: () => {
        const batch = ownBatch(item.id)
        if (state.entry && offersNewHistory(state.entry)) return void batch?.acceptHistoryRestart(app.id)
        batch?.decide(item.id, 'allowed')
        void batch?.confirm()
      },
      onSkip: () => endSpot(item.id),
      onSettled: () => {
        if (review?.error) setToast({ kind: 'error', message: review.error })
        setLanded(prev => withoutKey(prev, app.id))
        endSpot(item.id)
      },
    }
  }
  const selfQueued = selfSpot?.entries[0].status === 'queued'
  const selfState = selfUpdate.kind === 'conflict' && selfUpdate.msg ? { kind: 'failed', text: selfUpdate.msg, label: 'Try again' }
    : selfQueued && othersRun ? { kind: 'busy', label: approvalPending() ? 'Waiting' : 'Updating' }
      : selfQueued && othersOpen && !selfStep.now ? { kind: 'ready', sub: waitsFor || 'Waiting for another app' }
        : !selfSpot && selfUpdate.kind === 'update' && selfUpdate.refusal === NEEDS_NEWER_MOBIUS ? NEEDS_NEWER_STATE
          : updateState({ review: selfSpot, fixing: selfUpdate.fixing, ready: selfReady })
  const selfUpdateHere = selfWaits || selfSpot || selfUpdate.fixing ? {
    state: selfState,
    fix: shownFixes[appId] || null, onOpenFix: openFix, disabled: updatesDisabled,
    onUpdate: async () => {
      if (selfState?.kind === 'blocked') return openMobiusUpdates()
      if (selfState?.act === 'close') return setSelfStep(null)
      if (selfUpdate.kind === 'conflict') return selfUpdate.resolve()
      // Reloading over updates that may still start would lose them.
      await resendLost()
      if (lostBatch()) return setToast({ kind: 'error', message: 'Möbius can’t say yet whether your last update started, so the App Store waits.' })
      retryStore({ now: true })
    },
    onAllow: () => allowStore(!!selfUpdate.historyRestart),
    onSkip: () => setSelfStep(null), onSettled: () => setSelfStep(null),
  } : null
  // The owner's yes: to its wider access, or to a history that started over.
  const allowStore = newHistory => setSelfStep(step => ({ ...step, decision: 'allowed', confirmed: true, newHistory }))
  const retryStore = step => {
    setSelfStep(previous => ({ auto: true, batch: previous?.batch, finished: previous?.finished, ...step }))
    if (selfUpdate.phase === 'error') selfUpdate.reset()
    else if (selfUpdate.reviewUnavailable) void selfUpdate.retryReview()
  }
  // The Store goes ahead by itself once checked, unless it asks for more.
  const selfReadyNow = !!selfStep?.auto && !selfStep.confirmed && selfUpdate.kind === 'update'
    && [selfUpdateEntry(selfUpdate, appId, selfStep)].some(entry => entry.status === 'ready' && !needsQuestion(entry))
  useEffect(() => { if (selfReadyNow) setSelfStep(step => step && { ...step, confirmed: true }) }, [selfReadyNow])
  // Möbius took over, and its row says so from here.
  const selfHandedOver = !!selfStep && selfUpdate.kind === 'conflict'
  useEffect(() => { if (selfHandedOver) setSelfStep(null) }, [selfHandedOver])

  // Rows on the Updates page: what waits, what Möbius has, and what just
  // updated here. An app keeps its row until its update is in.
  const updateRows = [...new Map([...displayCatalog.filter(item => spots[item.id] || landed[lifecycleById.get(item.id)?.installedApp?.id]), ...fixingItems, ...listedUpdates].map(item => [item.id, item])).values()]
    .sort((a, b) => storeDisplayName(a.manifest?.name || a.id).localeCompare(storeDisplayName(b.manifest?.name || b.id)))
  // The same as pressing the button in every row.
  const handleUpdateAll = async () => {
    if (busy || installedLoadError) return
    const waits = update => ['ready', 'failed'].includes(update?.state.kind)
    const items = updateItems.filter(item => waits(updateFor(item)))
    const blocked = items.filter(item => lifecycleById.get(item.id).key === 'conflict')
    const lost = items.filter(item => spotsRef.current.get(item.id)?.uncertain)
    const ready = items.filter(item => !blocked.includes(item) && !lost.includes(item))
    const batch = ready.length ? createBatchController() : null
    if (waits(selfUpdateHere)) {
      if (selfUpdate.kind === 'conflict') void selfUpdate.resolve()
      else retryStore({ batch, finished: false, now: !items.length })
    }
    if (blocked.length) void fixUpdates(blocked.map(item => lifecycleById.get(item.id).installedApp.id))
    for (const item of lost) void resendLost(spotsRef.current.get(item.id))
    if (batch) await updateTogether(ready, batch)
  }

  const searchableCatalog = discoveryTab ? discoveryCatalog : displayCatalog
  const visibleCatalog = useMemo(() => {
    const literal = filterCatalog(searchableCatalog, { query })
    const term = query.trim()
    if (!discoveryTab || !term) return literal
    // The server also finds an app by words its listing here does not show: its
    // keywords, category or creator.
    const matched = communitySearch?.status === 'ready' && communitySearch.term === term ? communityCatalog : []
    return mergeSearchResults(
      literal,
      [...matched, ...(semanticSearch.hits || [])],
      searchHitLookup(discoveryCatalog, semanticSearch.storedListing),
    )
  }, [searchableCatalog, discoveryTab, discoveryCatalog, query, communitySearch, communityCatalog, semanticSearch.hits, semanticSearch.storedListing])

  const libraryCatalog = useMemo(
    () => filterCatalog(libraryGroups.find(group => group.id === 'installed')?.items || [], { query }),
    [libraryGroups, query],
  )
  // Library's tabs: what needs a decision, waiting updates, everything
  // installed and saved apps. The Store's own update counts where it shows.
  // Saved community apps outside the loaded window are read by id, once the
  // window that may already hold them has settled. A failed read is tried
  // again the next time Saved opens.
  const [savedLookups, setSavedLookups] = useState({})
  const savedReadsRef = useRef(new Set())
  const savedApps = useMemo(
    () => resolveSavedApps(savedIds, displayCatalog, savedLookups, { catalogHydrated, unreachable: officialUnread }),
    [savedIds, displayCatalog, savedLookups, catalogHydrated, officialUnread],
  )
  useEffect(() => {
    if (!savedOpen) return
    setSavedLookups((current) => Object.values(current).includes('failed')
      ? Object.fromEntries(Object.entries(current).filter(([, value]) => value !== 'failed'))
      : current)
  }, [savedOpen])
  useEffect(() => {
    if (!savedOpen || communityLoading) return
    for (const id of savedApps.toRead) {
      if (savedReadsRef.current.has(id)) continue
      savedReadsRef.current.add(id)
      loadCommunityApp(token, id.slice('community:'.length))
        .then((row) => communityCatalogItems([row])[0] || 'gone',
          (error) => error?.status === 404 ? 'gone' : 'failed')
        .then((result) => {
          savedReadsRef.current.delete(id)
          setSavedLookups((current) => ({ ...current, [id]: result }))
        })
    }
  }, [savedOpen, communityLoading, savedApps.toRead, token])

  const libraryCounts = libraryTabCounts(libraryGroups, {
    selfWaits, savedCount: savedApps.items.length,
    inviteCount: privateSharing.waiting,
  })
  const libraryCountsReady = initialChecksSettled && initialProviderSettled && selfUpdate.initialCheckSettled && !installedLoadError
  const libraryTabList = libraryTabsFor({ invites: privateSharing.invitesAvailable })
  const libraryTab = query.trim() ? 'installed' : libraryTabFor(category, { invites: privateSharing.invitesAvailable })
  // Updates says itself that it is checking, and shows each update as it is found.
  const libraryListPending = !libraryCountsReady && !installedLoadError && libraryTab === 'needs'
  // The Store's own confirmed update starts once nothing else is running, and
  // with Update all once its row is the last. Installing it reloads the
  // Store, which would lose anything typed or open elsewhere, so it also waits
  // for the plain Updates list.
  const updatesListInView = tab === 'library' && libraryTab === 'update' && !detail
    && !pendingUninstall && !inviteInstall && !shareSheetApp && !updateAgentRequest
  const selfMayInstall = !!selfStep?.confirmed && selfUpdate.phase === 'idle' && selfUpdateEntry(selfUpdate, appId, selfStep).status === 'queued'
    && updatesListInView && !othersRun && (selfStep.now || !othersOpen)
  useEffect(() => {
    if (selfMayInstall) void selfUpdate.install({ acceptHistoryRestart: !!selfStep.newHistory })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selfMayInstall])

  // Installed apps someone shared privately, by catalog item.
  const sharedFor = item => (item ? privateSharing.sharedBy.get(String(lifecycleById.get(item.id)?.installedApp?.id)) || null : null)
  // The Library tab carries a quiet dot only while something needs the owner.
  // Updates and invites wait inside Library and never raise it.
  const libraryNeedsLabel = `${libraryCounts.needs} ${libraryCounts.needs === 1 ? 'app needs' : 'apps need'} you in Library`
  const showLibraryDot = libraryCountsReady && libraryCounts.needs > 0

  const libraryRouteFor = useMemo(
    () => libraryRoutesFor(listedAttention, listedUpdates, lifecycleById, { appId, selfWaits }),
    [listedAttention, listedUpdates, lifecycleById, appId, selfWaits],
  )
  const highlightRoute = libraryHighlight && libraryRouteFor(libraryHighlight.itemId)
  // Browsing is for discovering. An app that only has an update waiting looks
  // like any other installed app there; the update lives in Library and on the
  // app's own page. Something that needs the owner, or an update already
  // running, still shows and links to its Library row.
  const browseRouteFor = useCallback((itemId) => {
    const route = libraryRouteFor(itemId)
    if (!route) return null
    return route.category === 'needs' || ['queued', 'applying'].includes(updateStages[itemId]) ? route : null
  }, [libraryRouteFor, updateStages])

  // Library home: recent apps, collections and one page per app. It reads
  // the same rows and routes as the Needs you and Updates lists.
  const libraryInstalledItems = useMemo(
    () => (libraryGroups.find(group => group.id === 'installed')?.items || []).filter(item => item.manifest),
    [libraryGroups],
  )
  const libraryOwnCollections = useLibraryCollections(useCallback(message => setToast({ kind: 'error', message }), []))
  const librarySuggested = useMemo(() => suggestedCollections(libraryInstalledItems), [libraryInstalledItems])
  const libraryOwnShown = useMemo(() => {
    const present = new Set(libraryInstalledItems.map(item => item.id))
    return libraryOwnCollections.own.map(c => ({ ...c, items: c.items.filter(id => present.has(id)) }))
  }, [libraryOwnCollections.own, libraryInstalledItems])
  const libraryNeedsEntries = useMemo(() => {
    return listedAttention.filter(item => item.manifest).map(item => {
      const lifecycle = lifecycleById.get(item.id)
      const app = lifecycle?.installedApp
      return {
        id: item.id,
        name: storeDisplayName(item.manifest.name),
        icon: <IconBox item={app ? { ...item, installed_icon_url: installedIconUrl(app) } : item} token={token} />,
        reason: libraryNeedsReason(lifecycle) || 'Needs your attention',
        route: libraryRouteFor(item.id),
      }
    }).filter(entry => entry.route)
  }, [listedAttention, lifecycleById, libraryRouteFor, token])
  // Updates Möbius has a question about, for the line above your apps.
  const askingRows = [
    ...(selfUpdate.fixing && shownFixes[appId]?.asking ? [{ id: 'store', name: 'App Store', fix: shownFixes[appId], icon: <IconBox item={{ name: 'App Store', installed_icon_url: `/api/apps/${appId}/icon?size=64` }} token={token} /> }] : []),
    ...fixingItems.map(item => ({ item, app: lifecycleById.get(item.id).installedApp })).filter(({ app }) => shownFixes[app.id]?.asking).map(({ item, app }) => ({
      id: item.id, name: storeDisplayName(item.manifest?.name || item.id), fix: shownFixes[app.id],
      icon: <IconBox item={{ ...item, installed_icon_url: installedIconUrl(app) }} token={token} />,
    })),
  ]
  // What the last check knows: apps it called current, and those it could not
  // look at. Apps with no source of updates count as neither, and a release this
  // Möbius cannot run is an answer too.
  const libraryChecked = useMemo(() => {
    const checks = sourceBackedInstalledApps(libraryInstalledItems.map(item => lifecycleById.get(item.id)?.installedApp)).map(app => updateChecks[app.id])
    return { count: checks.filter(check => check?.available === false).length, unchecked: checks.filter(check => typeof check?.available !== 'boolean' && !mismatchCode(check?.candidateRejected?.code)).length,
      waiting: checks.filter(check => check?.candidateRejected?.code === NEEDS_NEWER_MOBIUS).length, checking: !initialChecksSettled || !selfUpdate.initialCheckSettled }
  }, [libraryInstalledItems, lifecycleById, updateChecks, initialChecksSettled, selfUpdate.initialCheckSettled])
  const lastCheckedAt = useMemo(() => Object.values(updateChecks || {})
    .map(check => check?.checkedAt).filter(Boolean).sort().pop() || null, [updateChecks])
  const libraryPublished = useMemo(() => publishedEntries(installed, publicationStates, publicationListings), [installed, publicationStates, publicationListings])
  const libraryPickItem = libraryPick?.kind === 'app' ? libraryInstalledItems.find(item => item.id === libraryPick.id) || null : null
  // The listing leaves out what an app adds to chats; its checked manifest has it.
  const libraryPickRef = useRef(null)
  libraryPickRef.current = libraryPickItem
  const libraryPickId = libraryPickItem?.id
  useEffect(() => {
    if (libraryPickRef.current?.manifest_url) void reviewCapabilities(libraryPickRef.current)
  }, [libraryPickId, reviewCapabilities])
  const libraryPickCollection = libraryPick?.kind === 'collection' ? libraryOwnShown.find(c => c.id === libraryPick.id) || null : null
  const libraryPickAction = libraryPickItem ? appPrimaryAction(libraryPickItem, {
    lifecycleState: lifecycleById.get(libraryPickItem.id), installed, updateChecks,
    installedUnavailable: !!installedLoadError, setupCompletions, systemSetupReady,
    onOpenInstalled: handleOpenInstalled, onReviewUpdate: handleReviewUpdate, onRetryInstalled: handleRetryInstalled,
    onUpdate: handleCatalogUpdate,
    busy: busyItemId === libraryPickItem.id || updatingItemIds.includes(libraryPickItem.id),
    blocked: busy && busyItemId !== libraryPickItem.id,
    busyActionKind: busyItemId === libraryPickItem.id ? busyActionKind : null,
  }) : null
  const pickLibraryApp = useCallback((item) => {
    setLibraryHighlight(null)
    setCategory('home')
    setLibraryPick({ kind: 'app', id: item.id })
    if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0
  }, [])
  const pickLibraryCollection = useCallback((id) => {
    setCategory('home')
    setLibraryPick({ kind: 'collection', id })
    if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0
  }, [])
  const leaveLibraryPick = useCallback(() => {
    setLibraryPick(null)
    if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0
  }, [])
  // Library's cover: the app opened last. A page inside Library has none.
  const libraryPlainHome = tab === 'library' && libraryTab === 'home' && !libraryPick && !detail
  const libraryHeroItem = useMemo(() => {
    const [first] = byLastOpened(libraryInstalledItems, lifecycleById)
    return first && lifecycleById.get(first.id)?.installedApp?.last_opened_at ? first : null
  }, [libraryInstalledItems, lifecycleById])
  const highlightedItemId = highlightRoute?.itemId
  const highlightedCategory = highlightRoute?.category
  useLayoutEffect(() => {
    if (tab !== 'library' || detailOpen || query.trim() || loadingCatalog || !libraryCountsReady || !highlightedItemId) return
    // A check may finish after a reload and move the row to another subtab.
    // Follow actual membership rather than highlighting an unrelated row.
    if (highlightedCategory !== libraryTab) {
      setCategory(highlightedCategory)
      return
    }
    return highlightLibraryRow(gridScrollRef.current, { itemId: highlightedItemId, category: highlightedCategory })
  }, [tab, detailOpen, libraryTab, loadingCatalog, libraryCountsReady, query, libraryHighlight, highlightedItemId, highlightedCategory])

  const openLibraryRoute = useCallback(async (route, openerNode, signal) => {
    if (!route || signal?.aborted) return
    cancelPendingLibraryRoute()
    const top = overlaysRef.current.at(-1)
    if (!detail && top?.kind === 'library-highlight') {
      top.target = route
      top.show()
      return
    }

    // Leave the originating detail/collection/category handles underneath
    // this entry. Closing them would strand a host Back or Forward gesture.
    const opener = focusReturnOf(openerNode)
    const scroll = gridScrollRef.current?.scrollTop || 0
    const detailScroll = document.querySelector('.st-scroll.is-detail')?.scrollTop || 0
    const layer = {
      kind: 'library-highlight',
      target: route,
      handle: null,
      show: () => {
        setTab('library')
        setQuery('')
        setCategory(layer.target.category)
        setActiveCollection(null)
        setLibraryHighlight({ itemId: layer.target.itemId })
        savedGridScrollRef.current = 0
        if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0
      },
      restore: () => {
        setTab(tab)
        setCategory(category)
        setQuery(query)
        setActiveCollection(activeCollection)
        setLibraryHighlight(libraryHighlight)
        setSpotlightBackItem(opener?.key.startsWith('spotlight:') ? opener.key.slice('spotlight:'.length) : null)
        savedGridScrollRef.current = scroll
        if (gridScrollRef.current) gridScrollRef.current.scrollTop = scroll
        if (detail) detailReturnScrollRef.current = detailScroll
        showDetail(detail, detailFocus, opener)
      },
    }
    const enter = () => {
      overlaysRef.current = [...overlaysRef.current, layer]
      setOverlay(layer)
      showDetail(null)
      layer.show()
    }
    layer.handle = window.mobius.nav.open('app-store-library-highlight', {
      onBack: () => {
        cancelPendingDestination()
        overlaysRef.current = overlaysRef.current.filter(entry => entry !== layer)
        setOverlay(overlaysRef.current.at(-1) || null)
        layer.restore()
      },
      onForward: () => { cancelPendingDestination(); enter() },
    })
    const cancel = () => {
      pendingLibraryRouteRef.current = null
      layer.handle.close()
    }
    pendingLibraryRouteRef.current = cancel
    signal?.addEventListener('abort', cancel, { once: true })
    const { status } = await layer.handle.outcome
    signal?.removeEventListener('abort', cancel)
    if (pendingLibraryRouteRef.current !== cancel) return
    pendingLibraryRouteRef.current = null
    if (status === 'owned') enter()
  }, [activeCollection, cancelPendingDestination, cancelPendingLibraryRoute, category, detail, detailFocus,
    libraryHighlight, query, showDetail, tab])

  useEffect(() => {
    const nav = window.mobius?.nav
    if ((!intentDestination || intentDestination.kind === 'library-highlight') && typeof nav?.setLocation === 'function') {
      const location = storeLocation({
        tab,
        category: tab === 'apps' || tab === 'games' ? shelfCategories[tab] : category,
        query, activeCollection, detailId: detail?.id, highlight: libraryHighlight?.itemId,
      })
      if (location) nav.setLocation(location)
    }
  }, [intentDestination, tab, category, shelfCategories, query, activeCollection, detail?.id, libraryHighlight?.itemId])

  const destinationResolution = useMemo(() =>
    resolveCatalogItemIntent(displayCatalog, intentDestination?.itemId, installed, { unreachable: officialUnread }),
  [displayCatalog, intentDestination?.itemId, installed, officialUnread])

  useEffect(() => {
    // An intent is a one-shot command. Metadata refreshes may make a waiting
    // target ready, but must not restart an ownership request already sent.
    if (!intentDestination || cancelDestinationRef.current) return
    const destination = intentDestination
    const resolution = destinationResolution
    const highlight = destination.kind === 'library-highlight'
      ? libraryRouteFor(destination.itemId) || libraryRouteFor(resolution.item?.id)
      : null
    // Installed checks can arrive after the host delivers a highlight intent.
    // Do not open an empty tab or substitute another app while it is pending.
    if (destination.kind === 'library-highlight' && !highlight) return
    const lookup = !resolution.item && destination.itemId?.startsWith('community:')
    if (destination.kind === 'app') {
      const libraryFallback = otherInstalledCatalogSources.find(item => item.id === destination.itemId)
      // Stable Library rows can use installed metadata immediately, but the
      // detail page must still wait for the real listing to finish or fail.
      if (libraryFallback && !otherInstalledCatalog.some(item => item.id === libraryFallback.id
        && item.manifest_url === libraryFallback.manifest_url)) return
      if (loadingCatalog || (!resolution.item && !catalogHydrated)) return
      if (destination.restored && !lookup && (
        resolution.item ? !resolution.item.manifest && (!destination.collectionId || !catalogHydrated)
          : ((!destination.collectionId && (installedLoadError || catalogLoadError))
          || otherInstalledCatalogSources.some(item => item.id === destination.itemId))
      )) return
    }
    const controller = new AbortController()
    const { signal } = controller
    cancelDestinationRef.current = () => controller.abort()
    const finish = next => {
      if (signal.aborted) return
      cancelDestinationRef.current = null
      setIntentDestination(next)
    }
    async function openDestination() {
      if (highlight) {
        await openLibraryRoute(highlight, undefined, signal)
      } else if (['updates', 'invites', 'yours'].includes(destination.kind)) {
        closeDetail()
        closeCollection()
        selectTab('library')
        setCategory(destination.kind === 'updates' ? 'update' : destination.kind)
        setQuery('')
        if (destination.kind === 'yours') {
          // Your apps may already be open, still showing what was true before the decision.
          setPublication(null)
          void refreshPublicationStates()
          if (destination.appId) {
            setPublishedToOpen({ appId: destination.appId })
            showPublishStepRef.current('app')
          }
        }
      } else if (destination.kind === 'collection') {
        await openCollection(destination.collectionId, signal)
        finish(destination.itemId
          ? { kind: 'app', itemId: destination.itemId, restored: true, collectionId: destination.collectionId }
          : null)
        return
      } else {
        let item = resolution.item
        if (lookup) {
          try {
            const row = await loadCommunityApp(token, destination.itemId.slice('community:'.length), { signal })
            // One of our own apps answers under its short id.
            item = communityCatalogItems([row])[0]
            if (!item?.manifest && !destination.collectionId) return
          } catch (error) {
            if (signal.aborted || (error.status !== 404 && !destination.collectionId)) return
          }
        }
        if (signal.aborted) return
        // A community listing found by lookup was never actually unavailable.
        const found = lookup && item?.manifest
        if (!destination.restored && resolution.toast && !found) setToast(resolution.toast)
        if (!destination.restored && resolution.action !== 'unavailable') {
          selectTab('browse')
          setCategory('all')
          if (resolution.action === 'needs-connection') setQuery(resolution.query)
        }
        if (item?.manifest) {
          await openDetail(item, signal)
          // A retargeted entry may still be awaiting its original host push.
          await navDetailRef.current?.handle.outcome
          if (destination.restored && !destination.collectionId && !navDetailRef.current?.owned) return
        }
      }
      finish(null)
    }
    void openDestination()
  }, [intentDestination, destinationResolution, loadingCatalog, catalogHydrated,
    installedLoadError, catalogLoadError, otherInstalledCatalogSources, otherInstalledCatalog, token,
    closeDetail, closeCollection, selectTab, openCollection, openDetail, libraryRouteFor, openLibraryRoute,
    refreshPublicationStates])

  // Category suggestions for the shared search field.
  const topCategories = (() => {
    const counts = new Map()
    for (const item of discoveryCatalog) { const id = catalogCategory(item); counts.set(id, (counts.get(id) || 0) + 1) }
    return [...counts].map(([id, count]) => ({ category: storeCategory(id), count }))
      .filter((entry) => entry.category).sort((a, b) => b.count - a.count)
  })()
  // A category page in Apps or Games is its own Back step.
  const showCategory = (kind, id) => {
    if (tab !== kind) selectTab(kind)
    setShelfCategories((current) => ({ ...current, [kind]: id }))
    setCategorySort('top')
    if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0
    enterViewFocus()
    if (categoryNavRef.current) return
    categoryReturnRef.current = focusReturnOf(document.activeElement)
    const handle = window.mobius.nav.open('app-store-category', {
      onBack: () => { categoryNavRef.current = null; leaveCategoryRef.current?.(kind, true) },
      onForward: () => {
        categoryNavRef.current = handle
        if (tab !== kind) setTab(kind)
        setShelfCategories((current) => ({ ...current, [kind]: id }))
        enterViewFocus()
      },
    })
    categoryNavRef.current = handle
    handle.outcome.then(({ status }) => {
      if (status !== 'owned' && categoryNavRef.current === handle) categoryNavRef.current = null
    })
  }
  const leaveCategory = (kind, entryClosed = false) => {
    if (!entryClosed && closeTopLayerRef.current?.('category')) return
    if (!entryClosed) { categoryNavRef.current?.close(); categoryNavRef.current = null }
    setShelfCategories((current) => ({ ...current, [kind]: 'all' }))
    returnViewFocus(categoryReturnRef.current)
  }
  leaveCategoryRef.current = leaveCategory
  const browseCategory = (id) => {
    const kind = storeCategory(id)?.kind
    if (!kind) return
    setQuery('')
    showCategory(kind, id)
  }
  // Publishing lives in Library's Your apps tab. Its steps past that list
  // (choosing an app, one published app, a listing review) share one Back
  // step that returns to Your apps.
  // Entering a step focuses its heading; returning to Your apps goes back to
  // the control that left it. A listing review is PublisherTab's own step.
  const enterPublishStepFocus = () => setFocusRequest({ destination: publishStepHeading })
  const showPublishStep = (next) => {
    setPublishView(next)
    if (next === 'home') {
      if (publishNavRef.current) returnViewFocus(publishReturnRef.current)
      publishNavRef.current?.close(); publishNavRef.current = null; return
    }
    enterPublishStepFocus()
    if (publishNavRef.current) return
    publishReturnRef.current = focusReturnOf(document.activeElement)
    const handle = window.mobius.nav.open('app-store-publish', {
      onBack: () => { publishNavRef.current = null; setPublishView('home'); returnViewFocus(publishReturnRef.current) },
      onForward: () => { publishNavRef.current = handle; setTab('library'); setCategory('yours'); setPublishView(next); enterPublishStepFocus() },
    })
    publishNavRef.current = handle
    handle.outcome.then(({ status }) => {
      if (status !== 'owned' && publishNavRef.current === handle) publishNavRef.current = null
    })
  }
  showPublishStepRef.current = showPublishStep
  // Publish an app opens Your apps from any Library tab.
  const openYourApps = (step = 'home') => {
    if (tab !== 'library') selectTab('library')
    setQuery('')
    setCategory('yours')
    if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0
    showPublishStep(step)
  }
  // Related apps for an app page: more by its developer, then others in its
  // category from other developers.
  const relatedFor = (item) => {
    if (!item) return null
    const developer = catalogPublisher(item)
    const category = catalogCategory(item)
    const others = discoveryCatalog.filter((entry) => entry.id !== item.id && entry.manifest)
    return {
      byDeveloper: others.filter((entry) => catalogPublisher(entry) === developer),
      similar: others.filter((entry) => catalogCategory(entry) === category && catalogPublisher(entry) !== developer),
    }
  }
  // What is beneath a layer opened from the current app page.
  const pageBeneath = () => ({ tab, collection: activeCollection, pick: libraryPick, level: navDetailRef.current })
  const restorePage = (under, returnTo) => {
    setTab(under.tab)
    setActiveCollection(under.collection)
    // Leaving the Library tab clears its open app or collection page.
    setLibraryPick(under.pick)
    if (under.level) showDetail(under.level.item, under.level.focus, returnTo)
    else returnViewFocus(returnTo)
  }
  const openDeveloper = (name) => {
    const under = pageBeneath()
    openLayer('creator', () => {
      if (!DISCOVERY_TABS.has(under.tab)) setTab('browse')
      setActiveCollection(`dev:${name}`)
      setPageScrolled(false)
      if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0
    }, (returnTo) => restorePage(under, returnTo), under.level?.item?.manifest?.name)
  }
  const openCategoryFromApp = (kind, id) => {
    const under = pageBeneath()
    openLayer('category', () => {
      setTab(kind)
      setActiveCollection(null)
      setShelfCategories((current) => ({ ...current, [kind]: id }))
      setCategorySort('top')
      if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0
    }, (returnTo) => {
      setShelfCategories((current) => ({ ...current, [kind]: 'all' }))
      restorePage(under, returnTo)
    }, under.level?.item?.manifest?.name)
  }
  const shareApp = async (item) => {
    const name = item.manifest?.name || item.name
    const url = detailShareLink
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: name, text: `${name} on the Möbius App Store`, url })
        return
      } catch (error) {
        // Closing the share sheet is a choice, not a failure. Anything else
        // (no sheet on this device, or the frame was refused) falls back to copying.
        if (error?.name === 'AbortError') return
      }
    }
    // The app frame is sandboxed: copy through the runtime's clipboard broker,
    // which can hand the write to the shell when the frame itself is denied.
    const copied = await window.mobius?.clipboard?.writeText(url)
    setToast(copied
      ? { kind: 'success', message: 'Link copied' }
      : { kind: 'error', message: "Couldn't share or copy this app's link." })
  }

  const uninstallDialog = pendingUninstall ? (
    <UninstallConfirmModal app={pendingUninstall} busy={busy} failure={uninstallFailure}
      onConfirm={confirmUninstall} onCheckStatus={checkUninstallStatus}
      onCancel={() => { if (!busy) { setPendingUninstall(null); setUninstallFailure(null) } }} />
  ) : null

  const detailInstalled = detail && findInstalled(installed, detail)
  const detailShareLink = storeShareLink(detail, communityListingForInstalled(installedCommunityListings, detailInstalled))
  const detailActionLoading = !installedLoadError && (loadingCatalog
    || (!initialChecksSettled && detailInstalled?.source_manifest && !updateChecks[detailInstalled.id]))
  const detailView = detail ? (
        <DetailView
          storeAppId={appId}
          item={detail}
          focusSection={detailFocus}
          capabilityReview={capabilityReviews[detail.id]}
          uninstalledApp={findInstalled(uninstalledApps, detail)}
          onRetryCapabilityReview={() => reviewCapabilities(detail)}
          installed={installed}
          installError={cardErrors[detail.id]}
          canRetryInstall={!!cardErrorRetries[detail.id]}
          onBack={backDetail}
          onInstall={handleInstall}
          actionsLoading={Boolean(detailActionLoading)}
          libraryRoute={libraryRouteFor(detail.id)}
          onOpenLibraryRoute={openLibraryRoute}
          onUninstall={handleUninstall}
          onOpenInstalled={handleOpenInstalled}
          onSetup={handleSetup}
          onRetryInstalled={handleRetryInstalled}
          busy={busy || updatingItemIds.includes(detail.id)}
          update={updateFor(detail)}
          busyActionKind={busyItemId === detail.id
            ? busyActionKind
            : updatingItemIds.includes(detail.id) ? 'update' : null}
          updateChecks={updateChecks}
          onCommunityFeedback={handleCommunityFeedback}
          onCommunityWithdraw={handleCommunityWithdraw}
          withdrawAskedInMobius={storeConfirmOffered(githubIdentity)}
          canCommunityWithdraw={!!(
            githubIdentity?.login
            && detail?.community
            && detail?.publisher?.login
            && String(githubIdentity.login).toLowerCase()
              === String(detail.publisher.login).toLowerCase()
          )}
          communityBusy={communityActionBusy}
          communityError={communityActionError.key === detailCommunityFeedbackKey
            ? communityActionError.message
            : ''}
          mobiusAccount={mobiusAccount}
          onOpenMobiusAccount={openMobiusAccount}
          onUpdateMobius={openMobiusUpdates}
          token={token}
          installedUnavailable={!!installedLoadError}
          setupCompletions={setupCompletions}
          systemSetupReady={systemSetupReady}
          related={relatedFor(detail)}
          onOpenRelated={(next) => openDetail(next, undefined, { push: true })}
          shared={sharedFor(detail)}
          sourceRemoved={updateChecks[lifecycleById.get(detail.id)?.installedApp?.id]?.sourceAccess === 'removed'}
          onOpenDeveloper={openDeveloper}
          onOpenCategory={(id) => {
            const kind = storeCategory(id)?.kind
            if (kind) openCategoryFromApp(kind, id)
          }}
          saved={savedIds.includes(detail.id)}
          onToggleSaved={toggleSaved}
          onShare={detailShareLink ? shareApp : null}
          updateStage={updateStages[detail.id] || null}
        />
  ) : null

  // Recent searches and categories to browse: the header field's dropdown on
  // wider screens, the Search tab's own page on phones.
  const selectStoreTab = (next) => {
    closeDetail()
    setDetailFocus('')
    if (next !== 'search') setQuery('')
    selectTab(next)
    if (next === 'library') setCategory('all')
  }
  const enterSearch = (value) => {
    if (detail) { closeDetail(); setDetailFocus('') }
    if (!phone && (tab === 'library' || activeCollection)) selectTab('browse')
    setQuery(value)
  }
  const selectRecentSearch = (entry) => {
    if (!phone) searchInputRef.current?.focus()
    enterSearch(entry)
  }
  const removeSearchSuggestion = (entry) => {
    if (!phone) searchInputRef.current?.focus()
    forgetSearch(entry)
  }
  const handleSearchKeys = (event) => {
    const input = searchInputRef.current
    if (event.key === 'Escape') {
      if (!phone && searchFocused && !query.trim()) {
        event.preventDefault()
        input?.focus()
        setSearchFocused(false)
      } else if (event.target === input) input?.blur()
      return
    }
    if (event.key === 'Enter' && event.target === input) rememberSearch(query)
    if (phone || query.trim() || !['ArrowDown', 'ArrowUp'].includes(event.key)) return
    event.preventDefault()
    const items = [...event.currentTarget.querySelectorAll('.st-qdrop-item')]
    if (!items.length) {
      if (event.target === input) setSearchFocused(true)
      return
    }
    const step = event.key === 'ArrowDown' ? 1 : -1
    const current = items.indexOf(event.target)
    const next = current < 0 ? (step > 0 ? 0 : items.length - 1) : (current + step + items.length) % items.length
    items[next].focus()
  }
  const searchSuggestions = (categoryCount) => (
    <>
                {recentSearches.length ? (
                  <>
                    <div className="st-qdrop-head"><b>Recent</b><button type="button" onClick={() => removeSearchSuggestion(null)}>Clear</button></div>
                    {recentSearches.map((entry) => (
                      <div className="st-qdrop-row" key={entry}>
                        <button type="button" className="st-qdrop-item" onClick={() => selectRecentSearch(entry)}>
                          <Search width={16} height={16} aria-hidden="true" /><span>{entry}</span>
                        </button>
                        <button type="button" className="st-qdrop-x" aria-label={`Remove ${entry}`} onClick={() => removeSearchSuggestion(entry)}><X width={12} height={12} /></button>
                      </div>
                    ))}
                  </>
                ) : null}
                <div className="st-qdrop-head"><b>Browse</b></div>
                {topCategories.slice(0, categoryCount).map(({ category, count }) => (
                  <button key={category.id} type="button" className="st-qdrop-item"
                    onClick={() => { searchInputRef.current?.blur(); setSearchFocused(false); closeDetail(); browseCategory(category.id) }}>
                    <CategoryIcon category={category} size="sm" /><span>{category.title}</span><em>{count}</em>
                  </button>
                ))}
    </>
  )
  const searchBox = (
    <div className="st-search-controls"
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setSearchFocused(false) }}
      onKeyDown={handleSearchKeys}>
            <div className="st-searchwrap">
            <div className="st-searchbox">
              <label className="st-search-label" htmlFor="st-catalog-search">
                <Search width="1em" height="1em" aria-hidden="true" />
                <span className="st-sr-only">Search apps and games</span>
                <input
                  ref={searchInputRef}
                  id="st-catalog-search"
                  className="st-search-input"
                  type="search"
                  value={query}
                  onChange={(event) => enterSearch(event.target.value)}
                  onFocus={() => setSearchFocused(true)}
                  onClick={() => setSearchFocused(true)}
                  placeholder="Search"
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              {query ? (
                <button type="button" className="st-search-clear" aria-label="Clear search"
                  onClick={() => { setQuery(''); searchInputRef.current?.focus() }}>
                  <X width="1em" height="1em" aria-hidden="true" />
                </button>
              ) : null}
            </div>
            {searchFocused && !query.trim() && !phone ? (
              // Safari and macOS Firefox don't focus a clicked button, so a
              // mouse press would blur the field and remove this list before
              // its click lands. Arrow keys move focus here themselves.
              <div className="st-qdrop" role="group" aria-label="Search suggestions" onMouseDown={(event) => event.preventDefault()}>
                {searchSuggestions(5)}
              </div>
            ) : null}
            </div>
            {searchFocused || query ? (
              <button type="button" className="st-search-cancel"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => { setQuery(''); searchInputRef.current?.blur(); setSearchFocused(false) }}>Cancel</button>
            ) : null}
    </div>
  )
  // A category page in Apps or Games has its own heading and Back link, so
  // the tab's big title gives way to it.
  const inCategory = (tab === 'apps' || tab === 'games') && (shelfCategories[tab] || 'all') !== 'all'
  const libraryHomeOpen = tab === 'library' && libraryTab === 'home'
  const libraryAppOpen = libraryHomeOpen && !!libraryPickItem
  const updatesOpen = tab === 'library' && !query.trim() && libraryTab === 'update' && !detail
  const showLibraryTabs = tab === 'library' && !query.trim()
  const yourAppsOpen = tab === 'library' && libraryTab === 'yours'
  const invitesOpen = showLibraryTabs && libraryTab === 'invites'
  const heroOpen = libraryPlainHome && showLibraryTabs && !!libraryHeroItem && !loadingCatalog
  // A creator page is opened from an app page and sits above it, so it looks
  // like one: its own Back link, without the Store's tabs above or below.
  const creatorOpen = !detail && discoveryTab && String(activeCollection || '').startsWith('dev:')
  const searchResults = discoveryTab && !!query.trim() && !detail && !creatorOpen
  const storePanel = !creatorOpen && !searchResults && !phone

  return (
    <div className="st-root" {...ownerInteraction}>
      <style>{CSS}</style>
      <h1 className="st-sr-only">App Store</h1>
      {/* The shell owns the menu; Store supplies the title.
          When the shell declines immersive mode it already supplies the bar. */}
      {phone && barsHidden ? (
        <div className={`st-phonebar${menuVisible ? ' has-shell-menu' : ''}`}>
          <div className="st-storebar">
            <div className="st-storebar-start">
              {!menuVisible ? (
                <button type="button" className="st-mobius-back" onClick={showMobius}>
                  <ChevronLeft width={22} height={22} aria-hidden="true" /> Möbius
                </button>
              ) : null}
            </div>
            <div className="st-storebar-brand" aria-hidden="true">
              <img src={`/api/apps/${appId}/icon?size=64`} alt="" width={26} height={26} />
              <span>App Store</span>
            </div>
          </div>
        </div>
      ) : null}
      {phone || creatorOpen ? null : <div className="st-header" data-compact-menu={menuVisible || undefined}>
        <div className="st-title-row">
          <div className="st-store-brand">
            <img
              src={`/api/apps/${appId}/icon?size=64`}
              alt=""
              width={40}
              height={40}
              className="st-brand-icon" ref={(el) => el && window.mobius.immersive && window.mobius.immersive.holdToToggle(el)}
              onError={(e) => {
                e.currentTarget.style.display = 'none'
                const f = e.currentTarget.nextElementSibling
                if (f) f.style.display = 'flex'
              }}
            />
            <span className="st-brand-fallback" style={{ display: 'none' }} aria-hidden="true">·</span>
            <span className="st-brand-name">App Store</span>
          </div>
          <div className="st-tabs">
          <div className="st-tablist" role="tablist" aria-label="Store sections"
               onKeyDown={onTabsKeyDown}>
            {STORE_TABS.map(({ id, label }) => {
              const selected = !searchResults && tab === id
              return (
                <button role="tab" id={`st-tab-${id}`} key={id}
                        aria-selected={selected}
                        aria-controls="st-tabpanel"
                        tabIndex={selected || (searchResults && id === tab) ? 0 : -1}
                        className={`st-tab${selected ? ' is-active' : ''}`}
                        onClick={() => selectStoreTab(id)}>
                  {label}
                  {id === 'library' && showLibraryDot && (
                    <span className="st-tab-dot" role="img" aria-label={libraryNeedsLabel} title={libraryNeedsLabel} />
                  )}
                </button>
              )
            })}
          </div>
          </div>
          <div className="st-header-tools">
            {searchBox}
          </div>
        </div>
      </div>}

      {/* The same fixed Back bar as an app page, above the creator's page. */}
      {creatorOpen ? (
        <div className="st-lnav" data-cover={activeCollection === `dev:${OFFICIAL_CREATOR}` && !pageScrolled || undefined}>
          <button type="button" className="st-backlink" onClick={closeCollection}>
            <ChevronLeft width={18} height={18} aria-hidden="true" /> Back
          </button>
        </div>
      ) : null}
      {showLibraryTabs && !libraryAppOpen && !detail ? (
        <LibraryTabs active={libraryTab}
          counts={libraryCountsReady ? libraryCounts : { invites: libraryCounts.invites }} tabs={libraryTabList}
          onChange={(next) => {
            setLibraryHighlight(null)
            setLibraryPick(null)
            setCategory(next)
            showPublishStep('home')
            if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0
          }} />
      ) : null}
      {detailView || <div className={`st-scroll is-${tab}${returning ? ' is-returning' : ''}`} ref={gridScrollRef}
           onScroll={(event) => { if (event.target === event.currentTarget) setPageScrolled(event.currentTarget.scrollTop > 4) }}
           onAnimationEnd={(event) => { if (event.target === event.currentTarget) setReturning(false) }}
           id="st-tabpanel" role={storePanel ? 'tabpanel' : undefined}
           aria-labelledby={storePanel ? `st-tab-${tab}` : undefined}
           aria-label={phone && !creatorOpen ? PHONE_TABS.find((entry) => entry.id === tab)?.label : undefined}>
        {heroOpen ? <LibraryHero item={libraryHeroItem} lifecycleById={lifecycleById} token={token} onOpen={handleOpenInstalled} /> : null}
        {(((discoveryTab || tab === 'library') && !activeCollection && !query.trim()) || (phone && tab === 'search' && !creatorOpen))
          && (phone || (!inCategory && !libraryAppOpen)) ? (
          <div className={phone ? 'st-pagehead' : undefined}>
            {/* The menu above (below, on a phone) already names the page on screen. */}
            {inCategory ? null : <h1 className="st-sr-only">{(phone ? PHONE_TABS : STORE_TABS).find((entry) => entry.id === tab)?.label}</h1>}
            {phone && tab === 'search' ? <div className="st-phone-search">{searchBox}</div> : null}
          </div>
        ) : null}
        {tab === 'search' && !query.trim() && !creatorOpen ? (
          <div className="st-search-landing">{searchSuggestions(8)}</div>
        ) : null}
        {tab === 'library' && libraryHighlight && overlay?.kind === 'library-highlight' ? (
          <button type="button" className="st-backlink st-library-back" onClick={() => closeTopLayerRef.current('library-highlight')}>
            <ChevronLeft width={18} height={18} aria-hidden="true" /> Back
          </button>
        ) : null}
        <LibraryPanel active={showLibraryTabs ? libraryTab : null}>
        {yourAppsOpen && showLibraryTabs && publishView === 'home' ? (
          <div className="st-libbar st-lib-yoursbar">
            <p>{publishedOverview(libraryPublished.length)}</p>
            <button type="button" className="st-upload-btn" onClick={() => openYourApps('choose')} data-focus-return="publish">Publish an app</button>
          </div>
        ) : null}
        {(discoveryTab || (tab === 'library' && !yourAppsOpen && !invitesOpen)) && !(tab === 'search' && !query.trim()) && (
          <>
            {loadingCatalog || (tab === 'library' && libraryListPending)
              ? <CatalogSkeleton layout={tab === 'library' ? 'list' : 'discover'} count={tab === 'library' ? 8 : 6} />
              : <>
                  {tab === 'library' && batchLoadError ? (
                    <div className="st-notice is-warning st-notice-row" role="alert">
                      <span>Update progress could not be read: {batchLoadError.message} Updates already running continue on the server.</span>
                      <button type="button" className="st-btn st-btn-secondary st-notice-action" onClick={() => reloadUpdateBatchesRef.current?.()}>
                        Try again
                      </button>
                    </div>
                  ) : null}
                  {showLibraryTabs && libraryTab === 'needs' ? (
                    <div className="st-lib-placehead">
                      {libraryHighlight && overlay?.kind === 'library-highlight' ? null : (
                        <button type="button" className="st-backlink" onClick={() => { setLibraryHighlight(null); setCategory('home') }}>
                          <ChevronLeft width={18} height={18} aria-hidden="true" /> Apps
                        </button>
                      )}
                      <h2>Needs you</h2>
                    </div>
                  ) : null}
                  {installedLoadError && (
                    <div className="st-notice is-warning st-notice-row" role="status">
                      <span>{installedLoadError} Install and update actions are paused until this refreshes.</span>
                      <button
                        type="button"
                        className="st-btn st-btn-secondary st-notice-action"
                        onClick={handleRetryInstalled}
                        disabled={busy}
                      >
                        Retry
                      </button>
                    </div>
                  )}
                  {discoveryTab && !query.trim() && communityError ? (
                    <div className="st-sr-only" role="status">
                      Shared listings are temporarily unavailable. The Store will retry automatically.
                    </div>
                  ) : null}
                  {libraryHomeOpen ? (libraryPickItem ? (
              <LibraryAppPage item={libraryPickItem} lifecycleById={lifecycleById} routeFor={libraryRouteFor} token={token}
                action={libraryPickAction}
                preview={capabilityReviews[libraryPickItem.id]?.preview}
                update={updateFor(libraryPickItem)} check={updateChecks[lifecycleById.get(libraryPickItem.id)?.installedApp?.id]}
                ownCollections={libraryOwnShown} suggested={librarySuggested}
                shared={sharedFor(libraryPickItem)}
                sourceRemoved={updateChecks[lifecycleById.get(libraryPickItem.id)?.installedApp?.id]?.sourceAccess === 'removed'}
                onBack={leaveLibraryPick} onOpenInstalled={handleOpenInstalled} onOpenRoute={openLibraryRoute}
                onDetails={item => openDetailFromPage(item)} onOpenDeveloper={openDeveloper} onUninstall={handleUninstall} onUpdateMobius={openMobiusUpdates}
                onToggleCollection={libraryOwnCollections.toggle} onCreateCollection={libraryOwnCollections.create} />
            ) : libraryPickCollection ? (
              <LibraryCollectionPage key={libraryPickCollection.id} collection={libraryPickCollection} items={libraryInstalledItems} lifecycleById={lifecycleById}
                routeFor={libraryRouteFor} token={token} onSelect={pickLibraryApp} onBack={leaveLibraryPick}
                onAddItems={libraryOwnCollections.addItems}
                onRemove={id => { libraryOwnCollections.remove(id); leaveLibraryPick() }} />
            ) : (
              <LibraryHome items={libraryInstalledItems} heroId={heroOpen ? libraryHeroItem.id : null} lifecycleById={lifecycleById}
                routeFor={libraryRouteFor} updateFor={updateFor} sharedFor={sharedFor} token={token}
                asking={askingRows} onOpenAsking={rows => (new Set(rows.map(row => row.fix.chatId)).size > 1 ? showUpdatesPage() : openFix(rows[0].fix))}
                needs={libraryNeedsEntries} onOpenNeeds={() => setCategory('needs')} onOpenRoute={openLibraryRoute}
                ownCollections={libraryOwnShown} onOpenCollection={pickLibraryCollection}
                onOpenInstalled={handleOpenInstalled} onSelect={pickLibraryApp} onUninstall={handleUninstall} />
            )) : null}
                  {updatesOpen ? (
                    <LibraryUpdates items={updateRows} lifecycleById={lifecycleById} updateChecks={updateChecks} updateFor={updateFor}
                      self={selfUpdateHere ? selfUpdate : null} selfUpdate={selfUpdateHere} appId={appId} token={token}
                      disabled={updatesDisabled} openId={highlightedItemId} onUpdateAll={handleUpdateAll}
                      lost={updateBatches.find(batch => batch.phase === 'unknown')?.id} onResend={id => resendLost(batchControllersRef.current.get(id))}
                      onCheck={handleAgentCheck} checkingId={agentCheckItemId}
                      allSet={{ ...libraryChecked, count: libraryChecked.count + Number(selfUpdate.current), checkedAt: lastCheckedAt }} />
                  ) : null}
                  {libraryHomeOpen || (showLibraryTabs && libraryTab === 'update') ? null : <CatalogList
                    libraryTab={tab === 'library' ? libraryTab : null}
                    libraryGroups={tab === 'library' ? libraryGroups : null}
                    appId={appId}
                    items={tab === 'library' ? libraryCatalog : storeUnreachable ? [] : visibleCatalog}
                    installed={installed}
                    updateChecks={updateChecks}
                    onPick={item => { if (!item.manifest) return; if (query.trim()) rememberSearch(query); openDetailFromPage(item) }}
                    pickOpensApp={tab === 'library'}
                    libraryRouteFor={tab === 'library' ? libraryRouteFor : browseRouteFor}
                    onOpenLibraryRoute={openLibraryRoute}
                    onRateApp={tab === 'library' ? (item => { if (item.manifest) openDetailFromPage(item, 'reviews') }) : undefined}
                    onUninstall={tab === 'library' ? handleUninstall : undefined}
                    onUpdate={handleCatalogUpdate}
                    onOpenInstalled={handleOpenInstalled}
                    onRetryInstalled={handleRetryInstalled}
                    busy={busy}
                    installedUnavailable={!!installedLoadError}
                    busyItemId={busyItemId}
                    updatingItemIds={updatingItemIds}
                    busyActionKind={busyActionKind}
                    updateFor={updateFor}
                    errors={cardErrors}
                    errorRetries={cardErrorRetries}
                    onAskAgentError={handleAskAgentAboutError}
                    agentErrorItemId={agentErrorItemId}
                    onReviewUpdate={handleReviewUpdate}
                    token={token}
                    emptyTitle={tab === 'library' ? 'No installed apps match' : storeUnreachable ? 'The Store can’t be reached' : 'No matches'}
                    emptyText={tab === 'library' ? 'Try another search, or browse the Store for something new.'
                      : storeUnreachable ? 'Check your connection. The Store will try again by itself.' : 'Try a different search or filter.'}
                    setupCompletions={setupCompletions}
                    systemSetupReady={systemSetupReady}
                    loadingMore={discoveryTab && communityLoading && communityOffset > 0}
                    searchLoading={discoveryTab && communityLoading && communityOffset === 0}
                    sharedSearchStatus={communitySearch?.term === query.trim() ? communitySearch.status : 'loading'}
                    meaningSearching={semanticSearch.searching}
                    onRetrySharedSearch={() => refreshCommunity()}
                    hasMore={discoveryTab && communityHasMore && (!wholeCategory || !!activeCollection)}
                    onLoadMore={() => refreshCommunity({ append: true })}
                    view={tab === 'library' ? 'library' : query.trim() ? 'search' : tab === 'browse' ? 'discover' : tab}
                    shelfCategory={shelfCategories[tab] || 'all'}
                    communityRankings={communityRankings}
                    browsePending={discoveryTab && !query.trim() && !communitySettled}
                    onShelfCategory={(id) => (id === 'all' ? leaveCategory(tab) : showCategory(tab, id))}
                    categoryBackLabel={overlay?.kind === 'category' ? overlay.label : null}
                    categorySort={categorySort}
                    onCategorySort={setCategorySort}
                    onOpenTab={selectTab}
                    onBrowseCategory={browseCategory}
                    spotlightFeed={spotlightFeed}
                    spotlightBackItem={spotlightBackItem}
                    highlightTab={highlightTab}
                    onHighlightTab={setHighlightTab}
                    activeCollection={discoveryTab ? activeCollection : null}
                    onOpenCollection={openCollection}
                    onCloseCollection={closeCollection}
                    shelfScrollRef={shelfScrollRef}
                    lifecycleById={lifecycleById}
                    layout={tab === 'library' ? 'list' : 'grid'}
                    searchQuery={query}
                    allItems={discoveryTab ? discoveryCatalog : displayCatalog}
                    creatorFilter={creatorFilter}
                    onCreatorFilter={(name, value) => setCreatorFilter({ name, value })}
                    updateStages={updateStages}
                    savedItems={showLibraryTabs ? savedApps.items : []}
                    savedStatus={savedApps.status}
                  />}
                </>}
          </>
        )}
        {invitesOpen ? (
          <PrivateInvitesPanel invites={privateSharing.invites} pendingInstalls={privateSharing.pendingInstalls}
            checkingReceived={privateSharing.invitesChecking}
            privateAccess={privateSharing.privateAccess} busyId={inviteBusy}
            error={privateSharing.invitesError} onRetry={privateSharing.retry}
            sentShares={privateSharing.shares} onRefreshSent={privateSharing.refreshShares}
            installed={installed} onManageShare={setShareSheetApp}
            onAccept={handleAcceptInvite} onDecline={handleDeclineInvite} onGet={openInviteInstall}
            onLeave={handleLeavePrivate} onOpenGithubSettings={openGithubSettings} token={token} />
        ) : null}
        {yourAppsOpen && (
          <PublisherTab
            view={publishView}
            onViewChange={showPublishStep}
            openRequest={publishedToOpen}
            installed={installed}
            identity={communityIdentity}
            identityError={communityIdentityError}
            viewer={{ github: githubIdentity, error: githubIdentityError }}
            onRefreshViewer={refreshGithubIdentity}
            onPublishLocal={handlePublishLocal}
            onFindPublished={(localAppId, repositoryName) => findPublishedSource(token, localAppId, repositoryName)}
            onPreviewLocal={(localAppId) => loadLocalPublicationPreview(token, localAppId)}
            onSaveListing={handleSaveListing}
            onPrepareImage={prepareListingImage}
            onListingAgent={handleListingAgent}
            onListingAgentStatus={handleListingAgentStatus}
            onOpenChat={openChat}
            onFixReview={handleReviewFix}
            onReviewFixStatus={handleReviewFixStatus}
            onLoadReviews={loadPublisherReviews}
            onViewInStore={(communityId) => {
              cancelPendingDestination()
              setIntentDestination({ kind: 'app', itemId: `community:${communityId}` })
            }}
            onRegisterRepository={handleRegisterCommunity}
            publishingId={publishingId}
            publication={publication}
            publicationError={publicationError}
            publicationStates={publicationStates}
            publicationListings={publicationListings}
            publicationStatesError={publicationStatesError}
            onRefreshPublicationStates={refreshPublicationStates}
            onDismissPublication={dismissPublication}
            onNavigate={() => {
              if (gridScrollRef.current) gridScrollRef.current.scrollTop = 0
            }}
            catalog={displayCatalog}
            spotlightFeed={spotlightFeed}
            token={token}
            onUploadSpotlightArtwork={handleUploadSpotlightArtwork}
            onPublishSpotlight={handlePublishSpotlight}
            onOpenMobiusAccount={openMobiusAccount}
            contributeAvailable={!!contributeApp}
            privateSharing={{
              available: privateSharing.sharesAvailable,
              sharesByAppId: privateSharing.sharesByAppId,
              onOpen: setShareSheetApp,
            }}
            onOpenContributions={(localAppId) => openInstalledApp(
              contributeApp.id,
              localAppId ? {} : { intent: 'reviews:queue' },
            )}
          />
        )}
        </LibraryPanel>
      </div>}

      {creatorOpen ? null : <nav className="st-bottombar" aria-label="Store sections">
        {PHONE_TABS.map(({ id, label }) => {
          const selected = tab === id
          const TabIcon = TAB_ICONS[id]
          return (
            <button key={id} type="button" className={`st-bottombar-tab${selected ? ' is-active' : ''}`}
              aria-current={selected ? 'page' : undefined}
              onClick={() => {
                // A search belongs to the Search tab; other tabs show their own pages.
                selectStoreTab(id)
                if (id === 'search' && !query) requestAnimationFrame(() => searchInputRef.current?.focus())
              }}>
              <TabIcon aria-hidden="true" />
              <span className="st-bottombar-label">
                {label}
                {id === 'library' && showLibraryDot ? (
                  <span className="st-bottombar-dot" role="img" aria-label={libraryNeedsLabel} title={libraryNeedsLabel} />
                ) : null}
              </span>
            </button>
          )
        })}
      </nav>}

      {uninstallDialog}
      {inviteInstall ? (
        <InviteInstallSheet entry={inviteInstall.entry} review={inviteInstall.review} busy={inviteInstall.busy}
          error={inviteInstall.error} onGet={handleGetPrivate} onLeave={() => handleLeavePrivate(inviteInstall.entry)}
          onClose={() => setInviteInstall(null)} onRetryReview={() => reviewInviteInstall(inviteInstall.entry)} token={token} />
      ) : null}
      {shareSheetApp ? (
        <PrivateShareSheet app={shareSheetApp} share={privateSharing.sharesByAppId.get(String(shareSheetApp.id)) || null}
          github={privateSharing.shares.github} loadError={privateSharing.shares.error} actions={privateShareActions}
          onChanged={privateSharing.refreshShares} onToast={message => setToast({ kind: 'success', message })}
          onOpenGithubSettings={openGithubSettings} onClose={() => setShareSheetApp(null)} token={token} />
      ) : null}
      {updateAgentRequest && <UpdateAgentChooser token={token} title={updateAgentRequest.title} onStart={updateAgentRequest.run} onCancel={() => setUpdateAgentRequest(null)} />}
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  )
}
