import { useCallback, useEffect, useRef, useState } from 'react'
import { RowMenu } from './CatalogCard.jsx'
import { Check, X } from '@openai/apps-sdk-ui/components/Icon'
import { STORE_SELF } from '../constants.js'
import { createConflictResolverChat, fetchReleaseNotes, fetchUpdateCheck, installApp, loadUpdateCandidatePreview, openChat } from '../api.js'
import { accessRowsUnchanged, capabilityDiffNeedsReview, hasAccessRows, historyRestartOf, MISSING_ACCESS_ROWS, shortDate } from '../domain.js'
import { useSheetFocus } from './sheetFocus.js'
import { CapabilityContract } from './CapabilityContract.jsx'
import { UpdateAgentChooser } from './UpdateReviewModal.jsx'
import { ProgressFill } from './ProgressFill.jsx'
import { LibraryUpdateInfo } from './LibraryUpdateInfo.jsx'

// The Store's own update. The store is bootstrapped separately from its
// catalog grid, so it checks for its OWN updates here: preview the published
// candidate commit, compare it with this app's recorded upstream source, and
// install that exact commit. The version remains a human label only.
//
// It shows as an ordinary row in Library (Updates, or Needs you for a
// conflict) and counts toward Update all. Nothing shows while the Store is
// current or the check fails. The row's Update and its What's new open the
// update sheet with the release details (version, date, changes, access); the
// sheet's Update installs. Update all treats the Store like any other app: a
// verified release with the same access installs without the sheet. Library
// Updates may ask for the notes up front.
export function useSelfUpdate({ appId, token, libraryUpdates = null, readLibraryNotes = false }) {
  const [review, setReview] = useState(null)
  const [showReview, setShowReview] = useState(false)
  const [reviewLoading, setReviewLoading] = useState(true)
  const [updateCheck, setUpdateCheck] = useState(null)
  const [initialCheckSettled, setInitialCheckSettled] = useState(false)
  const [phase, setPhase] = useState('idle')   // idle | updating | resolving | done | error
  const [msg, setMsg] = useState('')
  const [resolverChatId, setResolverChatId] = useState(null)
  const [choosingAgent, setChoosingAgent] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [notes, setNotes] = useState({ status: 'idle', items: [], releasedAt: '' })
  const needsResolution = updateCheck?.pendingUpdateState === 'needs_resolution'

  // A transient unknown check must not erase a known conflict; a confirmed
  // non-conflict state clears it and forgets the resolver chat.
  const applyCheck = check => {
    setUpdateCheck(current => check.pendingUpdateState === 'unknown' && current?.pendingUpdateState === 'needs_resolution'
      ? current : check)
    if (check.pendingUpdateState !== 'needs_resolution' && check.pendingUpdateState !== 'unknown') {
      setResolverChatId(null)
    }
  }

  // The Store's own update counts in the sidebar too: every check of it is
  // read under a generation claimed first, and what the Store sees its own
  // update do is recorded as it happens (library-updates.js).
  const checkSelf = isCancelled => (libraryUpdates ? libraryUpdates.claim() : Promise.resolve(null))
    .then(generation => fetchUpdateCheck(appId, token, STORE_SELF.manifest_url).then(check => {
      if (!isCancelled() && check) applyCheck(check)
      void libraryUpdates?.record(generation, { checks: { [appId]: check } })
    }))
  const confirmSelf = check => { void libraryUpdates?.confirm({ [appId]: check }) }

  // Settling waits only for the bounded check: the preview has no deadline.
  // Until the preview answers, the Store never counts as same access.
  useEffect(() => {
    let cancelled = false
    setInitialCheckSettled(false)
    loadUpdateCandidatePreview(appId, STORE_SELF.manifest_url, token)
      .then(candidate => {
        if (!cancelled) {
          setReview({
            status: 'ready', preview: candidate.capability_preview, candidate, error: '',
          })
        }
      })
      .catch(() => {})   // a failed preview never blocks the grid
      .finally(() => { if (!cancelled) setReviewLoading(false) })
    checkSelf(() => cancelled)
      .finally(() => { if (!cancelled) setInitialCheckSettled(true) })
    return () => { cancelled = true }
  }, [appId, token, libraryUpdates])

  // While a conflict is showing, re-check on focus so it clears once it is
  // resolved. A check with a pending receipt only reads that receipt (no
  // upstream fetch), and nothing is re-checked when no conflict is showing.
  useEffect(() => {
    if (!needsResolution) return
    let cancelled = false
    const recheck = () => checkSelf(() => cancelled)
    window.addEventListener('focus', recheck)
    return () => { cancelled = true; window.removeEventListener('focus', recheck) }
  }, [appId, token, needsResolution, libraryUpdates])

  // Read notes on demand for the sheet or Library Updates, never just
  // because the owner opened Browse.
  const upstreamCommit = review?.candidate?.upstream_commit || null
  const installedRevision = updateCheck?.installedSourceRevision || null
  const notesKey = upstreamCommit && installedRevision && upstreamCommit !== installedRevision
    && !needsResolution && (!updateCheck?.pendingUpdateState || updateCheck.pendingUpdateState === 'none')
    ? `${installedRevision}|${upstreamCommit}` : null
  const showNotes = panelOpen || (readLibraryNotes && updateCheck?.available === true)
  useEffect(() => {
    if (!showNotes || !notesKey || notes.key === notesKey) return
    let live = true
    fetchReleaseNotes({ manifestUrl: STORE_SELF.manifest_url, fromCommit: installedRevision, toCommit: upstreamCommit, token })
      .then(result => {
        if (live) setNotes({ key: notesKey, status: result ? 'ready' : 'error', items: result?.notes || [], releasedAt: result?.releasedAt || '' })
      })
    return () => { live = false }
  }, [showNotes, notesKey, notes.key, upstreamCommit, installedRevision, token])

  const latest = review?.preview?.manifest
  const hasUpdate = updateCheck?.available === true
  const releaseName = latest?.version || updateCheck?.upstreamVersion
  const installedVersion = updateCheck?.localVersion
  const reviewUnavailable = !review?.preview
  // A pending conflict belongs to its receipt's version, which can be older
  // than the newest published release.
  const conflictVersion = updateCheck?.upstreamVersion
  const accessDiff = review?.preview?.capability_diff
  const accessRowsMissing = review?.preview ? !hasAccessRows(review.preview) : false
  const accessChanged = ['added', 'removed', 'changed'].some(key => accessDiff?.[key]?.length > 0)
  const needsAccessReview = capabilityDiffNeedsReview(accessDiff) || accessChanged || !accessRowsUnchanged(review?.preview)
  const kind = phase === 'done' ? 'done' : needsResolution ? 'conflict' : hasUpdate ? 'update' : null
  // One fail-closed reading of the exact candidate the Store would install.
  // It places the Store's Library row, counts it in the same-access shortcut
  // and decides whether Update all installs it without the sheet, so those
  // never disagree. Same access needs a pinned candidate whose contract and
  // access rows both match what is installed, and an update check that names
  // the same candidate and does not report a change.
  const candidatePinned = !!(upstreamCommit && review.candidate.source_digest && review.preview?.capability_digest)
  const checkedAccess = updateCheck?.accessChange
  const checkedCandidate = updateCheck?.candidateSourceDigest
  const keepsAccess = candidatePinned && !needsAccessReview && (!checkedAccess || checkedAccess === 'unchanged')
    && (!checkedCandidate || checkedCandidate === review.candidate.source_digest)
  const previewVerified = !accessRowsMissing && accessDiff?.unknown_previous === false
  const accessChange = keepsAccess ? 'unchanged'
    : checkedAccess === 'widens' || (previewVerified && accessDiff.widens === true) ? 'widens'
      : checkedAccess === 'changed' || (previewVerified && needsAccessReview) ? 'changed'
        : undefined

  // The owner chooses the agent first; the chooser calls back with it.
  const resolve = async (agent = null) => {
    if (resolverChatId) return openChat(resolverChatId)
    if (!agent) { setChoosingAgent(true); return }
    setPhase('resolving'); setMsg('')
    try {
      const resolver = await createConflictResolverChat(appId, 'preserve_local', token, agent)
      setResolverChatId(resolver.chat_id)
      setPhase('idle')
      openChat(resolver.chat_id)
    } catch (e) {
      setPhase('idle')
      setMsg(e.message || 'The resolver agent could not start.')
      setPanelOpen(true)
    }
  }

  // The sheet shows the access contract whenever it needs reviewing, so
  // opening it counts as the review.
  const openPanel = () => { setPanelOpen(true); if (needsAccessReview) setShowReview(true) }

  const retryReview = async () => {
    if (reviewLoading) return
    setReviewLoading(true)
    try {
      const candidate = await loadUpdateCandidatePreview(appId, STORE_SELF.manifest_url, token)
      setReview({ status: 'ready', preview: candidate.capability_preview, candidate, error: '' })
    } catch {
      // The update remains visible, but can’t be confirmed without a preview.
    } finally {
      setReviewLoading(false)
    }
  }

  // A verified release whose access stays the same needs no review, as in
  // Update all's batch for every other app. A restarted history is the
  // owner's decision, there and here.
  const installsWithoutReview = kind === 'update' && ['idle', 'error'].includes(phase) && accessChange === 'unchanged'
    && !historyRestartOf(review.candidate.history_restart)
  // What Update all would do with the Store now. A review that is confirmed
  // keeps this, so the Store later does what the owner was shown: install
  // this exact candidate, or open the sheet.
  const updateAllAction = installsWithoutReview
    ? { action: 'install', candidate: `${upstreamCommit}:${review.candidate.source_digest}:${review.preview.capability_digest}` }
    : { action: 'review', candidate: null }

  // The row's Update is reviewed in the sheet first; the press inside the
  // sheet installs the reviewed contract.
  const update = async () => {
    if (!panelOpen || (needsAccessReview && !showReview)) {
      openPanel()
      return
    }
    // Without a verified preview there is no exact candidate to install.
    if (reviewUnavailable || accessRowsMissing) return
    await install()
  }

  // Update all: install the same-access release the owner confirmed. A
  // confirmed review, or a candidate that changed or lost its same access
  // since, opens the sheet instead.
  const updateWithAll = async confirmed => {
    if (kind !== 'update') return
    if (confirmed.action !== 'install' || confirmed.candidate !== updateAllAction.candidate) { openPanel(); return }
    await install()
  }

  const install = async () => {
    setPhase('updating'); setMsg('')
    try {
      const result = await installApp({
        manifest_url: STORE_SELF.manifest_url,
        token,
        reviewed_capability_digest: review.preview.capability_digest,
        reviewed_source_digest: review.candidate.source_digest,
        update_app_id: review.candidate.app_id,
        reviewed_upstream_commit: review.candidate.upstream_commit,
      })
      if (result.mode === 'conflict') {
        setUpdateCheck(current => ({
          ...current, available: true, pendingUpdateState: 'needs_resolution',
          upstreamVersion: latest?.version || review.candidate.upstream_version || null,
        }))
        confirmSelf({ available: true, pendingUpdateState: 'needs_resolution' })
        setPhase('idle')
        return
      }
      confirmSelf({ available: false, pendingUpdateState: 'none' })
      setPhase('done')
    } catch (e) {
      if (e?.code === 'capability_changed') {
        let next = { status: 'refused', preview: e.preview, candidate: review.candidate, error: '' }
        try {
          const candidate = await loadUpdateCandidatePreview(appId, STORE_SELF.manifest_url, token)
          next = { status: 'refused', preview: candidate.capability_preview, candidate, error: '' }
        } catch {}
        setReview(next)
        setShowReview(true)
        setPanelOpen(true)
        setPhase('error')
        setMsg('Access changed after review. Review the current contract and click Update again.')
        return
      }
      setPhase('error'); setMsg(e.message || String(e))
      setPanelOpen(true)
    }
  }

  return {
    kind, phase, msg, review, releaseName, installedVersion, conflictVersion, resolverChatId,
    initialCheckSettled, accessChange,
    needsAccessReview, accessChanged, accessRowsMissing, showReview, reviewLoading, reviewUnavailable, retryReview,
    previousAccessUnrecorded: accessDiff?.unknown_previous === true,
    // Counted with the other Library updates while it still needs a tap.
    pending: kind === 'update' || kind === 'conflict',
    notes: notesKey && notes.key === notesKey ? notes : {
      status: notesKey ? (showNotes ? 'loading' : 'idle') : 'error', items: [], releasedAt: '',
    },
    updateAllAction, updateWithAll,
    panelOpen, setPanelOpen, openPanel, update, resolve, choosingAgent, setChoosingAgent, token,
  }
}

