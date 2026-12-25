import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, ChevronRight } from '@openai/apps-sdk-ui/components/Icon'
import { loadUpdateAgentChoices, visibleUpdateAgentChoices } from '../api.js'
import { storeDisplayName } from '../domain.js'
import { FINISHED_ENTRY_STATUSES, failedEntryActions, historyRestartReviewed, needsQuestion, offersNewHistory, updateBatchBusy, wantsMoreAccess } from '../update-batch.js'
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
// LibraryActions.jsx, and UpdateNote). Update all plays on the Updates page, every
// app at once (UpdateFlow). Both only present the update batch (update-batch.js) and the
// Store's own update; leaving the page never cancels server work.

const accessOf = entry => entry.prepared?.capabilityReview?.preview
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
// Blocked by the owner's own changes, or failed, and Möbius is already on it.
const isFixing = entry => (entry.status === 'conflict' && (!!entry.resolver || !!entry.handing))
  || (entry.status === 'failed' && !!entry.fix?.failure)
// While the others still update, a blocked one is always on its way to Möbius.
const withMobius = entry => entry.status === 'conflict' || isFixing(entry)

// What the page shows now: the step, and the app in the middle (if any).
export function updateFlowStep({ entries = [], phase = 'review', error = '', batchId = null, applied = false }) {
  if (phase === 'checking') return { step: 'check', focus: null }
  if (updateBatchBusy({ phase })) return { step: 'go', focus: null }
  // Waiting releases come first: a failed app that was checked again is asked
  // about and confirmed like any other, beside the ones already updated.
  const waiting = entries.some(entry => entry.status === 'ready' && entry.decision !== 'skipped')
  const results = entries.some(entry => entry.status === 'updated') || applied || (!!batchId && !waiting)
  const fixing = entries.filter(entry => isFixing(entry))
  const problems = entries.filter(entry => ['failed', 'history_restart', 'conflict'].includes(entry.status) && !isFixing(entry))
  // A question comes before "Try again", which would send its app along.
  const question = entries.find(needsQuestion)
  if (question) return { step: 'ask', focus: question.item.id }
  if (error && (waiting || (!results && !problems.length))) return { step: 'stopped', focus: null }
  if (waiting) return { step: 'ready', focus: null }
  const alone = list => (list.length === 1 ? list[0].item.id : null)
  if (problems.length) return { step: 'problem', focus: alone(problems) }
  if (fixing.length) return { step: 'fixing', focus: alone(fixing) }
  return { step: results ? 'done' : 'none', focus: alone(entries) }
}

const reducedMotion = () => !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches

// Every app starts filling at once and lands when its own update does. An
// update that takes a second still gets this long, so it can be seen.
export const FILL_MS = 1100
const LAND_MS = 480
const SETTLE_MS = 320
// Where an icon creeps to while the server works, and how fast. Möbius runs a
// few updates at a time, so one still in line fills too, only not as far.
const CREEP = { queued: { to: 0.4, ms: 2200 }, applying: { to: 0.92, ms: 2800 } }

function usePlay(entries, live) {
  const running = live.step === 'go'
  const included = entries.filter(takesPart)
  // The ids whose icon came to rest, while the page plays.
  const [landed, setLanded] = useState(null)
  const has = entry => (landed ? landed.includes(entry.item.id) : isFinished(entry))
  // Once nothing runs any more only finished apps still have to land: the
  // Store's own update waits behind a problem the owner has to see first.
  const left = landed ? included.filter(entry => !has(entry) && (running || isFinished(entry)))
    : running && !reducedMotion() ? included : []
  useEffect(() => {
    // Reopened halfway: what already finished does not fill again.
    if (running && !landed && !reducedMotion()) setLanded(included.filter(isFinished).map(entry => entry.item.id))
    else if (landed && !running && !left.length) setLanded(null)
  })
  return {
    moving: !!landed,
    has,
    // The result waits until every icon has landed.
    step: landed && left.length ? { step: 'go', focus: null } : live,
    total: included.length,
    done: included.filter(entry => entry.status === 'updated' && has(entry)).length,
    waiting: included.filter(entry => !has(entry)),
    othersLeft: left.some(entry => !entry.store),
    land: id => setLanded(current => (current && !current.includes(id) ? [...current, id] : current)),
  }
}

