import { appLifecycleFor, busyLabelForAction, catalogCardDescription, needsYouReason, updatedAgo, catalogCategory, catalogPublisher, communityFeedbackOf, installsLabel, storeCategory, storeDisplayName } from '../domain.js'
import { StatusBadge } from './StatusBadge.jsx'
import { ProgressFill } from './ProgressFill.jsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowRotateCw, ArrowUpRight, Chat, DotsVertical, Download, StarFilled } from '@openai/apps-sdk-ui/components/Icon'
import { IconBox, installedIconUrl } from './IconBox.jsx'
import { InstalledSeal } from './InstalledSeal.jsx'
import { fetchRecentChanges } from '../api.js'
import { LibraryUpdateInfo } from './LibraryUpdateInfo.jsx'
import { LibraryStatus, libraryStatusAria } from './LibraryStatus.jsx'

export { InstalledSeal } from './InstalledSeal.jsx'

// The one primary action for an app wherever it is shown: install, open,
// update, retry or resolve. Cards, featured cards and the app page share it,
// together with what tapping the listing itself does (tapOpensApp), whether
// the listing keeps a visible button (showsButton) and whether it carries the
// installed seal (installed), so no surface decides those on its own.
// inLibrary marks the Library's own rows: the owner's shelf, where a ready
// installed app launches on tap and a saved app that is not installed yet
// keeps its Get button. Everywhere else a tap opens the app page.
// A caller that already holds the app's lifecycle passes it as lifecycleState.
export function appPrimaryAction(item, { lifecycleState, installed, updateChecks = {}, installedUnavailable = false, setupCompletions = {}, systemSetupReady = false, onOpenInstalled, onReviewUpdate, onRetryInstalled, onUpdate, busy = false, blocked = false, busyActionKind = null, inLibrary = false }) {
  const lifecycle = lifecycleState ?? appLifecycleFor(item, { installed, updateChecks, installedUnavailable, setupCompletions, systemSetupReady })
  const storeInstalled = lifecycle.installedApp
  const canOpen = !!storeInstalled && typeof onOpenInstalled === 'function'
  const actionable = lifecycle.actionKind !== 'none'
    && (lifecycle.actionKind !== 'open' || canOpen)
    && (lifecycle.actionKind !== 'retry' || typeof onRetryInstalled === 'function')
  const disabled = busy || blocked || !actionable
  const reviewLabel = lifecycle.actionKind === 'install' ? 'Install'
    : lifecycle.actionKind === 'update' ? 'Update' : lifecycle.actionLabel
  const shortLabel = lifecycle.actionKind === 'install' ? 'Get'
    : lifecycle.actionKind === 'open' ? 'Open' : reviewLabel
  const run = () => {
    if (disabled) return
    if (lifecycle.actionKind === 'open') return onOpenInstalled?.(storeInstalled.id)
    if (lifecycle.actionKind === 'resolve') return onReviewUpdate?.(lifecycle.resolutionNotice)
    if (lifecycle.actionKind === 'retry') return onRetryInstalled?.()
    return onUpdate?.(item, { isUpdate: lifecycle.actionKind === 'update' })
  }
  // In the Library, tapping a ready installed app launches it. Browse
  // surfaces open the app page, where its reviews, what's new and Uninstall
  // live. An update, conflict, retry or unfinished setup opens the page too,
  // so an old version never launches silently, and so does an app with its
  // own action in progress. Another app's install or update (blocked) does
  // not stop a launch.
  const tapOpensApp = inLibrary && canOpen && lifecycle.actionKind === 'open'
    && !lifecycle.setupNeedsAttention && !busy
  const launch = () => onOpenInstalled(storeInstalled.id)
  // Open is the Library row's tap and Get belongs to the app page, so only
  // maintenance actions (update, retry, resolve) and progress keep a button.
  const showsButton = busy || lifecycle.actionKind === 'update' || lifecycle.actionKind === 'retry'
    || lifecycle.actionKind === 'resolve' || (inLibrary && lifecycle.actionKind === 'install')
  return {
    lifecycle, storeInstalled, canOpen, disabled, run, reviewLabel, shortLabel,
    busyLabel: busy ? busyLabelForAction(busyActionKind || lifecycle.actionKind) : '',
    tapOpensApp, launch, showsButton, installed: !!storeInstalled,
    // Browse surfaces show maintenance as a Library link; this is the subset
    // of showsButton that Library rows still act on.
    showMaintenance: busy || ['update', 'resolve', 'retry'].includes(lifecycle.actionKind),
  }
}