// What one tap on the Library row's button does right now.
function selfAction(self) {
  if (self.kind === 'conflict') {
    const starting = self.phase === 'resolving'
    return {
      run: self.resolve, busy: false, disabled: starting,
      label: starting ? 'Starting agent…' : self.resolverChatId ? 'Open agent' : 'Fix with agent',
      ariaLabel: self.resolverChatId ? 'Open the agent fixing the App Store update' : 'Fix the App Store update with an agent',
    }
  }
  const updating = self.phase === 'updating'
  const reviewFirst = self.needsAccessReview && !self.showReview
  return {
    run: self.update, busy: updating,
    // Inside the sheet the button installs, so it needs a verified preview;
    // on the row it opens the sheet, where Retry review lives.
    disabled: updating || self.accessRowsMissing || (self.panelOpen && self.reviewUnavailable),
    label: reviewFirst ? 'Review access' : 'Update',
    ariaLabel: updating ? 'Updating App Store' : reviewFirst ? 'Review App Store access' : 'Update App Store',
  }
}

function SelfAction({ self, className }) {
  const action = selfAction(self)
  const conflict = self.kind === 'conflict'
  const opensAgent = conflict && self.resolverChatId
  return (
    <button type="button" className={className || (opensAgent ? 'st-btn st-btn-secondary st-btn-util' : 'st-btn st-btn-primary st-lib-action')}
      disabled={action.disabled} onClick={() => action.run()} aria-label={action.ariaLabel}>
      {conflict ? action.label : <ProgressFill busy={action.busy} label="Updating">{action.label}</ProgressFill>}
    </button>
  )
}

