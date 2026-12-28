import { useEffect, useState } from 'react'
import { LISTING_AGENT_POLL_MS, listingAgentRunAfterStatus, observedListingAgentRun, startedListingAgentRun } from '../domain.js'

// The agent fixing a version the Store didn't approve, as the app's page shows
// it: undefined while that is still being read, null when none was asked, else
// { chatId, active, awaitingOwner } or { starting }. `ask` and `status` each
// name one version, so a later rejection starts without the earlier chat.
export function useReviewFix(app, review, { ask, status }) {
  const rejected = !!app && !!ask && review?.status === 'rejected'
  const key = rejected ? `${app.id}:${review.commit_sha}` : ''
  // By version, so an answer that comes after another page opened stays its own.
  const [fixes, setFixes] = useState({})
  const fix = fixes[key]
  const update = (next) => setFixes((held) => ({ ...held, [key]: typeof next === 'function' ? next(held[key]) : next }))

  useEffect(() => {
    if (!key) return undefined
    let left = false
    // Work under way is followed on; anything else is read again.
    update((held) => (held?.starting || held?.active ? held : undefined))
    status(app, review).catch(() => null).then((chat) => {
      if (left) return
      // A request made meanwhile is newer than this answer.
      update((held) => held || (chat?.id
        ? observedListingAgentRun(app.id, chat) || { chatId: chat.id, active: false, awaitingOwner: false } : null))
    })
    return () => { left = true }
  }, [key])

  const active = !!fix?.active
  useEffect(() => {
    if (!key || !active) return undefined
    let left = false
    let busy = false
    const timer = setInterval(async () => {
      if (busy || window.mobius?.visible === false) return
      busy = true
      try {
        const chat = await status(app, review)
        if (!left) update((held) => (held ? listingAgentRunAfterStatus(held, chat) : held))
      } catch { /* the next look asks again */ } finally { busy = false }
    }, LISTING_AGENT_POLL_MS)
    return () => { left = true; clearInterval(timer) }
  }, [key, active])

  async function start() {
    if (!key || fix) return
    update({ starting: true })
    const started = await ask(app, review)
    update(started?.chatId ? startedListingAgentRun(null, { appId: app.id, chatId: started.chatId }) : null)
  }

  return { fix, start }
}
