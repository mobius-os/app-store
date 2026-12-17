import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Code, Flag, SavedFilledXs, SavedXs, Share, ShieldCheck, X } from '@openai/apps-sdk-ui/components/Icon'
import { appLifecycleFor, busyLabelForAction, catalogCategory, catalogKind, catalogPublisher, checkedInstallDigest, communityFeedbackOf, formatDownloadSize, storeCategory, hasAccessRows, isTrustedHost, MISSING_ACCESS_ROWS, recoveryNote, scheduleSummary, showsSnapshotManifest, sourceAvailabilityStatus, shortDate, storeDisplayName } from '../domain.js'
import { CapabilityContract, capabilityRows } from './CapabilityContract.jsx'
import { CategoryIcon } from './CategoryBrowse.jsx'
import { IconBox, installedIconUrl } from './IconBox.jsx'
import { CommunityFeedback, StarIcon } from './CommunityFeedback.jsx'
import { CatalogStoreImage, StoreImage, catalogAssetUrl, catalogListingScreenshots, storeAssetUrls } from './StoreImage.jsx'
import { SectionHead } from './StoreSections.jsx'
import { InstalledSeal, progressStageFor } from './CatalogCard.jsx'
import { LibraryStatus, libraryStatusAria } from './LibraryStatus.jsx'
import { StatusBadge } from './StatusBadge.jsx'
import { ProgressFill } from './ProgressFill.jsx'
import { fetchRecentChanges } from '../api.js'
import { useSheetFocus } from './sheetFocus.js'
import { SharedAccessRemoved } from './PrivateInvites.jsx'
import { sharedByText } from '../private-sharing.js'

function setupMetaText(setup, storeInstalled) {
  if (setup.scope === 'system') {
    return 'Configure platform providers and background agents in Settings'
  }
  return storeInstalled
    ? 'Configure inside the installed app'
    : 'Install first; setup appears on first open'
}

function shortRevision(value, length = 12) {
  return typeof value === 'string' && value
    ? value.slice(0, length)
    : null
}

function checkedAtText(value) {
  const parsed = typeof value === 'string' ? new Date(value) : null
  if (!parsed || Number.isNaN(parsed.getTime())) return null
  return parsed.toLocaleString(undefined, {
    year: 'numeric', month: 'short', day: 'numeric',
    hour: 'numeric', minute: '2-digit',
  })
}

