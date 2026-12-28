import { useCallback, useEffect, useState } from 'react'
import { STORE_SELF } from '../constants.js'
import { createConflictResolverChat, fetchReleaseNotes, fetchUpdateCheck, installApp, loadUpdateCandidatePreview } from '../api.js'
import { accessRowsUnchanged, capabilityDiffNeedsReview, hasAccessRows, historyRestartOf, MISSING_ACCESS_ROWS } from '../domain.js'
import { HISTORY_RESTART_CODE } from '../update-batch.js'
import { NEEDS_NEWER_MOBIUS, mismatchCode } from '../compatibility.js'

// The Store's own update. The store is bootstrapped separately from its
// catalog grid, so it checks for its OWN updates here: preview the published
// candidate commit, compare it with this app's recorded upstream source, and
// install that exact commit. The version remains a human label only.
//
// Library treats it like any other app: a row in Updates that counts toward
// Update all and asks about its access in place. It installs last, because
// installing it reloads the Store. `fixing`: Möbius is already fitting
// it around the owner's changes; `onFixing` reports that it started,
// `onCheck` every answer read about it.
export function useSelfUpdate({ appId, token, libraryUpdates = null, readLibraryNotes = false, fixing = false, onFixing, onCheck }) {
  const [review, setReview] = useState(null)
  const [reviewLoading, setReviewLoading] = useState(true)
  // Why this Möbius cannot run the new version, when that is what stopped the preview.
  const [previewRefusal, setPreviewRefusal] = useState(null)
  const [updateCheck, setUpdateCheck] = useState(null)
  const [initialCheckSettled, setInitialCheckSettled] = useState(false)
  const [phase, setPhase] = useState('idle')   // idle | updating | resolving | done | error
  const [msg, setMsg] = useState('')
  const [notes, setNotes] = useState({ status: 'idle', items: [], releasedAt: '' })
  const needsResolution = updateCheck?.pendingUpdateState === 'needs_resolution'

  // A transient unknown check must not erase a known conflict.
  const applyCheck = check => {
    onCheck?.(check)
    setUpdateCheck(current => check.pendingUpdateState === 'unknown' && current?.pendingUpdateState === 'needs_resolution'
      ? current : check)
  }
  // The Store's own update counts in the sidebar too: every check of it is
  // read under a generation claimed first, and what the Store sees its own
  // update do is recorded as it happens (library-updates.js).
  const recheck = useCallback(async (isCancelled = null) => {
    const generation = libraryUpdates ? await libraryUpdates.claim() : null
    const check = await fetchUpdateCheck(appId, token, STORE_SELF.manifest_url)
    if (check && !isCancelled?.()) applyCheck(check)
    void libraryUpdates?.record(generation, { checks: { [appId]: check } })
    return check
  }, [appId, token, libraryUpdates])
  const confirmSelf = check => { void libraryUpdates?.confirm({ [appId]: check }) }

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
      // A failed preview never blocks the grid.
      .catch(error => { if (!cancelled) setPreviewRefusal(mismatchCode(error?.code)) })
      .finally(() => { if (!cancelled) setReviewLoading(false) })
    recheck(() => cancelled)
      .finally(() => { if (!cancelled) setInitialCheckSettled(true) })
    return () => { cancelled = true }
  }, [appId, token, recheck])

  // While a conflict is showing, re-check on focus so it clears once it is
  // resolved. A check with a pending receipt only reads that receipt (no
  // upstream fetch), and nothing is re-checked when no conflict is showing.
  useEffect(() => {
    if (!needsResolution) return
    let cancelled = false
    const onFocus = () => recheck(() => cancelled)
    window.addEventListener('focus', onFocus)
    return () => { cancelled = true; window.removeEventListener('focus', onFocus) }
  }, [recheck, needsResolution])

  // Read notes for Library Updates, never just because the owner opened
  // Browse.
  const upstreamCommit = review?.candidate?.upstream_commit || null
  const installedRevision = updateCheck?.installedSourceRevision || null
  const notesKey = upstreamCommit && installedRevision && upstreamCommit !== installedRevision
    && !needsResolution && (!updateCheck?.pendingUpdateState || updateCheck.pendingUpdateState === 'none')
    ? `${installedRevision}|${upstreamCommit}` : null
  const showNotes = readLibraryNotes && updateCheck?.available === true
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
  // Without its exact commit, source and contract there is nothing to install.
  const reviewUnavailable = !(review?.preview?.capability_digest && review.candidate?.source_digest && upstreamCommit)
  const accessRowsMissing = review?.preview ? !hasAccessRows(review.preview) : false
  // One fail-closed reading of the exact candidate the Store would install.
  // Same access needs a contract and access rows that both match what is
  // installed, and an update check that names the same candidate and reports
  // no change.
  const accessDiff = review?.preview?.capability_diff
  const accessDiffers = capabilityDiffNeedsReview(accessDiff) || !accessRowsUnchanged(review?.preview)
    || ['added', 'removed', 'changed'].some(key => accessDiff?.[key]?.length > 0)
  const checkedAccess = updateCheck?.accessChange
  const checkedCandidate = updateCheck?.candidateSourceDigest
  const keepsAccess = !reviewUnavailable && !accessDiffers && (!checkedAccess || checkedAccess === 'unchanged')
    && (!checkedCandidate || checkedCandidate === review.candidate.source_digest)
  const previewVerified = !accessRowsMissing && accessDiff?.unknown_previous === false
  const accessChange = keepsAccess ? 'unchanged'
    : checkedAccess === 'widens' || (previewVerified && accessDiff.widens === true) ? 'widens'
      : checkedAccess === 'changed' || (previewVerified && accessDiffers) ? 'changed'
        : undefined
  // The publisher started the Store's code over: only an explicit yes installs it.
  const historyRestart = historyRestartOf(review?.candidate?.history_restart)
  // A newer Möbius finds the mismatch while checking and offers no update; an
  // older one offers it, and only the preview is refused.
  const refusal = mismatchCode(updateCheck?.candidateRejected?.code) || previewRefusal
  const waitsForMobius = updateCheck?.candidateRejected?.code === NEEDS_NEWER_MOBIUS
  const kind = phase === 'done' ? 'done' : needsResolution ? 'conflict' : hasUpdate || waitsForMobius ? 'update' : null

  // Möbius fits the update around the owner's own changes in the background.
  const resolve = async () => {
    setPhase('resolving'); setMsg('')
    try {
      const resolver = await createConflictResolverChat(appId, 'preserve_local', token)
      onFixing?.(resolver.chat_id)
    } catch (e) {
      setMsg(e.message || 'Möbius could not start on this update.')
    } finally {
      setPhase('idle')
    }
  }

  const retryReview = async () => {
    if (reviewLoading) return
    setReviewLoading(true)
    try {
      const candidate = await loadUpdateCandidatePreview(appId, STORE_SELF.manifest_url, token)
      setReview({ status: 'ready', preview: candidate.capability_preview, candidate, error: '' })
      setPreviewRefusal(null)
    } catch (error) {
      setPreviewRefusal(mismatchCode(error?.code))
      // The update remains visible, but can’t be confirmed without a preview.
    } finally {
      setReviewLoading(false)
    }
  }

  // Installs exactly the candidate that was checked for the owner.
  const install = async ({ acceptHistoryRestart = false } = {}) => {
    if (kind !== 'update' || reviewUnavailable || accessRowsMissing || !['idle', 'error'].includes(phase)) return
    if (historyRestart && !acceptHistoryRestart) return
    setPhase('updating'); setMsg('')
    try {
      const result = await installApp({
        manifest_url: STORE_SELF.manifest_url,
        token,
        reviewed_capability_digest: review.preview.capability_digest,
        reviewed_source_digest: review.candidate.source_digest,
        update_app_id: review.candidate.app_id,
        reviewed_upstream_commit: review.candidate.upstream_commit,
        accept_history_restart: !!historyRestart,
      })
      if (result.mode === 'conflict') {
        setUpdateCheck(current => ({
          ...current, available: true, pendingUpdateState: 'needs_resolution',
          upstreamVersion: latest?.version || review.candidate.upstream_version || null,
        }))
        confirmSelf({ available: true, pendingUpdateState: 'needs_resolution' })
        await resolve()
        return
      }
      confirmSelf({ available: false, pendingUpdateState: 'none' })
      setPhase('done')
    } catch (e) {
      if (e?.code === 'capability_changed' || e?.code === HISTORY_RESTART_CODE) {
        const accessChanged = e.code === 'capability_changed'
        let next = {
          status: 'refused', preview: accessChanged ? e.preview : review.preview, error: '',
          candidate: accessChanged ? review.candidate : { ...review.candidate, history_restart: e.detail?.history_restart || {} },
        }
        try {
          const candidate = await loadUpdateCandidatePreview(appId, STORE_SELF.manifest_url, token)
          next = { status: 'refused', preview: candidate.capability_preview, candidate, error: '' }
        } catch {}
        setReview(next)
        setPhase('error')
        setMsg(accessChanged ? 'Its access changed after you looked at it, so nothing was installed. Try again to see the new request.'
          : 'This version doesn’t continue from the one you have, so nothing was installed. Try again to decide.')
        return
      }
      setPhase('error'); setMsg(e.message || String(e))
    }
  }

  // Forget a failed attempt, so the update can be reviewed again.
  const reset = () => { if (phase === 'error') { setPhase('idle'); setMsg('') } }

  return {
    kind, phase, msg, review,
    // From the tap on, not from when the chat answers.
    fixing: fixing || phase === 'resolving',
    // A pending conflict belongs to its receipt's version, which can be older
    // than the newest published release.
    releaseName: needsResolution ? updateCheck.upstreamVersion : releaseName,
    initialCheckSettled, accessChange, historyRestart,
    accessRowsMissing, reviewLoading, reviewUnavailable, refusal, retryReview,
    // Counted with the other Library updates while it still needs a tap.
    pending: kind === 'update' || kind === 'conflict', current: phase === 'done' || updateCheck?.available === false,
    notes: notesKey && notes.key === notesKey ? notes : {
      status: notesKey ? (showNotes ? 'loading' : 'idle') : 'error', items: [], releasedAt: '',
    },
    install, reset, resolve, recheck,
  }
}

