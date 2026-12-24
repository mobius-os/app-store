import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronRight } from '@openai/apps-sdk-ui/components/Icon'
import { loadUpdateAgentChoices, visibleUpdateAgentChoices } from '../api.js'
import { accessRowsAskMore, capabilityDiffNeedsReview, storeDisplayName } from '../domain.js'
import { FINISHED_ENTRY_STATUSES, failedEntryActions, historyRestartReviewed, offersNewHistory, updateBatchBusy } from '../update-batch.js'
import { parseUnifiedDiff } from './diff/parseUnifiedDiff.js'
import FileDiffList from './diff/FileDiffList.jsx'
import { CapabilityContract, accessQuestion, capabilityChangeRows } from './CapabilityContract.jsx'
import { IconBox, installedIconUrl, useIconTone } from './IconBox.jsx'
import { FixChatButton, WorkingLines, workingFor } from './LibraryActions.jsx'
import { ProgressFill, cancelFrame, nextFrame } from './ProgressFill.jsx'
import { useChangeNotes } from './LibraryUpdateInfo.jsx'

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

// Updating happens where the owner taps. One app updates in place: its button
// fills, and only a request for more access asks first (UpdateButton in
// LibraryActions.jsx, and UpdateNote). Update all plays on the Updates page, one app at a time
// (UpdateFlow). Both only present the update batch (update-batch.js) and the
// Store's own update; leaving the page never cancels server work.

const accessOf = entry => entry.prepared?.capabilityReview?.preview
const wantsMoreAccess = entry => entry.widens === true || capabilityDiffNeedsReview(accessOf(entry)?.capability_diff) || accessRowsAskMore(accessOf(entry))
export const needsQuestion = entry => entry.status === 'ready' && !entry.decision && wantsMoreAccess(entry)
// Access that changes at all, also where nothing more is asked for.
const accessDiffers = entry => {
  const diff = accessOf(entry)?.capability_diff
  return diff?.unknown_previous === true || ['added', 'removed', 'changed'].some(key => diff?.[key]?.length > 0)
    || capabilityChangeRows(accessOf(entry)).length > 0
}
// In the round of updates now running: not skipped, and not waiting for its
// own answer afterwards.
const takesPart = entry => entry.decision !== 'skipped' && entry.status !== 'history_restart'
const isFinished = entry => FINISHED_ENTRY_STATUSES.includes(entry.status)
// Blocked by the owner's own changes, and Möbius is already on it.
const isFixing = (entry, phase) => entry.status === 'conflict' && (!!entry.resolver || phase === 'resolving')

// What the page shows now: the step, and the app in the middle (if any).
export function updateFlowStep({ entries = [], phase = 'review', error = '', batchId = null, applied = false }) {
  if (phase === 'checking') return { step: 'check', focus: null }
  if (updateBatchBusy({ phase })) {
    const included = entries.filter(takesPart)
    const current = included.find(entry => entry.status === 'applying')
      || included.find(entry => entry.status === 'queued' || entry.status === 'ready')
      || included.at(-1)
    return { step: 'go', focus: current?.item.id ?? null }
  }
  // Waiting releases come first: a failed app that was checked again is asked
  // about and confirmed like any other, beside the ones already updated.
  const waiting = entries.some(entry => entry.status === 'ready' && entry.decision !== 'skipped')
  const results = entries.some(entry => entry.status === 'updated') || applied || (!!batchId && !waiting)
  const fixing = entries.filter(entry => isFixing(entry, phase))
  const problems = entries.filter(entry => entry.status === 'failed' || entry.status === 'history_restart' || (entry.status === 'conflict' && !isFixing(entry, phase)))
  if (error && (waiting || (!results && !problems.length))) return { step: 'stopped', focus: null }
  const question = entries.find(needsQuestion)
  if (question) return { step: 'ask', focus: question.item.id }
  if (waiting) return { step: 'ready', focus: null }
  const alone = list => (list.length === 1 ? list[0].item.id : null)
  if (problems.length) return { step: 'problem', focus: alone(problems) }
  if (fixing.length) return { step: 'fixing', focus: alone(fixing) }
  return { step: results ? 'done' : 'none', focus: alone(entries) }
}

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches

// Apps finish on the server in any order, several at once, some in a second.
// The page still gives every app its own turn: its icon fills all the way
// before the next one starts, however fast or slow the work was.
export const turnMs = count => Math.min(1400, Math.max(800, 12_000 / Math.max(count, 1)))
const SETTLE_MS = 320

function usePlay(entries, live) {
  const running = live.step === 'go'
  const included = entries.filter(takesPart)
  // { shown: ids that had their turn, now: the id whose turn it is }
  const [play, setPlay] = useState(null)
  // Once nothing runs any more only finished apps still get their turn: the
  // Store's own update waits behind a problem the owner has to see first.
  const left = play ? included.filter(entry => !play.shown.includes(entry.item.id) && (running || isFinished(entry)))
    : running && !reducedMotion() ? included : []
  useEffect(() => {
    if (running && !play && !reducedMotion()) {
      // Reopened halfway: what already finished is not played again.
      setPlay({ shown: included.filter(isFinished).map(entry => entry.item.id), now: null })
      return
    }
    if (!play || play.now != null) return
    const next = left.find(isFinished) || left.find(entry => entry.status === 'applying') || left[0]
    if (next) setPlay(current => ({ ...current, now: next.item.id }))
    else if (!running) setPlay(null)
  })
  return {
    shown: play?.shown || null,
    // While apps still wait for their turn the result waits with them.
    step: play && (running || left.length) ? { step: 'go', focus: play.now ?? left[0]?.item.id ?? live.focus } : live,
    total: included.length,
    othersLeft: left.some(entry => !entry.store),
    finishTurn: id => setPlay(current => (current?.now === id ? { shown: [...current.shown, id], now: null } : current)),
  }
}

// Fills one icon from the bottom up. It takes a full turn even when the update
// is already in, slows down while the server still works, and never jumps. One
// that could not update empties again.
function useTurn({ on, done, landed, ms, onEnd }) {
  const ref = useRef(null)
  const doneRef = useRef(null)
  doneRef.current = done ? { to: landed ? 1 : 0 } : null
  const endRef = useRef(onEnd)
  endRef.current = onEnd
  useEffect(() => {
    if (!on) return undefined
    const start = performance.now()
    let frame = 0
    let timer = 0
    let finish = null
    let fill = 0
    const tick = now => {
      const passed = Math.max(0, now - start)
      if (doneRef.current && !finish) finish = { from: fill, at: passed, for: Math.max(ms - passed, 420), to: doneRef.current.to }
      const part = finish ? Math.min(1, (passed - finish.at) / finish.for) : 0
      fill = finish ? finish.from + (finish.to - finish.from) * part
        : 0.88 * (1 - Math.exp(-passed / (ms * 1.5)))
      ref.current?.style.setProperty('--fill', fill.toFixed(4))
      if (part < 1) frame = nextFrame(tick)
      else timer = setTimeout(() => endRef.current(), SETTLE_MS)
    }
    frame = nextFrame(tick)
    return () => { cancelFrame(frame); clearTimeout(timer) }
  }, [on, ms])
  return ref
}

const iconItemOf = entry => {
  const url = installedIconUrl(entry.installedApp || entry.prepared?.installedApp, null)
  return url ? { ...entry.item, installed_icon_url: url } : entry.item
}

// Where one icon sits: on an arch while everything waits together, or in a
// row that moves past the middle while one app has the page.
function iconPlace({ index, count, offset, phone }) {
  if (offset === null) {
    // Up to four stand large, side by side; more spread over an arch.
    if (count <= 4) {
      const scale = [0.9, 0.9, 0.7, 0.58, 0.46][count]
      const from = index - (count - 1) / 2
      return { x: from * scale * (phone ? 164 : 196), y: Math.abs(from) * (count > 2 ? 8 : 0), scale, opacity: 1 }
    }
    const reach = Math.min(Math.PI / 2, (count - 1) * 0.38)
    const angle = Math.PI / 2 + (count === 1 ? 0 : reach * (1 - 2 * index / (count - 1)))
    const spread = Math.min(1, 0.42 + count * 0.07)
    return {
      x: Math.cos(angle) * (phone ? 150 : 330) * spread,
      y: (phone ? 62 : 78) - Math.sin(angle) * (phone ? 118 : 150) * Math.min(1, spread + 0.15),
      scale: phone ? 0.34 : 0.42, opacity: 1,
    }
  }
  const far = Math.abs(offset)
  if (!far) return { x: 0, y: 0, scale: 1, opacity: 1 }
  return {
    x: Math.sign(offset) * ((phone ? 112 : 150) + (far - 1) * (phone ? 62 : 88)), y: 0,
    scale: far === 1 ? 0.46 : 0.36,
    opacity: far === 1 ? 0.8 : far > (phone ? 2 : 4) ? 0 : 0.55,
  }
}