// The in-place progress bar an action button becomes while it works. Möbius
// reports stages, not bytes, so a running step is an indeterminate bar and a
// queued one waits; nothing invents a percentage.
export function progressStageFor(busyActionKind, updateStage) {
  if (busyActionKind === 'checking_update') return { stage: 'checking', label: 'Checking' }
  if (updateStage === 'queued') return { stage: 'waiting', label: 'Waiting' }
  if (busyActionKind === 'update' || busyActionKind === 'batch_update' || updateStage === 'applying') return { stage: 'running', label: 'Updating' }
  if (busyActionKind === 'uninstall') return { stage: 'running', label: 'Removing' }
  if (busyActionKind === 'open') return { stage: 'running', label: 'Opening' }
  if (busyActionKind === 'resolve' || busyActionKind === 'retry') return { stage: 'running', label: busyActionKind === 'retry' ? 'Retrying' : 'Opening' }
  return { stage: 'running', label: 'Installing' }
}

// A Library row keeps one visible action; Details and Review sit behind a
// small "More" menu, so a long list stays calm and every row reads the same.
export function RowMenu({ name, items, focusReturn }) {
  const [edge, setEdge] = useState(null)
  const open = edge !== null
  const wrapRef = useRef(null)
  const triggerRef = useRef(null)
  const menuRef = useRef(null)
  useLayoutEffect(() => {
    if (edge === 'first') menuRef.current?.firstElementChild?.focus()
    if (edge === 'last') menuRef.current?.lastElementChild?.focus()
  }, [edge])
  useEffect(() => {
    if (!open) return undefined
    const onDown = (event) => { if (!wrapRef.current?.contains(event.target)) setEdge(null) }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])
  if (!items.length) return null

  const closeAndRestore = () => {
    triggerRef.current?.focus()
    setEdge(null)
  }
  const onMenuKeyDown = (event) => {
    const { key } = event
    if (key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeAndRestore()
    } else if (key === 'Tab') {
      // Resume the page's usual tab order from the trigger, not the popup.
      closeAndRestore()
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      const buttons = [...menuRef.current.children]
      const current = buttons.indexOf(event.target)
      if (current < 0) return
      event.preventDefault()
      const next = key === 'Home' ? 0 : key === 'End' ? buttons.length - 1
        : (current + (key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
      buttons[next].focus()
    }
  }

  return (
    // No close-on-blur: Safari does not focus a clicked button, so a second
    // press on More would blur to the page first and then reopen the menu.
    // Escape, Tab and an outside pointerdown close it instead.
    <div className="st-rowmenu" ref={wrapRef}>
      <button type="button" className="st-rowmenu-btn" aria-label={`More for ${name}`} aria-haspopup="menu"
        data-focus-return={focusReturn}
        ref={triggerRef} aria-expanded={open} onClick={() => open ? closeAndRestore() : setEdge('first')}
        onKeyDown={event => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
          event.preventDefault()
          setEdge(event.key === 'ArrowDown' ? 'first' : 'last')
        }}>
        <DotsVertical width={18} height={18} aria-hidden="true" />
      </button>
      {open ? (
        <div className="st-rowmenu-pop" ref={menuRef} role="menu" aria-label={`Actions for ${name}`} onKeyDown={onMenuKeyDown}>
          {items.map(({ label, ariaLabel, run, danger }) => (
            <button key={label} type="button" role="menuitem" tabIndex={-1} aria-label={ariaLabel} className={danger ? 'is-danger' : undefined}
              onClick={() => { closeAndRestore(); run() }}>{label}</button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function cardVariantClass(variant) {
  if (variant === 'update') return 'st-card is-update'
  if (variant === 'conflict') return 'st-card is-conflict'
  if (variant === 'unavailable') return 'st-card is-unavailable'
  if (variant === 'installed') return 'st-card is-installed'
  if (variant === 'error') return 'st-card is-error'
  return 'st-card'
}

// One catalog tile. The card is a non-interactive container; the open
// affordance is a real <button class="st-card-open"> (the app name) whose
// ::after overlay stretches over the card, and the action button is a
// sibling — two cleanly-separated AT targets, no nested role=button. The
// interactive lift (hover/focus) lives in CSS pseudo-classes via
// .st-card:has(.st-card-open:hover/:focus-visible), not JS state, so the
// grid no longer rerenders a tile on every pointer move.
export function CatalogCard({ item, installed, updateChecks = {}, onPick, onRetry, onUpdate, onOpenInstalled, onRateApp, onUninstall, pickOpensApp = false, onRetryInstalled, busy, busyActionKind, blocked, error, onRetryError = null, onReviewUpdate, onAskAgentError, askingAgentAboutError = false, token, installedUnavailable = false, setupCompletions = {}, systemSetupReady = false, layout = 'grid', updateStage = null, showRatingCount = false, listNote = '', lifecycleState, libraryRoute, onOpenLibraryRoute, byline = '' }) {
  const m = item.manifest

  if (!m) {
    // Manifest hasn't loaded (or failed). Two sub-states:
    //  - error → muted dashed border + a small "Try again" affordance
    //  - still loading → skeleton (handled at the grid level instead;
    //    this branch only runs after the load resolved with no manifest)
    if (item.error) {
      return (
        <div className={`${cardVariantClass('error')} is-loading-card`}>
          <div className="st-icon-wrap st-icon-wrap--letter" style={{ marginBottom: '12px' }}>
            <span className="st-icon-letter">{item.id.charAt(0).toUpperCase()}</span>
          </div>
          <div className="st-card-name">{item.name || item.id}</div>
          <div className="st-card-error-body">
            This app's manifest didn't load.
          </div>
          {onRetry && (
            <button
              className="st-card-retry"
              onClick={(e) => { e.stopPropagation(); onRetry(item) }}
            >
              Try again
            </button>
          )}
        </div>
      )
    }
    // Defensive — shouldn't render once skeletons land. Keep the slug
    // visible so a stuck card is still recognizable.
    return (
      <div className={`${cardVariantClass('default')} is-loading-card`}>
        <div className="st-icon-wrap st-icon-wrap--letter">
          <span className="st-icon-letter">{item.id.charAt(0).toUpperCase()}</span>
        </div>
        <div className="st-card-name">{item.name || item.id}</div>
        <div className="st-card-version">loading…</div>
      </div>
    )
  }

  const name = storeDisplayName(m.name)
  const primary = appPrimaryAction(item, {
    lifecycleState, installed, updateChecks, installedUnavailable, setupCompletions, systemSetupReady,
    onOpenInstalled, onReviewUpdate, onRetryInstalled, onUpdate, busy, blocked, busyActionKind,
    inLibrary: pickOpensApp,
  })
  const { lifecycle, storeInstalled, showsButton } = primary
  // A listing whose maintenance lives in the Library routes there instead.
  const tapOpensApp = primary.tapOpensApp && !libraryRoute
  const cardVariant = lifecycle.cardVariant
  const libraryRow = layout === 'list'
  // Browse rows hand updates and merges to the Library; Library rows act.
  const showAction = showsButton && listNote !== 'installed' && (libraryRow ||
    (!libraryRoute && !['update', 'resolve'].includes(lifecycle.actionKind)))
  const cardActionDisabled = primary.disabled
  const actionLabel = busy ? primary.busyLabel
    : layout === 'row' || layout === 'list' ? primary.shortLabel : primary.reviewLabel
  const ActionIcon = busy
    ? ArrowRotateCw
    : lifecycle.actionKind === 'install'
    ? Download
    : lifecycle.actionKind === 'update' || lifecycle.actionKind === 'retry'
    ? ArrowRotateCw
    : lifecycle.actionKind === 'resolve'
    ? Chat
    : ArrowUpRight
  // Routine lifecycle state is already carried by the one action and the
  // installed badge. Keep text only when it tells the owner about an actual
  // problem that the icon alone cannot explain.
  const showLifecycleStatus = ['unavailable', 'conflict', 'rejected', 'unverified'].includes(lifecycle.key)
  const onCardAction = primary.run

  // The subtle hover/focus lift (translate + accent shadow/border) rides
  // CSS pseudo-classes via .st-card:has(.st-card-open:hover/:focus-visible)
  // — see the Card rules in CSS. The action button's variant + disabled
  // styling ride is-* / :disabled, not inline objects.
  const cardActionClass = cardVariant === 'update'
    ? 'st-card-action is-update'
    : cardVariant === 'conflict'
    ? 'st-card-action is-conflict'
    : cardVariant === 'unavailable'
    ? 'st-card-action is-unavailable'
    : cardVariant === 'installed'
    ? 'st-card-action is-installed'
    : 'st-card-action'

  // Installed icons are same-origin, downscaled, and browser-cacheable. IconBox
  // prioritises this URL over the remote catalog copy so it is available as an
  // image URL on the first render instead of popping in after an effect.
  const itemWithIcon = storeInstalled
    ? { ...item, installed_icon_url: installedIconUrl(storeInstalled) }
    : item
  const description = catalogCardDescription(item, Infinity).replace(/\s+(?:\.\.\.|…)$/, '…')
  // Library rows explain their maintenance state.
  const installedRow = libraryRow && (listNote === 'installed' || !listNote)
  const showsUpdateInfo = libraryRow && ['update', 'needs'].includes(listNote)
    && (lifecycle.hasUpdate || lifecycle.key === 'conflict')
  const needsReason = libraryRow ? needsYouReason(lifecycle) : ''
  // Recently updated rows say when.
  const updatedLabel = listNote === 'updated' ? updatedAgo(communityFeedbackOf(item)?.released_at) : ''
  const libraryStatus = updateStage ? (updateStage === 'queued' ? 'Update queued' : 'Updating')
    : lifecycle.setupNeedsAttention && !showLifecycleStatus
      ? (lifecycle.hasUpdate ? 'Setup needed · Update available' : 'Setup needed')
      : lifecycle.statusLabel
  const showSetupAction = libraryRow && listNote !== 'installed' && lifecycle.setupNeedsAttention && !busy
    && (lifecycle.actionKind === 'open' || (listNote === 'needs' && lifecycle.actionKind === 'update'))
  // The card is a non-interactive container. Two cleanly-separated AT
  // targets sit inside it: the app name is a real <button> whose ::after
  // overlay stretches across the whole card to open details (so the icon /
  // description region is still tappable), and the action button rides a
  // z-index layer above that overlay so it stays independently clickable.
  // No nested role=button, no stopPropagation gymnastics.
  return (
    <div className={`${cardVariantClass(cardVariant)}${layout === 'row' ? ' is-compact is-row' : layout === 'compact' ? ' is-compact' : layout === 'list' ? ' is-list' : layout === 'editorial' ? ' is-editorial-row' : ' is-catalog'}`}
      data-library-item={libraryRow ? item.id : undefined} tabIndex={libraryRow ? -1 : undefined}>
      <div className="st-icon-slot">
        <IconBox item={itemWithIcon} token={token} />
        {primary.installed && !installedRow ? <InstalledSeal update={cardVariant === 'update'} /> : null}
      </div>
      <button
        type="button"
        className="st-card-open"
        data-focus-return={`card:${item.id}`}
        onFocus={({ currentTarget }) => {
          // Shift or Escape can make an already-clicked card match :focus-visible.
          // Keep the focus cue it received on entry until keyboard activation.
          currentTarget.toggleAttribute('data-quiet-focus',
            !currentTarget.matches(':focus-visible') && !window.matchMedia?.('(forced-colors: active)').matches)
        }}
        onKeyDown={({ currentTarget, key }) => {
          if (key === 'Enter' || key === ' ') currentTarget.removeAttribute('data-quiet-focus')
        }}
        onClick={event => libraryRoute ? onOpenLibraryRoute(libraryRoute, event.currentTarget)
          : tapOpensApp ? primary.launch() : onPick(item)}
        title={name}
        aria-label={libraryRoute ? libraryStatusAria(m.name, libraryRoute, updateStage)
          : tapOpensApp ? `${m.name} — open app` : `${m.name} — open details`}
      >
        {name}
      </button>
      {!libraryRow && (libraryRoute ? (
        <div className="st-card-state-row"><LibraryStatus route={libraryRoute} updateStage={updateStage} /></div>
      ) : (showLifecycleStatus || lifecycle.setupNeedsAttention || m.embeds_agent || item.community?.repository_update) && (
      <div className="st-card-state-row">
        {showLifecycleStatus ? (
          <StatusBadge tone={lifecycle.key === 'unavailable' ? 'neutral' : 'warning'}>{lifecycle.statusLabel}</StatusBadge>
        ) : null}
        {lifecycle.statusDetail ? (
          <div className="st-card-state-detail">{lifecycle.statusDetail}</div>
        ) : null}
        {lifecycle.setupNeedsAttention ? <StatusBadge tone="warning">Setup needed</StatusBadge> : null}
        {m.embeds_agent ? <AgentBadge /> : null}
        {item.community?.repository_update ? (
          <span className="st-card-source-update" title="The repository changed. Its next release has not been admitted yet.">
            Source changed
          </span>
        ) : null}
      </div>
      ))}
      {libraryRow ? (
        <>
          <div className="st-card-byline">
            <span className="st-card-publisher">{byline || catalogPublisher(item)}</span>
            {m.embeds_agent ? <AgentBadge /> : null}
          </div>
          {showsUpdateInfo ? (
            <UpdateSummary item={item} lifecycle={lifecycle} check={updateChecks[storeInstalled?.id]} token={token}
              readHistory={listNote === 'update'} stateNote={listNote === 'needs' ? needsReason : updateStage ? libraryStatus : ''} />
          ) : installedRow ? (
            <div className="st-card-desc st-lib-status">{libraryRoute ? <LibraryStatus route={libraryRoute} updateStage={updateStage} /> : libraryStatus}</div>
          ) : listNote === 'needs' ? (
            <div className="st-card-desc st-lib-status" title={needsReason}>{needsReason || libraryStatus}</div>
          ) : description ? <div className="st-card-desc">{description}</div> : null}
        </>
      ) : (
        <>
          {updatedLabel ? (
            <div className="st-card-desc"><span className="st-card-when">{updatedLabel}</span>{description ? ` · ${description}` : null}</div>
          ) : description ? <div className="st-card-desc">{description}</div> : null}
          {(layout === 'compact' || layout === 'row') ? (
            <CardByline item={item} showRatingCount={showRatingCount} state={lifecycle.cardVariant === 'installed' ? 'installed' : ''} publisher={byline} />
          ) : null}
        </>
      )}
      {/* A browse row opens the app page, which owns the one Get button; a
          ready installed app launches from its Library row. Maintenance
          actions stay, and Library rows keep their More menu. */}
      {layout === 'compact' || (!showAction && !showSetupAction && !pickOpensApp) ? null : (
      <div className="st-card-status-row">
        {showSetupAction ? (
          <button type="button" className="st-card-action st-lib-action" data-tone="secondary" data-focus-return={`setup:${item.id}`} onClick={() => onPick(item)} aria-label={`Finish setup for ${m.name}`}>Finish</button>
        ) : showAction ? <button
          type="button"
          className={libraryRow ? `${cardActionClass} st-lib-action` : cardActionClass}
          data-tone="primary"
          disabled={cardActionDisabled}
          onClick={onCardAction}
          aria-label={`${actionLabel} ${m.name}`}
          title={actionLabel}
        >
          {(layout === 'compact' || layout === 'list' || layout === 'row')
            ? <ProgressFill busy={busy} label={progressStageFor(busyActionKind, updateStage).label}>{actionLabel}</ProgressFill>
            : <ActionIcon width={20} height={20} aria-hidden="true" />}
        </button> : null}
        {pickOpensApp ? (
          <RowMenu name={m.name} focusReturn={`more:${item.id}`} items={[
            { label: 'Details', ariaLabel: `${m.name} details`, run: () => onPick(item) },
            ...(layout === 'list' && storeInstalled && typeof onRateApp === 'function' && communityFeedbackOf(item)?.id
              ? [{ label: 'Review', ariaLabel: `Rate and review ${m.name}`, run: () => onRateApp(item) }]
              : []),
            // Library rows can be removed from where they are listed; the
            // confirmation step still asks first.
            ...(layout === 'list' && storeInstalled && typeof onUninstall === 'function'
              ? [{ label: 'Uninstall', ariaLabel: `Uninstall ${m.name}`, run: () => onUninstall(storeInstalled), danger: true }]
              : []),
          ]} />
        ) : null}
      </div>
      )}
      {error ? (
        <div className="st-card-inline-error" role="alert">
          <div className="st-card-inline-error-text">{error}</div>
          {onRetryError ? (
            // A transient failure: the same action may succeed now.
            <button
              type="button"
              className="st-btn st-btn-secondary st-card-inline-error-action"
              onClick={onRetryError}
              disabled={busy || blocked}
            >
              Try again
            </button>
          ) : onAskAgentError ? (
            <button
              type="button"
              className="st-btn st-btn-secondary st-card-inline-error-action"
              onClick={() => onAskAgentError(item, error)}
              disabled={askingAgentAboutError}
            >
              {askingAgentAboutError ? 'Opening agent…' : 'Ask agent'}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function AgentBadge() {
  return <span className="st-card-agent" role="img" aria-label="Includes an agent" title="This app includes an in-app agent">Agent</span>
}

// One quiet line under a row: the app's category, its rating and installs when
// there are real numbers, whether it is installed, and who publishes it
// (`publisher` names it instead, e.g. "Shared by @login" for a shared app).
function CardByline({ item, state = '', showRatingCount, publisher = '' }) {
  const category = storeCategory(catalogCategory(item))
  const feedback = communityFeedbackOf(item)
  const count = feedback?.rating_count || 0
  return (
    <div className="st-card-byline">
      {category ? (
        <span className="st-card-cat">{category.title}</span>
      ) : null}
      {count > 0 ? (
        <span className="st-card-rating" aria-label={`Rated ${Number(feedback.rating_average).toFixed(1)} out of 5 by ${count} ${count === 1 ? 'person' : 'people'}`}>
          <StarFilled width={11} height={11} aria-hidden="true" />{Number(feedback.rating_average).toFixed(1)}
          {showRatingCount ? ` (${count})` : null}
        </span>
      ) : null}
      {installsLabel(item) ? <span className="st-card-installs">{installsLabel(item)}</span> : null}
      {state === 'installed' ? <span className="st-card-installed">Installed</span>
        : <span className="st-card-publisher">{publisher || catalogPublisher(item)}</span>}
    </div>
  )
}

// Update-check reports version labels but not the candidate commit or access
// diff. Public branch history is a hint, not part of the approval contract.
function UpdateSummary({ item, lifecycle, check, token, readHistory, stateNote }) {
  const from = lifecycle.installedVersion || check?.localVersion
  const to = check?.upstreamVersion
  // Pending conflict/replay receipts point to the offered commit, not the
  // installed base. Don't use that revision as the start of a history read.
  const since = check?.installedSourceRevision || lifecycle.installedApp?.upstream_commit
  const revision = check?.candidateSourceDigest || check?.checkedAt || to || ''
  const canRead = readHistory && item.manifest_url && since
    && (!check?.pendingUpdateState || check.pendingUpdateState === 'none')
  const key = canRead ? `${item.manifest_url}|${since}|${revision}` : null
  const [history, setHistory] = useState(null)
  useEffect(() => {
    if (!key) return undefined
    let live = true
    fetchRecentChanges({ manifestUrl: item.manifest_url, sinceCommit: since, cacheRevision: revision, token, limit: 1 })
      .then(result => { if (live) setHistory({ key, change: result?.items?.[0]?.text, sourceDate: result?.sourceDate }) })
    return () => { live = false }
  }, [key, item.manifest_url, since, revision, token])
  const current = key && history?.key === key ? history : null
  return <LibraryUpdateInfo from={from} to={to} sourceDate={current?.sourceDate}
    note={stateNote || current?.change || ''}
    accessChange={lifecycle.key === 'conflict' ? null : check?.accessChange}
    showAccess={lifecycle.key !== 'conflict'} />
}
