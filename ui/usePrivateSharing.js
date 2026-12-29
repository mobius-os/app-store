import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadPrivateInvites, loadPrivateShares, loadReceivedPrivateApps } from '../api.js'
import { acceptedNotInstalled, invitesWaiting, sharedByIndex } from '../private-sharing.js'

// Returning to the Store re-reads invites at most this often; each read asks
// GitHub on the server.
const RETURN_REFRESH_MS = 60_000

const repositoryKey = repository => String(repository || '').toLowerCase()

// Private sharing state for the Store: invites waiting for the owner, the
// installed apps someone shared with them, accepted shares not installed yet,
// and (on demand in Your apps and Sent) the apps they share. `available` is null
// until the first answer, then false only on a Möbius without the routes. That
// answer waits on GitHub, so the Shared tab shows until it is false; callers
// show nothing else new until it is true. Any other failed read keeps the
// feature with what was last known and an `error` the Invites tab shows.
export function usePrivateSharing({ token, sharesWanted = false }) {
  const [invites, setInvites] = useState({ available: null, privateAccess: true, items: [], error: null })
  const [received, setReceived] = useState({ available: null, apps: [], pending: [], settled: false })
  const [shares, setShares] = useState({ available: null, github: null, items: [], loading: false, error: '' })
  // Accepts made this session, until the platform's pending list names them.
  // The platform's received records are the source of truth; nothing here is
  // stored, so no accepted app depends on the Store having saved it.
  const [justAccepted, setJustAccepted] = useState([])
  const turns = useRef({})
  const lastInvitesRead = useRef(0)

  // Newest read wins per resource; a failed read keeps what was last known.
  const read = useCallback(async (resource, load, commit, fail) => {
    const turn = {}
    turns.current[resource] = turn
    try {
      const result = await load(token)
      if (turns.current[resource] === turn) commit(result)
      return result
    } catch (error) {
      if (turns.current[resource] === turn) fail?.(error)
      return { error }
    }
  }, [token])

  const refreshInvites = useCallback(() => {
    lastInvitesRead.current = Date.now()
    return read('invites', loadPrivateInvites, result => setInvites(result.available
      ? { available: true, privateAccess: result.privateAccess, items: result.invites, error: null }
      : { available: false, privateAccess: true, items: [], error: null }),
    // The routes exist (a missing route resolves, never throws), so the tab
    // stays with an error state instead of vanishing.
    error => setInvites(current => ({ ...current, available: true, error })))
  }, [read])
  const refreshReceived = useCallback(() => read('received', loadReceivedPrivateApps,
    result => setReceived(result.available
      ? { available: true, apps: result.apps, pending: result.pending || [], settled: true }
      : { available: false, apps: [], pending: [], settled: true }),
    () => setReceived(current => ({ ...current, settled: true }))), [read])
  const refreshShares = useCallback(() => {
    setShares(current => ({ ...current, loading: true, error: '' }))
    return read('shares', loadPrivateShares, next => setShares({
      available: next.available, github: next.github ?? null, items: next.shares ?? [], loading: false, error: '',
    }), error => setShares(current => ({
      ...current, loading: false, error: error.message || 'Private shares could not be loaded.',
    })))
  }, [read])

  useEffect(() => {
    void refreshInvites()
    void refreshReceived()
  }, [refreshInvites, refreshReceived])

  useEffect(() => {
    if (sharesWanted) void refreshShares()
  }, [sharesWanted, refreshShares])

  // Coming back to the Store (from GitHub, Settings or another app) picks up
  // invites that arrived meanwhile, and retries a read that failed. Only once
  // routes are known to exist.
  useEffect(() => {
    if (invites.available !== true) return undefined
    const onReturn = () => {
      if (document.visibilityState === 'hidden' || Date.now() - lastInvitesRead.current < RETURN_REFRESH_MS) return
      void refreshInvites()
      void refreshReceived()
    }
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => {
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [invites.available, refreshInvites, refreshReceived])

  // "Try again" on the Invites tab: both lists, now.
  const retry = useCallback(() => Promise.allSettled([refreshInvites(), refreshReceived()]), [refreshInvites, refreshReceived])

  const rememberAccepted = useCallback((entry) => {
    setJustAccepted(list => [entry, ...list.filter(item => repositoryKey(item.repository) !== repositoryKey(entry.repository))])
  }, [])
  // Leaving or installing takes the app out of the waiting list at once; the
  // platform's next answer confirms it.
  const forgetAccepted = useCallback((repository) => {
    const other = item => repositoryKey(item.repository) !== repositoryKey(repository)
    setJustAccepted(list => list.filter(other))
    setReceived(current => ({ ...current, pending: current.pending.filter(other) }))
  }, [])
  const dropInvite = useCallback((id) => {
    setInvites(current => ({ ...current, items: current.items.filter(invite => invite.id !== id) }))
  }, [])

  const pendingInstalls = useMemo(
    () => acceptedNotInstalled(received.pending, received.apps, justAccepted),
    [received.pending, received.apps, justAccepted],
  )
  const sharedBy = useMemo(() => sharedByIndex(received.apps), [received.apps])
  const sharesByAppId = useMemo(() => new Map(shares.items.map(share => [share.appId, share])), [shares.items])
  return {
    invitesAvailable: invites.available !== false,
    // Shared lists nothing until both first reads end, failed or not: accepted
    // apps go above the invites and would push their buttons down.
    invitesChecking: invites.available === null || !received.settled,
    privateAccess: invites.privateAccess,
    invites: invites.items,
    invitesError: invites.error,
    pendingInstalls,
    waiting: invites.available === true ? invitesWaiting(invites.items, pendingInstalls) : 0,
    sharedBy,
    sharesAvailable: shares.available === true,
    shares,
    sharesByAppId,
    refreshInvites,
    refreshReceived,
    refreshShares,
    retry,
    rememberAccepted,
    forgetAccepted,
    dropInvite,
  }
}
