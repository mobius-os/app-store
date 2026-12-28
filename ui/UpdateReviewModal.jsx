import React, { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from '@openai/apps-sdk-ui/components/Icon'
import { loadUpdateAgentChoices, visibleUpdateAgentChoices } from '../api.js'
import { storeDisplayName } from '../domain.js'
import { MISMATCH_TITLE, NEEDS_NEWER_MOBIUS, UPDATE_MISMATCH_TEXT, mismatchCode } from '../compatibility.js'
import { failedEntryActions, historyRestartReviewed, needsQuestion, offersNewHistory, wantsMoreAccess } from '../update-batch.js'
import { CapabilityContract, accessQuestion } from './CapabilityContract.jsx'
import { FixChatButton, WorkingLines, workingFor } from './LibraryActions.jsx'

const appName = entry => storeDisplayName(entry.item?.manifest?.name || entry.item?.name || String(entry.item?.id ?? ''))
const providerNames = { codex: 'OpenAI Codex', claude: 'Claude Code', mobius: 'Möbius' }
// Match the platform picker's provider scales when a registry model has no
// override. An explicit effort_levels array (including []) wins instead.
const defaultEfforts = {
  codex: ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'],
  claude: ['low', 'medium', 'high', 'xhigh', 'max', 'ultracode'],
  mobius: ['minimal', 'low', 'medium', 'high', 'max'],
}
const appProviderEfforts = ['low', 'medium', 'high']

// For the one agent chat the owner opens to read: a check of the code before
// updating. Cancel never creates a chat. Fixing an update needs no choice.
export function UpdateAgentChooser({ token, title, onStart, onCancel }) {
  const dialogRef = useRef(null)
  const [choices, setChoices] = useState(null)
  const [selected, setSelected] = useState('')
  const [effort, setEffort] = useState('')
  const [expanded, setExpanded] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    const dialog = dialogRef.current
    const opener = document.activeElement
    dialog?.showModal()
    let back = window.mobius?.nav?.open('store-update-agent', {
      onBack: () => { back = null; dialog?.close() },
    })
    return () => { back?.close(); opener?.focus?.() }
  }, [])
  useEffect(() => {
    let active = true
    const controller = new AbortController()
    loadUpdateAgentChoices(token, { signal: controller.signal }).then(data => {
      if (!active) return
      setChoices(data)
      const { selected: saved } = visibleUpdateAgentChoices(data)
      if (saved) {
        setSelected(`${saved.provider}:${saved.id}`)
        setEffort(Array.isArray(saved.effort_levels) && !saved.effort_levels.length ? '' : data.savedAgent.effort || '')
      }
    }).catch(err => { if (active) setError(err.message || 'Could not load agent choices.') })
    return () => { active = false; controller.abort() }
  }, [token])
  const { rows } = visibleUpdateAgentChoices(choices)
  const model = rows.find(row => `${row.provider}:${row.id}` === selected)
  const efforts = model ? (Array.isArray(model.effort_levels) ? model.effort_levels : defaultEfforts[model.provider] || appProviderEfforts) : []
  const effortIndex = efforts.indexOf(effort)
  const invalidEffort = !!model && !!effort && efforts.length > 0 && effortIndex < 0
  const close = () => { if (!busy) onCancel() }
  const start = async () => {
    if (!model || busy || invalidEffort) return
    setBusy(true); setError('')
    try {
      await onStart({ provider: model.provider, model: model.id, ...(effort && efforts.includes(effort) ? { effort } : {}) })
      onCancel()
    } catch (err) {
      setError(err.message || 'Could not start the agent.')
    } finally { setBusy(false) }
  }
  return (
    <dialog ref={dialogRef} className="st-agent-choice" aria-labelledby="st-agent-choice-title" onCancel={event => { if (busy) event.preventDefault() }} onClose={close}>
      <div className="st-agent-choice-inner">
        <h2 id="st-agent-choice-title">{title || 'Choose an update agent'}</h2>
        <p>Uses your latest chat agent.</p>
        <button type="button" className="st-agent-choice-current" aria-label="Change update agent" aria-expanded={expanded} aria-controls="st-agent-choice-list" disabled={busy || !rows.length} onClick={() => setExpanded(value => !value)}>
          <span><strong>{model ? model.label || model.id : 'Choose an agent'}</strong><span className="st-agent-choice-caption">{model ? providerNames[model.provider] || model.provider : 'No agent selected'}</span></span>
          {model && effort ? <span className="st-agent-choice-badge">{effort}</span> : null}
          <ChevronDown width={18} height={18} aria-hidden="true" />
        </button>
        {expanded ? <div id="st-agent-choice-list" className="st-agent-choice-list" role="group" aria-label="Available agents">
          {rows.map(row => {
            const key = `${row.provider}:${row.id}`
            return <button type="button" key={key} className={`st-agent-choice-row${selected === key ? ' is-selected' : ''}`} aria-pressed={selected === key} disabled={busy} onClick={() => { setSelected(key); setEffort('') }}>
              <span><span className="st-agent-choice-provider">{providerNames[row.provider] || row.provider}</span><span className="st-agent-choice-model">{row.label || row.id}</span></span>
              {selected === key ? <Check className="st-agent-choice-check" width="1em" height="1em" aria-hidden="true" /> : null}
            </button>
          })}
        </div> : null}
        {expanded && model && efforts.length ? <div className="st-agent-choice-effort">
          <label htmlFor="st-agent-choice-effort">Effort <strong>{effort || 'Default'}</strong></label>
          <input id="st-agent-choice-effort" type="range" min="0" max={efforts.length} step="1" value={effortIndex < 0 ? 0 : effortIndex + 1} disabled={busy} onChange={e => setEffort(e.target.value === '0' ? '' : efforts[Number(e.target.value) - 1])} />
          <div className="st-agent-choice-effort-scale"><span>Default</span><span>{efforts.at(-1)}</span></div>
        </div> : null}
        {!choices && !error ? <p role="status">Loading available agents…</p> : null}
        {choices && !rows.length ? <p role="status">No connected provider has a visible model. Connect a provider in Settings.</p> : null}
        {choices && rows.length && !model ? <p role="alert">Your saved agent is unavailable or hidden. Choose another model to continue.</p> : null}
        {invalidEffort ? <p role="alert">Your saved effort is unavailable for this model. Choose an effort to continue.</p> : null}
        {error ? <p className="st-agent-choice-error" role="alert">{error}</p> : null}
        <div className="st-agent-choice-actions">
          <button type="button" className="st-btn st-btn-secondary" onClick={close} disabled={busy}>Cancel</button>
          <button type="button" className="st-btn st-btn-primary" onClick={start} disabled={busy || !model || invalidEffort}>{busy ? 'Starting…' : 'Start agent'}</button>
        </div>
      </div>
    </dialog>
  )
}

