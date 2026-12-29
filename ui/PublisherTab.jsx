/* PublisherTab turns an accepted local app revision into one reviewable public listing. */
import { ChevronLeft, ChevronRight, FileUpload, Search } from '@openai/apps-sdk-ui/components/Icon'
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { focusReturnOf, focusTransition } from '../focus-return.js'
import {
  heldBackReview,
  LISTING_AGENT_POLL_MS,
  LISTING_FIELD_LABELS,
  listingAgentRunAfterStatus,
  listingDraftFromPreview,
  listingFieldsDiffer,
  listingPayload,
  mergeListingUpdate,
  observedListingAgentRun,
  startedListingAgentRun,
  storeCategory,
  publishedAppView,
  reviewLookDelay,
  savedListingSurvived,
  licenseName,
  listingLicensing,
  mobiusAccountStatus,
} from '../domain.js'
import { ListingChecklist, ListingEditor, OWNER_CHOICES } from './ListingEditor.jsx'
import { AppCover, AppDescription, ScreenshotThumb, ScreenshotViewer } from './DetailView.jsx'
import { IconBox, useIconTone } from './IconBox.jsx'
import { LocalAppPage, LocalAppsList, PublishedAppPage, YourAppsList } from './PublishedApps.jsx'
import { shareStatusLine } from '../private-sharing.js'
import { SpotlightEditor } from './SpotlightEditor.jsx'
import { StoreImage } from './StoreImage.jsx'
import { useReviewFix } from './useReviewFix.js'

// A GitHub release that does not follow on from the listing's previous
// release: the platform refuses it until the publisher gives a reason.
export const RELEASE_HISTORY_RESTARTED = 'release_history_restarted'
export const HISTORY_RESTART_REASON_MAX = 500

// Preview preparation crosses an async boundary while the owner can navigate
// back and choose another app. Keep result acceptance explicit so a late
// response can never pair one app's accepted source with another app's
// publication action, and an older reading of the same app never replaces a
// newer one. Reads are numbered as they start; the ones up to `stale` no
// longer count.
export function createPublicationPreviewGate() {
  let started = 0
  let stale = 0
  return {
    // Opening or saving a listing: every read already on its way is stale.
    begin() {
      stale = started
      started += 1
      return started
    },
    // Re-reading the open listing, alongside whatever else is reading it.
    beginRefresh() {
      started += 1
      return started
    },
    invalidate() {
      stale = started
    },
    isCurrent(requestId) {
      return requestId > stale
    },
    // Takes a refresh's answer, unless a newer read was taken first.
    accept(requestId) {
      if (requestId <= stale) return false
      stale = requestId - 1
      return true
    },
  }
}

function publishableApps(installed) {
  return (installed || []).filter((app) => (
    app?.source_dir
    && app?.slug !== 'app-store'
    && (!app?.manifest_url || app?.hosted_publication)
  ))
}

// Apps this owner has already published (or is publishing) from this Möbius.
export function publishedEntries(installed, publicationStates, publicationListings) {
  return (installed || [])
    .filter((app) => app?.id && (publicationStates[app.id] || app.hosted_publication))
    .map((app) => {
      const state = publicationStates[app.id] || null
      return { app, state: publishedAppView(state, publicationListings[state?.community_app_id]) }
    })
    .sort((left, right) => String(left.app.name || '').localeCompare(String(right.app.name || '')))
}

export function publishedOverview(count) {
  return `${count} ${count === 1 ? 'published app' : 'published apps'}`
}

// One row in the Publish an app picker: a plain status, its dot tone, and
// the single action that row offers. Every action opens the listing review.
function publicationRow(state, hosted) {
  const live = state?.status === 'live'
  const review = heldBackReview(state)
  if (state?.freshness === 'current') {
    const [label, tone] = review?.rejected ? ['Not approved', 'problem'] : review ? ['In review', 'pending'] : ['Live · Up to date', 'live']
    return { label, tone, action: 'Edit listing', editListing: true }
  }
  if (review?.rejected) return { label: 'Not approved', tone: 'problem', action: 'Fix' }
  if (review) return { label: 'In review', tone: 'pending', action: live ? 'Prepare update' : 'View' }
  if (hosted?.has_unpublished_changes) return { label: 'Draft changes', tone: 'pending', action: live ? 'Prepare update' : 'Prepare listing' }
  if (!state) return { label: hosted ? 'Hosted' : 'Not in the Store', tone: '', action: 'Prepare listing' }
  if (live) return { label: 'Live', tone: 'live', action: 'Prepare update' }
  if (state.status === 'rejected' || state.status === 'failed') return { label: 'Needs attention', tone: 'problem', action: 'Fix' }
  if (state.status === 'withdrawn') return { label: 'Withdrawn', tone: '', action: 'Prepare listing' }
  if (state.status === 'checking') return { label: 'Checking', tone: 'pending', action: 'View' }
  return { label: 'In review', tone: 'pending', action: 'View' }
}

// One thing to change before publishing: what it is, what it is now, and a tap to it.
function ReviewRow({ label, value, hint, ...button }) {
  return (
    <button type="button" className="st-review-row" {...button}>
      <b>{label}</b>
      {value ? <span>{value}</span> : null}
      <ChevronRight width="16" height="16" aria-hidden="true" />
      {hint ? <small>{hint}</small> : null}
    </button>
  )
}

const renderScreenshot = (shot, { retry, onLoad, onFailure }, className, inViewer = false) => (
  <StoreImage key={retry} item={shot.item} path={shot.path} alt={inViewer ? shot.alt : ''} className={className}
    loading={inViewer ? 'eager' : 'lazy'} retry={retry} onLoad={onLoad} onFailure={onFailure} />
)