// The same list row every other app uses in Library.
export function SelfUpdateRow({ self, appId }) {
  if (!self.pending) return null
  const conflict = self.kind === 'conflict'
  return (
    <div className={`st-card is-list ${conflict ? 'is-conflict' : 'is-update'} st-selfupd-row`}
      data-library-item="store" tabIndex={-1}>
      <div className="st-icon-slot"><div className="st-icon-wrap">
        <img className="st-icon-img" src={`/api/apps/${appId}/icon?size=128`} alt="" />
      </div></div>
      <span className="st-card-open">App Store</span>
      <div className="st-card-byline"><span className="st-card-publisher">mobius-os</span></div>
      <LibraryUpdateInfo
        from={self.installedVersion}
        to={conflict ? self.conflictVersion : self.releaseName}
        sourceDate={conflict ? undefined : self.notes.releasedAt}
        note={conflict ? 'Your edits are safe. An update is waiting.'
          : self.phase === 'updating' ? 'Updating' : self.notes.items[0]}
        accessChange={self.accessChange}
        showAccess={!conflict}
      />
      <div className="st-card-status-row">
        <SelfAction self={self} />
        {/* Every Library row carries the same menu, so actions share one column. */}
        <RowMenu name="App Store" items={[{ label: "What's new", ariaLabel: "What's new in the App Store update", run: self.openPanel }]} />
      </div>
      {self.msg ? <div className="st-card-inline-error" role="alert">{self.msg}</div> : null}
    </div>
  )
}