// Fills one icon from the bottom up: it creeps on while the server works, never
// jumps, and lands full once the update is in or Möbius has it. One that failed
// empties again.
function useFill({ on, status, keeps, onLand }) {
  const ref = useRef(null)
  const statusRef = useRef(status)
  statusRef.current = status
  const keepsRef = useRef(keeps)
  keepsRef.current = keeps
  const landRef = useRef(onLand)
  landRef.current = onLand
  useEffect(() => {
    if (!on) return undefined
    const start = performance.now()
    let last = start
    let fill = 0
    let landing = null
    let frame = 0
    let timer = 0
    const tick = now => {
      const passed = Math.max(0, now - start)
      if (!landing && FINISHED_ENTRY_STATUSES.includes(statusRef.current)) {
        landing = { from: fill, at: passed, ms: Math.max(FILL_MS - passed, LAND_MS), to: statusRef.current === 'updated' || keepsRef.current ? 1 : 0 }
      }
      const part = landing ? Math.min(1, (passed - landing.at) / landing.ms) : 0
      if (landing) fill = landing.from + (landing.to - landing.from) * (1 - (1 - part) ** 2)
      else {
        const { to, ms } = CREEP[statusRef.current] || CREEP.queued
        fill += Math.max(0, to - fill) * (1 - Math.exp(-Math.max(0, now - last) / ms))
      }
      last = now
      ref.current?.style.setProperty('--fill', fill.toFixed(4))
      if (part < 1) frame = nextFrame(tick)
      else timer = setTimeout(() => landRef.current(), SETTLE_MS)
    }
    frame = nextFrame(tick)
    return () => { cancelFrame(frame); clearTimeout(timer) }
  }, [on])
  return ref
}

const iconItemOf = entry => {
  const url = installedIconUrl(entry.installedApp || entry.prepared?.installedApp, null)
  return url ? { ...entry.item, installed_icon_url: url } : entry.item
}

// The rows and columns that show `count` icons as large as the page allows.
function iconGrid(count, phone) {
  const [width, height, icon] = phone ? [350, 200, 132] : [620, 244, 156]
  let best = null
  for (let columns = 1; columns <= count; columns++) {
    const lines = Math.ceil(count / columns)
    const cell = Math.min(width / columns, height / lines)
    const empty = columns * lines - count
    if (!best || cell > best.cell || (cell === best.cell && empty < best.empty)) best = { columns, lines, cell, empty }
  }
  const scale = Math.min(count === 1 ? 0.9 : 0.8, best.cell * 0.8 / icon)
  return { ...best, scale, pitch: scale * icon / 0.8 }
}

// Where one icon sits: in a grid while the apps have the page together, or in a
// row beside the one app the page is about.
function iconPlace({ index, count, offset, phone }) {
  if (offset === null) {
    const { columns, lines, scale, pitch } = iconGrid(Math.max(count, 1), phone)
    const line = Math.floor(index / columns)
    const inLine = line === lines - 1 ? count - columns * (lines - 1) : columns
    return { x: (index % columns - (inLine - 1) / 2) * pitch, y: (line - (lines - 1) / 2) * pitch, scale, opacity: 1 }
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

function FlowIcon({ entry, index, place, state, moving, onLand, token }) {
  const flight = useTakeoff(entry.item.id, index)
  const ref = useFill({ on: moving && state === 'filling', status: entry.status, keeps: withMobius(entry), onLand })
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
      {state === 'landed' ? <span className="st-flow-tick"><Check width="62%" height="62%" /></span> : null}
    </span>
  )
}

function FlowIcons({ entries, step, focus, play, token, phone }) {
  const line = step === 'go' ? entries.filter(takesPart)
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
        const state = step !== 'go' || at < 0 ? 'full' : !play.has(entry) ? 'filling' : entry.status === 'updated' ? 'landed' : withMobius(entry) ? 'fixing' : 'empty'
        return (
          <FlowIcon key={entry.item.id} entry={entry} index={index} token={token} state={state}
            moving={play.moving} onLand={() => play.land(entry.item.id)}
            place={{ ...place, opacity: hidden ? 0 : entry.decision === 'skipped' ? 0.25 : place.opacity }} />
        )
      })}
    </div>
  )
}

