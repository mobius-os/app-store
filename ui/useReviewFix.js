import { useEffect, useState } from 'react'
import { LISTING_AGENT_POLL_MS, listingAgentRunAfterStatus, observedListingAgentRun, startedListingAgentRun } from '../domain.js'

// The agent fixing a version the Store didn't approve, as the app's page shows
// it: undefined while that is still being read, null when none was asked, else
// { chatId, active, awaitingOwner } or { starting }. `ask` and `status` each
// name one version, so a later rejection starts without the earlier chat.
export function useReviewFix(app, review, { ask, status }) {
  const rejected = !!app && !!ask && review?.status === 'rejected'
  const key = rejected ? `${app.id}:${review.commit_sha}` : ''
  const [current, setCurrent] = useState({ key: '', fix: undefined })
  const fix = current.key === key ? current.fix : undefined
  const update = (next) => setCurrent((held) => {
    const before = held.key === key ? held.fix : undefined
    return { key, fix: typeof next === 'function' ? next(before) : next }
  })

  useEffect(() => {
    if (!key) return undefined
    let left = false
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
    const next = started?.chatId ? startedListingAgentRun(null, { appId: app.id, chatId: started.chatId }) : null
    // Another app's page may be open by now, and what it shows is its own.
    setCurrent((held) => (held.key === key ? { key, fix: next } : held))
  }

  return { fix, start }
}
