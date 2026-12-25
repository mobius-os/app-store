import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { TriangleExclamationErrorWarning } from '@openai/apps-sdk-ui/components/Icon'
import { fetchRecentChanges } from '../api.js'
import { StatusBadge } from './StatusBadge.jsx'

const versionLabel = value => /^v/i.test(value) ? value : `v${value}`

export function LibraryUpdateInfo({ from, to, note, accessChange, showAccess = true }) {
  const same = !!(from && to && versionLabel(from) === versionLabel(to))
  const summary = same ? 'Rebuilt'
    : from && to ? `${versionLabel(from)} → ${versionLabel(to)}`
      : to ? versionLabel(to) : 'Update available'
  const widens = accessChange === 'widens'
  const access = !showAccess || accessChange === 'unchanged' ? ''
    : widens ? 'Requests broader access'
      : accessChange === 'changed' ? 'Changes app access' : 'Access not verified'

  return (
    <div className="st-card-update-summary">
      <div className="st-card-update-line" title={[summary, note].filter(Boolean).join(' · ')}>
        <span className="st-card-update-version">{summary}</span>
        {note ? <><span className="st-sep"> · </span><span className="st-card-update-note">{note}</span></> : null}
      </div>
      {access ? (
        <StatusBadge tone={widens ? 'warning' : 'neutral'}>
          {widens ? <TriangleExclamationErrorWarning className="st-access-widening-icon" width={14} height={14} aria-hidden="true" /> : null}
          {access}
        </StatusBadge>
      ) : null}
    </div>
  )
}

const NO_CHANGES = { items: [], date: '' }

// The changes an app's waiting update brings, newest first, from the public
// history of its source: { items: [text], date }, empty when there is none to
// read. Null while reading. Only a hint: the review pins the exact release.
export function useSourceChanges({ manifestUrl, since, revision, token }) {
  const key = manifestUrl && since ? `${manifestUrl}|${since}|${revision || ''}` : null
  const [read, setRead] = useState(null)
  useEffect(() => {
    if (!key) return undefined
    let live = true
    fetchRecentChanges({ manifestUrl, sinceCommit: since, cacheRevision: revision || '', token, limit: Infinity })
      .then(result => { if (live) setRead({ key, items: (result?.items || []).map(item => item.text), date: result?.sourceDate || result?.items?.[0]?.date || '' }) })
    return () => { live = false }
  }, [key, manifestUrl, since, revision, token])
  if (!key) return NO_CHANGES
  return read?.key === key ? read : null
}

// Updates Möbius is fixing in the background, by installed app id:
// { chatId, at }, with `failure` for one that failed rather than met the
// owner's changes. The Store keeps them, so a row still says so after a reload;
// `known` adds the ones the server's own update results name. One that has not
// finished in an hour goes back to being offered: asking again joins the work
// if it is still running and starts it again if it stopped. One known to be
// working, or to wait for the owner's answer (`asking`), stays however long it
// takes. `live` is what Möbius says about a blocked update's chat right now,
// by app id: { chatId, running, asking, paused }. A `paused` one waits until the
// owner opens its chat; offering the update again could not move it. A failed
// update has no such answer from Möbius: the Store reads its chat (`see`).
const FIXES_KEY = 'update-fixes.json'
const FIX_TRUST_MS = 60 * 60 * 1000
const FIX_CHECK_MS = 20_000
// A turn may take a moment to start, or to hand over to the next one.
const FIX_IDLE_MS = 60_000

export function currentFixes(kept, live = {}, now = Date.now()) {
  const active = {}
  for (const id of new Set([...Object.keys(kept), ...Object.keys(live)])) {
    const fix = kept[id]?.chatId ? kept[id] : null
    const chat = live[id]
    if (chat?.running || chat?.asking || chat?.paused) active[id] = { ...(fix?.chatId === chat.chatId ? fix : { chatId: chat.chatId }), asking: !!chat.asking, ...(chat.paused ? { paused: true } : {}) }
    // The Store reads a failed update's chat itself, so that look decides.
    else if (fix && ((fix.failure && !chat) || now - fix.at < FIX_TRUST_MS)) active[id] = { ...fix, asking: false }
  }
  return active
}

