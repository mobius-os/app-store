import { useCallback, useEffect, useState } from 'react'
import { STORE_SELF } from '../constants.js'
import { createConflictResolverChat, fetchReleaseNotes, fetchUpdateCheck, installApp, loadUpdateCandidatePreview } from '../api.js'
import { hasAccessRows, MISSING_ACCESS_ROWS } from '../domain.js'

// The Store's own update. The store is bootstrapped separately from its
// catalog grid, so it checks for its OWN updates here: preview the published
// candidate commit, compare it with this app's recorded upstream source, and
// install that exact commit. The version remains a human label only.
//
// Library treats it like any other app: a row in Updates that counts toward Update all, and one icon in UpdateFlow, where
// its access is asked about and its update confirmed. It installs last,
// because installing it reloads the Store. `fixing`: Möbius is already fitting
// it around the owner's changes; `onFixing` reports that it started,
// `onCheck` every answer read about it.
export function useSelfUpdate({ appId, token, libraryUpdates = null, readLibraryNotes = false, fixing = false, onFixing, onCheck }) {
  const [review, setReview] = useState(null)
  const [reviewLoading, setReviewLoading] = useState(true)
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
      .catch(() => {})   // a failed preview never blocks the grid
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
  const reviewUnavailable = !review?.preview
  const accessRowsMissing = review?.preview ? !hasAccessRows(review.preview) : false
  const kind = phase === 'done' ? 'done' : needsResolution ? 'conflict' : hasUpdate ? 'update' : null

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
    } catch {
      // The update remains visible, but can’t be confirmed without a preview.
    } finally {
      setReviewLoading(false)
    }
  }

  // Installs exactly the candidate the owner reviewed in UpdateFlow.
  const install = async () => {
    if (kind !== 'update' || reviewUnavailable || accessRowsMissing || !['idle', 'error'].includes(phase)) return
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
        await resolve()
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
        setPhase('error')
        setMsg('Its access changed after you looked at it, so nothing was installed. Try again to see the new request.')
        return
      }
      setPhase('error'); setMsg(e.message || String(e))
    }
  }

  // Forget a failed attempt, so the update can be reviewed again.
  const reset = () => { if (phase === 'error') { setPhase('idle'); setMsg('') } }

  return {
    kind, phase, msg, review, fixing,
    // A pending conflict belongs to its receipt's version, which can be older
    // than the newest published release.
    releaseName: needsResolution ? updateCheck.upstreamVersion : releaseName,
    initialCheckSettled, accessChange: updateCheck?.accessChange,
    accessRowsMissing, reviewLoading, reviewUnavailable, retryReview,
    // Counted with the other Library updates while it still needs a tap.
    pending: kind === 'update' || kind === 'conflict',
    notes: notesKey && notes.key === notesKey ? notes : {
      status: notesKey ? (showNotes ? 'loading' : 'idle') : 'error', items: [], releasedAt: '',
    },
    install, reset, resolve, recheck,
  }
}

// The Store's update as one more app in UpdateFlow. `step` is the owner's
// progress through it: { decision, confirmed }.
export function selfUpdateEntry(self, appId, step) {
  const entry = {
    store: true,
    item: { id: 'store', name: 'App Store' },
    prepared: {
      installedApp: { id: appId },
      preview: { ...self.review?.candidate, upstream_version: self.releaseName },
      capabilityReview: self.review,
    },
    notes: { items: self.notes.items, date: self.notes.releasedAt },
    decision: step.decision,
    error: '',
  }
  if (self.kind === 'done') return { ...entry, status: 'updated' }
  if (self.kind === 'conflict') return { ...entry, status: 'conflict', error: self.msg, resolver: self.fixing ? {} : null }
  if (self.phase === 'updating') return { ...entry, status: 'applying' }
  if (self.phase === 'error') return { ...entry, status: 'failed', error: self.msg, retryable: true }
  if (self.reviewLoading) return { ...entry, status: 'checking' }
  if (self.reviewUnavailable || self.accessRowsMissing) {
    return { ...entry, status: 'failed', error: self.accessRowsMissing ? MISSING_ACCESS_ROWS : 'The update could not be checked.', retryable: true }
  }
  return { ...entry, status: step.confirmed ? 'queued' : 'ready' }
}

// One review for UpdateFlow out of the server batch and the Store's own step.
export function withSelfUpdate(review, self, appId, step) {
  if (!step) return review
  const base = review || { phase: 'review', entries: [], error: '' }
  const entry = selfUpdateEntry(self, appId, step)
  const problems = base.entries.some(item => item.status === 'conflict' || item.status === 'failed')
  const phase = base.phase !== 'review' ? base.phase
    : self.phase === 'resolving' ? 'resolving'
    : entry.status === 'checking' ? 'checking'
      : entry.status === 'applying' || (entry.status === 'queued' && !base.error && !problems) ? 'applying' : 'review'
  return { ...base, phase, entries: [...base.entries, entry] }
}
