import { accessRowsAskMore, capabilityDiffNeedsReview, hasAccessRows, historyRestartOf } from './domain.js'
import { sleep } from './sleep.js'

// Reviewed "Update all" runs on the server. The Store checks every candidate,
// the owner confirms one exact set of reviewed commits, and the platform's
// update-batch owner applies them (POST /api/apps/update-batches). Closing the
// Store never cancels accepted work; reopening reads its durable progress.

// Candidate checks are read-only and may overlap.
export const UPDATE_CHECK_CONCURRENCY = 6

export async function mapWithConcurrency(items, limit, mapper) {
  const out = new Array(items.length)
  let next = 0
  await Promise.all(Array.from({ length: Math.min(Math.max(limit, 1), items.length) }, async () => {
    while (next < items.length) {
      const index = next++
      out[index] = await mapper(items[index], index)
    }
  }))
  return out
}

const ENTRY_STATUSES = new Set(['queued', 'applying', 'updated', 'conflict', 'failed'])
// A platform that predates the real `queued` state reported waiting entries
// under other names; read them as the state they describe.
const LEGACY_STATUSES = { pending: 'queued', waiting: 'queued', running: 'applying', installing: 'applying' }
export const ACTIVE_ENTRY_STATUSES = ['queued', 'applying']
export const FINISHED_ENTRY_STATUSES = ['updated', 'conflict', 'failed']

// Failures that a fresh review can get past: the server refused the reviewed
// release (it changed, or never ran), not the app itself.
const REVIEW_AGAIN_CODES = new Set(['update_not_applied', 'update_changed', 'capability_changed'])

// The release does not continue the installed history (the publisher
// rewrote it). Neither a retry nor an agent gets past that: only the owner's
// explicit acceptance does.
export const HISTORY_RESTART_CODE = 'upstream_history_restarted'

const NOT_UPDATED = 'This update could not be completed.'

// One shape for every snapshot, whichever platform produced it. Missing
// `error_code` and `retryable` read as unknown (null), never as permanent.
export function normalizeBatchSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id) return null
  const complete = raw.phase === 'complete'
  const entries = (Array.isArray(raw.entries) ? raw.entries : []).flatMap(row => {
    const appId = Number(row?.app_id)
    if (!Number.isFinite(appId)) return []
    let status = LEGACY_STATUSES[row.status] || row.status
    if (!ENTRY_STATUSES.has(status)) status = complete ? 'failed' : 'applying'
    // A complete batch has no running work, whatever an old row still says.
    if (complete && ACTIVE_ENTRY_STATUSES.includes(status)) status = 'failed'
    const error = typeof row.error === 'string' ? row.error : ''
    return [{
      app_id: appId,
      name: typeof row.name === 'string' ? row.name : '',
      status,
      version: row.version || null,
      error: status === 'failed' ? error || NOT_UPDATED : status === 'updated' ? '' : error,
      error_code: typeof row.error_code === 'string' && row.error_code ? row.error_code : null,
      retryable: typeof row.retryable === 'boolean' ? row.retryable : null,
      history_restart: historyRestartOf(row.history_restart),
      warnings: Array.isArray(row.warnings) ? row.warnings : [],
      resolver_chat_id: row.resolver_chat_id || null,
      duration_ms: Number.isFinite(row.duration_ms) ? row.duration_ms : null,
    }]
  })
  return {
    id: raw.id,
    created_at: raw.created_at || null,
    updated_at: raw.updated_at || null,
    phase: complete ? 'complete' : 'applying',
    entries,
  }
}

export function newestBatchSnapshot(current, incoming) {
  if (!current || !incoming || current.id !== incoming.id) return incoming
  // Completion is final, even on older snapshots with no ordering timestamp.
  if (current.phase === 'complete' && incoming.phase === 'applying') return current
  return current.updated_at && incoming.updated_at && current.updated_at > incoming.updated_at
    ? current : incoming
}

export function updateBatchBusy(review) {
  return review?.phase === 'applying' || review?.phase === 'submitting'
}

// "Try again" re-checks a failed app (read-only) so the owner can confirm it
// again. A permanent failure gets "Ask agent" instead. An older platform that
// does not say which applies (retryable null) offers both. A restarted
// history offers only its explicit acceptance.
export function failedEntryActions(entry) {
  if (entry?.status !== 'failed') return { retry: false, askAgent: false, acceptHistory: false }
  if (entry.errorCode === HISTORY_RESTART_CODE) return { retry: false, askAgent: false, acceptHistory: true }
  const reviewAgain = REVIEW_AGAIN_CODES.has(entry.errorCode)
  return {
    retry: entry.retryable !== false || reviewAgain,
    askAgent: entry.retryable !== true && !reviewAgain,
    acceptHistory: false,
  }
}