export function DetailView({ item, storeAppId, capabilityReview, onRetryCapabilityReview, uninstalledApp, installed, updateChecks = {}, onBack, showBack = true, onInstall, installError, canRetryInstall, onUninstall, onOpenInstalled, onSetup, onRetryInstalled, busy, busyActionKind, libraryRoute, onOpenLibraryRoute, onCommunityFeedback, onCommunityWithdraw, onOpenMobiusAccount, canCommunityWithdraw = false, communityBusy = false, communityError = '', mobiusAccount = 'loading', token, installedUnavailable = false, setupCompletions = {}, systemSetupReady = false, actionsLoading = false, focusSection = '', related = null, renderRow = null, onOpenDeveloper = null, onOpenCategory = null, saved = false, onToggleSaved = null, onShare = null, updateStage = null, shared = null, sourceRemoved = false }) {
  // `shared`: an app someone shared privately, { fromLogin, access }.
  // `sourceRemoved`: its update check found the private source closed to
  // this owner.
  const [confirmWithdraw, setConfirmWithdraw] = useState(false)
  // The recovery note must not outlive its deadline: re-read the clock whenever the deadline changes (the
  // list can arrive after the page opened) and again when it passes.
  const [clock, setClock] = useState(() => new Date())
  useEffect(() => {
    setClock(new Date())
    const left = Date.parse(uninstalledApp?.expires_at) - Date.now()
    if (!(left > 0)) return undefined
    const timer = setTimeout(() => setClock(new Date()), left + 50)
    return () => clearTimeout(timer)
  }, [uninstalledApp?.expires_at])
  const recovery = recoveryNote(uninstalledApp, clock)
  const m = capabilityReview?.preview?.manifest || item.manifest
  const reviewedItem = m === item.manifest ? item : { ...item, manifest: m }
  const downloadSize = formatDownloadSize(capabilityReview?.preview?.download_bytes)
  const detailCategory = storeCategory(catalogCategory(item))
  const detailFeedback = communityFeedbackOf(item)
  const lifecycle = appLifecycleFor(reviewedItem, {
    installed,
    updateChecks,
    installedUnavailable,
    setupCompletions,
    systemSetupReady,
  })
  const storeInstalled = lifecycle.installedApp
  const installedVer = lifecycle.installedVersion
  const hasUpdate = lifecycle.hasUpdate
  const capabilityReviewReady = ['ready', 'changed', 'refused'].includes(capabilityReview?.status)
    && hasAccessRows(capabilityReview?.preview)
  const canRetryInstalled = typeof onRetryInstalled === 'function'
  const isFreshInstall = lifecycle.actionKind === 'install'
  // The moment an app arrives while its page is open: the seal pops onto the
  // icon and one quiet line confirms it. Only a real not-installed → installed
  // change on the same page counts; opening an installed app's page does not.
  const installedNow = !!storeInstalled
  const arrivalRef = useRef({ id: item.id, installed: installedNow })
  const [arrived, setArrived] = useState(false)
  useEffect(() => {
    const previous = arrivalRef.current
    arrivalRef.current = { id: item.id, installed: installedNow }
    if (previous.id !== item.id || !installedNow) { setArrived(false); return }
    if (!previous.installed) {
      setArrived(true)
      try { navigator.vibrate?.(10) } catch { /* haptics are optional */ }
    }
  }, [item.id, installedNow])
  const checkedDigest = isFreshInstall ? checkedInstallDigest(capabilityReview) : null
  const checkingInstall = isFreshInstall && (!capabilityReview || capabilityReview.status === 'loading')
  const retryAccess = isFreshInstall && !checkingInstall && !checkedDigest
  const primaryActionDisabled =
    busy ||
    lifecycle.actionKind === 'none' ||
    (lifecycle.actionKind === 'open' && !storeInstalled) ||
    (lifecycle.actionKind === 'retry' && !canRetryInstalled) ||
    checkingInstall || (retryAccess && !onRetryCapabilityReview)
  // Soft warn for unfamiliar hosts (paste-a-URL flow). Catalog entries
  // already resolve to trusted hosts, so they pass silently. Invalid
  // URLs fall through to the warn path on purpose.
  const unfamiliarHost = item.manifest_url && !isTrustedHost(item.manifest_url)
  let warnHost = ''
  if (unfamiliarHost) {
    try { warnHost = new URL(item.manifest_url).hostname } catch { warnHost = item.manifest_url }
  }
  const scheduleText = capabilityReviewReady && capabilityReview.preview?.capability_contract?.background
    ? scheduleSummary({
        default: capabilityReview.preview.capability_contract.background.cron,
        job: capabilityReview.preview.capability_contract.background.job,
      })
    : ''
  const setup = item.setup?.required ? item.setup : null
  const showSetup = !!setup && (
    setup.scope === 'system'
      ? lifecycle.setupNeedsAttention
      : (!storeInstalled || lifecycle.setupNeedsAttention)
  )
  const canOpenSetup = showSetup && (setup.scope === 'system' || storeInstalled)
  const accessChanged = capabilityReview?.status === 'changed' || capabilityReview?.status === 'refused'
  const sourceCheck = storeInstalled ? updateChecks[storeInstalled.id] : null
  // Only the source check supplies the candidate label; the listing and the
  // pending Git revision can disagree, including same-version source updates.
  const targetVersion = hasUpdate ? sourceCheck?.upstreamVersion : null
  const updateHeading = targetVersion && targetVersion !== installedVer
    ? `Update to v${targetVersion} available` : 'Update available'
  const installedRevision = shortRevision(
    sourceCheck?.installedSourceRevision || storeInstalled?.upstream_commit,
  )
  const candidateDigest = shortRevision(sourceCheck?.candidateSourceDigest)
  // What's new lists real changes: those since the installed version when
  // there are any, otherwise the app's latest few. No readable history means
  // no section, rather than a line that says nothing.
  const changesFrom = sourceCheck?.installedSourceRevision || storeInstalled?.upstream_commit || null
  const [changes, setChanges] = useState(null)
  useEffect(() => {
    let live = true
    setChanges(null)
    if (!item.manifest_url) return undefined
    ;(async () => {
      const since = changesFrom ? await fetchRecentChanges({ manifestUrl: item.manifest_url, sinceCommit: changesFrom, token }) : null
      const result = since?.items.length ? { ...since, mode: 'since' }
        : { ...(await fetchRecentChanges({ manifestUrl: item.manifest_url, token })), mode: 'recent' }
      if (live) setChanges(result.items?.length ? result : null)
    })()
    return () => { live = false }
  }, [item.manifest_url, changesFrom, token])
  const checkedAt = checkedAtText(sourceCheck?.checkedAt)
  const [accessOpen, setAccessOpen] = useState(accessChanged)
  const accessToggle = useRef(null)
  const accessJumpPending = useRef(false)
  const focusAccess = useCallback(() => {
    accessToggle.current?.scrollIntoView({ block: 'start' })
    accessToggle.current?.focus({ preventScroll: true })
  }, [])
  const revealAccess = () => {
    if (accessOpen) { focusAccess(); return }
    accessJumpPending.current = true
    setAccessOpen(true)
  }
  // Scroll to the access details only after
  // opening it, when its permission rows contribute to the scroll range.
  useLayoutEffect(() => {
    if (!accessOpen || !accessJumpPending.current) return
    accessJumpPending.current = false
    focusAccess()
  }, [accessOpen, focusAccess])
  const accessRows = capabilityReview?.preview?.access_rows
    ? capabilityRows(capabilityReview.preview.access_rows, capabilityReview.preview.capability_contract)
    : null
  const sensitiveCount = accessRows ? accessRows.filter(row => row.critical).length : 0
  const accessSummary = !accessRows ? 'Checked by your Möbius before anything is installed.'
    : !accessRows.length ? 'No special access.'
      : `${accessRows.length} ${accessRows.length === 1 ? 'permission' : 'permissions'}`
  const verifiedRows = checkedDigest ? capabilityReview.preview.access_rows : []
  const runsAgents = verifiedRows.some(row => ['agent_role', 'agent_start'].includes(row.id))
  const backgroundText = scheduleText || (checkedDigest && capabilityReview.preview.capability_contract.background
    ? 'Can run in the background' : '')
  const permissionCount = verifiedRows.length
  const installAccessHeading = backgroundText
    ? `${backgroundText}${runsAgents ? ' and can run AI agents' : ''}.`
    : permissionCount ? `${permissionCount} ${permissionCount === 1 ? 'permission requested' : 'permissions requested'}.`
      : 'No special permissions requested.'
  const plainAccessCount = !!permissionCount && !backgroundText
    && !checkingInstall && !retryAccess && capabilityReview?.status !== 'refused'
  // Before installing, a short plain list answers "is this safe?" without a
  // tap: up to three ordinary rows start open. Background work, sensitive or
  // longer lists, and installed apps start folded unless their access changed.
  const accessAutoOpen = plainAccessCount && !storeInstalled && accessRows.length <= 3 && !sensitiveCount
  useEffect(() => {
    setAccessOpen(accessChanged || accessAutoOpen)
  }, [item?.id, accessChanged, accessAutoOpen])
  // Until a live manifest arrives (the access preview reads one), the bundled
  // snapshot's version must not look authoritative.
  const catalogVersion = m === item.manifest && showsSnapshotManifest(item)
    ? `v${m.version} (cached)`
    : `v${m.version}`
  const releaseSummary = storeInstalled && installedVer && installedVer !== m.version
    ? `Installed v${installedVer} · listed ${catalogVersion}`
    : `Version ${catalogVersion}`
  const sourceAvailability = item.community
    ? sourceAvailabilityStatus(item.community.cache)
    : null
  const communityFeedback = communityFeedbackOf(item)
  // Library's Review action opens the app straight at its ratings form.
  useEffect(() => {
    if (focusSection !== 'reviews' || !communityFeedback?.id) return
    const target = document.getElementById('st-community-feedback-title')
    target?.closest('section')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    target?.closest('section')?.querySelector('.st-rating-picker button:not(:disabled), button')?.focus({ preventScroll: true })
  }, [focusSection, item?.id, communityFeedback?.id])
  // The service decides eligibility per app from any verified install, so an
  // owner who reviewed and later uninstalled can still edit their review.
  const verifiedCommunityInstall = mobiusAccount === 'signed_in'
    && communityFeedback?.review_eligibility === 'eligible'
  const previewUrl = item.preview && storeAppId
    ? catalogAssetUrl(storeAppId, item.preview)
    : ''
  const catalogListing = !item.community && item.listing && typeof item.listing === 'object'
    ? item.listing
    : null
  const manifestListing = m.store && typeof m.store === 'object' ? m.store : null
  const listing = catalogListing || manifestListing
  const listingScreenshots = catalogListing
    ? catalogListingScreenshots(catalogListing)
    : Array.isArray(listing?.screenshots) ? listing.screenshots : []
  const listingTagline = catalogListing?.tagline || manifestListing?.tagline || item.summary || m.description
  const listingDescription = catalogListing?.description || manifestListing?.description || m.description
  const ScreenshotAsset = catalogListing ? CatalogStoreImage : StoreImage
  const renderScreenshot = (shot, { retry, onLoad, onFailure }, className, inViewer = false) => (
    <ScreenshotAsset key={retry} storeAppId={storeAppId} item={reviewedItem} token={token} path={shot.path}
      alt={inViewer ? shot.alt : ''} className={className} loading={inViewer ? 'eager' : 'lazy'}
      retry={retry} onLoad={onLoad} onFailure={onFailure} />
  )

  // Use the same first-paint, browser-cacheable installed icon as the grid.
  const heroItemWithIcon = storeInstalled
    ? { ...item, installed_icon_url: installedIconUrl(storeInstalled) }
    : item

  const primaryLabel = busy ? busyLabelForAction(busyActionKind || lifecycle.actionKind)
    : checkingInstall ? 'Checking access…'
    : retryAccess ? 'Retry access check'
    : lifecycle.actionKind === 'retry' ? 'Retry'
    : storeInstalled ? (catalogKind(item) === 'games' ? 'Play' : 'Open')
    : lifecycle.actionKind === 'install' ? (recovery ? 'Reinstall' : 'Get')
    : lifecycle.actionLabel
  const runPrimary = () => {
    if (primaryActionDisabled) return
    if (lifecycle.actionKind === 'retry') { onRetryInstalled?.(); return }
    if (retryAccess) { onRetryCapabilityReview?.(); return }
    if (storeInstalled) onOpenInstalled(storeInstalled.id)
    else if (checkedDigest) onInstall(item, { capabilityDigest: checkedDigest })
  }
  const developer = catalogPublisher(item)
  const releasedAt = detailFeedback?.released_at || detailFeedback?.published_at || item.published_at || ''
  const showCategoryInHeader = !!detailCategory && !detailFeedback?.rating_count && !releasedAt
  const publishedAt = detailFeedback?.published_at || item.published_at || ''
  const sourceUrl = item.community?.repository_url || m.homepage || ''
  const [viewer, setViewer] = useState(-1)
  // Long descriptions fold on phones (CSS decides the width); each app page starts folded.
  const [aboutOpen, setAboutOpen] = useState(false)
  useEffect(() => { setAboutOpen(false) }, [item?.id])
  const longAbout = String(listingDescription || '').length > 320
  const closeViewer = useCallback(() => setViewer(-1), [])
  const shots = listingScreenshots.map((shot, index) => {
    const path = typeof shot === 'string' ? shot : shot.src
    const source = catalogListing ? catalogAssetUrl(storeAppId, path) : storeAssetUrls(reviewedItem, path).join('|')
    return { path, alt: shot.alt || `${m.name} screenshot ${index + 1}`, key: `${item.id}:${index}:${source}` }
  })
  const infoRow = (label, value) => value ? (
    <div className="st-info-row"><dt>{label}</dt><dd>{value}</dd></div>
  ) : null

  return (
    <div className="st-detail-v2" id="st-tabpanel">
      {showBack ? <div className="st-lnav">
        <button type="button" className="st-backlink" onClick={onBack}>
          <ChevronLeft width={18} height={18} aria-hidden="true" /> Back
        </button>
      </div> : null}
      <div className="st-scroll is-detail">
        <header className="st-dh">
          {lifecycle.cardVariant === 'update' ? (
            <div className="st-dh-icon-slot"><IconBox item={heroItemWithIcon} size="hero" token={token} /><InstalledSeal update /></div>
          ) : storeInstalled ? (
            <div className={`st-dh-icon-slot${arrived ? ' is-arriving' : ''}`}><IconBox item={heroItemWithIcon} size="hero" token={token} /><InstalledSeal /></div>
          ) : <IconBox item={heroItemWithIcon} size="hero" token={token} />}
          <div className="st-dh-text">
            <h1 id="st-detail-name" className="st-dh-name" tabIndex={-1}>{storeDisplayName(m.name)}</h1>
            <div className="st-dh-meta">
              {shared ? <span className="st-dh-dev">{sharedByText(shared)}</span>
                : onOpenDeveloper ? (
                <button type="button" className="st-dh-dev" data-focus-return="developer" onClick={() => onOpenDeveloper(developer)}>{developer}</button>
              ) : <span className="st-dh-dev">{developer}</span>}
              {showCategoryInHeader ? (
                <>
                  <span className="st-dh-separator" aria-hidden="true">·</span>
                  <button type="button" className="st-dh-category" data-focus-return="category"
                    aria-label={`Category: ${detailCategory.title}`} onClick={() => onOpenCategory?.(detailCategory.id)}>
                    <CategoryIcon category={detailCategory} size="sm" />{detailCategory.title}
                  </button>
                </>
              ) : null}
            </div>
            <p className="st-dh-sub">{listingTagline}</p>
            <div className="st-dh-acts" aria-busy={actionsLoading || undefined}>
              {/* One main action (Get or Open); updates and merges live in the
                  Library, so the page links there instead. Uninstall is a quiet
                  link at the end rather than its peer. */}
              {actionsLoading ? <span className="st-skeleton-block st-detail-action-skeleton" role="status">
                <span className="st-sr-only">Checking app status…</span>
              </span> : libraryRoute ? (
                <a className="st-detail-status-link" data-focus-return={`library-status:${item.id}`}
                  href={`/shell/?app=${encodeURIComponent(storeAppId)}&intent=${encodeURIComponent(`highlight:${libraryRoute.itemId}`)}`}
                  aria-label={libraryStatusAria(m.name, libraryRoute, updateStage)}
                  onClick={event => {
                    event.preventDefault()
                    onOpenLibraryRoute(libraryRoute, event.currentTarget)
                  }}>
                  <LibraryStatus route={libraryRoute} updateStage={updateStage} />
                </a>
              ) : !['update', 'resolve'].includes(lifecycle.actionKind) ? (
                <button type="button" className="st-dbtn is-primary" data-tone={lifecycle.actionKind === 'open' ? 'secondary' : 'primary'}
                  disabled={primaryActionDisabled} onClick={runPrimary}>
                  <ProgressFill busy={busy} label={progressStageFor(busyActionKind || lifecycle.actionKind, updateStage).label}>{primaryLabel}</ProgressFill>
                </button>
              ) : null}
              {onToggleSaved ? (
                <button type="button" className="st-icon-btn" onClick={() => onToggleSaved(item)}
                  aria-pressed={!!saved} aria-label={saved ? 'Remove from saved' : 'Save for later'}>
                  {saved ? <SavedFilledXs width={20} height={20} aria-hidden="true" /> : <SavedXs width={20} height={20} aria-hidden="true" />}
                </button>
              ) : null}
              {onShare ? (
                <button type="button" className="st-icon-btn" onClick={() => onShare(item)} aria-label={`Share ${m.name}`}>
                  <Share width={20} height={20} aria-hidden="true" />
                </button>
              ) : null}
              {storeInstalled ? (
                <button type="button" className="st-dbtn is-link" onClick={() => onUninstall(storeInstalled)} disabled={busy}>Uninstall</button>
              ) : null}
            </div>
            {arrived && !busy ? (
              <p className="st-dh-arrived" role="status"><Check width={16} height={16} aria-hidden="true" />Installed · ready to open</p>
            ) : null}
            {!storeInstalled && recovery && (
              <p className="st-detail-note is-recovery" role="status">{recovery.detail}</p>
            )}
            {storeInstalled && (shared?.access === 'removed' || sourceRemoved) ? (
              <SharedAccessRemoved shared={shared} onUninstall={() => onUninstall(storeInstalled)} />
            ) : null}
            {isFreshInstall && !accessAutoOpen ? (
              <div className="st-detail-note is-install-access">
                <strong role="status">{checkingInstall ? 'Checking this app’s access before installing.'
                  : retryAccess ? (capabilityReview?.status === 'error' ? 'Couldn’t verify access. Nothing was installed.' : MISSING_ACCESS_ROWS)
                    : installAccessHeading}</strong>
                {capabilityReview?.status === 'refused' ? <span role="alert">Access changed. Nothing was installed.</span> : null}
                {permissionCount ? <button type="button" className="st-see st-install-access-link" onClick={revealAccess}>
                  View {permissionCount === 1 ? 'permission' : `all ${permissionCount} permissions`}
                </button> : null}
              </div>
            ) : null}
            {isFreshInstall && installError ? (
              <div className="st-detail-note is-install-error">
                <strong role="alert">Couldn’t finish installing {m.name}.</strong>
                {canRetryInstall ? <button type="button" className="st-dbtn is-link" onClick={runPrimary} disabled={primaryActionDisabled}>Try again</button> : null}
                <details><summary>Details</summary><span>{installError}</span></details>
              </div>
            ) : null}
          </div>
        </header>

        <section className={`st-sec st-access-sec${accessChanged ? ' is-attention' : ''}${accessOpen ? ' is-open' : ''}`} aria-labelledby="st-detail-access">
          <h2 className="st-access-head">
            <button ref={accessToggle} type="button" id="st-detail-access" className="st-access-summary"
              aria-expanded={accessOpen} aria-controls="st-detail-access-body" onClick={() => setAccessOpen(open => !open)}>
              <span className="st-access-summary-text">
                <span className="st-sh-title">What it can access</span>
                <span className="st-sh-sub">{accessChanged ? 'This version asks for different access.' : accessSummary}</span>
                <span className="st-access-badges">
                  {sensitiveCount ? <StatusBadge tone="warning">{sensitiveCount} sensitive</StatusBadge> : null}
                  {hasUpdate && sourceCheck?.accessChange === 'widens' ? <StatusBadge tone="warning">Update requests broader access</StatusBadge>
                    : hasUpdate && sourceCheck?.accessChange === 'changed' ? <StatusBadge tone="warning">Update changes access</StatusBadge> : null}
                </span>
              </span>
              <ChevronDown className="st-access-chev" width={20} height={20} aria-hidden="true" />
            </button>
          </h2>
          <div id="st-detail-access-body" className="st-access" hidden={!accessOpen}>
            <p className="st-access-note is-lead">Checked by your Möbius before anything is installed.</p>
            <CapabilityContract review={capabilityReview} onRetry={onRetryCapabilityReview} isInstalled={!!storeInstalled} />
            {/* The platform's "Run on a schedule" row above already says when it runs. */}
            {scheduleText && capabilityReview.preview.capability_contract.background.user_configurable ? (
              <p className="st-access-note">You can change the time in the app.</p>
            ) : null}
            {m.runtime?.esm_deps?.length > 0 ? (
              <p className="st-access-note">Loads {m.runtime.esm_deps.length === 1 ? 'one library' : `${m.runtime.esm_deps.length} libraries`} from esm.sh on first open: {m.runtime.esm_deps.join(', ')}.</p>
            ) : null}
            {!storeInstalled ? (
              <p className="st-access-note is-reassure">
                <ShieldCheck width={16} height={16} aria-hidden="true" />
                <span>You confirm access before anything installs. Uninstall anytime; its data is kept for 7 days.</span>
              </p>
            ) : null}
          </div>
        </section>

        {detailFeedback?.rating_count || releasedAt ? (
        <div className="st-strip">
          {/* Facts only when they say something: no "—" placeholders, and the
              developer is already named under the title. */}
          {detailFeedback?.rating_count ? (
            <div>
              <small>{`${detailFeedback.rating_count} ${detailFeedback.rating_count === 1 ? 'rating' : 'ratings'}`}</small>
              <b>{Number(detailFeedback.rating_average).toFixed(1)}</b>
              <span className="st-stars" aria-hidden="true">
                {[1, 2, 3, 4, 5].map((n) => <StarIcon key={n} filled={n <= Math.round(detailFeedback.rating_average)} />)}
              </span>
            </div>
          ) : null}
          {detailCategory && !showCategoryInHeader ? (
            <button type="button" className="st-strip-cell" data-focus-return="category" onClick={() => onOpenCategory?.(detailCategory.id)}>
              <small>Category</small><b><CategoryIcon category={detailCategory} size="sm" /></b><span>{detailCategory.title}</span>
            </button>
          ) : null}
          {releasedAt ? (
            <div>
              <small>Updated</small><b>{shortDate(releasedAt)}</b><span>Latest version</span>
            </div>
          ) : null}
        </div>
        ) : null}

        {installedUnavailable && (
          <div className="st-notice is-warning st-notice-row" role="status">
            <span>Installed apps could not be refreshed. Install and update actions are paused until this reconnects.</span>
            <button type="button" className="st-btn st-btn-secondary st-notice-action" onClick={onRetryInstalled} disabled={busy || !canRetryInstalled}>Retry</button>
          </div>
        )}
        {unfamiliarHost && (
          <div className="st-host-warn">
            <div className="st-host-warn-icon" aria-hidden="true">⚠</div>
            <div>
              <div>Unfamiliar host: <span className="st-host-warn-host">{warnHost}</span></div>
              <div className="st-host-warn-body">You're installing from a host that isn't in the trusted list. Continue only if you trust the author.</div>
            </div>
          </div>
        )}
        {showSetup && (
          <section className="st-sec">
            <SectionHead id="st-detail-setup" title="Setup" />
            <div className="st-setup-card">
              <div className="st-setup-main"><StatusBadge tone="warning">Setup needed</StatusBadge> {setup.label || (setup.scope === 'system' ? 'System setup required' : 'Setup required')}</div>
              {setup.description && <div className="st-setup-note">{setup.description}</div>}
              <div className="st-setup-bottom">
                <div className="st-setup-meta">{setupMetaText(setup, storeInstalled)}</div>
                {canOpenSetup && (
                  <button type="button" className="st-btn st-btn-secondary st-setup-action" onClick={() => onSetup?.(item, storeInstalled)} disabled={busy}>
                    {setup.action || (setup.scope === 'system' ? 'Open Settings' : 'Open app')}
                  </button>
                )}
              </div>
            </div>
          </section>
        )}

        {shots.length ? (
          <section className="st-sec" aria-labelledby="st-detail-preview">
            <SectionHead id="st-detail-preview" title="Preview" />
            <div className="st-detail-gallery" data-single={shots.length === 1 || undefined} aria-label={`${m.name} screenshots`}>
              {shots.map((shot, index) => (
                <ScreenshotThumb key={shot.key} shot={shot} render={renderScreenshot} onOpen={() => setViewer(index)} />
              ))}
            </div>
          </section>
        ) : previewUrl ? (
          <figure className="st-detail-preview">
            <img src={previewUrl} alt={`${m.name} app preview`} />
          </figure>
        ) : null}

        <section className="st-sec" aria-labelledby="st-detail-about">
          <SectionHead id="st-detail-about" title="About" />
          <div className="st-detail-desc-wrap">
            <p id="st-detail-desc" className={`st-detail-desc${longAbout && !aboutOpen ? ' is-folded' : ''}`}>{listingDescription}</p>
            {longAbout ? (
              <button type="button" className="st-see st-detail-more" aria-controls="st-detail-desc"
                aria-expanded={aboutOpen} onClick={() => setAboutOpen((open) => !open)}>{aboutOpen ? 'Less' : 'More'}</button>
            ) : null}
          </div>
        </section>

        {communityFeedback ? (
          <CommunityFeedback
            key={communityFeedback.revision_id}
            feedback={communityFeedback}
            account={mobiusAccount}
            canRate={verifiedCommunityInstall}
            onSubmitFeedback={onCommunityFeedback}
            onOpenMobiusAccount={onOpenMobiusAccount}
            busy={communityBusy}
            error={communityError}
          />
        ) : null}

        <section className="st-sec" aria-labelledby="st-detail-info">
          <SectionHead id="st-detail-info" title="Information" />
          <dl className="st-info">
            {infoRow('Developer', onOpenDeveloper
              ? <button type="button" className="st-lnk" data-focus-return="developer" onClick={() => onOpenDeveloper(developer)}>{developer}</button>
              : developer)}
            {infoRow('Version', catalogVersion)}
            {infoRow('Category', detailCategory ? (onOpenCategory
              ? <button type="button" className="st-lnk" data-focus-return="category" onClick={() => onOpenCategory(detailCategory.id)}>{detailCategory.title}</button>
              : detailCategory.title) : '')}
            {infoRow('Works offline', m.offline_capable ? 'Yes' : 'Needs a connection')}
            {infoRow('License', m.license || 'Not stated')}
            {infoRow('Size', downloadSize)}
            {infoRow(publishedAt ? 'Published' : 'Ships with', publishedAt ? shortDate(publishedAt) : 'Möbius')}
            {sourceAvailability ? infoRow('Release source', sourceAvailability.label) : null}
          </dl>
        </section>

        {hasUpdate || changes || item.community?.repository_update ? (
        <details key={item.id} className="st-sec st-whats-new" aria-labelledby="st-detail-new">
          <summary className="st-access-summary">
            <h2 id="st-detail-new" className="st-access-head st-access-summary-text">
              <span className="st-sh-title">{hasUpdate ? updateHeading : "What's new"}</span>
              <span className="st-sh-sub">{hasUpdate ? (
                <>{installedVer ? `Installed v${installedVer}` : 'Installed version unavailable'}
                  {!targetVersion ? ' · Version not available'
                    : targetVersion === installedVer ? ' · Rebuilt without a version bump' : ''}</>
              ) : <>Version {catalogVersion}{shortDate(releasedAt) ? <> · {shortDate(releasedAt)}</> : null}</>}</span>
            </h2>
            <ChevronDown className="st-access-chev" width={20} height={20} aria-hidden="true" />
          </summary>
          <div className="st-wn">
            {changes ? (
              <>
                <p className="st-wn-lead">{changes.mode === 'since'
                  ? `New since your version${installedVer ? ` (v${installedVer})` : ''}:`
                  : 'Latest changes:'}</p>
                <ul className="st-wn-list">
                  {changes.items.map((change, index) => (
                    <li key={`${index}-${change.text}`}>
                      <span>{change.text}</span>
                      {shortDate(change.date) ? <time dateTime={change.date}>{shortDate(change.date)}</time> : null}
                    </li>
                  ))}
                </ul>
                <a className="st-lnk st-wn-all" href={changes.historyUrl} target="_blank" rel="noopener noreferrer">
                  {changes.more ? 'See all changes' : 'See the full history'}
                </a>
              </>
            ) : null}
            {hasUpdate && !changes ? <p className="st-wn-note">No release notes available. Review the update before applying it.</p> : null}
            {item.community?.repository_update ? (
              <p className="st-wn-note">A newer repository change ({item.community.repository_update.commit_sha.slice(0, 7)}) is waiting; this release stays until its owner lists it.</p>
            ) : null}
          </div>
        </details>
        ) : null}

        {canCommunityWithdraw && (
          <div className="st-community-withdraw" role="group" aria-label="Manage your community listing">
            {!confirmWithdraw ? (
              <button type="button" className="st-community-withdraw-btn" disabled={communityBusy} onClick={() => setConfirmWithdraw(true)}>Withdraw from community</button>
            ) : (
              <div className="st-community-withdraw-confirm">
                <span>Remove this listing from the community store? People will no longer find or install it. You can republish later.</span>
                <div className="st-community-withdraw-actions">
                  <button type="button" className="st-community-withdraw-confirm-btn" disabled={communityBusy}
                    onClick={async () => { const ok = await onCommunityWithdraw?.(); if (!ok) setConfirmWithdraw(false) }}>
                    {communityBusy ? 'Withdrawing…' : 'Withdraw'}
                  </button>
                  <button type="button" disabled={communityBusy} onClick={() => setConfirmWithdraw(false)}>Cancel</button>
                </div>
                {communityError && <span className="st-community-withdraw-error" role="alert">{communityError}</span>}
              </div>
            )}
          </div>
        )}

        {related?.byDeveloper?.length && renderRow ? (
          <section className="st-sec" aria-labelledby="st-detail-moreby">
            <SectionHead id="st-detail-moreby" title={`More by ${developer}`}
              onSeeAll={related.byDeveloper.length > 3 && onOpenDeveloper ? () => onOpenDeveloper(developer) : undefined} />
            <div className="st-grid3">{related.byDeveloper.slice(0, 3).map(renderRow)}</div>
          </section>
        ) : null}
        {related?.similar?.length && renderRow ? (
          <section className="st-sec" aria-labelledby="st-detail-similar">
            <SectionHead id="st-detail-similar" title="You may also like"
              onSeeAll={detailCategory && onOpenCategory ? () => onOpenCategory(detailCategory.id) : undefined} />
            <div className="st-grid3">{related.similar.slice(0, 6).map(renderRow)}</div>
          </section>
        ) : null}
        <div className="st-detail-foot">
          <div className="st-info-links">
            {sourceUrl ? (
              <a className="st-lnk" href={sourceUrl} target="_blank" rel="noopener noreferrer"><Code width={16} height={16} aria-hidden="true" /> Source code</a>
            ) : null}
            {item.community?.repository_url ? (
              <a className="st-lnk" href={`${item.community.repository_url.replace(/\/$/, '')}/issues`} target="_blank" rel="noopener noreferrer"><Flag width={16} height={16} aria-hidden="true" /> Report a problem</a>
            ) : null}
          </div>
          {storeInstalled ? (
            <details className="st-technical-details">
              <summary className="st-access-summary st-technical-summary">
                <span className="st-access-summary-text"><span className="st-technical-summary-main">Update source</span></span>
                <ChevronDown className="st-access-chev" width={20} height={20} aria-hidden="true" />
              </summary>
              <div className="st-technical-body">
                <div className="st-esm-note">
                  <div className="st-technical-summary-meta">{releaseSummary}</div>
                  {sourceCheck?.available === null ? 'Source verification was unavailable on the last check.'
                    : sourceCheck ? (sourceCheck.available ? 'An update was found.' : 'Your installed copy matches the latest release.')
                      : 'Source verification has not completed yet.'}
                  {installedRevision && <div className="st-esm-dep-list">Installed source revision: {installedRevision}</div>}
                  {candidateDigest && <div className="st-esm-dep-list">Checked source digest: {candidateDigest}</div>}
                  {checkedAt && <div className="st-esm-dep-list">Last verified: {checkedAt}</div>}
                </div>
              </div>
            </details>
          ) : null}
        </div>
      </div>
      {viewer >= 0 && shots[viewer] ? (
        <ScreenshotViewer shots={shots} index={viewer} onIndex={setViewer} onClose={closeViewer} render={renderScreenshot} />
      ) : null}
    </div>
  )
}