export function useFixes(known, live) {
  const [kept, setKept] = useState({})
  // What the chats about failed updates are doing, as `live` says of the others.
  const [seen, setSeen] = useState({})
  const [now, setNow] = useState(() => Date.now())
  const keptRef = useRef(kept)
  const write = useCallback(next => {
    keptRef.current = next
    setKept(next)
    setNow(Date.now())
    window.mobius?.storage?.set?.(FIXES_KEY, next)?.catch?.(() => {})
  }, [])
  useEffect(() => {
    let live = true
    window.mobius?.storage?.get?.(FIXES_KEY)?.then?.(value => {
      if (!live || !value || typeof value !== 'object' || Array.isArray(value)) return
      keptRef.current = { ...value, ...keptRef.current }
      setKept(keptRef.current)
    })?.catch?.(() => {})
    return () => { live = false }
  }, [])
  const unsee = ids => setSeen(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !ids.includes(Number(id)))))
  const begin = useCallback((ids, chatId, failure = false) => {
    const at = Date.now()
    unsee(ids)
    write({ ...keptRef.current, ...Object.fromEntries(ids.map(id => [id, { chatId, at, ...(failure ? { failure } : {}) }])) })
  }, [write])
  const end = useCallback(ids => {
    // Kept as ended, so an older server result cannot bring it back.
    unsee(ids)
    write({ ...keptRef.current, ...Object.fromEntries(ids.map(id => [id, { at: 0 }])) })
  }, [write])
  // One look at the chat about a failed update, as it was asked for under
  // `chatId`. A deleted chat ends the fix; a stopped one waits for the owner.
  const see = useCallback((id, chatId, chat) => {
    const fix = keptRef.current[id]
    if (!fix?.failure || fix.chatId !== chatId) return
    if (!chat) return end([id])
    if (chat.id !== chatId) write({ ...keptRef.current, [id]: { ...fix, chatId: chat.id } })
    setSeen(prev => {
      const ranAt = chat.running ? Date.now() : prev[id]?.ranAt || fix.at
      const running = chat.running || (!chat.awaitingOwner && Date.now() - ranAt < FIX_IDLE_MS)
      const asking = !running && chat.needsOwner
      return { ...prev, [id]: { chatId: chat.id, ranAt, running, asking, paused: !running && !asking } }
    })
  }, [end, write])
  const active = useMemo(() => currentFixes({ ...known, ...kept }, { ...seen, ...live }, now), [known, kept, seen, live, now])
  const key = Object.keys(active).sort().join(',')
  return { active, key, begin, end, see, tick: useCallback(() => setNow(Date.now()), []) }
}

// Watches running fixes until each one lands: Möbius reports app changes, and
// a quiet look now and then covers the rest.
export function useFixWatch(key, look) {
  const lookRef = useRef(look)
  lookRef.current = look
  useEffect(() => {
    if (!key) return undefined
    const ids = key.split(',').map(Number)
    const check = () => { if (document.visibilityState === 'visible') void lookRef.current(ids) }
    const onManagedAppEvent = event => {
      if (event.source !== window.parent || event?.data?.type !== 'moebius:managed-app-event') return
      const changed = Number(event.data.event?.appId)
      if (!Number.isFinite(changed) || ids.includes(changed)) void lookRef.current(ids)
    }
    window.addEventListener('message', onManagedAppEvent)
    document.addEventListener('visibilitychange', check)
    window.addEventListener('focus', check)
    const timer = setInterval(check, FIX_CHECK_MS)
    void lookRef.current(ids)
    return () => {
      window.removeEventListener('message', onManagedAppEvent)
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('focus', check)
      clearInterval(timer)
    }
  }, [key])
}