// An app waiting for that acceptance, offered by the check or by a refusal.
export const offersNewHistory = entry => entry?.status === 'history_restart' || failedEntryActions(entry).acceptHistory

export function wantsMoreAccess(entry) {
  const access = entry.prepared?.capabilityReview?.preview
  return entry.widens === true || capabilityDiffNeedsReview(access?.capability_diff) || accessRowsAskMore(access)
}

// A checked release that asks for more access waits for the owner's answer.
export const needsQuestion = entry => entry.status === 'ready' && !entry.decision && wantsMoreAccess(entry)

// Whether the owner can accept this entry's restarted history now: its
// reviewed release is still in hand. Without that release, accepting starts
// with a fresh check.
export function historyRestartReviewed(entry) {
  const preview = entry?.prepared?.preview
  return !!(preview?.upstream_commit && preview.source_digest && entry.prepared.item?.manifest_url
    && entry.prepared.capabilityReview?.preview?.capability_digest)
}

// One app's part of a review it may share with others: each app finishes, fails
// or goes to Möbius on its own, whatever the rest still does. `lost`: nobody
// knows yet whether the whole submission started.
export function reviewOf(review, itemId, { lost = false } = {}) {
  const entry = review?.entries.find(entry => entry.item.id === itemId)
  if (!entry) return null
  if (lost && entry.status === 'ready') return { ...review, phase: 'submitting', error: '', entries: [entry] }
  const over = updateBatchBusy(review) && (FINISHED_ENTRY_STATUSES.includes(entry.status) || entry.status === 'history_restart')
  if (!over) return { ...review, entries: [entry] }
  // Möbius gets a second chance at a blocked one when the others are done.
  const waits = entry.status === 'conflict' && !entry.resolver
  return { ...review, phase: 'review', error: '', entries: [waits ? { ...entry, handing: true } : entry] }
}

export function batchProgress(entries = []) {
  return {
    finished: entries.filter(entry => FINISHED_ENTRY_STATUSES.includes(entry.status)).length,
    active: entries.filter(entry => ACTIVE_ENTRY_STATUSES.includes(entry.status)).length,
    total: entries.length,
  }
}

// Möbius fits a blocked update around the owner's own changes in the
// background. One request covers every app it can; an app already being fixed
// keeps the work it has, and one that cannot start never holds back the rest.
export async function startFixes(ids, resolve) {
  const started = new Map()
  const failed = new Map()
  const queue = [[...new Set(ids)]]
  while (queue.length) {
    const group = queue.shift()
    try {
      const resolver = await resolve(group)
      if (!resolver?.chat_id) throw new Error('Möbius could not start on this update. Try again.')
      const named = Array.isArray(resolver.app_ids) && resolver.app_ids.length ? new Set(resolver.app_ids.map(Number)) : null
      const covered = named ? group.filter(id => named.has(Number(id))) : group
      if (!covered.length) throw new Error('Möbius is still finishing another app. Try this one again after that.')
      for (const id of covered) started.set(id, resolver)
      const rest = group.filter(id => !covered.includes(id))
      if (rest.length) queue.push(rest)
    } catch (error) {
      if (group.length > 1) queue.push(...group.map(id => [id]))
      else failed.set(group[0], error?.message || 'Möbius could not start on this update. Try again.')
    }
  }
  return { started, failed }
}

function errorFields(error, fallback) {
  const errorCode = typeof error?.code === 'string' ? error.code : null
  return {
    // A browser's own words for a lost connection say nothing to the owner.
    error: error instanceof TypeError && !error.status ? 'The connection was lost.' : error?.message || fallback,
    errorCode,
    historyRestart: errorCode === HISTORY_RESTART_CODE ? historyRestartOf(error?.detail?.history_restart) : null,
    // No HTTP status means the request never got an answer: a network
    // failure is worth trying again.
    retryable: typeof error?.retryable === 'boolean' ? error.retryable : !error?.status,
  }
}

// Statuses a gateway in front of the platform may answer while the platform
// itself did accept the batch: the outcome stays uncertain.
const GATEWAY_STATUSES = new Set([502, 504])