const SCREENSHOT_LOADING = 'Loading screenshot…'
const SCREENSHOT_FAILED = 'Screenshot couldn’t load.'

function useScreenshotLoad() {
  const [state, setState] = useState('loading')
  const [retry, setRetry] = useState(0)
  const onLoad = useCallback(() => setState('ready'), [])
  const onFailure = useCallback(() => setState('failed'), [])
  const tryAgain = () => { setState('loading'); setRetry(value => value + 1) }
  return { state, tryAgain, request: { retry, onLoad, onFailure } }
}

function ScreenshotThumb({ shot, render, onOpen }) {
  const { state, tryAgain, request } = useScreenshotLoad()
  const failed = state === 'failed'
  return (
    <button type="button" className="st-shot" data-state={state}
      aria-disabled={state === 'loading' || undefined}
      aria-label={state === 'ready' ? `View ${shot.alt} full screen` : failed
        ? `${SCREENSHOT_FAILED} Try again: ${shot.alt}` : `${SCREENSHOT_LOADING} ${shot.alt}`}
      onClick={(event) => {
        if (state === 'loading') return
        if (failed) { tryAgain(); return }
        event.currentTarget.focus({ preventScroll: true })
        onOpen()
      }}>
      {render(shot, request, 'st-detail-gallery-image')}
      {state !== 'ready' ? (
        <span className="st-shot-status" aria-hidden="true">
          {failed ? <>{SCREENSHOT_FAILED}<span>Try again</span></> : SCREENSHOT_LOADING}
        </span>
      ) : null}
    </button>
  )
}