// Update all starts in the list, so its icons travel from their rows to the
// middle of the page instead of the list blinking out.
let rows = null
export function rememberIcons(list) {
  rows = { at: performance.now(), rects: new Map([...list?.querySelectorAll('[data-library-item]') || []]
    .map(row => [row.dataset.libraryItem, row.querySelector('.st-icon-wrap')?.getBoundingClientRect()])) }
}
function useTakeoff(id, index) {
  const ref = useRef(null)
  useLayoutEffect(() => {
    const node = ref.current
    const from = rows && performance.now() - rows.at < 1500 ? rows.rects.get(String(id)) : null
    if (!from?.width || !node?.animate || reducedMotion()) return
    const to = node.getBoundingClientRect()
    if (!to.width) return
    const move = [from.left + from.width / 2 - to.left - to.width / 2, from.top + from.height / 2 - to.top - to.height / 2]
    const own = getComputedStyle(node).transform
    node.animate([
      { transform: `translate(${move[0]}px, ${move[1]}px) ${own === 'none' ? '' : own} scale(${from.width / to.width})` }, { transform: own },
    ], { duration: 620, delay: Math.min(index, 8) * 45, easing: 'cubic-bezier(.3, .9, .25, 1)', fill: 'backwards' })
    // Only when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return ref
}

function FlowIcon({ entry, index, place, state, turn, onEnd, token }) {
  const flight = useTakeoff(entry.item.id, index)
  const ref = useTurn({ on: state === 'filling' && turn > 0, done: isFinished(entry), landed: entry.status === 'updated', ms: turn, onEnd })
  // The list's small copy shows until the large icon has loaded.
  const small = installedIconUrl(entry.installedApp || entry.prepared?.installedApp)
  return (
    <span ref={flight} className="st-flow-icon" data-state={state}
      style={{
        '--x': place.x, '--y': place.y,
        transform: `translate(calc(var(--u) * ${place.x}), calc(var(--u) * ${place.y})) scale(${place.scale})`,
        opacity: place.opacity, zIndex: place.scale === 1 ? 2 : 1,
      }}>
      {['st-flow-empty', 'st-flow-full'].map(layer => (
        <span key={layer} ref={layer === 'st-flow-full' ? ref : undefined} className={layer} style={small ? { backgroundImage: `url("${small}")` } : undefined}>
          <IconBox item={iconItemOf(entry)} size="flow" token={token} />
        </span>
      ))}
    </span>
  )
}

function FlowIcons({ entries, step, focus, shown, onTurnEnd, token, phone }) {
  const played = entry => (shown ? shown.includes(entry.item.id) : isFinished(entry))
  const line = step === 'go'
    ? entries.filter(takesPart)
      .sort((a, b) => (shown ? order(a, shown, focus) - order(b, shown, focus) : 0))
    : step === 'fixing' || step === 'problem' ? entries.filter(entry => ['conflict', 'failed', 'history_restart'].includes(entry.status))
      : entries
  const middle = focus == null ? -1 : line.findIndex(entry => entry.item.id === focus)
  const lone = ['problem', 'fixing', 'done'].includes(step) && middle >= 0
  return (
    <div className={`st-flow-icons is-${step}`} aria-hidden="true">
      {entries.map((entry, index) => {
        const at = line.indexOf(entry)
        const place = iconPlace({ index: Math.max(at, 0), count: line.length, phone, offset: middle < 0 ? null : at - middle })
        const hidden = at < 0 || (lone && at !== middle)
        const state = step !== 'go' ? 'full'
          : entry.item.id === focus ? 'filling' : played(entry) && entry.status === 'updated' ? 'full' : 'empty'
        return (
          <FlowIcon key={entry.item.id} entry={entry} index={index} token={token} state={state}
            turn={shown ? turnMs(line.length) : 0} onEnd={() => onTurnEnd(entry.item.id)}
            place={{ ...place, opacity: hidden ? 0 : entry.decision === 'skipped' ? 0.25 : place.opacity }} />
        )
      })}
    </div>
  )
}
// Apps that had their turn go left, in that order; the rest wait on the right.
function order(entry, shown, focus) {
  const at = shown.indexOf(entry.item.id)
  return at >= 0 ? at : entry.item.id === focus ? 1e3 : 1e4
}

const list = names => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`)
const updates = count => `${count} ${count === 1 ? 'update' : 'updates'}`
const apps = count => `${count} ${count === 1 ? 'app' : 'apps'}`
const sentence = text => (/[.!?…]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`)

// Everything about one waiting update: what changed, its access and its code.
function UpdateDetails({ entry, token }) {
  const preview = entry.prepared?.preview || {}
  const files = useMemo(
    () => parseUnifiedDiff(typeof preview.upstream_diff === 'string' ? preview.upstream_diff : ''),
    [preview.upstream_diff],
  )
  const notes = useChangeNotes({ entry, token })
  const access = entry.prepared?.capabilityReview
  return (
    <section className="st-flow-detail">
      <span className="st-flow-detail-icon"><IconBox item={iconItemOf(entry)} token={token} /></span>
      <div>
        <h3>{appName(entry)}</h3>
        {notes?.items.length ? (
          <ul>{notes.items.slice(0, 5).map((text, index) => <li key={index}>{text}</li>)}
            {notes.items.length > 5 ? <li>and {notes.items.length - 5} more</li> : null}</ul>
        ) : <p>{preview.upstream_version ? `Version ${preview.upstream_version}` : 'New version'}</p>}
        {accessDiffers(entry) ? (
          <details><summary>Access changes</summary><CapabilityContract review={access} isInstalled updateReview /></details>
        ) : <p>Same access as now.</p>}
        {files.length ? (
          <details><summary>Code changes in {files.length} {files.length === 1 ? 'file' : 'files'}</summary><FileDiffList files={files} /></details>
        ) : null}
      </div>
    </section>
  )
}

export const FIXING_TITLE = 'Möbius is working on it'
export const FIXING_TEXT = 'You changed this app yourself, so Möbius is fitting the update around your changes. Your version keeps working until it’s done.'
// It stopped at something only the owner can decide.
export const ASKING_TITLE = 'Möbius needs your answer'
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
  const name = appName(entry)
  if (offersNewHistory(entry)) {
    // The answer needs the release that was looked at; without it, look first.
    const reviewed = historyRestartReviewed(entry)
    return {
      title: `Update ${name} anyway?`, text: `${historyText(entry)}.`,
      label: reviewed ? 'Update anyway' : 'Check again', short: reviewed ? 'Update' : 'Check', kind: 'history',
    }
  }
  const again = entry.status === 'conflict' || entry.store || (failedEntryActions(entry).retry && entry.item?.manifest_url)
  return {
    title: `${name} didn’t update`,
    text: `${sentence(entry.error || 'This update could not be completed')} Your version still works.`,
    label: again ? 'Try again' : 'Let Möbius fix it',
    kind: entry.status === 'conflict' ? 'fix' : again ? 'retry' : 'ask',
  }
}