// The update popup: the Store's own release, laid out like an app page in
// miniature and centred on every screen. Rendered once at the Store root so
// its scrim covers the app; updating happens inside it.
export function SelfUpdateSheet({ self, appId }) {
  const { panelOpen, setPanelOpen } = self
  const close = useCallback(() => setPanelOpen(false), [setPanelOpen])
  // The agent chooser for a conflict belongs to the shared state, so it opens
  // from the Library row as well as from the sheet.
  const chooser = self.choosingAgent ? (
    <UpdateAgentChooser token={self.token} title="Resolve App Store update"
      onStart={self.resolve} onCancel={() => self.setChoosingAgent(false)} />
  ) : null
  // The chooser replaces the sheet while it is open, so its own focus and
  // Escape handling are the only ones listening.
  if (self.choosingAgent || !panelOpen || !self.kind) return chooser
  return <>{chooser}<SelfUpdateSheetBody self={self} appId={appId} close={close} /></>
}

function SelfUpdateSheetBody({ self, appId, close }) {
  const sheetRef = useRef(null)
  const busy = self.phase === 'updating' || self.phase === 'resolving'
  // Focus starts on the popup itself, so no focus ring lands on a button
  // the owner never touched; Tab still moves through its buttons.
  useSheetFocus({ sheetRef, initialRef: sheetRef, onClose: close, busy })
  const done = self.kind === 'done'
  const conflict = self.kind === 'conflict'
  const version = conflict ? self.conflictVersion : self.releaseName
  const released = shortDate(self.notes.releasedAt)
  const accessRows = self.review?.preview?.access_rows || []
  return (
    <div className="st-update-review-scrim" onClick={busy ? null : close}>
      <div className="st-update-review st-selfupd-sheet" role="dialog" aria-modal="true" aria-labelledby="st-selfupd-title"
           ref={sheetRef} tabIndex={-1} onClick={e => e.stopPropagation()}>
        <div className="st-update-review-head">
          <h2 className="st-update-review-title" id="st-selfupd-title">{done ? 'Update complete' : 'Review update'}</h2>
          <button type="button" className="st-update-review-close" onClick={close} disabled={busy} aria-label="Close">
            <X width={18} height={18} aria-hidden="true" />
          </button>
        </div>
        <div className="st-update-review-body">
          <section className="st-update-review-section">
            <div className="st-update-app-line">
              <img className="st-update-app-icon" src={`/api/apps/${appId}/icon?size=128`} alt="" />
              <div><h3>App Store</h3>
                <span className="st-update-version">{done ? (self.releaseName ? `You're on version ${self.releaseName}` : 'Update installed') : `${version ? `Version ${version}` : 'New version unknown'} · mobius-os`}</span>
              </div>
            </div>
            {done ? (
              <p className="st-update-review-notice is-success" role="status">
                The update is installed. The Store reloads by itself.
              </p>
            ) : (
              <>
                <dl className="st-update-facts">
                  {released ? <div className="st-update-fact"><dt>Released</dt><dd>{released}</dd></div> : null}
                  <div className="st-update-fact"><dt>Access</dt>
                    {conflict ? <dd>Needs a decision</dd>
                      : self.reviewUnavailable || self.accessRowsMissing ? <dd>Unavailable</dd>
                        : self.needsAccessReview ? <dd>Review changes below</dd>
                          : <dd className="st-update-access-ok"><Check width={16} height={16} aria-hidden="true" /> Same as now — no new access</dd>}
                  </div>
                </dl>
                {conflict ? (
                  <p className="st-update-review-notice">The update overlaps your changes. Your current version keeps working while Möbius combines the two.</p>
                ) : self.reviewUnavailable ? (
                  <div className="st-update-review-notice">
                    {self.reviewLoading ? <p role="status">Checking update access…</p> : (
                      <>
                        <p>The update could not be verified. Try again before confirming.</p>
                        <button type="button" className="st-btn st-btn-secondary" onClick={self.retryReview}>Retry review</button>
                      </>
                    )}
                  </div>
                ) : self.accessRowsMissing ? (
                  <p className="st-update-review-notice">{MISSING_ACCESS_ROWS}</p>
                ) : self.needsAccessReview ? (
                  <div className="st-update-access-detail">
                    <p>{self.previousAccessUnrecorded
                      ? 'Möbius has no earlier access record for the Store. Review the current access before confirming.'
                      : 'This update changes what the App Store can access. Review the changes, then update.'}</p>
                    <CapabilityContract review={self.review} isInstalled updateReview />
                  </div>
                ) : accessRows.length ? (
                  <div className="st-selfupd-chips">{accessRows.map(row => <span key={row.id || row.title}>{row.title}</span>)}</div>
                ) : null}
                <div className="st-selfupd-notes">
                  <h4>What's new</h4>
                  {self.notes.status === 'loading' ? (
                    <p role="status">Reading the change list…</p>
                  ) : self.notes.items.length ? (
                    <ul className="st-selfupd-list">
                      {self.notes.items.map((line, index) => <li key={index}>{line}</li>)}
                    </ul>
                  ) : (
                    <p>{self.notes.status === 'error' ? 'Release notes are unavailable.' : 'No notes for this release.'}</p>
                  )}
                </div>
                {self.msg ? <p className="st-update-review-notice is-error" role="alert">{self.msg}</p> : null}
              </>
            )}
          </section>
        </div>
        <div className="st-update-review-actions">
          {!done && self.kind === 'update' ? (
            <button type="button" className="st-btn st-btn-ghost" onClick={close} disabled={busy}>Later</button>
          ) : null}
          {done ? (
            <button type="button" className="st-btn st-btn-primary" onClick={close}>Done</button>
          ) : (
            <SelfAction self={self} className={`st-btn ${conflict ? 'st-btn-secondary' : 'st-btn-primary'}`} />
          )}
        </div>
      </div>
    </div>
  )
}