// Updating happens where the owner taps: the button fills, and only a request
// for more access asks first (UpdateButton in LibraryActions.jsx, and
// UpdateNote). Update all is every row's button at once. Both only present the
// update batch (update-batch.js) and the Store's own update; leaving the page
// never cancels server work.

// Blocked by the owner's own changes, and Möbius is already on it.
const isFixing = entry => entry.status === 'conflict' && (!!entry.resolver || !!entry.handing)
const sentence = text => (/[.!?…]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)

export const FIXING_TITLE = 'Working with an agent'
// Why Möbius is at work on these updates: the owner's own changes, or an
// update that did not go through.
export function fixingReason(fixes) {
  const many = fixes.length > 1
  const failed = fixes.filter(fix => fix?.failure).length
  if (!failed) return `You changed ${many ? 'these apps' : 'this app'} yourself, so Möbius is fitting the ${many ? 'updates' : 'update'} around your changes.`
  if (failed === fixes.length) return `${many ? 'These updates' : 'This update'} didn’t go through, so Möbius is finding out why and fixing it.`
  return 'These updates need some extra work, so Möbius is finishing them for you.'
}
// It stopped at something only the owner can decide.
export const ASKING_TITLE = 'Möbius needs your answer'
// Its chat waits until the owner opens it: paused at a limit, a question they
// set aside, or stopped before the update was finished.
export const PAUSED_TITLE = 'Möbius is paused'
export const PAUSED_TEXT = 'This update isn’t finished. Open the chat when you want Möbius to go on. Your version keeps working meanwhile.'
export const fixTitle = fix => (fix?.asking ? ASKING_TITLE : fix?.paused ? PAUSED_TITLE : FIXING_TITLE)
export const ASKING_TEXT = 'It has a question about this update and waits for you. Your version keeps working meanwhile.'

