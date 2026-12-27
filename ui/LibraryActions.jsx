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

// `intro` is said first, then again after every few lines, where nothing else
// on the row says what is going on.
export function WorkingLines({ intro = '', className = '' }) {
  const [lines] = useState(() => {
    const mixed = shuffled(WORKING_LINES)
    return intro ? mixed.flatMap((line, index) => (index % 4 ? [line] : [intro, line])) : mixed
  })
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => setTurn(value => value + 1), LINE_MS)
    return () => clearInterval(timer)
  }, [])
  return (
    <span className={`st-lines ${className}`}>
      <span className="st-sr-only">Möbius is working on it</span>
      {turn ? <span key={turn - 1} className="is-past" aria-hidden="true">{lines[(turn - 1) % lines.length]}</span> : null}
      <span key={turn} className="is-now" aria-hidden="true">{lines[turn % lines.length]}</span>
    </span>
  )
}

// The chat behind the work: the owner can watch it from here, or go and answer
// what it asked. Never needed for the update itself, so never a filled button.
export function FixChatButton({ name, fix, onOpen, className = 'st-up-pill' }) {
  if (!fix?.chatId) return null
  return (
    <button type="button" className={className} onClick={() => onOpen(fix)}
      aria-label={fix.asking ? `Answer Möbius about ${name}` : `${fix.paused ? 'Open' : 'See'} the chat about ${name}`}>{fix.asking ? 'Answer' : fix.paused ? 'Open chat' : 'See chat'}</button>
  )
}

// How long Möbius has been working; the Store looks again every few seconds.
export function workingFor(since) {
  const minutes = Math.floor((Date.now() - since) / 60_000)
  if (!since || minutes < 1) return 'Just started'
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

// The button itself fills while the app updates, then says so.
export function UpdateButton({ name, state, disabled = false, onUpdate, onSettled, className = '' }) {
  const done = state?.kind === 'done'
  const settledRef = useRef(onSettled)
  settledRef.current = onSettled
  useEffect(() => {
    if (!done) return undefined
    const timer = setTimeout(() => settledRef.current?.(), DONE_MS)
    return () => clearTimeout(timer)
  }, [done])
  if (!state || state.kind === 'ask' || state.kind === 'fixing') return null
  if (state.kind === 'warned') return <button type="button" className={`st-up-pill ${className}`} onClick={onSettled} aria-label={`Close the note about ${name}`}>OK</button>
  const busy = state.kind === 'busy'
  const label = state.kind === 'failed' ? state.label || 'Try again' : state.kind === 'blocked' ? state.label : 'Update'
  return (
    <button type="button" className={`st-up-pill ${className}`} data-kind={state.kind} disabled={disabled || busy || done} onClick={onUpdate}
      aria-label={done ? `${name} is updated` : state.kind === 'blocked' ? `${label}, which ${name} needs` : `${label} ${name}`}>
      {/* Only an update that is in fills up; anything else gets a fresh button. */}
      <ProgressFill key={busy || done ? 'run' : 'rest'} busy={busy} label={state.label || 'Updating'}>
        {done ? <><Check width={16} height={16} aria-hidden="true" />Updated</> : label}
      </ProgressFill>
    </button>
  )
}
