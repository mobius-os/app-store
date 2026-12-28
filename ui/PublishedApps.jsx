/* PublishedApps is the creator's view of apps they have already published:
   one simple list, then one page per app with its numbers and reviews. */
import { ChevronLeft, ChevronRight } from '@openai/apps-sdk-ui/components/Icon'
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { formatCount, publishedStatusLine, reviewProgress } from '../domain.js'
import { StarIcon } from './CommunityFeedback.jsx'

function AppIcon({ app, size = 48 }) {
  return (
    <div className="st-publish-icon" aria-hidden="true" style={{ width: size, height: size }}>
      <span>{String(app?.name || app?.slug || '?').trim().slice(0, 1).toUpperCase()}</span>
      {app?.icon_url ? (
        <img src={app.icon_url} alt="" width={size} height={size}
             onError={(event) => { event.currentTarget.hidden = true }} />
      ) : null}
    </div>
  )
}

function StatusLine({ state, hosted }) {
  const line = publishedStatusLine(state, hosted)
  return <span className={`st-mine-status${line.tone ? ` is-${line.tone}` : ''}`}>{line.text}</span>
}

function Stars({ value }) {
  const stars = Math.max(0, Math.min(5, Math.round(Number(value) || 0)))
  return (
    <span className="st-mine-stars" role="img" aria-label={`${stars} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((value) => <StarIcon key={value} filled={value <= stars} />)}
    </span>
  )
}

// A rating from the public listing: a value, "…" while loading, or an honest
// "Unavailable" when the listing could not be read.
function ratingText(state) {
  if (state?.listing === 'loading') return '…'
  if (state?.listing === 'unavailable') return 'Unavailable'
  return state?.stats?.rating_average ?? '–'
}

function RatingCount({ count }) {
  if (!Number.isInteger(count)) return null
  return <span>{formatCount(count)} {count === 1 ? 'rating' : 'ratings'}</span>
}

// The same row as every other Library tab: icon, name, one line of facts
// (status, installs, rating) and one quiet action.
// No rating is not news: the line stays quiet until there is one.
function rowFacts(state) {
  if (state?.status !== 'live') return []
  const rating = ratingText(state)
  return [
    `${formatCount(state.stats?.installs)} ${state.stats?.installs === 1 ? 'install' : 'installs'}`,
    rating === '–' ? null
      : rating === '…' || rating === 'Unavailable' ? `Rating ${rating.toLowerCase()}`
        : <span className="st-mine-rating" aria-label={`Rated ${rating} of 5`}><StarIcon filled />{rating}</span>,
  ].filter(Boolean)
}

// Real milestones since the creator last looked at this list: new installs,
// or the first rating. The numbers seen are remembered per app in Store
// storage; the first visit only records them, so nothing is ever invented.
const SEEN_KEY = 'published-seen.json'
const countsOf = state => ({
  installs: Number.isInteger(state?.stats?.installs) ? state.stats.installs : null,
  ratings: Number.isInteger(state?.stats?.rating_count) ? state.stats.rating_count : null,
})

export function publishedMilestone(previous, state) {
  if (!previous || state?.status !== 'live') return ''
  const now = countsOf(state)
  if (previous.ratings === 0 && now.ratings > 0 && state.stats?.rating_average != null) {
    return `First ${now.ratings === 1 ? 'rating' : 'ratings'} · ★ ${state.stats.rating_average}`
  }
  if (previous.installs != null && now.installs != null && now.installs > previous.installs) {
    return `+${formatCount(now.installs - previous.installs)} since you last looked`
  }
  return ''
}

function usePublishedSeen(entries) {
  const [seen, setSeen] = useState(null)
  const written = useRef('')
  useEffect(() => {
    let live = true
    const store = typeof window !== 'undefined' ? window.mobius?.storage : null
    if (!store?.get) { setSeen({}); return undefined }
    store.get(SEEN_KEY).then(
      value => { if (live) setSeen(value && typeof value === 'object' ? value : {}) },
      () => { if (live) setSeen({}) },
    )
    return () => { live = false }
  }, [])
  const current = Object.fromEntries(entries
    .filter(({ state }) => state?.status === 'live' && countsOf(state).installs != null)
    .map(({ app, state }) => [app.id, countsOf(state)]))
  const signature = JSON.stringify(current)
  useEffect(() => {
    if (seen === null || written.current === signature || !Object.keys(current).length) return
    written.current = signature
    window.mobius?.storage?.set?.(SEEN_KEY, { ...seen, ...current })?.catch?.(() => {})
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seen, signature])
  return seen
}

export function YourAppsList({ entries, onOpen }) {
  const seen = usePublishedSeen(entries)
  return (
    <ul className="st-mine-list" aria-label="Your published apps">
      {entries.map(({ app, state }) => (
        <li key={app.id}>
          <button type="button" className="st-mine-row" data-focus-return={`published:${app.id}`} onClick={() => onOpen(app)}>
            <AppIcon app={app} />
            <span className="st-mine-copy">
              <strong title={app.name}>{app.name}</strong>
              {app.description ? <span className="st-mine-description">{app.description}</span> : null}
              <span className="st-mine-facts">
                <StatusLine state={state} hosted={app.hosted_publication} />
                {rowFacts(state).map((fact, index) => <React.Fragment key={index}>{'\u00a0· '}<span>{fact}</span></React.Fragment>)}
              </span>
              {seen ? (() => {
                const milestone = publishedMilestone(seen[app.id], state)
                return milestone ? <span className="st-mine-milestone">{milestone}</span> : null
              })() : null}
            </span>
            <span className="st-mine-view" aria-hidden="true">Details</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

const REVIEW_STEPS = ['Submitted', 'In review']

// A reviewer's note can be long: it starts at a few lines, and View more opens
// all of it. The button is there only when lines are really hidden, which
// depends on the width.
function ReviewReason({ text }) {
  const [open, setOpen] = useState(false)
  const [cut, setCut] = useState(false)
  const textRef = useRef(null)
  useLayoutEffect(() => {
    const element = textRef.current
    if (!element || open) return undefined
    const measure = () => setCut(element.scrollHeight > element.clientHeight + 1)
    measure()
    if (typeof ResizeObserver !== 'function') return undefined
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [text, open])
  return (
    <div className="st-review-reason">
      <p ref={textRef} id="st-review-reason" className={open ? '' : 'is-short'}>
        {/* A blank line would spend one of the few lines on nothing. */}
        {open ? text : text.replace(/\n\s*\n/g, '\n')}
      </p>
      {cut ? (
        <button type="button" className="st-link-btn" aria-expanded={open} aria-controls="st-review-reason"
                onClick={() => setOpen(!open)}>{open ? 'View less' : 'View more'}</button>
      ) : null}
    </div>
  )
}

// The agent's part after a version wasn't approved: it fixes the app, and the
// owner publishes the result. See useReviewFix for what `fix` holds.
function ReviewFix({ fix, onFix, onOpenChat, onPublishUpdate, publishDisabled, freshness }) {
  if (fix === undefined) return null
  if (!fix) return <button type="button" className="st-btn st-btn-primary" onClick={onFix}>Fix with an agent</button>
  if (fix.starting) return <button type="button" className="st-btn st-btn-primary" disabled>Starting agent…</button>
  const view = label => <button type="button" className="st-btn st-btn-secondary" onClick={() => onOpenChat(fix.chatId)}>{label}</button>
  if (fix.awaitingOwner) return <>{view('Answer the agent')}<span>The agent has a question for you.</span></>
  if (fix.active) return <>{view('View work')}<span>An agent is fixing it.</span></>
  if (freshness === 'current') return <>{view('View work')}<span>The agent stopped without changing the app.</span></>
  // The Store turns the same version down again, so only a changed one is offered.
  if (freshness !== 'changed') return <>{view('View work')}<span>The agent has stopped. Check what it changed before you publish an update.</span></>
  return (
    <>
      <button type="button" className="st-btn st-btn-primary" disabled={publishDisabled} onClick={onPublishUpdate}>Publish again</button>
      {view('View work')}
      <span>The agent is done. Check its work, then publish.</span>
    </>
  )
}

function ReviewBanner({ progress, repositoryUrl, children }) {
  const { stage, step, title, detail, reason } = progress
  const last = stage === 'rejected' ? 'Not approved' : 'Live'
  return (
    <section className={`st-review is-${stage}`} aria-label="Store review">
      <div role="status">
        <strong>{title}</strong>
        {detail ? <span>{detail}</span> : null}
      </div>
      {reason ? <ReviewReason key={reason} text={reason} /> : null}
      <ol className="st-review-steps">
        {[...REVIEW_STEPS, last].map((label, index) => (
          <li key={index} className={index + 1 < step || step === 3 ? 'is-done' : index + 1 === step ? 'is-now' : ''}
              aria-current={index + 1 === step ? 'step' : undefined}>{label}</li>
        ))}
      </ol>
      {children ? <div className="st-review-actions">{children}</div> : null}
      {repositoryUrl && stage !== 'rejected' ? (
        <a href={repositoryUrl} target="_blank" rel="noopener noreferrer">View source on GitHub</a>
      ) : null}
    </section>
  )
}

export function PublishedAppPage({
  app, state, onBack, onPublishUpdate, onEditListing, publishDisabled, onLoadReviews, onViewInStore,
  reviewFix, onFixReview, onOpenChat,
}) {
  const stats = state?.stats
  const live = state?.status === 'live'
  // With nothing new to publish, the listing itself can still be edited.
  const upToDate = state?.freshness === 'current'
  // A version seen waiting here is followed to its result.
  const [followed, setFollowed] = useState('')
  const waitingCommit = state?.review?.status === 'in_review' ? state.review.commit_sha : ''
  useEffect(() => { if (waitingCommit) setFollowed(waitingCommit) }, [waitingCommit])
  const progress = reviewProgress(state, followed)
  // Being live is news once: leaving the page ends it, and so does looking away.
  const announced = progress?.stage === 'live'
  useEffect(() => {
    if (!announced) return undefined
    const stop = window.mobius?.onVisibilityChange?.((visible) => { if (!visible) setFollowed('') })
    return () => { if (typeof stop === 'function') stop() }
  }, [announced])
  // Then the banner itself offers Publish again.
  const bannerPublishes = state?.freshness === 'changed' && progress?.stage === 'rejected' && !!reviewFix?.chatId
    && !reviewFix.active && !reviewFix.awaitingOwner
  const editsOnly = upToDate || bannerPublishes
  const listingUnavailable = state?.listing === 'unavailable'
  const communityId = state?.community_app_id || ''
  const publishedDate = state?.published_at ? new Date(state.published_at) : null
  const dateKnown = publishedDate && Number.isFinite(publishedDate.getTime())
  const [reviews, setReviews] = useState(null)
  const [reviewsError, setReviewsError] = useState('')
  const [hasMoreReviews, setHasMoreReviews] = useState(false)
  useEffect(() => {
    let cancelled = false
    setReviews(null)
    setReviewsError('')
    setHasMoreReviews(false)
    if (!communityId) { setReviews([]); return undefined }
    onLoadReviews(communityId).then((payload) => {
      if (cancelled) return
      const items = Array.isArray(payload?.items) ? payload.items : []
      setReviews(items)
      setHasMoreReviews(payload?.next_offset != null)
    }).catch((error) => {
      if (cancelled) return
      if (error?.status === 404) setReviews([])  // the Store doesn't list the app
      else setReviewsError(error?.message || 'Reviews could not be loaded.')
    })
    return () => { cancelled = true }
  }, [communityId, state?.status, onLoadReviews])

  const written = (reviews || []).filter((review) => review.review_text)

  return (
    <section className="st-mine-page" aria-label={app.name}>
      <button type="button" className="st-back-btn" onClick={onBack}>
        <ChevronLeft width="16" height="16" aria-hidden="true" />Your apps
      </button>
      <header className="st-mine-head">
        <AppIcon app={app} size={64} />
        <div className="st-mine-title">
          <h2 data-publish-step-heading>{app.name}</h2>
          {/* The banner below says how the newest version stands. */}
          {!progress ? <StatusLine state={state} hosted={app.hosted_publication} />
            : live ? <span className="st-mine-status">Live</span> : null}
        </div>
        {communityId && state?.status === 'live' && onViewInStore ? (
          <button type="button" className="st-btn st-btn-secondary" onClick={() => onViewInStore(communityId)}>View in Store</button>
        ) : null}
        <button type="button" className={`st-btn ${editsOnly || (progress && !announced) ? 'st-btn-secondary' : 'st-btn-primary'}`} disabled={publishDisabled} data-focus-return={`publish:${app.id}`}
                onClick={editsOnly ? onEditListing : onPublishUpdate}>
          {editsOnly ? 'Edit listing' : 'Publish update'}
        </button>
      </header>

      {progress ? (
        <ReviewBanner progress={progress} repositoryUrl={state?.repository_url}>
          {progress.stage === 'rejected' && onFixReview ? (
            <ReviewFix fix={reviewFix} onFix={onFixReview} onOpenChat={onOpenChat}
                       onPublishUpdate={onPublishUpdate} publishDisabled={publishDisabled} freshness={state?.freshness} />
          ) : null}
        </ReviewBanner>
      ) : null}
      <dl className="st-mine-release">
        <div><dt>Published version</dt><dd>{state?.published_version || (state?.listing === 'loading' ? 'Loading…' : 'Not available')}</dd></div>
        <div><dt>Last published</dt><dd>{dateKnown ? <time dateTime={publishedDate.toISOString()} title={publishedDate.toLocaleString('en')}>{publishedDate.toLocaleDateString('en', { year: 'numeric', month: 'short', day: 'numeric' })}</time> : 'Not available'}</dd></div>
      </dl>
      {listingUnavailable ? (
        <p className="st-mine-status is-warning" role="status">The public listing couldn’t be read right now, so ratings and release details are unavailable.</p>
      ) : null}
      {live ? (
        <div className="st-mine-numbers">
          <div><b>{formatCount(stats?.installs)}</b><span>installs</span></div>
          <div><b>{ratingText(state)}</b><span>average rating</span><RatingCount count={stats?.rating_count} /></div>
          <div><b>{formatCount(stats?.review_count ?? (reviews && !hasMoreReviews ? written.length : null))}</b><span>written reviews</span></div>
        </div>
      ) : (
        <p className="st-mine-status">Installs and ratings appear while the app is live.</p>
      )}

      <h3 className="st-mine-section">Written reviews</h3>
      {hasMoreReviews ? <p className="st-mine-status">Showing the latest reviews, not the full total.</p> : null}
      <div className="st-mine-reviews">
        {reviewsError ? (
          <div className="st-mine-empty" role="alert">{reviewsError}</div>
        ) : reviews === null ? (
          <div className="st-mine-empty" role="status">Loading reviews…</div>
        ) : !written.length ? (
          <div className="st-mine-empty">{hasMoreReviews ? 'No written reviews on this page.' : 'No written reviews yet. Star ratings count toward the average even without a written review.'}</div>
        ) : written.map((review) => (
          <article className="st-mine-review" key={review.id}>
            <div className="st-mine-review-top">
              <strong>{review.author_handle || 'Möbius user'}</strong>
              <Stars value={review.stars} />
            </div>
            <p>{review.review_text}</p>
          </article>
        ))}
      </div>
    </section>
  )
}

// Your apps that are not in the Store: shown only where this Möbius can share
// privately, each opening its own page with Share privately.
export function LocalAppsList({ apps, statusFor, onOpen }) {
  return (
    <ul className="st-mine-list" aria-label="Apps not in the Store">
      {apps.map((app) => (
        <li key={app.id}>
          <button type="button" className="st-mine-row" data-focus-return={`local:${app.id}`} onClick={() => onOpen(app)}>
            <AppIcon app={app} />
            <span className="st-mine-copy">
              <strong title={app.name}>{app.name}</strong>
              {app.description ? <span className="st-mine-description">{app.description}</span> : null}
              <span className="st-mine-facts"><span className="st-mine-status">{statusFor(app)}</span></span>
            </span>
            <span className="st-mine-view" aria-hidden="true">Details</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

// One of your apps that is not in the Store. Its actions are quiet rows.
export function LocalAppPage({ app, status, onBack, onSharePrivately, onPublish, publishDisabled }) {
  return (
    <section className="st-mine-page" aria-label={app.name}>
      <button type="button" className="st-back-btn" onClick={onBack}>
        <ChevronLeft width="16" height="16" aria-hidden="true" />Your apps
      </button>
      <header className="st-mine-head">
        <AppIcon app={app} size={64} />
        <div className="st-mine-title">
          <h2 data-publish-step-heading>{app.name}</h2>
          <span className="st-mine-status">{status}</span>
        </div>
      </header>
      <div className="st-pv-rows">
        <button type="button" className="st-pv-actrow is-button" onClick={onSharePrivately} data-focus-return={`share:${app.id}`}>
          <span><strong>Share privately</strong><span>Only people you invite by GitHub username can install it.</span></span>
          <span className="st-lib-go" aria-hidden="true">Share privately<ChevronRight width={16} height={16} /></span>
        </button>
        <button type="button" className="st-pv-actrow is-button" onClick={onPublish} disabled={publishDisabled}>
          <span><strong>Publish to the Store</strong><span>List it for everyone on Möbius. You’ll check its listing first.</span></span>
          <span className="st-lib-go" aria-hidden="true">Publish<ChevronRight width={16} height={16} /></span>
        </button>
      </div>
    </section>
  )
}