// The publisher rewrote the app's history, so its new version cannot be
// compared with the installed one. Undeclared, it may be a mistake or someone
// else's push: say only what is known.
const restartOf = entry => entry.historyRestart || entry.prepared?.preview?.history_restart || null
const historyText = entry => (restartOf(entry)?.declared
  ? 'The people who make it started its code over' : 'This version doesn’t continue from the one you have')

// Why this one needs an answer. The publisher's reason is untrusted and only
// ever shown as text.
function HistoryText({ entry }) {
  const reason = restartOf(entry)?.reason
  return (
    <>
      <p>{historyText(entry)}, so Möbius can’t compare the two for you.</p>
      {reason ? <p className="is-why">They say: <q>{reason}</q></p> : null}
      <p className="is-why">Your own changes stay where they fit. Möbius works out any that don’t.</p>
      {historyRestartReviewed(entry) && wantsMoreAccess(entry) ? <AccessText question={questionOf(entry)} entry={entry} /> : null}
    </>
  )
}

// One app that could not update, and the one thing to do about it.
function problemOf(entry) {
  if (offersNewHistory(entry)) {
    // The answer needs the release that was looked at; without it, look first.
    const reviewed = historyRestartReviewed(entry)
    return {
      title: `Update ${appName(entry)} anyway?`, label: reviewed ? 'Update anyway' : 'Check again', kind: 'history',
    }
  }
  const again = entry.status === 'conflict' || entry.store || (failedEntryActions(entry).retry && entry.item?.manifest_url)
  return {
    label: again ? 'Try again' : 'Let Möbius fix it',
    kind: entry.status === 'conflict' ? 'fix' : again ? 'retry' : 'ask',
  }
}

const Main = props => <button type="button" className="st-flow-main" {...props} />
const Quiet = props => <button type="button" className="st-flow-quiet" {...props} />

// What an app asks for, in plain words, with the exact list one tap away.
function AccessText({ question, entry }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <p>{question.text}</p>
      {question.why ? <p className="is-why">{question.why}</p> : null}
      {question.full ? null : (
        <button type="button" className="st-flow-more" aria-expanded={open} onClick={() => setOpen(value => !value)}>
          {open ? 'Hide access changes' : question.other === 1 ? 'See both access changes' : question.other ? `See all ${question.other + 1} access changes` : 'See the exact change'}
        </button>
      )}
      {open || question.full ? <div className="st-flow-access"><CapabilityContract review={entry.prepared.capabilityReview} isInstalled updateReview /></div> : null}
    </>
  )
}
const questionOf = entry => accessQuestion(entry.prepared.capabilityReview.preview, appName(entry))

// ---------------------------------------------------------------------------
// One app, updated where its button is: a Library row, the Updates list and an
// app's page all use these two.

// The new version waits for the owner to update Möbius; the app itself works.
export const NEEDS_NEWER_STATE = { kind: 'blocked', text: UPDATE_MISMATCH_TEXT[NEEDS_NEWER_MOBIUS], label: 'Update Möbius' }

