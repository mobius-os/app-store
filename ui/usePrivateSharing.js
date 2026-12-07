import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { loadPrivateInvites, loadPrivateShares, loadReceivedPrivateApps } from '../api.js'
import { acceptedNotInstalled, invitesWaiting, sharedByIndex } from '../private-sharing.js'

// Accepted invites not installed yet, kept so closing the install sheet never
// strands an accepted app: it stays in Invites with Get and Leave.
export const ACCEPTED_KEY = 'private-accepted.json'
// Returning to the Store re-reads invites at most this often; each read asks
// GitHub on the server.
const RETURN_REFRESH_MS = 60_000

// Private sharing state for the Store: invites waiting for the owner, the
// installed apps someone shared with them, and (only while Your apps is open)
// the apps they share. `available` is null until the first answer, then false
// on a Möbius without the routes; callers show nothing new until it is true.
export function usePrivateSharing({ token, sharesWanted = false }) {
  const [invites, setInvites] = useState({ available: null, privateAccess: true, items: [] })
  const [received, setReceived] = useState({ available: null, apps: [] })
  const [shares, setShares] = useState({ available: null, github: null, items: [], error: '' })
  const [accepted, setAccepted] = useState([])
  // Remember and forget run after awaits; they read the latest list here.
  const acceptedRef = useRef([])
  const turns = useRef({})
  const lastInvitesRead = useRef(0)

  // Newest read wins per resource; a failed read keeps what was last known.
  const read = useCallback(async (resource, load, commit) => {
    const turn = {}
    turns.current[resource] = turn
    try {
      const result = await load(token)
      if (turns.current[resource] === turn) commit(result)
      return result
    } catch (error) {
      return { error }
    }
  }, [token])

  const refreshInvites = useCallback(() => {
    lastInvitesRead.current = Date.now()
    return read('invites', loadPrivateInvites, result => setInvites(result.available
      ? { available: true, privateAccess: result.privateAccess, items: result.invites }
      : { available: false, privateAccess: true, items: [] }))
  }, [read])
  const refreshReceived = useCallback(() => read('received', loadReceivedPrivateApps,
    result => setReceived(result.available ? { available: true, apps: result.apps } : { available: false, apps: [] })), [read])
  const refreshShares = useCallback(async () => {
    const result = await read('shares', loadPrivateShares, next => setShares(next.available
      ? { available: true, github: next.github, items: next.shares, error: '' }
      : { available: false, github: null, items: [], error: '' }))
    if (result?.error) setShares(current => ({ ...current, error: result.error.message || 'Private shares could not be loaded.' }))
    return result
  }, [read])

  useEffect(() => {
    void refreshInvites()
    void refreshReceived()
    const store = window.mobius?.storage
    let live = true
    store?.get?.(ACCEPTED_KEY)?.then?.(value => {
      if (!live || !Array.isArray(value)) return
      acceptedRef.current = value
      setAccepted(value)
    })?.catch?.(() => {})
    return () => { live = false }
  }, [refreshInvites, refreshReceived])

  useEffect(() => {
    if (sharesWanted) void refreshShares()
  }, [sharesWanted, refreshShares])

  // Coming back to the Store (from GitHub, Settings or another app) picks up
  // invites that arrived meanwhile. Only once routes are known to exist.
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

  // Storage writes stay outside state updaters, which React may run twice.
  const saveAccepted = useCallback((change) => {
    const next = change(acceptedRef.current)
    acceptedRef.current = next
    setAccepted(next)
    window.mobius?.storage?.set?.(ACCEPTED_KEY, next)?.catch?.(() => {})
  }, [])
  const other = repository => item => String(item?.repository || '').toLowerCase() !== String(repository || '').toLowerCase()
  const rememberAccepted = useCallback((entry) => {
    saveAccepted(list => [entry, ...list.filter(other(entry.repository))].slice(0, 20))
  }, [saveAccepted])
  const forgetAccepted = useCallback((repository) => {
    saveAccepted(list => list.filter(other(repository)))
  }, [saveAccepted])
  const dropInvite = useCallback((id) => {
    setInvites(current => ({ ...current, items: current.items.filter(invite => invite.id !== id) }))
  }, [])

  const pendingInstalls = useMemo(() => acceptedNotInstalled(accepted, received.apps), [accepted, received.apps])
  const sharedBy = useMemo(() => sharedByIndex(received.apps), [received.apps])
  const sharesByAppId = useMemo(() => new Map(shares.items.map(share => [share.appId, share])), [shares.items])
  return {
    invitesAvailable: invites.available === true,
    privateAccess: invites.privateAccess,
    invites: invites.items,
    pendingInstalls,
    waiting: invites.available === true ? invitesWaiting(invites.items, pendingInstalls) : 0,
    sharedBy,
    sharesAvailable: shares.available === true,
    shares,
    sharesByAppId,
    refreshInvites,
    refreshReceived,
    refreshShares,
    rememberAccepted,
    forgetAccepted,
    dropInvite,
  }
}