// While the apps update, the page tells about one after another.
const NEWS_MS = 3600
function useNews(waiting, on) {
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    if (!on) return undefined
    const timer = setInterval(() => setTurn(value => value + 1), NEWS_MS)
    return () => clearInterval(timer)
  }, [on])
  const others = waiting.filter(entry => !entry.store)
  const about = others.length ? others : waiting
  return on && about.length ? about[turn % about.length] : null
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
// Why Möbius is at work on these updates: the owner's own changes, or an
// update that did not go through.
export function fixingReason(fixes, subject = '') {
  const many = fixes.length > 1
  const failed = fixes.filter(fix => fix?.failure).length
  if (!failed) return `You changed ${subject || (many ? 'these apps' : 'this app')} yourself, so Möbius is fitting the ${many ? 'updates' : 'update'} around your changes.`
  if (failed === fixes.length) return `${subject ? `${subject} didn’t update` : many ? 'These updates didn’t go through' : 'This update didn’t go through'}, so Möbius is finding out why and fixing it.`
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
  const news = useNews(play.waiting, step === 'go')
  const current = entries.find(entry => entry.item.id === focus) || news
  const tone = useIconTone(current ? installedIconUrl(current.installedApp || current.prepared?.installedApp) : null)
  // One change to read about each app. It stays put once the update has landed
  // and nothing newer is left to compare with.
  const notes = useChangeNotes({ entry: news, token })
  const noteRef = useRef({})
  if (current && notes?.items.length) noteRef.current[current.item.id] = notes.items[0]
  const skipped = entries.filter(entry => entry.decision === 'skipped')
  const ready = entries.filter(entry => entry.status === 'ready' && entry.decision !== 'skipped')
  const updated = entries.filter(entry => entry.status === 'updated')
  const fixing = entries.filter(entry => isFixing(entry))
  const problems = entries.filter(entry => (entry.status === 'conflict' || entry.status === 'failed' || entry.status === 'history_restart') && !fixing.includes(entry))
  const locked = phase !== 'review' || agentReviewing
  const act = { fix: onFix, retry: onRetry, ask: entry => onAskAgent([entry]), history: onAcceptHistory }

  useEffect(() => { onTone?.(tone); return () => onTone?.(null) }, [tone, onTone])
  // The Store's own update reloads this page, so it waits for the others to land.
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
      const storeLeft = play.waiting.some(entry => entry.store)
      const change = noteRef.current[news?.item.id]
      const handed = entries.filter(entry => withMobius(entry) && play.has(entry))
      return {
        say: <Say titleRef={titleRef} title={play.total === 1 && news ? `Updating ${appName(news)}` : `Updating ${apps(play.total)}`}
          note={error || (review.local || storeLeft ? 'Keep the Store open until this finishes' : 'You can leave, it keeps going')}>
          {play.total > 1 ? <p className="st-flow-count">{play.done} of {play.total} done{handed.length ? ` · Möbius has ${handed.length === 1 ? appName(handed[0]) : handed.length}` : ''}</p> : null}
          <p key={news?.item.id} className="is-why is-note" aria-hidden="true">{news?.store ? 'The App Store goes last, then it reloads by itself.'
            : !news ? 'Almost there.' : `${play.total > 1 ? `${appName(news)}: ` : ''}${change || 'Getting the new version'}`}</p>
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
                  <span><b>{appName(entry)}</b><i>{problem ? problem.kind === 'history' ? problem.text : sentence(entry.error || 'This update could not be completed') : fixTitle(entry.fix)}</i></span>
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
      const paused = fixing.find(entry => entry.fix?.paused)
      if (paused) {
        return {
          say: <Say titleRef={titleRef} title={PAUSED_TITLE} note={rest}><p>The {appName(paused)} update isn’t finished. Open the chat when you want Möbius to go on.</p>
            <p className="is-why">Your {fixing.length === 1 ? 'version keeps' : 'versions keep'} working meanwhile.</p></Say>,
          actions: <><Quiet onClick={onClose}>Later</Quiet><Main onClick={() => onOpenFix(paused.fix)}>Open chat</Main></>,
        }
      }
      const chat = fixing.find(entry => entry.fix?.chatId)?.fix
      return {
        say: <Say titleRef={titleRef} working title={FIXING_TITLE} note={rest}>
          <p>{fixingReason(fixing.map(entry => entry.fix), list(fixing.map(appName)))}</p>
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
      <FlowIcons entries={entries} step={step} focus={focus} play={play} token={token} phone={phone} />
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
export function updateState({ review = null, stage = null, fixing = false, ready = false }) {
  const entry = review?.entries?.[0] || null
  if (review && ['checking', 'submitting', 'applying'].includes(review.phase)) return { kind: 'busy', label: 'Updating' }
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
  const still = fix?.asking || fix?.paused
  if (state?.kind === 'fixing') return (
    <div className="st-up-note is-fixing" role="status">
      <b>{fixTitle(fix)}{fix?.at && !still ? <i>{workingFor(fix.at)}</i> : null}</b>
      {still ? null : <WorkingLines />}
      <p>{fix?.asking ? ASKING_TEXT : fix?.paused ? PAUSED_TEXT : `${fixingReason([fix])} Your version keeps working until it’s done.`}</p>
      {fix?.chatId ? <div className="st-flow-actions"><FixChatButton name={name} fix={fix} onOpen={onOpenFix} className="st-flow-quiet" /></div> : null}
    </div>
  )
  if (state?.kind === 'failed') return <div className="st-up-note" role="alert">{inRow ? null : <b>{name} didn’t update</b>}<p>{state.text} Your version still works.</p></div>
  return null
}
