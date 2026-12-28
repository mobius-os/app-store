import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, SavedFilledXs, SavedXs, Share, X } from '@openai/apps-sdk-ui/components/Icon'
import { appLifecycleFor, busyLabelForAction, catalogCardDescription, catalogCategory, catalogKind, catalogPublisher, checkedInstallDigest, communityFeedbackOf, formatDownloadSize, storeCategory, hasAccessRows, isTrustedHost, MISSING_ACCESS_ROWS, recoveryNote, scheduleSummary, sourceAvailabilityStatus, shortDate, storeDisplayName } from '../domain.js'
import { IconBox, installedIconUrl, useEdgeTone } from './IconBox.jsx'
import { CommunityFeedback, StarIcon } from './CommunityFeedback.jsx'
import { StoreImage, artFocus, headerInkFor, headerInkOver, readableCopy, storeAssetUrls } from './StoreImage.jsx'
import { SectionHead } from './StoreSections.jsx'
import { progressStageFor } from './CatalogCard.jsx'
import { LibraryStatus, libraryStatusAria } from './LibraryStatus.jsx'
import { StatusBadge } from './StatusBadge.jsx'
import { ProgressFill } from './ProgressFill.jsx'
import { UpdateButton } from './LibraryActions.jsx'
import { UpdateNote } from './UpdateReviewModal.jsx'
import { fetchRecentChanges } from '../api.js'
import { useSheetFocus } from './sheetFocus.js'
import { SharedAccessRemoved } from './PrivateInvites.jsx'
import { sharedByText } from '../private-sharing.js'
import { APP_OUTDATED, INSTALL_MISMATCH_TEXT, MISMATCH_TITLE, NEEDS_NEWER_MOBIUS, UPDATE_MISMATCH_TEXT, mismatchCode, missingAdditions, missingInstalledAdditions } from '../compatibility.js'
import { MissingAdditions } from './MissingAdditions.jsx'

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