const Main = props => <button type="button" className="st-flow-main" {...props} />
const Quiet = props => <button type="button" className="st-flow-quiet" {...props} />

function Say({ title, children, note, mark = false, working = false, titleRef }) {
  return (
    <div className="st-flow-say">
      {mark ? <Check className="st-flow-mark" width={44} height={44} aria-hidden="true" /> : null}
      <h2 ref={titleRef} tabIndex={-1}>{title}</h2>
      {working ? <WorkingLines /> : null}
      {children}
      {note ? <small>{note}</small> : null}
    </div>
  )
}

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

export function UpdateFlow({
  review, agentReviewing = false, token, phone = false, onTone, onPlaying, onDecide, onConfirm, onClose,
  onRetry, onFix, onAskAgent, onOpenBatch, onAcceptHistory, onOpenFix,
}) {
  const { entries = [], phase = 'review', error = '' } = review
  const play = usePlay(entries, updateFlowStep(review))
  const { step, focus } = play.step
  const [detailsOpen, setDetailsOpen] = useState(false)
  const rootRef = useRef(null)
  const titleRef = useRef(null)
  const hadFocusRef = useRef(false)
  const current = entries.find(entry => entry.item.id === focus) || null
  const tone = useIconTone(current ? installedIconUrl(current.installedApp || current.prepared?.installedApp) : null)
  // One change to read while its app updates. It stays put once the update has
  // landed and nothing newer is left to compare with.
  const notes = useChangeNotes({ entry: step === 'go' ? current : null, token })
  const noteRef = useRef({})
  if (current && notes?.items.length) noteRef.current[current.item.id] = notes.items[0]
  const skipped = entries.filter(entry => entry.decision === 'skipped')
  const ready = entries.filter(entry => entry.status === 'ready' && entry.decision !== 'skipped')
  const updated = entries.filter(entry => entry.status === 'updated')
  const fixing = entries.filter(entry => isFixing(entry, phase))
  const problems = entries.filter(entry => (entry.status === 'conflict' || entry.status === 'failed' || entry.status === 'history_restart') && !fixing.includes(entry))
  const locked = phase !== 'review' || agentReviewing
  const act = { fix: onFix, retry: onRetry, ask: entry => onAskAgent([entry]), history: onAcceptHistory }

  useEffect(() => { onTone?.(tone); return () => onTone?.(null) }, [tone, onTone])
  // The Store's own update reloads this page, so it waits for the others' turns.
  useEffect(() => { onPlaying?.(play.othersLeft); return () => onPlaying?.(false) }, [play.othersLeft, onPlaying])
  useEffect(() => { setDetailsOpen(false) }, [step, focus])
  // Every app was skipped: there is nothing left to show.
  useEffect(() => { if (step === 'none') onClose() }, [step, onClose])
  // A pressed button disappears with its step; keep the keyboard on the page.
  useLayoutEffect(() => {
    if (hadFocusRef.current && !rootRef.current?.contains(document.activeElement)) titleRef.current?.focus({ preventScroll: true })
    hadFocusRef.current = false
  }, [step, focus])

  // Each step says one thing: `say`, then `more` to look into, then `actions`,
  // which stay above the bottom bar on a phone however long the rest is.
  const view = () => {
    if (step === 'ask' && current) {
      const question = questionOf(current)
      const left = entries.filter(needsQuestion).length
      return {
        say: <Say titleRef={titleRef} title={question.title} note={left > 1 ? `${left} questions left` : null}>
          <AccessText key={current.item.id} question={question} entry={current} /></Say>,
        actions: <>
          <Quiet disabled={locked} onClick={() => onDecide(current, 'skipped')}>Skip</Quiet>
          <Main disabled={locked} onClick={() => onDecide(current, 'allowed')}>Allow</Main>
        </>,
      }
    }
    // Checking looks the same, with the button filling until it can be pressed.
    if (step === 'ready' || step === 'check') {
      const checking = step === 'check'
      const count = checking ? entries.filter(entry => entry.status !== 'conflict').length : ready.length
      const stay = skipped.length ? `${list(skipped.map(appName))} will stay as ${skipped.length === 1 ? 'it is' : 'they are'}.` : ''
      const blocked = entries.filter(entry => entry.status === 'conflict').map(appName)
      const later = entries.filter(offersNewHistory).map(appName)
      return {
        say: <Say titleRef={titleRef} title={`${updates(count)} ready`}>
          <p>{[stay, blocked.length ? `Möbius will fit ${list(blocked)} around your own changes.` : '',
            later.length ? `You’ll be asked about ${list(later)} after that.` : ''].filter(Boolean).join(' ') || 'Your data stays where it is.'}</p>
          <button type="button" className="st-flow-more" aria-expanded={detailsOpen} disabled={checking} onClick={() => setDetailsOpen(value => !value)}>{detailsOpen ? 'Hide what changed' : 'See what changed'}</button>
        </Say>,
        more: detailsOpen ? (
          <div className="st-flow-details">
            {ready.map(entry => <UpdateDetails key={entry.item.id} entry={entry} token={token} />)}
            {onAskAgent && ready.some(entry => !entry.store) ? (
              <button type="button" className="st-lib-go" disabled={locked} onClick={() => onAskAgent(ready.filter(entry => !entry.store))}>
                {agentReviewing ? 'Opening a chat…' : 'Have an agent check these first'}<ChevronRight width={16} height={16} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        ) : null,
        actions: <>
          <Quiet disabled={locked && !checking} onClick={onClose}>Not now</Quiet>
          <Main disabled={locked} onClick={onConfirm}><ProgressFill busy={checking} label="Checking">{`Update ${apps(count)}`}</ProgressFill></Main>
        </>,
      }
    }
    if (step === 'go') {
      const position = Math.min((play.shown ? play.shown.length : entries.filter(isFinished).length) + 1, play.total)
      return {
        say: <Say titleRef={titleRef} title={current ? appName(current) : 'Starting…'}
          note={error || (review.local || current?.store ? 'Keep the Store open until this finishes' : 'You can leave, it keeps going')}>
          {play.total > 1 ? <p className="st-flow-count">{position} of {play.total}</p> : null}
          <p className="is-why is-note">{current?.store ? 'The Store reloads by itself when this is done.' : noteRef.current[current?.item.id] || 'Updating to the new version.'}</p>
        </Say>,
      }
    }
    if (step === 'stopped') {
      return {
        say: <Say titleRef={titleRef} title="The updates didn’t start"><p role="alert">{error}</p></Say>,
        actions: <>
          <Quiet onClick={onClose}>Not now</Quiet>
          {review.runningBatchId && onOpenBatch ? <Main onClick={() => onOpenBatch(review.runningBatchId)}>See what’s running</Main>
            : ready.length ? <Main disabled={locked} onClick={onConfirm}>Try again</Main> : null}
        </>,
      }
    }
    // The Store's own confirmed update reloads this page, so it waits until
    // what is shown here has been read.
    const storeWaits = entries.some(entry => entry.store && entry.status === 'queued')
    const storeText = storeWaits ? 'The App Store updates when you close this.' : ''
    const others = updated.length ? updated.length === 1 ? `${appName(updated[0])} is updated.` : `${problems.length + fixing.length ? 'The other ' : ''}${updated.length} are updated.` : ''
    const rest = [others, storeText].filter(Boolean).join(' ')
    if (step === 'problem') {
      if (problems.length === 1 && !fixing.length) {
        const problem = problemOf(problems[0])
        return {
          say: <Say titleRef={titleRef} title={problem.title} note={rest}>{problem.kind === 'history' ? <HistoryText entry={problems[0]} /> : <p>{problem.text}</p>}</Say>,
          actions: <><Quiet onClick={onClose}>Later</Quiet><Main disabled={locked} onClick={() => act[problem.kind](problems[0])}>{problem.label}</Main></>,
        }
      }
      return {
        say: <Say titleRef={titleRef} title={`${apps(problems.length)} didn’t update`} note={rest}><p>Your {problems.length === 1 ? 'version still works' : 'versions still work'}.</p></Say>,
        more: (
          <div className="st-flow-problems">
            {[...problems, ...fixing].map(entry => {
              const problem = fixing.includes(entry) ? null : problemOf(entry)
              return (
                <div key={entry.item.id} className="st-flow-problem">
                  <span className="st-flow-detail-icon"><IconBox item={iconItemOf(entry)} token={token} /></span>
                  <span><b>{appName(entry)}</b><i>{problem ? problem.kind === 'history' ? problem.text : sentence(entry.error || 'This update could not be completed') : entry.fix?.asking ? ASKING_TITLE : FIXING_TITLE}</i></span>
                  {problem ? <button type="button" className="st-up-pill" disabled={locked} onClick={() => act[problem.kind](entry)}
                    aria-label={`${problem.label}: ${appName(entry)}`}>{problem.short || (problem.kind === 'ask' ? 'Fix' : 'Try again')}</button> : <FixChatButton name={appName(entry)} fix={entry.fix} onOpen={onOpenFix} />}
                </div>
              )
            })}
          </div>
        ),
        actions: <Main onClick={onClose}>Done</Main>,
      }
    }
    if (step === 'fixing') {
      const asking = fixing.find(entry => entry.fix?.asking)
      if (asking) {
        return {
          say: <Say titleRef={titleRef} title={ASKING_TITLE} note={rest}><p>It has a question about the {appName(asking)} update and waits for you.</p>
            <p className="is-why">Your {fixing.length === 1 ? 'version keeps' : 'versions keep'} working meanwhile.</p></Say>,
          actions: <><Quiet onClick={onClose}>Later</Quiet><Main onClick={() => onOpenFix(asking.fix)}>Answer</Main></>,
        }
      }
      const chat = fixing.find(entry => entry.fix?.chatId)?.fix
      return {
        say: <Say titleRef={titleRef} working title={FIXING_TITLE} note={rest}>
          <p>{fixing.length === 1 ? `You changed ${appName(fixing[0])} yourself, so Möbius is fitting the update around your changes.`
            : `You changed ${list(fixing.map(appName))} yourself, so Möbius is fitting the updates around your changes.`}</p>
          <p className="is-why">Your {fixing.length === 1 ? 'version keeps' : 'versions keep'} working until it’s done. If Möbius has a question, it waits in the chat.</p>
        </Say>,
        actions: <>{chat ? <Quiet onClick={() => onOpenFix(chat)}>See chat</Quiet> : null}<Main onClick={onClose}>Done</Main></>,
      }
    }
    const warnings = updated.flatMap(entry => (entry.warnings || []).map(warning => `${appName(entry)}: ${typeof warning === 'string' ? warning : warning?.message || String(warning)}`))
    const left = entries.filter(entry => entry.status !== 'updated' && !(entry.store && storeWaits))
    return {
      say: <Say titleRef={titleRef} mark title={updated.length === 1 && !left.length ? `${appName(updated[0])} is updated`
        : left.length ? `${apps(updated.length)} updated` : 'You’re all set'}>
        <p>{left.length ? `${list(left.map(appName))} can wait in Updates.` : updated.length === 1 ? 'Ready to use.' : updated.length === 2 ? 'Both updates are in.' : `All ${updated.length} updates are in.`}</p>
        {error ? <p role="alert">{error}</p> : null}
        {warnings.map((text, index) => <p key={index} className="is-why">{text}</p>)}
        {storeText ? <p className="is-why">{storeText}</p> : null}
      </Say>,
      actions: <Main onClick={onClose}>Done</Main>,
    }
  }
  const { say, more, actions } = view()

  return (
    <section ref={rootRef} className="st-flow" data-step={step} aria-label="Updating apps"
      onClickCapture={() => { hadFocusRef.current = true }}>
      <FlowIcons entries={entries} step={step} focus={focus} shown={play.shown} onTurnEnd={play.finishTurn} token={token} phone={phone} />
      <div key={`${step === 'check' ? 'ready' : step}:${focus}`} className="st-flow-words" aria-live="polite">{say}{more}</div>
      {actions ? <div className="st-flow-actions">{actions}</div> : null}
    </section>
  )
}

// ---------------------------------------------------------------------------
// One app, updated where its button is: a Library row, the Updates list and an
// app's page all use these two.

// What one app's update is doing: 'ready' | 'busy' | 'ask' | 'done' | 'fixing'
// | 'failed', or null when there is nothing to show. `review` is its own
// update batch, `stage` a server batch it is part of.
export function updateState({ review = null, stage = null, fixing = false, starting = false, ready = false }) {
  const entry = review?.entries?.[0] || null
  if (starting) return { kind: 'busy', label: 'Starting' }
  if (review && (['checking', 'submitting', 'applying', 'resolving'].includes(review.phase))) return { kind: 'busy', label: 'Updating' }
  if (entry?.status === 'updated') return { kind: 'done' }
  if (fixing || (entry && isFixing(entry))) return { kind: 'fixing' }
  if (entry && review.error) return { kind: 'failed', text: review.error }
  if (entry && offersNewHistory(entry)) return { kind: 'ask', entry }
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
export function UpdateNote({ name, state, fix = null, inRow = false, disabled = false, onAllow, onSkip, onOpenFix }) {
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
  if (state?.kind === 'fixing') return (
    <div className="st-up-note is-fixing" role="status">
      <b>{fix?.asking ? ASKING_TITLE : FIXING_TITLE}{fix?.at && !fix.asking ? <i>{workingFor(fix.at)}</i> : null}</b>
      {fix?.asking ? null : <WorkingLines />}
      <p>{fix?.asking ? ASKING_TEXT : FIXING_TEXT}</p>
      {fix?.chatId ? <div className="st-flow-actions"><FixChatButton name={name} fix={fix} onOpen={onOpenFix} className="st-flow-quiet" /></div> : null}
    </div>
  )
  if (state?.kind === 'failed') return <div className="st-up-note" role="alert">{inRow ? null : <b>{name} didn’t update</b>}<p>{state.text} Your version still works.</p></div>
  return null
}
