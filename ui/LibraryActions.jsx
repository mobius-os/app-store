import { useEffect, useRef, useState } from 'react'
import { Check } from '@openai/apps-sdk-ui/components/Icon'
import { ProgressFill } from './ProgressFill.jsx'

// One app's Update, wherever the app is listed. `state` comes from
// updateState (UpdateReviewModal.jsx), whose UpdateNote says the rest. Update
// all fills every row's button at once.
const DONE_MS = 2600

// Möbius is on it: small talk in place of a spinner. The lines are for company
// and claim nothing about the work; a screen reader hears the plain fact once.
export const WORKING_LINES = [
  'Untangling the loop', 'Measuring twice, merging once', 'Asking the pixels nicely', 'Making tea for the compiler',
  'Looking for the other side', 'Introducing old code to new', 'Giving the bugs a stern look', 'Folding space, neatly',
  'Moving a semicolon with care', 'Checking behind the sofa', 'Counting to infinity, twice', 'Humming while it works',
  'Following the strip around', 'Watering the variables', 'Reading the small print', 'Sharpening tiny pencils',
  'Negotiating with a bracket', 'Keeping your best bits', 'Walking the code around', 'Tightening a loose loop',
  'Dusting off a function', 'Thinking in circles, on purpose', 'Teaching buttons new tricks', 'Lining up the ducks',
]
const LINE_MS = 3400

function shuffled(lines) {
  const next = [...lines]
  for (let at = next.length - 1; at > 0; at--) {
    const other = Math.floor(Math.random() * (at + 1))
    ;[next[at], next[other]] = [next[other], next[at]]
  }
  return next
}

export function WorkingLines({ className = '' }) {
  const [lines] = useState(() => shuffled(WORKING_LINES))
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTurn(value => value + 1), LINE_MS)
    return () => clearInterval(timer)
  }, [])
  return (
    <span className={`st-lines ${className}`}>
      <span className="st-sr-only">Working with an agent</span>
      {turn ? <span key={turn - 1} className="is-past" aria-hidden="true">{lines[(turn - 1) % lines.length]}</span> : null}
      <span key={turn} className="is-now" aria-hidden="true">{lines[turn % lines.length]}</span>
    </span>
  )
}

// The chat behind work that stopped: the owner answers what it asked, or lets it
// go on. While it works, UpdateButton opens the chat.
export function FixChatButton({ name, fix, onOpen, className = 'st-up-pill' }) {
  if (!fix?.chatId) return null
  return (
    <button type="button" className={className} onClick={() => onOpen(fix)}
      aria-label={fix.asking ? `Answer Möbius about ${name}` : `Open the chat about ${name}`}>{fix.asking ? 'Answer' : 'Open chat'}</button>
  )
}

// How long Möbius has been working; the Store looks again every few seconds.
export function workingFor(since) {
  const minutes = Math.floor((Date.now() - since) / 60_000)
  if (!since || minutes < 1) return 'Just started'
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

// An agent has the update and goes on by itself: still updating, only slower.
export const agentWorks = (state, fix) => state?.kind === 'fixing' && !fix?.asking && !fix?.paused

// The button itself fills while the app updates, then says so. When an agent
// takes over it goes on filling, and opens the agent's chat.
export function UpdateButton({ name, state, fix = null, disabled = false, onUpdate, onOpenFix, onSettled, className = '' }) {
  const done = state?.kind === 'done'
  const settledRef = useRef(onSettled)
  settledRef.current = onSettled
  useEffect(() => {
    if (!done) return undefined
    const timer = setTimeout(() => settledRef.current?.(), DONE_MS)
    return () => clearTimeout(timer)
  }, [done])
  const agent = agentWorks(state, fix)
  if (!state || state.kind === 'ask' || (state.kind === 'fixing' && !agent)) return null
  if (state.kind === 'warned') return <button type="button" className={`st-up-pill ${className}`} onClick={onSettled} aria-label={`Close the note about ${name}`}>OK</button>
  const busy = state.kind === 'busy' || agent
  const chat = agent && !!fix?.chatId
  const label = state.kind === 'failed' ? state.label || 'Try again' : state.kind === 'blocked' ? state.label : 'Update'
  return (
    <button type="button" className={`st-up-pill ${className}`} data-kind={busy ? 'busy' : state.kind} disabled={!chat && (disabled || busy || done)} onClick={chat ? () => onOpenFix(fix) : onUpdate}
      data-chat={chat || undefined}
      aria-label={done ? `${name} is updated` : chat ? `See the chat about ${name}` : state.kind === 'blocked' ? `${label}, which ${name} needs` : `${label} ${name}`}>
      {/* Only an update that is in fills up; anything else gets a fresh button. */}
      <ProgressFill key={busy || done ? 'run' : 'rest'} busy={busy} long since={agent ? fix?.at : 0} label={chat ? 'See chat' : state.label || 'Updating'}>
        {done ? <><Check width={16} height={16} aria-hidden="true" />{state.label || 'Updated'}</> : label}
      </ProgressFill>
    </button>
  )
}