// What one app's update is doing: 'ready' | 'busy' | 'ask' | 'done' | 'fixing'
// | 'failed' | 'blocked' | 'warned', or null when there is nothing to show. `review` is its
// part of an update batch, `stage` a server batch it is part of.
export function updateState({ review = null, stage = null, fixing = false, ready = false }) {
  const entry = review?.entries?.[0] || null
  if (review && ['checking', 'submitting', 'applying'].includes(review.phase)) return { kind: 'busy', label: 'Updating' }
  if (entry?.status === 'updated') {
    const warnings = (entry.warnings || []).map(warning => (typeof warning === 'string' ? warning : warning?.message || String(warning)))
    return warnings.length ? { kind: 'warned', text: warnings.map(sentence).join(' ') } : { kind: 'done' }
  }
  if (fixing || (entry && isFixing(entry))) return { kind: 'fixing' }
  if (entry && review.error && !entry.error) return { kind: 'failed', text: review.error }
  if (entry && offersNewHistory(entry)) return { kind: 'ask', entry }
  const mismatch = entry?.status === 'failed' ? mismatchCode(entry.errorCode) : null
  if (mismatch === NEEDS_NEWER_MOBIUS) return NEEDS_NEWER_STATE
  if (mismatch) return { kind: 'failed', text: UPDATE_MISMATCH_TEXT[mismatch], label: 'OK', act: 'close' }
  if (entry?.status === 'failed' || entry?.status === 'conflict') {
    const { label, kind } = problemOf(entry)
    return { kind: 'failed', text: sentence(entry.error || 'This update could not be completed'), label, act: kind }
  }
  if (entry && needsQuestion(entry)) return { kind: 'ask', entry }
  if (entry) return { kind: 'busy', label: 'Updating' }
  if (stage) return { kind: 'busy', label: stage === 'queued' ? 'Waiting' : 'Updating' }
  return ready ? { kind: 'ready' } : null
}

// What the button cannot say: a question about access, why it failed, or that
// Möbius took over. A list row already says that much under the app's name.
// `waits`: another app's question comes first.
export function UpdateNote({ name, state, fix = null, inRow = false, disabled = false, waits = false, onAllow, onSkip, onOpenFix, onRetry }) {
  if (waits) return null
  if (state?.kind === 'ask' && offersNewHistory(state.entry)) {
    const { title, label } = problemOf(state.entry)
    return (
      <div className="st-up-note is-ask" role="group" aria-label={title}>
        <b>{title}</b>
        <HistoryText entry={state.entry} />
        <div className="st-flow-actions">
          <Quiet disabled={disabled} onClick={onSkip}>Not now</Quiet>
          <Main disabled={disabled} onClick={onAllow}>{label}</Main>
        </div>
      </div>
    )
  }
  if (state?.kind === 'ask') {
    const question = questionOf(state.entry)
    return (
      <div className="st-up-note is-ask" role="group" aria-label={question.title}>
        <b>{question.title}</b>
        <AccessText question={question} entry={state.entry} />
        <div className="st-flow-actions">
          <Quiet disabled={disabled} onClick={onSkip}>Not now</Quiet>
          <Main disabled={disabled} onClick={onAllow}>Allow and update</Main>
        </div>
      </div>
    )
  }
  const still = fix?.asking || fix?.paused
  if (state?.kind === 'fixing') return (
    <div className="st-up-note is-fixing" role="status">
      <b>{fixTitle(fix)}{fix?.at && !still ? <i>{workingFor(fix.at)}</i> : null}</b>
      {still ? null : <WorkingLines />}
      <p>{fix?.asking ? ASKING_TEXT : fix?.paused ? PAUSED_TEXT : `${fixingReason([fix])} Your version keeps working until it’s done.`}</p>
      {still && fix.chatId ? (
        <div className="st-flow-actions">
          {onRetry ? <Quiet disabled={disabled} onClick={onRetry}>Try again</Quiet> : null}
          <FixChatButton name={name} fix={fix} onOpen={onOpenFix} className="st-flow-quiet" />
        </div>
      ) : null}
    </div>
  )
  // A list row already says it needs a newer Möbius.
  if (state?.kind === 'blocked') return inRow ? null : <div className="st-up-note" role="status"><b>{MISMATCH_TITLE[NEEDS_NEWER_MOBIUS]}</b><p>{state.text} Your version still works.</p></div>
  if (state?.kind === 'failed') return <div className="st-up-note" role="alert">{inRow ? null : <b>{name} didn’t update</b>}<p>{state.text} Your version still works.</p></div>
  // The update is in, with something about it to read.
  if (state?.kind === 'warned') return <div className="st-up-note" role="status"><p>{state.text}</p></div>
  return null
}