export function DetailView({ item, storeAppId, capabilityReview, onRetryCapabilityReview, uninstalledApp, installed, updateChecks = {}, onBack, onInstall, installError, canRetryInstall, onUninstall, onOpenInstalled, onSetup, onRetryInstalled, busy, busyActionKind, libraryRoute, onOpenLibraryRoute, onCommunityFeedback, onCommunityWithdraw, onOpenMobiusAccount, canCommunityWithdraw = false, communityBusy = false, communityError = '', mobiusAccount = 'loading', token, installedUnavailable = false, setupCompletions = {}, systemSetupReady = false, actionsLoading = false, focusSection = '', related = null, onOpenRelated = null, onOpenDeveloper = null, onOpenCategory = null, saved = false, onToggleSaved = null, onShare = null, updateStage = null, update = null, onHeaderOver = null, shared = null, sourceRemoved = false, onUpdateMobius }) {
  // `shared`: an app someone shared privately, { fromLogin, access }.
  // `sourceRemoved`: its update check found the private source closed to
  // this owner.
  const [confirmWithdraw, setConfirmWithdraw] = useState(false)
  // The Store header sits over the cover until the page scrolls under it.
  const [coverInk, setCoverInk] = useState('page')
  const [scrolled, setScrolled] = useState(false)
  // The scrolled header keeps the cover's colour until the cover is gone.
  const [coverTone, setCoverTone] = useState(null)
  const [pastCover, setPastCover] = useState(false)
  useEffect(() => { onHeaderOver?.(headerOverCover(coverInk, { scrolled, tone: pastCover ? null : coverTone })) }, [onHeaderOver, scrolled, coverInk, pastCover, coverTone])
  useEffect(() => () => onHeaderOver?.(null), [onHeaderOver])
  // An app opened from another app's page starts at its own cover. A Back that
  // restores an earlier position does so after this.
  const scrollRef = useRef(null)
  useLayoutEffect(() => { scrollRef.current.scrollTop = 0 }, [item.id])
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
  // The checked manifest is main's, and so are the pictures it names.
  const reviewedItem = m === item.manifest ? item : { ...item, manifest: m, picture_base: undefined }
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
  // Checking again cannot change what this Möbius has, so a mismatch offers the
  // step that can: updating Möbius, or nothing while its maker has to act.
  const mismatch = retryAccess && capabilityReview?.status === 'error' ? mismatchCode(capabilityReview.code) : null
  const missing = checkedDigest ? missingAdditions(m, capabilityReview.preview.capability_contract)
    : missingInstalledAdditions(capabilityReview?.preview, storeInstalled)
  const primaryActionDisabled =
    busy ||
    mismatch === APP_OUTDATED ||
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
  const verifiedRows = checkedDigest ? capabilityReview.preview.access_rows : []
  const runsAgents = verifiedRows.some(row => ['agent_role', 'agent_start'].includes(row.id))
  const backgroundText = scheduleText || (checkedDigest && capabilityReview.preview.capability_contract.background
    ? 'Can run in the background' : '')
  const permissionCount = verifiedRows.length
  const accessSummary = backgroundText
    ? `${backgroundText}${runsAgents ? ' and can run AI agents' : ''}`
    : permissionCount ? `${permissionCount} ${permissionCount === 1 ? 'permission requested' : 'permissions requested'}`
      : 'No special permissions'
  const catalogVersion = `v${m.version}`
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
  const listing = m.store && typeof m.store === 'object' ? m.store : null
  const listingScreenshots = Array.isArray(listing?.screenshots) ? listing.screenshots : []
  const listingTagline = listing?.tagline || item.summary || m.description
  const listingDescription = listing?.description || m.description
  const renderScreenshot = (shot, { retry, onLoad, onFailure }, className, inViewer = false) => (
    <StoreImage key={retry} item={reviewedItem} token={token} path={shot.path}
      alt={inViewer ? shot.alt : ''} className={className} loading={inViewer ? 'eager' : 'lazy'}
      retry={retry} onLoad={onLoad} onFailure={onFailure} />
  )

  // The cover shows the icon large, so an installed app uses its full-size file.
  const coverItem = storeInstalled
    ? { ...item, installed_icon_url: installedIconUrl(storeInstalled, null) }
    : item
  const listingHero = typeof listing?.hero === 'string' ? listing.hero : listing?.hero?.path || ''

  const openLabel = catalogKind(item) === 'games' ? 'Play' : 'Open'
  const primaryLabel = busy ? busyLabelForAction(busyActionKind || lifecycle.actionKind)
    : checkingInstall ? 'Checking access…'
    : mismatch === NEEDS_NEWER_MOBIUS ? 'Update Möbius'
    : mismatch ? 'Not available'
    : retryAccess ? 'Retry access check'
    : lifecycle.actionKind === 'retry' ? 'Retry'
    : storeInstalled ? openLabel
    : lifecycle.actionKind === 'install' ? (recovery ? 'Reinstall' : 'Add to Möbius')
    : lifecycle.actionLabel
  const runPrimary = () => {
    if (primaryActionDisabled) return
    if (lifecycle.actionKind === 'retry') { onRetryInstalled?.(); return }
    if (mismatch) { onUpdateMobius?.(); return }
    if (retryAccess) { onRetryCapabilityReview?.(); return }
    if (storeInstalled) onOpenInstalled(storeInstalled.id)
    else if (checkedDigest) onInstall(item, { capabilityDigest: checkedDigest })
  }
  const developer = catalogPublisher(item)
  const releasedAt = detailFeedback?.released_at || detailFeedback?.published_at || item.published_at || ''
  const publishedAt = detailFeedback?.published_at || item.published_at || ''
  const sourceUrl = communityFeedback?.repository_url || m.homepage || ''
  const [viewer, setViewer] = useState(-1)
  const closeViewer = useCallback(() => setViewer(-1), [])
  const shots = listingScreenshots.map((shot, index) => {
    const path = typeof shot === 'string' ? shot : shot.src
    const source = storeAssetUrls(reviewedItem, path).join('|')
    return { path, alt: shot.alt || `${m.name} screenshot ${index + 1}`, key: `${item.id}:${index}:${source}` }
  })
  const ratingCount = detailFeedback?.rating_count || 0
  const showsChanges = hasUpdate || !!changes || !!item.community?.repository_update
  const alsoBy = related?.byDeveloper?.length ? related.byDeveloper : null
  const moreApps = alsoBy || related?.similar || []

  return (
    <div className="st-detail-v2" id="st-tabpanel" style={coverTone && !pastCover ? { '--bar-tone': coverTone } : undefined}>
      <div className="st-scroll is-detail" ref={scrollRef} onScroll={(event) => {
        if (event.target !== event.currentTarget) return
        setScrolled(event.currentTarget.scrollTop > 4)
        setPastCover(isPastCover(event.currentTarget))
      }}>
        <div className="st-cover-bar" data-ink={coverInk}>
          <button type="button" className="st-backlink st-icon-btn" onClick={onBack} aria-label="Back">
            <ChevronLeft width={22} height={22} aria-hidden="true" />
          </button>
          <span className="st-cover-tools">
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
          </span>
        </div>
        <AppCover key={`${item.id}:${listingHero}`} art={listingHero} item={reviewedItem}
          iconItem={coverItem} hue={detailCategory?.color} token={token} onInk={setCoverInk} onTone={setCoverTone} />
        <header className="st-dh">
          <div className="st-dh-text">
            <h1 id="st-detail-name" className="st-dh-name" tabIndex={-1}>{storeDisplayName(m.name)}</h1>
            <p className="st-dh-sub">{listingTagline}</p>
          </div>
          <div className="st-dh-acts" aria-busy={actionsLoading || undefined}>
            {/* One main action (Add or Open), with an update running right
                here beside it. Uninstall is a quiet link at the end rather
                than its peer. */}
            {actionsLoading ? <span className="st-skeleton-block st-detail-action-skeleton" role="status">
              <span className="st-sr-only">Checking app status…</span>
            </span> : <>
            <button type="button" className="st-dbtn is-primary" data-tone={storeInstalled ? 'secondary' : 'primary'}
              disabled={update ? !storeInstalled : primaryActionDisabled} onClick={update ? () => onOpenInstalled(storeInstalled.id) : runPrimary}>
              {update ? openLabel : <ProgressFill busy={busy} label={progressStageFor(busyActionKind || lifecycle.actionKind, updateStage).label}>{primaryLabel}</ProgressFill>}
            </button>
            {update ? <UpdateButton name={storeDisplayName(m.name)} {...update} /> : libraryRoute?.category === 'needs' ? (
              <a className="st-detail-status-link" data-focus-return={`library-status:${item.id}`}
                href={`/shell/?app=${encodeURIComponent(storeAppId)}&intent=${encodeURIComponent(`highlight:${libraryRoute.itemId}`)}`}
                aria-label={libraryStatusAria(m.name, libraryRoute, updateStage)}
                onClick={event => {
                  event.preventDefault()
                  onOpenLibraryRoute(libraryRoute, event.currentTarget)
                }}>
                <LibraryStatus route={libraryRoute} updateStage={updateStage} />
              </a>
            ) : null}
            </>}
            {storeInstalled ? (
              <button type="button" className="st-dbtn is-link" onClick={() => onUninstall(storeInstalled)} disabled={busy}>Uninstall</button>
            ) : null}
          </div>
          {update ? <UpdateNote name={storeDisplayName(m.name)} {...update} /> : null}
          {mismatch ? (
            <p className="st-detail-note" role="alert">{INSTALL_MISMATCH_TEXT[mismatch]}</p>
          ) : null}
          <MissingAdditions titles={missing} onUpdateMobius={onUpdateMobius} />
          <p className="st-facts">
            {/* The maker comes first: anyone can publish, so who made it belongs beside the button. */}
            {shared ? <span className="st-dh-dev">{sharedByText(shared)}</span> : <span>By {onOpenDeveloper ? (
              <button type="button" className="st-dh-dev" data-focus-return="developer" onClick={() => onOpenDeveloper(developer)}>{developer}</button>
            ) : <span className="st-dh-dev">{developer}</span>}</span>}
            {detailCategory ? (onOpenCategory
              ? <button type="button" className="st-fact-category" data-focus-return="category" aria-label={`Category: ${detailCategory.title}`} onClick={() => onOpenCategory(detailCategory.id)}>{detailCategory.title}</button>
              : <span>{detailCategory.title}</span>) : shared ? null : <span>No category</span>}
            {ratingCount ? (
              <button type="button" className="st-fact-rating"
                aria-label={`Rated ${Number(detailFeedback.rating_average).toFixed(1)} out of 5 from ${ratingCount} ${ratingCount === 1 ? 'rating' : 'ratings'}. Go to reviews`}
                onClick={() => {
                  const reviews = document.getElementById('st-community-feedback-title')
                  reviews?.focus({ preventScroll: true })
                  reviews?.scrollIntoView({ block: 'start' })
                }}>
                <StarIcon filled />{Number(detailFeedback.rating_average).toFixed(1)} from {ratingCount} {ratingCount === 1 ? 'rating' : 'ratings'}
              </button>
            ) : null}
            {/* One fact only: the platform lists the access and asks for it when the
                app first opens, so the page does not repeat the list. */}
            {isFreshInstall ? (
              <span className="is-install-access" role="status">{checkingInstall ? 'Checking this app’s access before installing'
                : mismatch ? MISMATCH_TITLE[mismatch]
                : retryAccess ? (capabilityReview?.status === 'error' ? 'Couldn’t verify access. Nothing was installed.' : MISSING_ACCESS_ROWS)
                  : accessSummary}</span>
            ) : installedVer ? <span>Installed v{installedVer}</span> : null}
            <span>{m.offline_capable ? 'Works offline' : 'Needs a connection'}</span>
            {downloadSize ? <span>{downloadSize}</span> : null}
            {releasedAt ? <span>Updated {shortDate(releasedAt)}</span> : null}
          </p>
          {arrived && !busy ? (
            <p className="st-dh-arrived" role="status"><Check width={16} height={16} aria-hidden="true" />Installed · ready to open</p>
          ) : null}
          {!storeInstalled && recovery && (
            <p className="st-detail-note is-recovery" role="status">{recovery.detail}</p>
          )}
          {storeInstalled && (shared?.access === 'removed' || sourceRemoved) ? (
            <SharedAccessRemoved shared={shared} onUninstall={() => onUninstall(storeInstalled)} />
          ) : null}
          {isFreshInstall && capabilityReview?.status === 'refused' ? (
            <p className="st-detail-note" role="alert">Access changed. Nothing was installed. Tap {primaryLabel} to try again.</p>
          ) : null}
          {isFreshInstall && installError ? (
            <div className="st-detail-note is-install-error">
              <strong role="alert">Couldn’t finish installing {m.name}.</strong>
              {canRetryInstall ? <button type="button" className="st-dbtn is-link" onClick={runPrimary} disabled={primaryActionDisabled}>Try again</button> : null}
              <details><summary>Details</summary><span>{installError}</span></details>
            </div>
          ) : null}
        </header>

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

        {listingDescription && listingDescription !== listingTagline ? (
          <AppDescription key={`about:${item.id}`} text={listingDescription} />
        ) : null}
        {shots.length ? (
          <section className="st-cover-shots">
            <div className="st-detail-gallery" data-single={shots.length === 1 || undefined} aria-label={`${m.name} screenshots`}>
              {shots.map((shot, index) => (
                <ScreenshotThumb key={shot.key} shot={shot} render={renderScreenshot} onOpen={() => setViewer(index)} />
              ))}
            </div>
          </section>
        ) : null}

        {showsChanges ? (
        <details key={`changes:${item.id}`} className="st-part st-whats-new" aria-labelledby="st-detail-new">
          <summary className="st-access-summary">
            <h2 id="st-detail-new" className="st-access-head st-access-summary-text">
              <span className="st-sh-title">{hasUpdate ? updateHeading : `What's new in ${catalogVersion}`}</span>
              <span className="st-sh-sub">{hasUpdate ? (
                <>{installedVer ? `Installed v${installedVer}` : 'Installed version unavailable'}
                  {!targetVersion ? ' · Version not available'
                    : targetVersion === installedVer ? ' · Rebuilt without a version bump' : ''}</>
              ) : shortDate(releasedAt)}</span>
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

        {moreApps.length && onOpenRelated ? (
          <section className="st-part st-also" aria-labelledby="st-detail-moreby">
            <SectionHead id="st-detail-moreby" title={alsoBy ? `Also by ${developer}` : `More in ${detailCategory?.title || 'the App Store'}`}
              onSeeAll={moreApps.length <= 4 ? undefined
                : alsoBy ? (onOpenDeveloper ? () => onOpenDeveloper(developer) : undefined)
                  : detailCategory && onOpenCategory ? () => onOpenCategory(detailCategory.id) : undefined} />
            <div className="st-part-body st-also-grid">
              {moreApps.slice(0, 4).map(other => (
                <button key={other.id} type="button" className="st-also-row" data-focus-return={`related:${other.id}`} onClick={() => onOpenRelated(other)}>
                  <IconBox item={other} token={token} />
                  <span><b>{storeDisplayName(other.manifest.name)}</b><small>{catalogCardDescription(other, 120)}</small></span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
        <section className="st-part st-detail-foot" aria-labelledby="st-detail-facts">
          <SectionHead id="st-detail-facts" title="Details" />
          <div className="st-part-body">
          <p className="st-facts">
            {showsChanges && !hasUpdate ? null : <span className="st-fine-version">Version {catalogVersion}</span>}
            {publishedAt ? <span>Published {shortDate(publishedAt)}</span> : null}
            <span>{m.license ? `${m.license} license` : 'License not stated'}</span>
            {sourceAvailability ? <span title={sourceAvailability.description}>{sourceAvailability.label}</span> : null}
          </p>
          {sourceUrl || item.community?.repository_url || (canCommunityWithdraw && !confirmWithdraw) ? (
            <div className="st-info-links">
              {sourceUrl ? (
                <a className="st-lnk" href={sourceUrl} target="_blank" rel="noopener noreferrer">Source code</a>
              ) : null}
              {item.community?.repository_url ? (
                <a className="st-lnk" href={`${item.community.repository_url.replace(/\/$/, '')}/issues`} target="_blank" rel="noopener noreferrer">Report a problem</a>
              ) : null}
              {canCommunityWithdraw && !confirmWithdraw ? (
                <button type="button" className="st-lnk is-danger" disabled={communityBusy} onClick={() => setConfirmWithdraw(true)}>Withdraw from community</button>
              ) : null}
            </div>
          ) : null}
          {canCommunityWithdraw && confirmWithdraw ? (
            <div className="st-community-withdraw-confirm" role="group" aria-label="Withdraw this app">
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
          ) : null}
          {storeInstalled ? (
            <details className="st-technical-details">
              <summary className="st-access-summary st-technical-summary">
                <span className="st-access-summary-text"><span className="st-technical-summary-main">Update check</span></span>
                <ChevronDown className="st-access-chev" width={20} height={20} aria-hidden="true" />
              </summary>
              <div className="st-technical-body">
                <div className="st-esm-note">
                  <div className="st-technical-summary-meta">{releaseSummary}</div>
                  {sourceCheck?.available === null ? UPDATE_MISMATCH_TEXT[sourceCheck.candidateRejected?.code] || 'Source verification was unavailable on the last check.'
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
        </section>
      </div>
      {viewer >= 0 && shots[viewer] ? (
        <ScreenshotViewer shots={shots} index={viewer} onIndex={setViewer} onClose={closeViewer} render={renderScreenshot} />
      ) : null}
    </div>
  )
}

// Whether the page scrolled so far that no cover is left behind the header.
export function isPastCover(scroller) {
  const cover = scroller.querySelector('.st-cover')
  return !cover || scroller.scrollTop > cover.offsetHeight * .72
}

// The text colour for one flat colour behind the header. A wash is close to the
// page's own colour, so the page's text reads on it.
const toneInk = (tone) => (tone?.startsWith('rgb(') ? headerInkFor([...tone.match(/\d+/g).map(Number), 255]) : 'page')

// `data-over` on the Store header: the text colour that reads on what is behind
// it, plus "bar" once the page scrolls under it, or when no text reads on the
// art. The bar has the cover's own colour (`tone`), or the page's when the cover
// is gone or has none.
export function headerOverCover(ink, { scrolled, tone }) {
  return ink !== 'solid' && !scrolled ? ink : `${toneInk(tone)} bar`
}

// How strongly an app's colour tints the page, light and dark, in percent.
export const washTone = (hue, [light, dark]) => (
  `light-dark(color-mix(in srgb, ${hue} ${light}%, var(--bg)), color-mix(in srgb, ${hue} ${dark}%, var(--bg)))`)

// The top of an app page, and of Library: the listing's own artwork fading into
// the page, or, without any, the app's icon on a soft wash of its colour.
// `onTone` reports the colour behind the header: the art's top edge, or the wash.
// With `band` the art starts under the header and tabs, and its own edge colour
// carries on behind them, so no text ever sits on the picture.
export function AppCover({ art, item, iconItem, hue, wash = [20, 20], band = false, token, onInk, onTone }) {
  const [state, setState] = useState(art ? 'loading' : 'icon')
  const onFailure = useCallback(() => setState('icon'), [])
  // 'page': nothing but the page's own colours is behind the header.
  const [src, setSrc] = useState('')
  // The art stays hidden until its text colour is known, so the header is
  // never white on a pale cover for a moment.
  const [inkKnown, setInkKnown] = useState(false)
  const coverRef = useRef(null)
  // Only an edge colour that header text reads on can stand behind the header.
  const edgeTone = useEdgeTone(state === 'ready' ? src : null)
  const artTone = toneInk(edgeTone) === 'solid' ? null : edgeTone
  useEffect(() => {
    if (state !== 'ready') { onInk('page'); return undefined }
    if (band) { onInk(toneInk(artTone)); return undefined }
    let live = true
    let observer
    readableCopy(src).then((copy) => {
      const cover = coverRef.current
      if (!live || !cover) return
      // --over is the header's height (theme.js). Without a header over it, the
      // colour is only for the row of round buttons, 56px tall.
      const choose = () => onInk(headerInkOver(cover.querySelector('.st-cover-art'), copy,
        parseFloat(getComputedStyle(cover).getPropertyValue('--over')) || 56))
      choose()
      setInkKnown(true)
      // Another size crops the art differently, so other colours sit up there.
      observer = new ResizeObserver(choose)
      observer.observe(cover)
    })
    return () => { live = false; observer?.disconnect() }
  }, [state, src, onInk, band, artTone])
  const washed = washTone(hue || 'var(--muted)', wash)
  const tone = state === 'icon' ? washed : artTone
  useEffect(() => { onTone?.(tone) }, [tone, onTone])
  if (state === 'icon') {
    return (
      <div className="st-cover is-icon" style={{ '--wash': washed }} aria-hidden="true">
        <IconBox item={iconItem} size="cover" token={token} />
      </div>
    )
  }
  return (
    <div className="st-cover is-art" ref={coverRef} data-state={state} data-ink-known={inkKnown || (band && state === 'ready') || undefined}
      style={{ '--focus': artFocus(art), '--band': (band && artTone) || undefined }} aria-hidden="true">
      <StoreImage item={item} token={token} path={art} className="st-cover-art" loading="eager"
        onLoad={(event) => { setSrc(event.currentTarget.currentSrc || event.currentTarget.src); setState('ready') }} onFailure={onFailure} />
    </div>
  )
}

// Makers write listings with blank lines between paragraphs and "- " lists.
export function descriptionBlocks(text) {
  const blocks = []
  for (const part of String(text || '').trim().split(/\n\s*\n/)) {
    let prose = []
    let list = null
    const flush = () => { if (prose.length) blocks.push({ text: prose.join(' ') }); prose = [] }
    for (const line of part.split('\n').map(value => value.trim()).filter(Boolean)) {
      const bullet = /^[-*•]\s+(.+)$/.exec(line)
      if (!bullet) { list = null; prose.push(line); continue }
      flush()
      if (!list) { list = []; blocks.push({ list }) }
      list.push(bullet[1])
    }
    flush()
  }
  return blocks
}

const LONG_DESCRIPTION = 280

// Opens as the first paragraph, four lines at most, so the pictures stay close;
// More shows the rest as the maker laid it out.
function AppDescription({ text }) {
  const [open, setOpen] = useState(false)
  const blocks = descriptionBlocks(text)
  const long = blocks.length > 1 || text.length > LONG_DESCRIPTION
  const lead = blocks[0]?.text || blocks[0]?.list?.join(' ')
  return (
    <div className="st-detail-desc-wrap">
      {long && !open ? <p id="st-detail-desc" className="st-detail-desc is-folded">{lead}</p> : (
        <div id="st-detail-desc" className="st-detail-desc">
          {blocks.map((block, index) => block.list
            ? <ul key={index}>{block.list.map((entry, n) => <li key={n}>{entry}</li>)}</ul>
            : <p key={index} className={blocks[index + 1]?.list && block.text.length <= 60 ? 'is-label' : undefined}>{block.text}</p>)}
        </div>
      )}
      {long ? (
        <button type="button" className="st-see st-detail-more" aria-controls="st-detail-desc"
          aria-expanded={open} onClick={() => setOpen(value => !value)}>{open ? 'Less' : 'More'}</button>
      ) : null}
    </div>
  )
}

const SCREENSHOT_LOADING = 'Loading screenshot…'
const SCREENSHOT_FAILED = 'Screenshot couldn’t load.'

function useScreenshotLoad() {
  const [state, setState] = useState('loading')
  const [retry, setRetry] = useState(0)
  const [wide, setWide] = useState(true)
  const onLoad = useCallback((event) => {
    const { naturalWidth = 0, naturalHeight = 0 } = event?.currentTarget || {}
    setWide(naturalWidth >= naturalHeight)
    setState('ready')
  }, [])
  const onFailure = useCallback(() => setState('failed'), [])
  const tryAgain = () => { setState('loading'); setRetry(value => value + 1) }
  return { state, wide, tryAgain, request: { retry, onLoad, onFailure } }
}

function ScreenshotThumb({ shot, render, onOpen }) {
  const { state, wide, tryAgain, request } = useScreenshotLoad()
  const failed = state === 'failed'
  return (
    <button type="button" className="st-shot" data-state={state} data-wide={wide || undefined}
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