function ViewerFrame({ shot, render, beforeRetry }) {
  const { state, tryAgain, request } = useScreenshotLoad()
  return (
    <div className="st-viewer-stage" data-state={state}>
      {render(shot, request, 'st-viewer-image', true)}
      {state !== 'ready' ? (
        <div className="st-viewer-status">
          <p role="status">{state === 'failed' ? SCREENSHOT_FAILED : SCREENSHOT_LOADING}</p>
          {state === 'failed' ? (
            <button type="button" className="st-viewer-retry" onClick={() => { beforeRetry(); tryAgain() }}>Try again</button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

// Full-screen screenshots: arrows, arrow keys, Escape, and a clear close.
function ScreenshotViewer({ shots, index, onIndex, onClose, render }) {
  const sheetRef = useRef(null)
  const closeRef = useRef(null)
  useSheetFocus({ sheetRef, initialRef: closeRef, onClose })
  const focusClose = () => closeRef.current?.focus()
  const count = shots.length
  const move = useCallback((step) => {
    if (document.activeElement?.classList.contains('st-viewer-retry')) closeRef.current?.focus()
    onIndex(current => (current + step + count) % count)
  }, [count, onIndex])
  // On the document, like useSheetFocus's Escape: clicking the image or the
  // counter moves focus out of the viewer's controls, and the arrows must
  // keep working for that mouse user.
  useEffect(() => {
    if (count < 2) return undefined
    const onKeyDown = (event) => {
      if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
      event.preventDefault()
      move(event.key === 'ArrowRight' ? 1 : -1)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [count, move])
  return (
    <div ref={sheetRef} className="st-viewer" role="dialog" aria-modal="true" aria-label="Screenshots"
      onClick={(event) => {
        if (event.target === event.currentTarget || event.target.classList.contains('st-viewer-stage')) onClose()
      }}>
      <button ref={closeRef} type="button" className="st-viewer-close" onClick={onClose} aria-label="Close"><X width={18} height={18} /></button>
      <ViewerFrame key={shots[index].key} shot={shots[index]} render={render} beforeRetry={focusClose} />
      {shots.length > 1 ? (
        <div className="st-viewer-bar">
          <button type="button" onClick={() => move(-1)} aria-label="Previous screenshot"><ChevronLeft width={18} height={18} /></button>
          <span aria-live="polite">{index + 1} of {shots.length}</span>
          <button type="button" onClick={() => move(1)} aria-label="Next screenshot"><ChevronRight width={18} height={18} /></button>
        </div>
      ) : null}
    </div>
  )
}