// The version about to be published, as its Store page will show it: `actions`
// sit beside the name, `children` are the rows of what can still be changed.
function ListingPage({ preview, actions, children }) {
  const { listing } = preview
  const item = { name: preview.name, installed_icon_url: preview.icon_url, local_asset_base: preview.asset_root }
  const tone = useIconTone(preview.icon_url)
  const [viewer, setViewer] = useState(-1)
  const closeViewer = useCallback(() => setViewer(-1), [])
  const hero = listing?.hero?.path || ''
  const shots = (listing?.screenshots || []).map((shot, index) => ({
    item, path: shot.src, alt: shot.alt || `${preview.name} screenshot ${index + 1}`, key: `${preview.asset_root}${shot.src}`,
  }))
  return (
    <div className="st-detail-v2 st-listing-page">
      <AppCover key={`${preview.asset_root}${hero}`} art={hero} item={item} iconItem={item} hue={tone} wash={[34, 54]} />
      <header className="st-dh">
        <div className="st-dh-text">
          <h2 className="st-dh-name">{preview.name}</h2>
          <p className="st-dh-sub">{listing?.tagline}</p>
        </div>
        <div className="st-dh-acts">{actions}</div>
      </header>
      <div className="st-listing-columns">
        <div className="st-review-rows">{children}</div>
        <div className="st-listing-body">
          {shots.length ? (
            <div className="st-detail-gallery" data-single={shots.length === 1 || undefined} aria-label={`${preview.name} screenshots`}>
              {shots.map((shot, index) => (
                <ScreenshotThumb key={shot.key} shot={shot} render={renderScreenshot} onOpen={() => setViewer(index)} />
              ))}
            </div>
          ) : null}
          {listing?.description ? <AppDescription key={listing.description} text={listing.description} /> : null}
        </div>
      </div>
      {viewer >= 0 && shots[viewer] ? (
        <ScreenshotViewer shots={shots} index={viewer} onIndex={setViewer} onClose={closeViewer} render={renderScreenshot} />
      ) : null}
    </div>
  )
}

// "Prepare listing" shows as "Prepare" on phones, where the app's name needs the room.
function PillLabel({ text }) {
  const [first, ...rest] = text.split(' ')
  return <span>{first}{rest.length ? <span className="st-publish-pill-rest"> {rest.join(' ')}</span> : null}</span>
}