// The Store's update as one more entry of an update review. `step` is the owner's
// progress through it: { decision, confirmed, newHistory }. `newHistory`: they
// accepted a release that started its code over.
export function selfUpdateEntry(self, appId, step) {
  const entry = {
    store: true,
    item: { id: 'store', name: 'App Store' },
    prepared: {
      installedApp: { id: appId },
      item: { manifest_url: STORE_SELF.manifest_url },
      preview: { ...self.review?.candidate, upstream_version: self.releaseName },
      capabilityReview: self.review,
    },
    decision: step.decision,
    // The update check may know of wider access the preview does not show.
    widens: self.accessChange === 'widens',
    error: '',
  }
  if (self.kind === 'done') return { ...entry, status: 'updated' }
  if (self.kind === 'conflict') return { ...entry, status: 'conflict', error: self.msg, resolver: self.fixing ? {} : null }
  if (self.phase === 'updating') return { ...entry, status: 'applying' }
  if (self.phase === 'error') return { ...entry, status: 'failed', error: self.msg, retryable: true }
  if (self.reviewLoading) return { ...entry, status: 'checking' }
  if (self.reviewUnavailable || self.accessRowsMissing) {
    return { ...entry, status: 'failed', error: self.accessRowsMissing ? MISSING_ACCESS_ROWS : 'The update could not be checked.', errorCode: self.refusal, retryable: true }
  }
  if (self.historyRestart && !step.newHistory) return { ...entry, status: 'history_restart', historyRestart: self.historyRestart }
  return { ...entry, status: step.confirmed ? 'queued' : 'ready' }
}

// The Store's own step as a review, which its row shows like any other app's.
export function selfReview(self, appId, step) {
  if (!step) return null
  const entry = selfUpdateEntry(self, appId, step)
  const phase = entry.status === 'checking' ? 'checking' : ['queued', 'applying'].includes(entry.status) ? 'applying' : 'review'
  return { phase, entries: [entry], error: '' }
}