// One controller owns review, submission, recovered snapshots and the fixes
// that follow updates the owner asked for here. Browser teardown never cancels server-owned update work.
// `applyOne` is the fallback for a Möbius without server batches: the
// per-app reviewed update, one app at a time, while the Store stays open.
// `batchesMissing(error)` says whether this Möbius has no batch routes: with
// no error, whether that is already known; with a refused submit's error,
// whether the refusal shows it. Only then does `applyOne` run.
// `onSettled(outcome)` reports how confirmed work ended, once per
// confirmation: 'finished' (the server batch or the per-app fallback reached
// its results) or 'refused' (nothing ran). A confirmation outlives its first
// request, so a refusal that the fallback takes over, or an answer that was
// lost, settles nothing yet. `onRefused(id)` is about that one request only.
export function createUpdateBatch({ prepare, submit, read, watch, resolve, refresh, applyOne, batchesMissing, onChange, onSnapshot, onRefused, onSettled, newId, reconnectMs = 1500 }, entries = []) {
  let state = { phase: 'review', entries, error: '', batchId: null, runningBatchId: null, local: false }
  let checkController = null
  let watchController = null
  let disposed = false
  // Whether the owner asked for these updates here. Only then does a blocked
  // one get fixed without another tap; reading an old batch never starts work.
  let asked = false
  let watchedId = null
  const snapshots = new Map()
  let uncertain = false
  // Blocked apps on their way to Möbius, the chats it started for them here,
  // and the ones it already finished. The server's running snapshots say none
  // of this, so they never take it back.
  const handing = new Set()
  const handed = new Map()
  const landed = new Set()
  // Asked once while the batch still runs; its end is the second chance.
  const tried = new Set()
  const emit = patch => {
    state = { ...state, ...patch }
    if (!disposed) onChange?.(state)
  }
  const hasReady = () => state.entries.some(entry => entry.status === 'ready' && entry.decision !== 'skipped')
  const idle = () => !disposed && state.phase === 'review'
  // The installed app id once known; a check that failed before matching an
  // installed app keeps its catalog item id (often a string such as 'voice').
  const appId = entry => {
    const id = entry.prepared?.installedApp?.id
    return id != null ? Number(id) : entry.item?.id
  }
  // Batches this controller saw running (or submitted): their completion is
  // news, so the app list is re-read once when they finish.
  const awaitingCompletion = new Set()
  const replace = (id, patch) => emit({ entries: state.entries.map(entry => appId(entry) === id ? { ...entry, ...patch } : entry) })
  const mergeSnapshot = raw => {
    const snapshot = normalizeBatchSnapshot(raw)
    if (disposed || !snapshot) return
    if (newestBatchSnapshot(snapshots.get(snapshot.id), snapshot) !== snapshot) return
    snapshots.set(snapshot.id, snapshot)
    uncertain = false
    if (snapshot.phase === 'applying') awaitingCompletion.add(snapshot.id)
    onSnapshot?.(snapshot)
    const known = new Map(state.entries.map(entry => [appId(entry), entry]))
    const rows = snapshot.entries.map(row => {
      const prior = known.get(row.app_id)
      const blocked = row.status === 'conflict'
      return {
        ...(prior || {}),
        item: prior?.item || { id: row.app_id, name: row.name || `App ${row.app_id}` },
        prepared: prior?.prepared || { installedApp: { id: row.app_id } },
        status: blocked && landed.has(row.app_id) ? 'updated' : row.status,
        error: row.error || (blocked && prior?.status === 'conflict' ? prior.error : '') || '',
        errorCode: row.error_code,
        retryable: row.retryable,
        historyRestart: row.history_restart,
        warnings: row.warnings,
        version: row.version,
        durationMs: row.duration_ms,
        handing: blocked && handing.has(row.app_id),
        resolver: row.resolver_chat_id ? { chat_id: row.resolver_chat_id } : (blocked && handed.get(row.app_id)) || null,
      }
    })
    const returned = new Set(rows.map(appId))
    const siblings = state.entries.filter(entry => !returned.has(appId(entry)) && entry.status !== 'checking')
    emit({ batchId: snapshot.id, runningBatchId: null, phase: snapshot.phase === 'complete' ? 'review' : 'applying', error: '', entries: [...rows, ...siblings] })
    if (snapshot.phase === 'complete') {
      watchController?.abort()
      // Re-reading a finished batch changes nothing: refresh only once.
      if (!awaitingCompletion.delete(snapshot.id)) return
      onSettled?.('finished')
      const refreshFailed = () => {
        if (!disposed) emit({ error: 'Update results are kept, but the app list could not be refreshed. Reopen Store to refresh it.' })
      }
      void Promise.resolve().then(refresh).then(result => { if (!result) refreshFailed() }).catch(refreshFailed)
      tried.clear()
    }
    // Möbius starts on a blocked app right away; the others keep updating.
    void fixBlocked()
  }
  async function watchBatch(id) {
    if ((watchedId === id && !watchController?.signal.aborted) || disposed) return
    watchController?.abort()
    watchedId = id
    const controller = new AbortController()
    watchController = controller
    let failures = 0
    try {
      while (!disposed && !controller.signal.aborted && state.batchId === id && state.phase === 'applying') {
        try {
          // A fresh GET precedes each stream attempt. It closes the race
          // between disconnect and resubscribe, and keeps progress moving on a
          // platform or proxy without the event stream.
          const snapshot = await read(id, { signal: controller.signal })
          if (controller.signal.aborted || state.batchId !== id) break
          mergeSnapshot(snapshot)
          if (controller.signal.aborted || state.phase !== 'applying') break
          await watch(id, snapshot => { if (!controller.signal.aborted) mergeSnapshot(snapshot) }, { signal: controller.signal })
          failures = 0
        } catch (error) {
          if (controller.signal.aborted) break
          failures += 1
          emit({ error: `${error?.status === 503 && error.message ? `${error.message} ` : 'Connection lost. '}Update work continues on the server; reconnecting…` })
        }
        if (state.phase === 'applying') await sleep(Math.min(reconnectMs * 2 ** Math.max(failures - 1, 0), 15_000), controller.signal)
      }
    } finally { if (watchController === controller) watchedId = null }
  }
  async function check(items) {
    if (!idle()) return
    if (uncertain) {
      // An approval that may already be running cannot be replaced by a new
      // review until its outcome is known.
      emit({ error: 'The confirmed updates may already be running. Confirm again to resend the same request. A new check can start once their outcome is known.' })
      return
    }
    asked = true
    checkController = new AbortController()
    const { signal } = checkController
    const ids = new Set(items.map(item => item.id))
    for (const entry of state.entries) if (ids.has(entry.item.id)) for (const known of [handed, landed, tried]) known.delete(appId(entry))
    const retained = state.entries.filter(entry => !ids.has(entry.item.id))
    const seen = new Set(retained.map(appId))
    emit({ phase: 'checking', error: '', batchId: null, runningBatchId: null, applied: false, entries: [...retained, ...items.map(item => ({ item, status: 'checking' }))] })
    const checked = await mapWithConcurrency(items, UPDATE_CHECK_CONCURRENCY, async item => {
      if (signal.aborted) return null
      try {
        const prepared = await prepare(item, { signal })
        // A stale check can offer an update whose last attempt still has an
        // unresolved merge: it is fixed first, never confirmed again.
        if (prepared.preview?.pending_update_state === 'needs_resolution') {
          return { item, prepared, status: 'conflict', error: '', resolver: null }
        }
        const access = prepared.capabilityReview?.preview
        if (!prepared.installedApp?.id || !prepared.item?.manifest_url || !prepared.preview?.source_digest
          || !prepared.preview?.upstream_commit || !access?.capability_digest || !hasAccessRows(access)) {
          throw Object.assign(new Error('Source or access could not be verified. Check again before confirming.'), { retryable: true })
        }
        // A restarted history is never part of an ordinary confirmation: it
        // waits for the owner's explicit acceptance (acceptHistoryRestart).
        const historyRestart = historyRestartOf(prepared.preview.history_restart)
        if (historyRestart) return { item, prepared, status: 'history_restart', historyRestart, error: '' }
        return { item, prepared, status: 'ready', error: '' }
      } catch (error) {
        return { item, status: 'failed', ...errorFields(error, 'This update could not be checked.') }
      }
    })
    if (signal.aborted || disposed) return
    emit({ phase: 'review', entries: [...retained, ...checked.filter(entry => {
      if (!entry || seen.has(appId(entry))) return false
      seen.add(appId(entry)); return true
    })] })
    if (!hasReady()) await fixBlocked()
  }
  async function confirm() {
    if (!idle()) return
    asked = true
    const approved = state.entries.filter(entry => entry.status === 'ready' && entry.decision !== 'skipped')
    // Wider access is never confirmed along with the rest: each has its own yes.
    if (!approved.length || approved.some(needsQuestion)) return
    // Known missing batch routes go straight to the per-app fallback. Posting
    // first would show "Starting", and a close then would leave the fallback
    // running in a dialog nobody can reopen.
    if (applyOne && batchesMissing?.()) {
      await applyEach(approved)
      return
    }
    const id = state.batchId || newId()
    const updates = approved.map(entry => ({
      app_id: entry.prepared.installedApp.id,
      manifest_url: entry.prepared.item.manifest_url,
      upstream_commit: entry.prepared.preview.upstream_commit,
      source_digest: entry.prepared.preview.source_digest,
      capability_digest: entry.prepared.capabilityReview.preview.capability_digest,
    }))
    // Keep the id before the request. If the answer is lost, a retry sends
    // this same id, which attaches to the batch rather than approving another.
    emit({ phase: 'submitting', error: '', batchId: id, runningBatchId: null })
    awaitingCompletion.add(id)
    try {
      mergeSnapshot(await submit({ id, updates }))
      if (state.phase === 'applying') void watchBatch(id)
    } catch (error) {
      if (error?.status && !GATEWAY_STATUSES.has(error.status)) {
        // The platform answered, so no batch exists under this id.
        uncertain = false
        awaitingCompletion.delete(id)
        onRefused?.(id)
        if (disposed) return
        if (applyOne && batchesMissing?.(error)) {
          // A Möbius without server batches: apply each reviewed update here.
          await applyEach(approved)
          return
        }
        // An app that is already updating points at the batch that owns it.
        const running = error.code === 'app_update_running' && error.detail?.batch_id
        emit({
          phase: 'review', batchId: null,
          runningBatchId: running ? String(error.detail.batch_id) : null,
          error: error.message || 'The updates could not be started.',
        })
        onSettled?.('refused')
        return
      }
      if (disposed) return
      try {
        mergeSnapshot(await read(id))
        if (state.phase === 'applying') void watchBatch(id)
        else if (state.phase === 'submitting') throw new Error('The batch was not found.')
      } catch {
        uncertain = true
        emit({ phase: 'review', error: `Could not confirm whether the updates started. Confirm again to resend the same request, or reopen Store to see its status. ${error?.message || ''}`.trim() })
      }
    }
  }
  // The per-app reviewed update, in order, as the Store did before server
  // batches. It needs the Store open, so the dialog stays until it finishes.
  async function applyEach(approved, options) {
    const ids = new Set(approved.map(appId))
    emit({ phase: 'applying', local: true, batchId: null, error: '',
      entries: state.entries.map(entry => ids.has(appId(entry)) ? { ...entry, status: 'queued' } : entry) })
    for (const entry of approved) {
      if (disposed) return
      replace(appId(entry), { status: 'applying' })
      let outcome
      try {
        outcome = await applyOne(entry, options)
      } catch (error) {
        outcome = { status: 'failed', ...errorFields(error, NOT_UPDATED) }
      }
      replace(appId(entry), { error: '', errorCode: null, retryable: null, historyRestart: null, warnings: [], ...outcome })
    }
    if (disposed) return
    emit({ phase: 'review', local: false, applied: true })
    onSettled?.('finished')
    void fixBlocked()
    const refreshFailed = () => {
      if (!disposed) emit({ error: 'Update results are kept, but the app list could not be refreshed. Reopen Store to refresh it.' })
    }
    await Promise.resolve().then(refresh).then(result => { if (!result) refreshFailed() }).catch(refreshFailed)
  }
  async function fix(ids, { again = false } = {}) {
    if (disposed) return
    const blocked = state.entries.filter(entry => entry.status === 'conflict' && (again || !entry.resolver) && ids.includes(appId(entry)))
      .map(appId).filter(id => !handing.has(id))
    if (!blocked.length) return
    for (const id of blocked) {
      handing.add(id)
      tried.add(id)
      replace(id, { handing: true, error: '' })
    }
    const { started, failed } = await startFixes(blocked, resolve)
    for (const id of blocked) {
      handing.delete(id)
      if (started.has(id)) handed.set(id, started.get(id))
      const entry = state.entries.find(row => appId(row) === id)
      if (entry?.status !== 'conflict') continue
      replace(id, started.has(id) ? { handing: false, resolver: started.get(id), error: '' } : { handing: false, error: failed.get(id) })
    }
    // The batch ended while the first try was still being answered.
    if (failed.size && idle()) void fixBlocked()
  }
  function fixBlocked() {
    return asked ? fix(state.entries.filter(entry => entry.status === 'conflict').map(appId).filter(id => !tried.has(id))) : undefined
  }
  return {
    get state() { return state },
    // A submission whose outcome is unknown (its answer was lost).
    get uncertain() { return uncertain },
    check, confirm,
    // Takes one app out, to go on in a review of its own.
    take(itemId) {
      const taken = state.entries.filter(entry => entry.item.id === itemId)
      emit({ entries: state.entries.filter(entry => entry.item.id !== itemId) })
      return taken
    },
    // The owner's answer to one app's access question: 'allowed' or
    // 'skipped'. A skipped app stays out of the confirmed batch. A new check
    // makes a new entry, so a changed release is asked about again.
    decide(itemId, decision) {
      if (!idle()) return
      emit({ entries: state.entries.map(entry => entry.item.id === itemId && entry.status === 'ready' ? { ...entry, decision } : entry) })
      // Nothing is left to confirm: the blocked ones need not wait for it.
      if (decision === 'skipped' && !hasReady()) void fixBlocked()
    },
    recover(snapshot) {
      mergeSnapshot(snapshot)
      if (state.phase === 'applying') void watchBatch(state.batchId)
    },
    async refreshSnapshot() {
      const id = state.batchId
      if (!id || disposed) return
      let snapshot
      try {
        snapshot = await read(id)
      } catch (error) {
        // A submission whose answer was lost and that the server does not
        // list yet has not arrived, but the original request may still
        // arrive and start. The approval stays pending under its id until a
        // snapshot shows it, or a definite refusal of a resend releases it
        // here (that refusal does not seal the id on the server).
        if (error?.status === 404 && uncertain && state.batchId === id && state.phase === 'review') {
          emit({ error: 'Möbius has not received these updates yet, but the earlier request may still arrive and start them. Confirm again to send the same request, or check their status later.' })
          return
        }
        throw error
      }
      if (disposed || state.batchId !== id) return
      mergeSnapshot(snapshot)
      if (state.phase === 'applying') void watchBatch(id)
    },
    // A snapshot the batch list already returned: no extra read.
    offer(snapshot) {
      if (disposed || snapshot?.id !== state.batchId) return
      mergeSnapshot(snapshot)
      if (state.phase === 'applying') void watchBatch(snapshot.id)
    },
    seedEntries(seeds) {
      if (disposed) return
      const byId = new Map(seeds.map(entry => [appId(entry), entry]))
      emit({ entries: state.entries.map(entry => {
        const seed = byId.get(appId(entry))
        return seed ? { ...entry, item: seed.item, prepared: { ...entry.prepared, installedApp: seed.prepared.installedApp } } : entry
      }) })
    },
    async retry(id) {
      if (!idle()) return
      const entry = state.entries.find(entry => entry.item.id === id && entry.status === 'failed')
      if (entry?.item?.manifest_url) await check([entry.item])
    },
    // The owner accepts one app's restarted history. It applies through the
    // per-app reviewed install, bound to the exact reviewed commit, never
    // through a server batch. A refusal seen without its reviewed release
    // (a batch recovered after reopening) checks the release again first.
    async acceptHistoryRestart(id) {
      if (!idle()) return
      if (uncertain) {
        emit({ error: 'The confirmed updates may already be running. Confirm again to resend the same request, or reopen Store to see their status before checking again.' })
        return
      }
      const entry = state.entries.find(entry => appId(entry) === Number(id) && offersNewHistory(entry))
      if (!entry) return
      if (!historyRestartReviewed(entry)) {
        if (entry.item?.manifest_url) await check([entry.item])
        return
      }
      if (!applyOne) {
        replace(appId(entry), { error: 'This Möbius cannot accept a new history from the Store. Update Möbius and try again.' })
        return
      }
      asked = true
      await applyEach([entry], { acceptHistoryRestart: true })
    },
    // `again`: an earlier fix stopped before it finished.
    fix(id, options) { return fix([Number(id)], options) },
    // A fix finishes on its own. The shared update check is the authority on
    // whether that app is now current.
    reconcile(checks) {
      if (disposed) return
      emit({ entries: state.entries.map(entry => {
        const check = checks?.[appId(entry)]
        if (entry.status !== 'conflict' || check?.available !== false || check.pendingUpdateState !== 'none') return entry
        landed.add(appId(entry))
        return { ...entry, status: 'updated', error: '' }
      }) })
    },
    dispose() { disposed = true; checkController?.abort(); watchController?.abort() },
  }
}