// Fields where the agent's new value met the owner's own unsaved edit.
function AgentConflicts({ conflicts, onResolve }) {
  const fields = Object.keys(conflicts)
  if (!fields.length) return null
  return (
    <div className="st-agent-conflicts" role="status">
      {fields.map((field) => {
        const value = conflicts[field]
        return (
          <div key={field} className="st-agent-conflict">
            <div>
              <strong>The agent wrote a new {LISTING_FIELD_LABELS[field]}</strong>
              <span>You changed it here too, so yours is still in the form.</span>
              {typeof value === 'string' && value.trim() ? (
                <q>{(field === 'category' && storeCategory(value)?.title) || value.trim().slice(0, 280)}</q>
              ) : null}
            </div>
            <div className="st-agent-conflict-actions">
              <button type="button" className="st-btn st-btn-secondary" onClick={() => onResolve(field, true)}>
                Use the agent’s
              </button>
              <button type="button" className="st-link-btn" onClick={() => onResolve(field, false)}>Keep mine</button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

// Where entering a publishing step puts focus (see focus-return.js): the
// chooser's heading or a published app's name, and the listing review itself.
export const publishStepHeading = root => root.querySelector('.st-publisher [data-publish-step-heading]')
const listingReview = root => root.querySelector('.st-listing-review')
const paymentsItem = preview => (preview?.checklist || []).find((item) => item.id === 'payments' && !item.done)

export function PublisherTab({
  installed,
  identity,
  identityError,
  viewer,
  onRefreshViewer,
  onPreviewLocal,
  onFindPublished,
  onListingAgent,
  onListingAgentStatus,
  onOpenChat,
  onSaveListing,
  onPrepareImage,
  onPublishLocal,
  onRegisterRepository,
  publishingId,
  publication,
  publicationError,
  contributeAvailable,
  onOpenContributions,
  publicationStates = {},
  publicationListings = {},
  publicationStatesError,
  onRefreshPublicationStates,
  onOpenMobiusAccount,
  onNavigate,
  // The outcome of the last publish has been seen.
  onDismissPublication,
  catalog = [],
  spotlightFeed = null,
  token,
  onUploadSpotlightArtwork,
  onPublishSpotlight,
  onLoadReviews,
  onViewInStore,
  onFixReview,
  onReviewFixStatus,
  // Library owns which step is showing, so its Publish an app button and the
  // host Back gesture can move between them.
  view = 'home',
  onViewChange,
  // { appId } opens that app's page; a new object asks again.
  openRequest = null,
  // Share privately, where this Möbius supports it:
  // { available, sharesByAppId, onOpen(app) }.
  privateSharing = null,
}) {
  const apps = publishableApps(installed).sort((left, right) => (
    Date.parse(right.updated_at || '') - Date.parse(left.updated_at || '')
    || String(left.name || '').localeCompare(String(right.name || ''))
  ))
  const signedIn = mobiusAccountStatus(identity, identityError) === 'signed_in'
  const githubReady = viewer?.github?.connected === true
  const githubLogin = String(viewer?.github?.login || '')
  const [candidate, setCandidate] = useState(null)
  const [preview, setPreview] = useState(null)
  const [previewError, setPreviewError] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [askingAgent, setAskingAgent] = useState(false)
  // The one agent chat working on the open app's listing; see
  // startedListingAgentRun. Its applied parts flow into the form below.
  const [agentRun, setAgentRun] = useState(null)
  // Fields the agent changed that the owner had also edited: field -> the
  // agent's value, offered as Use it / Keep mine.
  const [agentConflicts, setAgentConflicts] = useState({})
  const [draft, setDraft] = useState(null)
  const [dirty, setDirty] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  // The platform refused the last save's license change: { appId, commit, message }.
  const [licenseRefusal, setLicenseRefusal] = useState(null)
  const [editing, setEditing] = useState(false)
  // { id } of the choice the publish step asked to change; a new object asks again.
  const [partToChange, setPartToChange] = useState(null)
  const [namingRepository, setNamingRepository] = useState(false)
  const [localRepositoryName, setLocalRepositoryName] = useState('')
  const [repository, setRepository] = useState('')
  const [commitSha, setCommitSha] = useState('')
  // The last refused release request: { request, code, retryable }. It
  // belongs to that exact repository and commit; editing either clears it.
  const [releaseRefusal, setReleaseRefusal] = useState(null)
  const [restartReason, setRestartReason] = useState('')
  const [appQuery, setAppQuery] = useState('')
  // home: your published apps · choose: pick an app to publish · app: one published app
  const setView = (next) => onViewChange?.(next)
  const [openAppId, setOpenAppId] = useState(null)
  const publisherRef = useRef(null)
  // A listing review opens over the chooser or a published app's page; Library
  // owns focus for the other steps (see showPublishStep). Like Library's, the
  // request is applied once, so a preview loading or a status refresh leaves
  // focus where the person is.
  const reviewReturnRef = useRef(null)
  const [reviewFocus, setReviewFocus] = useState(null)
  // The payout check the open review asked for again: { checking, failed }.
  const [paymentsCheck, setPaymentsCheck] = useState(null)
  // The open review's search for a version sent earlier: { checking, note }.
  const [sentCheck, setSentCheck] = useState(null)
  // An image the owner chose is still on its way into the draft.
  const [imagePending, setImagePending] = useState(false)
  useLayoutEffect(() => {
    if (!reviewFocus || !document.hasFocus()) return
    focusTransition(publisherRef.current, reviewFocus)
  }, [reviewFocus])
  const previewGateRef = useRef(null)
  const listingWorkRef = useRef(null)
  // Latest form state for the agent refresh, which runs from a timer.
  const liveRef = useRef({})
  // The open listing as last written, which a render may not show yet. Every
  // change starts from here, so two that land together both count.
  const openRef = useRef({ preview: null, draft: null })
  // Remounts the editor (clearing its image errors) on a full reload only,
  // never under the owner's cursor when an agent's part arrives.
  const [editorEpoch, setEditorEpoch] = useState(0)
  if (!previewGateRef.current) previewGateRef.current = createPublicationPreviewGate()
  liveRef.current = { candidate, saving, imagePending, publishingId }
  const agentActive = !!(agentRun?.active && candidate && agentRun.appId === candidate.id)
  const repositoryValid = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository.trim())
  const commitValid = /^[0-9a-fA-F]{40,64}$/.test(commitSha.trim())
  const historyRestartRefused = releaseRefusal?.code === RELEASE_HISTORY_RESTARTED
  const restartReasonValid = restartReason.trim().length > 0 && restartReason.trim().length <= HISTORY_RESTART_REASON_MAX
  // One path for the first attempt, Try again and the history-restart
  // resubmission: each sends the same repository and commit.
  async function submitRelease(request) {
    const outcome = await onRegisterRepository(request)
    if (outcome?.ok) {
      setRepository(''); setCommitSha(''); setReleaseRefusal(null); setRestartReason('')
      return
    }
    if (outcome?.code === 'busy') return
    // A refused history-restart resubmission keeps the explanation open.
    const code = request.historyRestartReason ? RELEASE_HISTORY_RESTARTED : outcome?.code
    const { historyRestartReason: _reason, ...revision } = request
    setReleaseRefusal({ request: revision, code, retryable: outcome?.retryable === true })
  }
  const localRepositoryValid = /^[A-Za-z0-9_.-]{1,100}$/.test(localRepositoryName.trim())
  const published = publishedEntries(installed, publicationStates, publicationListings)
  useEffect(() => { onRefreshPublicationStates() }, [onRefreshPublicationStates])
  const openEntry = published.find((entry) => entry.app.id === openAppId) || null
  // The published app's own page says how that version stands, in its banner.
  const bannerFollows = view === 'app' && !!openEntry && openEntry.app.id === publication?.local_app_id
    && !!publication.followed && publication.status === 'in_review'
  const { fix: reviewFix, start: startReviewFix } = useReviewFix(openEntry?.app, openEntry?.state?.review, {
    ask: onFixReview, status: onReviewFixStatus,
  })
  // While a version waits, Your apps follows it to the Store's decision: at once
  // when Möbius notifies about it, and by asking again where no nudge arrives.
  const waiting = published.map(({ state }) => (state?.review?.status === 'in_review' ? state.review.commit_sha : ''))
    .filter(Boolean).join()
  useEffect(() => {
    if (!waiting) return undefined
    const since = Date.now()
    let timer = null
    let left = false
    let missed = false
    const refresh = async () => {
      missed = window.mobius?.visible === false
      if (!missed) await onRefreshPublicationStates()
    }
    const look = () => {
      timer = setTimeout(async () => {
        await refresh()
        if (!left) look()
      }, reviewLookDelay(Date.now() - since))
    }
    look()
    const stopNudges = window.mobius?.onActivity?.(refresh)
    const stopWatching = window.mobius?.onVisibilityChange?.((visible) => { if (visible && missed) void refresh() })
    return () => {
      left = true
      clearTimeout(timer)
      stopNudges?.()
      stopWatching?.()
    }
  }, [waiting, onRefreshPublicationStates])
  // Your apps that are not in the Store can be shared privately instead.
  const canSharePrivately = privateSharing?.available === true
  const publishedIds = new Set(published.map((entry) => entry.app.id))
  const localApps = canSharePrivately ? apps.filter((app) => !publishedIds.has(app.id)) : []
  const openLocal = !openEntry && canSharePrivately ? localApps.find((app) => app.id === openAppId) || null : null
  const localStatus = (app) => shareStatusLine(privateSharing?.sharesByAppId?.get(String(app.id)))
  const acceptedCommit = String(preview?.accepted_commit || '')
  // The publish review describes accepted source, not the open editor's
  // unsaved draft. An older host may not support a category picker at all.
  const categoryEditable = typeof preview?.draft?.category === 'string'
  const listingCategory = storeCategory(preview?.draft?.category)
  const publishDisabled = !confirmed || !localRepositoryValid || !!publishingId || !signedIn || !githubReady
  // Back to Your apps (the host Back gesture included) also leaves an open
  // listing review, unless it is mid-publish.
  const mountedRef = useRef(false)
  useEffect(() => {
    if (view === 'home' && liveRef.current.candidate) closePreview()
    if (view === 'home') setOpenAppId(null)
    // An outcome that arrived while this tab was closed is still news.
    if (view === 'home' && mountedRef.current) leaveOutcome()
    mountedRef.current = true
  }, [view])
  useEffect(() => () => { mountedRef.current = false; leaveOutcome() }, [])
  // A publish still running has not been seen yet.
  function leaveOutcome() {
    if (!liveRef.current.publishingId) onDismissPublication?.()
  }
  useEffect(() => {
    if (!openRequest) return
    if (liveRef.current.candidate) closePreview()
    setOpenAppId(openRequest.appId)
  }, [openRequest])

  async function publish() {
    const ok = await onPublishLocal?.(candidate.id, localRepositoryName.trim(), acceptedCommit)
    // Library shows something else by now, and keeps it.
    if (!ok || !mountedRef.current) return
    closePreview({ force: true })
    // Its page follows the review.
    setOpenAppId(candidate.id)
    setView('app')
  }

  const visibleApps = apps.filter((app) => {
    const needle = appQuery.trim().toLowerCase()
    return !needle || `${app.name || ''} ${app.slug || ''}`.toLowerCase().includes(needle)
  })

  function writePreview(next) {
    openRef.current = { ...openRef.current, preview: next }
    setPreview(next)
  }

  function writeDraft(next, changed) {
    openRef.current = { ...openRef.current, draft: next }
    setDraft(next)
    setDirty(changed)
  }

  // Every preview the form adopts goes through here. Publish consent names one
  // exact accepted revision, so it never carries over to another one (an
  // agent's applied part, a save, or a re-read after the app moved).
  function adoptPreview(result) {
    writePreview(result || null)
    setConfirmed(false)
  }

  function showPreview(app, result) {
    const nextDraft = listingDraftFromPreview(result, app)
    adoptPreview(result)
    writeDraft(nextDraft, false)
    setEditing(false)
    setAgentConflicts({})
    setEditorEpoch((epoch) => epoch + 1)
    if (result?.repository_name) setLocalRepositoryName(result.repository_name)
  }

  async function prepare(app, { editListing = false } = {}) {
    const requestId = previewGateRef.current.begin()
    reviewReturnRef.current = focusReturnOf(document.activeElement)
    onNavigate?.()
    onDismissPublication?.()
    setCandidate(app)
    setNamingRepository(false)
    setReviewFocus({ destination: listingReview })
    setAgentRun(null)
    setPaymentsCheck(null)
    setSentCheck(null)
    setAgentConflicts({})
    onListingAgentStatus?.(app).then((status) => {
      if (liveRef.current.candidate?.id !== app.id) return
      setAgentRun((run) => (run?.appId === app.id ? run : observedListingAgentRun(app.id, status)))
    }).catch(() => {})
    setConfirmed(false)
    writePreview(null)
    setPreviewError('')
    setSaveError('')
    setLocalRepositoryName(String(app.slug || app.name || 'mobius-app')
      .toLowerCase().replace(/[^a-z0-9_.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100))
    try {
      const result = await onPreviewLocal?.(app.id)
      if (!previewGateRef.current.isCurrent(requestId)) return
      showPreview(app, result)
      setEditing(editListing)
    } catch (error) {
      if (!previewGateRef.current.isCurrent(requestId)) return
      setPreviewError(error instanceof Error ? error.message : 'This listing could not be prepared.')
    }
  }

  async function saveListing() {
    if (!candidate || !draft || saving || agentActive) return
    const app = candidate
    const requestId = previewGateRef.current.begin()
    setSaving(true)
    setSaveError('')
    setConfirmed(false)
    try {
      // Saving writes the listing onto whichever revision is accepted now, and
      // the save route has no expected-revision guard. Re-read first so a
      // draft from an older revision never silently replaces a newer one; the
      // owner keeps their edits and saves again knowingly.
      const latest = await onPreviewLocal?.(app.id)
      const saved = listingPayload(draft)
      const movedBefore = String(latest?.accepted_commit || '') !== String(preview?.accepted_commit || '')
      if (!movedBefore) await onSaveListing?.(app.id, saved)
      const result = movedBefore ? latest : await onPreviewLocal?.(app.id)
      // A save is itself a new accepted revision, so its commit cannot show
      // whether another one landed in between. The listing that must survive
      // can: if any saved field did not, keep the draft and say so instead of
      // reporting success.
      const moved = movedBefore || !savedListingSurvived(saved, result?.draft)
      if (!previewGateRef.current.isCurrent(requestId)) return
      if (moved) {
        adoptPreview(result)
        setSaveError('This app changed since you opened its listing. Your edits are kept: check them, then save again to use them on the new version.')
        return
      }
      showPreview(app, result)
    } catch (error) {
      if (!previewGateRef.current.isCurrent(requestId)) return
      // Existing license text the Store didn't write changes only in the
      // source; the picker says so where the choice was made.
      if (error?.code === 'listing_license_text_exists') {
        setLicenseRefusal({ appId: app.id, commit: preview?.accepted_commit, message: error.message })
        return
      }
      setSaveError(error instanceof Error ? error.message : 'The listing could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  function closePreview({ force = false } = {}) {
    if (publishingId && !force) return
    previewGateRef.current.invalidate()
    onNavigate?.()
    setCandidate(null)
    setReviewFocus({ destination: publishStepHeading, returnTo: reviewReturnRef.current })
    writePreview(null)
    setPreviewError('')
    setConfirmed(false)
    setLocalRepositoryName('')
    writeDraft(null, false)
    setSaveError('')
    setAgentRun(null)
    setPaymentsCheck(null)
    setSentCheck(null)
    setAgentConflicts({})
  }

  async function askAgent(problem, focus = '') {
    if (!candidate || askingAgent) return
    const app = candidate
    setAskingAgent(true)
    try {
      const result = await onListingAgent?.(app, problem, focus)
      if (result?.chatId) {
        setAgentRun((run) => startedListingAgentRun(run, { appId: app.id, chatId: result.chatId, focus }))
      }
    } finally {
      setAskingAgent(false)
    }
  }

  function viewAgent() {
    if (agentRun?.chatId) onOpenChat?.(agentRun.chatId)
  }

  // A row on the publish step opens the editor, at that choice if it has one.
  function changePart(id = null) {
    setConfirmed(false)
    setEditing(true)
    setPartToChange(id && { id })
    setReviewFocus({ destination: listingReview })
  }
  // The listing's page and its editor replace each other; each starts at its top.
  const showsPage = !!preview?.ready && !editing
  useLayoutEffect(() => { if (liveRef.current.candidate) onNavigate?.() }, [showsPage])
  useEffect(() => { if (partToChange) chooseInEditor(partToChange.id) }, [partToChange])

  // The Category and License rows lead to the editor's own pickers; the owner
  // chooses, never an agent.
  function chooseInEditor(id) {
    const picker = listingWorkRef.current?.querySelector(`.st-edit-${id}`)
    picker?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    const option = picker?.querySelector('input:checked, [aria-checked="true"]') || picker?.querySelector('input, [role="radio"]')
    option?.focus({ preventScroll: true })
  }

  // A newer accepted listing (the agent applied a part) merges into the open
  // form: untouched fields take it, the owner's edits stay. Skipped while a
  // save is in flight, whose own reload is authoritative. The same version is
  // taken again only for a new payouts answer, which no version carries.
  // Returns whether the open review is left without the answer it asked for.
  async function refreshListingFromSource(app) {
    if (liveRef.current.candidate?.id !== app.id || liveRef.current.saving) return false
    const requestId = previewGateRef.current.beginRefresh()
    let result = null
    try {
      result = await onPreviewLocal?.(app.id)
    } catch { /* reported below, like an empty answer */ }
    if (!result) return previewGateRef.current.isCurrent(requestId)
    if (previewGateRef.current.accept(requestId)) adoptListing(app, result)
    return false
  }

  function adoptListing(app, result) {
    const live = openRef.current
    if (!live.preview) {
      setPreviewError('')
      showPreview(app, result)
      return
    }
    if (String(result.accepted_commit || '') === String(live.preview.accepted_commit || '')
      && paymentsItem(result)?.message === paymentsItem(live.preview)?.message) return
    // Check again goes when the answer clears it or opens the other step, so
    // focus moves to the review it was in.
    if (paymentsItem(live.preview) && (!paymentsItem(result) || result.ready !== live.preview.ready)) {
      setReviewFocus({ destination: listingReview })
    }
    if (!live.draft) {
      showPreview(app, result)
      return
    }
    const theirs = listingDraftFromPreview(result, app)
    const merged = mergeListingUpdate(listingDraftFromPreview(live.preview, app), live.draft, theirs)
    adoptPreview(result)
    writeDraft(merged.draft, merged.dirty)
    setAgentConflicts((current) => {
      const next = { ...current, ...merged.conflicts }
      for (const field of Object.keys(next)) {
        if (!listingFieldsDiffer(merged.draft, theirs, field)) delete next[field]
      }
      return next
    })
    // A listing that just became ready opens on Publish, unless that would
    // hide edits the owner has not saved or drop an image being prepared.
    if (merged.dirty || liveRef.current.imagePending) setEditing(true)
  }

  async function checkPaymentsAgain() {
    if (!candidate || paymentsCheck?.checking) return
    const check = { checking: true, failed: false }
    setPaymentsCheck(check)
    const failed = await refreshListingFromSource(candidate)
    // Leaving the review forgets its check, so a late answer changes nothing.
    setPaymentsCheck((current) => (current === check ? { checking: false, failed } : current))
  }

  // A publish can reach GitHub while its answer is lost. Once Möbius knows the
  // version is public, a payouts refusal no longer hides the listing.
  async function findSentVersion(event) {
    event.preventDefault()
    const name = localRepositoryName.trim()
    if (!candidate || !name || saving || sentCheck?.checking) return
    const check = { checking: true, note: '' }
    setSentCheck(check)
    let note
    try {
      const result = await onFindPublished(candidate.id, name)
      if (result?.found) {
        onRefreshPublicationStates?.()
        note = await refreshListingFromSource(candidate)
          ? 'It’s on GitHub, but the listing couldn’t be reopened. Choose Check again.'
          : 'It’s on GitHub.'
      } else {
        note = `This version isn’t in ${githubLogin}/${name}.`
      }
    } catch (error) {
      note = error?.message || 'GitHub could not be checked just now.'
    }
    // Leaving the review forgets its search, like its payouts check.
    setSentCheck((current) => (current === check ? { checking: false, note } : current))
  }

  const noteImagePending = useCallback((pending) => {
    liveRef.current.imagePending = pending
    setImagePending(pending)
  }, [])

  function resolveAgentConflict(field, useAgent) {
    const value = agentConflicts[field]
    setAgentConflicts(({ [field]: _resolved, ...rest }) => rest)
    const open = openRef.current
    if (!useAgent || !open.draft) return
    const next = { ...open.draft, [field]: value, ...(field === 'icon' ? { iconChanged: false } : {}) }
    const saved = listingDraftFromPreview(open.preview, candidate)
    writeDraft(next, Object.keys(LISTING_FIELD_LABELS).some((name) => listingFieldsDiffer(next, saved, name)))
  }

  // While the listing agent works, follow its chat, and re-read the accepted
  // listing only when it can have changed: Möbius reports the app updated (the
  // agent applied a part), or the agent's turn ended or paused for the owner.
  // The preview scans the whole accepted tree, so it is not read every poll.
  useEffect(() => {
    if (!agentActive || !candidate) return undefined
    const app = candidate
    let cancelled = false
    let busy = false
    let lastState = null
    let refreshing = null
    let again = false
    const refresh = () => {
      if (refreshing) {
        again = true
        return refreshing
      }
      refreshing = (async () => {
        do {
          again = false
          await refreshListingFromSource(app)
        } while (again && !cancelled)
      })().finally(() => { refreshing = null })
      return refreshing
    }
    const tick = async () => {
      if (busy || window.mobius?.visible === false) return
      busy = true
      try {
        let status
        try {
          status = await onListingAgentStatus?.(app)
        } catch {
          return
        }
        if (cancelled) return
        const state = status?.running ? 'running' : status?.awaitingOwner ? 'asking' : 'quiet'
        if (state !== lastState && state !== 'running') await refresh()
        lastState = state
        if (cancelled) return
        setAgentRun((run) => (run?.appId === app.id ? listingAgentRunAfterStatus(run, status) : run))
      } finally {
        busy = false
      }
    }
    const appUpdated = (event) => {
      if (event.source !== window.parent || event.data?.type !== 'moebius:managed-app-event') return
      if (event.data.event?.type === 'app_updated' && String(event.data.event.appId) === String(app.id)) void refresh()
    }
    const timer = setInterval(tick, LISTING_AGENT_POLL_MS)
    window.addEventListener('message', appUpdated)
    return () => {
      cancelled = true
      clearInterval(timer)
      window.removeEventListener('message', appUpdated)
    }
  }, [agentActive, candidate?.id])

  function askAgentForListing(focus) {
    const missing = (preview?.checklist || [])
      .filter((item) => !item.done && item.message && !OWNER_CHOICES.includes(item.id) && item.id !== 'payments')
      .map((item) => `${item.label}: ${item.message}`)
      .join(' ')
    askAgent(focus ? '' : missing, focus)
  }

  const listing = preview?.listing
  // Sending the same version again would change nothing, so the publish step
  // says that instead of offering it.
  const sentState = published.find((entry) => entry.app.id === candidate?.id)?.state
  const nothingNew = sentState?.freshness === 'current'
  const sentReview = heldBackReview(sentState)
  // On screen, the empty tick and the repository field each say what they need.
  const canConfirm = signedIn && githubReady
  const repositoryOpen = namingRepository || !localRepositoryValid
  const publishNeeds = !signedIn ? 'Sign in to Möbius to publish.'
    : !githubReady ? 'Connect GitHub to publish.'
      : !localRepositoryValid ? 'Name the repository with letters, numbers, dots, dashes or underscores.'
        : !confirmed ? 'Tick the box above to publish.' : ''
  // A ready listing carries this item only while Möbius couldn't check whether
  // the owner can be paid. The publish asks again before anything goes public.
  const uncheckedPayments = preview?.ready ? paymentsItem(preview) : null
  // With only a payouts refusal left, this version may have been sent before
  // it: nothing else would have stopped it.
  const mayHaveBeenSent = !!onFindPublished && !!preview && !preview.ready && !!paymentsItem(preview)
    && preview.checklist.every((item) => item.done || item.id === 'payments')
  const licensing = {
    ...listingLicensing(preview),
    // A refusal holds for the app revision it was made against.
    refusal: licenseRefusal && licenseRefusal.appId === candidate?.id
      && licenseRefusal.commit === preview?.accepted_commit ? licenseRefusal.message : '',
  }
  const renderApp = (app) => {
    const row = publicationRow(published.find((entry) => entry.app.id === app.id)?.state, app.hosted_publication)
    return (
      <article className="st-publish-row" key={app.id}>
        <div className="st-publish-icon" aria-hidden="true">
          <span>{String(app.name || app.slug || '?').trim().slice(0, 1).toUpperCase()}</span>
          {app.icon_url ? (
            <img src={app.icon_url} alt="" width="52" height="52"
                 onError={(event) => { event.currentTarget.hidden = true }} />
          ) : null}
        </div>
        <div className="st-publish-row-copy">
          <h3>{app.name}</h3>
          <span className={`st-publish-status${row.tone ? ` is-${row.tone}` : ''}`}>{row.label}</span>
        </div>
        <button type="button" className="st-publish-pill" aria-label={`${row.action} ${app.name}`} data-focus-return={`publish:${app.id}`}
                disabled={!!publishingId || !signedIn || !githubReady}
                onClick={() => prepare(app, { editListing: row.editListing })}>
          <PillLabel text={row.action} />
        </button>
      </article>
    )
  }

  return (
    <div ref={publisherRef} className={`st-publisher${candidate ? ' is-reviewing' : ''}`}>
      {!candidate && view === 'choose' ? (
        <section className="st-publish-heading is-choose">
          <div>
            <button type="button" className="st-back-btn" onClick={() => setView('home')}>
              <ChevronLeft width="16" height="16" aria-hidden="true" />Your apps
            </button>
            <h2 data-publish-step-heading>Publish an app</h2>
            <p>Choose an app. You’ll check its listing before it goes live.</p>
          </div>
          <div className="st-publish-heading-actions">
            {apps.length ? (
              <label className="st-publish-search">
                <span className="st-sr-only">Search your apps</span>
                <Search width="17" height="17" aria-hidden="true" />
                <input value={appQuery} onChange={(event) => setAppQuery(event.target.value)} placeholder="Search your apps" />
              </label>
            ) : null}
            {!signedIn ? (
              <button type="button" className="st-publish-connection st-publish-connection-action"
                      onClick={() => onOpenMobiusAccount?.()}>
                Sign in to Möbius
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {publication && !bannerFollows ? (
        <div className="st-publish-result" role="status">
          <strong>{publication.name || 'Your app'} is {publication.status === 'live' ? 'live' : 'submitted'}</strong>
          <span>{publication.status === 'live' ? 'Anyone can install it now.' : 'It becomes available once it’s approved. You’ll be notified when a decision is made.'}</span>
          {publication.revision_moved ? (
            <span className="st-publish-result-warning">The app changed after you reviewed it, so a newer version than the one you reviewed was {publication.status === 'live' ? 'published. Check the public listing.' : 'submitted.'}</span>
          ) : null}
          {(publication.repository_url || publication.github?.url) ? (
            <a href={publication.repository_url || publication.github.url} target="_blank" rel="noopener noreferrer">Open source</a>
          ) : null}
        </div>
      ) : null}
      {publication?.revision_moved && bannerFollows ? (
        <div className="st-notice is-warning" role="status">The app changed after you reviewed it, so a newer version than the one you reviewed was submitted.</div>
      ) : null}
      {publicationError ? <div className="st-notice is-warning" role="alert">{publicationError}</div> : null}
      {publicationStatesError ? (
        <div className="st-community-unavailable" role="status">
          <span>Live publishing status could not be refreshed.</span>
          <button type="button" className="st-btn st-btn-secondary" onClick={onRefreshPublicationStates}>Try again</button>
        </div>
      ) : null}
      {!signedIn ? (
        <div className="st-notice is-warning" role="status">
          <div className="st-notice-row">
            <span>{identityError
              ? 'Your Möbius account couldn’t be checked. Settings › Accounts › Möbius shows whether you’re signed in.'
              : 'Sign in to your Möbius account in Settings to publish an app.'}</span>
            <button type="button" className="st-btn st-btn-primary st-notice-action"
                    onClick={() => onOpenMobiusAccount?.()}>
              Sign in to Möbius
            </button>
          </div>
        </div>
      ) : null}
      {signedIn && viewer?.error ? <div className="st-notice is-warning" role="alert">{viewer.error}</div> : null}
      {signedIn && viewer && !githubReady ? (
        <div className="st-publish-setup" role="status">
          <div><strong>Connect GitHub in Contribute</strong><span>The Store will inherit that connection without receiving your credential.</span></div>
          <button type="button" className="st-btn st-btn-secondary" onClick={onRefreshViewer}>Check again</button>
          {contributeAvailable ? <button type="button" className="st-btn st-btn-primary" onClick={() => onOpenContributions?.()}>Open Contribute</button> : null}
        </div>
      ) : null}

      {!candidate && view === 'home' && spotlightFeed?.viewer?.can_edit ? (
        <SpotlightEditor
          catalog={catalog}
          feed={spotlightFeed}
          token={token}
          onUploadArtwork={onUploadSpotlightArtwork}
          onPublish={onPublishSpotlight}
        />
      ) : null}

      {candidate ? (
        <section className="st-listing-review" aria-label={`${candidate.name || 'App'} publishing review`}>
          <div className="st-listing-review-top">
            <button type="button" className="st-back-btn" onClick={closePreview} disabled={!!publishingId}>
              <ChevronLeft width="16" height="16" aria-hidden="true" />Back
            </button>
            <span className={showsPage ? 'st-sr-only' : undefined}>{!preview ? '' : !preview.ready ? 'Not ready yet' : nothingNew ? 'Up to date' : uncheckedPayments ? 'Payouts not checked' : 'Ready to publish'}</span>
          </div>
          {!preview && !previewError ? (
            <div className="st-listing-loading" role="status">Preparing {candidate.name}…</div>
          ) : previewError ? (
            <div className="st-listing-incomplete" role="alert">
              <FileUpload width="28" height="28" aria-hidden="true" />
              <div>
                <strong>This app isn’t ready to publish yet</strong>
                <span>{previewError}</span>
                {onListingAgent ? (
                  agentActive ? (
                    <button type="button" className="st-btn st-btn-primary st-listing-agent" onClick={viewAgent}>
                      Agent working… View
                    </button>
                  ) : (
                    <button type="button" className="st-btn st-btn-primary st-listing-agent"
                            disabled={askingAgent} onClick={() => askAgent(previewError)}>
                      {askingAgent ? 'Opening agent…' : 'Get it ready with an agent'}
                    </button>
                  )
                ) : null}
              </div>
            </div>
          ) : !preview.ready || editing ? (
            <div className="st-listing-work" ref={listingWorkRef}>
              <ListingChecklist checklist={preview.checklist || []} agentBusy={askingAgent}
                                agent={agentActive ? agentRun : null}
                                onAgent={askAgentForListing} onViewAgent={viewAgent}
                                onChoose={Object.fromEntries(OWNER_CHOICES
                                  .filter((id) => typeof draft?.[id] === 'string')
                                  .map((id) => [id, () => chooseInEditor(id)]))}
                                payments={{
                                  checking: saving || !!paymentsCheck?.checking,
                                  failed: !!paymentsCheck?.failed,
                                  onCheck: checkPaymentsAgain,
                                }} />
              {mayHaveBeenSent ? (
                <details className="st-find-sent">
                  <summary>Did publishing this version get cut off?</summary>
                  <form onSubmit={findSentVersion}>
                    <p>Its source may already be public. Look for it under the repository name you chose. This only looks: nothing is sent.</p>
                    <label className="st-publish-field">
                      <span>Public repository</span>
                      <div className="st-publisher-repository-name">
                        <span aria-hidden="true">{githubLogin}/</span>
                        <input value={localRepositoryName} autoCapitalize="none" autoCorrect="off"
                               onChange={(event) => setLocalRepositoryName(event.target.value)} readOnly={!!sentCheck?.checking} />
                      </div>
                    </label>
                    <button type="submit" className="st-btn st-btn-secondary" aria-busy={!!sentCheck?.checking}
                            aria-disabled={saving || !!sentCheck?.checking || !localRepositoryName.trim()}>
                      {sentCheck?.checking ? 'Looking…' : 'Look on GitHub'}
                    </button>
                    <p role="status">{sentCheck?.note || ''}</p>
                  </form>
                </details>
              ) : null}
              <AgentConflicts conflicts={agentConflicts} onResolve={resolveAgentConflict} />
              {draft ? (
                <ListingEditor
                  key={`${candidate.id}:${editorEpoch}`}
                  draft={draft}
                  setDraft={(change) => {
                    const { draft: current } = openRef.current
                    const next = change(current)
                    if (next !== current) writeDraft(next, true)
                  }}
                  app={candidate}
                  licensing={licensing}
                  detailsNeedAgent={(preview.checklist || []).some((item) => (
                    item.id === 'details' && !item.done && item.automatic === false
                  ))}
                  saving={saving}
                  saveError={saveError}
                  dirty={dirty}
                  saveBlocked={agentActive
                    ? (agentRun.awaitingOwner
                      ? 'The agent is waiting for your answer. Save when it finishes, or stop it in its chat.'
                      : 'The agent is still working. Save when it finishes, or stop it in its chat.')
                    : ''}
                  onPrepareImage={onPrepareImage}
                  onImagePending={noteImagePending}
                  onSave={saveListing}
                />
              ) : null}
              {preview.ready ? (
                <button type="button" className="st-btn st-btn-secondary st-listing-agent"
                        disabled={saving || imagePending} onClick={() => { setEditing(false); setReviewFocus({ destination: listingReview }) }}>
                  Back to publishing
                </button>
              ) : null}
            </div>
          ) : (
            <ListingPage preview={preview} actions={nothingNew ? null : (
              <>
                <label className="st-publish-consent">
                  <input type="checkbox" checked={confirmed} disabled={!!publishingId}
                         onChange={(event) => setConfirmed(event.target.checked)} />
                  <span>I’ve checked this. Make it and its source public.</span>
                </label>
                <button type="button" className="st-btn st-btn-primary" disabled={publishDisabled}
                        aria-describedby={publishNeeds ? 'st-publish-needs' : undefined} onClick={publish}>
                  {publishingId === candidate.id ? 'Publishing…' : 'Publish app'}
                </button>
                {publishNeeds ? <p id="st-publish-needs" className={canConfirm ? 'st-sr-only' : 'st-publish-needs'}>{publishNeeds}</p> : null}
              </>
            )}>
              {nothingNew ? (
                <div className="st-review-check">
                  <b>Nothing new to publish</b>
                  <p>{sentReview?.rejected ? `${sentReview.title}, and the app hasn’t changed since. Change the app or its listing, then publish again.`
                    : sentReview ? `${sentReview.title}, and the app hasn’t changed since.`
                      : 'The Store already has this version. Change the app or its listing to publish again.'}</p>
                </div>
              ) : uncheckedPayments ? (
                <div className="st-review-check">
                  <b>{uncheckedPayments.label}</b>
                  <button type="button" className="st-link-btn" aria-label={`${uncheckedPayments.label}: check again`}
                          aria-disabled={!!paymentsCheck?.checking || !!publishingId} aria-busy={!!paymentsCheck?.checking}
                          onClick={publishingId ? undefined : checkPaymentsAgain}>
                    {paymentsCheck?.checking ? 'Checking…' : 'Check again'}
                  </button>
                  <p>We couldn’t check whether you can be paid. Publishing checks again first, and no new source goes public without a yes.</p>
                  {paymentsCheck?.failed ? <p className="is-needed" role="alert">This could not be checked just now. Try again in a moment.</p> : null}
                </div>
              ) : null}
              <ReviewRow label="Edit listing" aria-label="Edit listing" disabled={!!publishingId} onClick={() => changePart()}
                         value={listing?.hero?.path ? <IconBox item={{ name: preview.name, installed_icon_url: preview.icon_url }} /> : ''} />
              {categoryEditable ? (
                <ReviewRow label="Category" value={listingCategory?.title || 'Choose'} disabled={!!publishingId}
                           hint={listingCategory ? '' : 'Choose a category so people can find your app.'}
                           onClick={() => changePart('category')} />
              ) : null}
              {listing?.license ? (
                <ReviewRow label="License" value={licenseName(licensing, listing.license)} disabled={!!publishingId}
                           onClick={() => changePart('license')} />
              ) : null}
              {nothingNew ? null : (
                <>
                  <ReviewRow label="Repository" value={`${githubLogin}/${localRepositoryName.trim()}`} disabled={!!publishingId}
                             aria-expanded={repositoryOpen} onClick={() => setNamingRepository((open) => !open)} />
                  {repositoryOpen ? (
                    <div className="st-review-repository">
                      <label className="st-publisher-repository-name">
                        <span aria-hidden="true">{githubLogin}/</span>
                        <input value={localRepositoryName} aria-label="Public repository name" autoCapitalize="none" autoCorrect="off"
                               aria-invalid={!localRepositoryValid} disabled={!!publishingId}
                               aria-describedby={localRepositoryValid ? undefined : 'st-repository-needs'}
                               onChange={(event) => { setNamingRepository(true); setLocalRepositoryName(event.target.value) }} />
                      </label>
                      {localRepositoryValid ? null : (
                        <p id="st-repository-needs" className="st-edit-hint is-needed">Use only letters, numbers, dots, dashes or underscores.</p>
                      )}
                    </div>
                  ) : null}
                </>
              )}
              {onListingAgent ? (
                <ReviewRow label={agentActive ? 'Agent working…' : askingAgent ? 'Starting agent…' : 'Improve with an agent'}
                           value={agentActive ? 'View' : ''} disabled={askingAgent || !!publishingId}
                           onClick={agentActive ? viewAgent : () => askAgent('')} />
              ) : null}
            </ListingPage>
          )}
        </section>
      ) : view === 'app' && openEntry ? (
        <PublishedAppPage
          app={openEntry.app}
          state={openEntry.state}
          onBack={() => { setView('home'); setOpenAppId(null) }}
          onPublishUpdate={() => prepare(openEntry.app)}
          onEditListing={() => prepare(openEntry.app, { editListing: true })}
          publishDisabled={!!publishingId || !signedIn || !githubReady}
          onLoadReviews={onLoadReviews}
          onViewInStore={onViewInStore}
          reviewFix={reviewFix}
          onFixReview={onFixReview ? startReviewFix : undefined}
          onOpenChat={onOpenChat}
        />
      ) : view === 'app' && openLocal ? (
        <LocalAppPage
          app={openLocal}
          status={localStatus(openLocal)}
          onBack={() => { setView('home'); setOpenAppId(null) }}
          onSharePrivately={() => privateSharing.onOpen(openLocal)}
          onPublish={() => prepare(openLocal)}
          publishDisabled={!!publishingId || !signedIn || !githubReady}
        />
      ) : view !== 'choose' ? (
        <>
          {published.length ? (
          <YourAppsList entries={published}
                        onOpen={(app) => { setOpenAppId(app.id); setView('app'); onNavigate?.() }} />
        ) : (
          <div className="st-empty">
            <div className="st-empty-title">You haven’t published an app yet</div>
            <p className="st-empty-text">Pick one of your apps and share it with everyone on Möbius.</p>
            <button type="button" className="st-btn st-btn-primary" data-focus-return="publish-first" onClick={() => setView('choose')}>Publish an app</button>
          </div>
          )}
          {localApps.length ? (
            <section className="st-pv-local" aria-labelledby="st-pv-local-title">
              <h2 id="st-pv-local-title">Not in the Store</h2>
              <p className="st-pv-hint">Share one privately with people you choose, or publish it.</p>
              <LocalAppsList apps={localApps} statusFor={localStatus}
                onOpen={(app) => { setOpenAppId(app.id); setView('app'); onNavigate?.() }} />
            </section>
          ) : null}
        </>
      ) : (
        <>
          <span className="st-sr-only" role="status">{apps.length > 0 && !visibleApps.length ? 'No matching apps' : ''}</span>
          <div className={`st-publish-list${visibleApps.length ? ' is-card' : ''}`} aria-label="Apps you can publish">
            {visibleApps.length ? visibleApps.map(renderApp) : apps.length ? (
              <div className="st-empty"><div className="st-empty-title">No matching apps</div><p className="st-empty-text">Try another name.</p></div>
            ) : (
              <div className="st-empty"><div className="st-empty-title">No local apps yet</div><p className="st-empty-text">Build an app, then return here to publish it.</p></div>
            )}
          </div>
        </>
      )}

      {!candidate && view === 'choose' ? (
        <details className="st-publish-advanced">
          <summary>Already on GitHub? <span>Publish from a repository</span></summary>
          <section className="st-publish-review" aria-labelledby="st-register-release-title">
            <div><h3 id="st-register-release-title">List a GitHub release</h3><p>Choose a public repository with <code>mobius.json</code> at its root and an exact commit. Möbius adds a proof without moving your main branch.</p></div>
            <p className="st-edit-hint">Before choosing the commit, set <code>store.category</code> so people can find the app, and preview a distinctive square icon at a small size.</p>
            <div className="st-publish-repository-grid">
              <label className="st-publish-field"><span>Repository</span><input value={repository} placeholder="owner/repository" autoCapitalize="none" autoCorrect="off" onChange={(event) => { setRepository(event.target.value); setReleaseRefusal(null) }} disabled={!!publishingId} /></label>
              <label className="st-publish-field"><span>Exact commit</span><input value={commitSha} placeholder="40-character Git commit" autoCapitalize="none" autoCorrect="off" onChange={(event) => { setCommitSha(event.target.value); setReleaseRefusal(null) }} disabled={!!publishingId} /></label>
            </div>
            {historyRestartRefused ? (
              <div className="st-notice st-publish-history" role="group" aria-labelledby="st-publish-history-title">
                <p id="st-publish-history-title" className="st-publish-history-lead">This version doesn’t follow on from the one already in the Store, so people who installed it can’t update automatically.</p>
                <p>If you rewrote the history on purpose, for example to remove private data, say why in a sentence and publish again.</p>
                <label className="st-publish-field"><span>Why the history was restarted</span>
                  <textarea value={restartReason} maxLength={HISTORY_RESTART_REASON_MAX} rows={2} autoComplete="off" enterKeyHint="done"
                    aria-describedby="st-publish-history-count" onChange={(event) => setRestartReason(event.target.value)} disabled={!!publishingId} />
                </label>
                <span id="st-publish-history-count" className="st-publish-history-count">{restartReason.length}/{HISTORY_RESTART_REASON_MAX}</span>
                <p>If you removed private data, also delete old copies that still hold it, such as old tags, branches or releases on GitHub.</p>
              </div>
            ) : null}
            <div className="st-publish-review-actions">
              {releaseRefusal?.retryable && !historyRestartRefused ? (
                <button type="button" className="st-btn st-btn-secondary" disabled={!!publishingId} onClick={() => submitRelease(releaseRefusal.request)}>Try again</button>
              ) : null}
              {historyRestartRefused ? (
                <button type="button" className="st-btn st-btn-primary" disabled={!restartReasonValid || !!publishingId}
                        onClick={() => submitRelease({ ...releaseRefusal.request, historyRestartReason: restartReason.trim() })}>
                  {publishingId === 'github-release' ? 'Publishing…' : 'Publish as a history restart'}
                </button>
              ) : (
                <button type="button" className="st-btn st-btn-primary" disabled={!signedIn || !githubReady || !repositoryValid || !commitValid || !!publishingId}
                        onClick={() => submitRelease({ repository: repository.trim(), commitSha: commitSha.trim().toLowerCase(), publicIdentity: 'github' })}>
                  {publishingId === 'github-release' ? 'Creating proof…' : 'Create proof & list'}
                </button>
              )}
            </div>
          </section>
        </details>
      ) : null}
    </div>
  )
}
