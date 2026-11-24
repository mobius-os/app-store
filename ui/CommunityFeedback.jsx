import React, { useEffect, useState } from 'react'
import { reviewAccountAction } from '../domain.js'

export function StarIcon({ filled }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="m12 2.8 2.75 5.57 6.15.9-4.45 4.33 1.05 6.12L12 16.83l-5.5 2.89 1.05-6.12L3.1 9.27l6.15-.9L12 2.8Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </svg>
  )
}

// A read-only row of stars, gold up to `value` (whole stars).
function Stars({ value, label }) {
  const filled = Math.round(Number(value) || 0)
  return (
    <span className="st-stars" role="img" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => <StarIcon key={n} filled={n <= filled} />)}
    </span>
  )
}

export function CommunityFeedback({ feedback, account, canRate = false, onSubmitFeedback, onOpenMobiusAccount, busy, error }) {
  const [rating, setRating] = useState(feedback?.user_review?.stars || 0)
  const accountAction = reviewAccountAction(feedback?.review_eligibility, account)
  const [draft, setDraft] = useState(feedback?.user_review?.review_text || '')
  useEffect(() => {
    setRating(feedback?.user_review?.stars || 0)
  }, [feedback?.user_review?.stars])
  useEffect(() => {
    setDraft(feedback?.user_review?.review_text || '')
  }, [feedback?.user_review?.review_text])
  if (!feedback?.id || !feedback?.revision_id) return null
  const reviews = Array.isArray(feedback.reviews) ? feedback.reviews : []
  const average = feedback.rating_average > 0 ? feedback.rating_average.toFixed(1) : '—'
  const removingWrittenReview = !!feedback.user_review?.review_text && !draft.trim()
  return (
    <section className="st-community-feedback" aria-labelledby="st-community-feedback-title">
      <div className="st-community-feedback-head">
        <h2 id="st-community-feedback-title">Ratings &amp; reviews</h2>
        {/* Say what this owner can do now: edit, rate, or install first. */}
        <p>{!canRate ? 'Rate with your mobius.you account after installing this app. Written reviews are optional.'
          : feedback.user_review ? 'You rated this app. You can change your stars or written review at any time.'
            : 'Rate it with your mobius.you account. Written reviews are optional.'}</p>
      </div>
      {/* The app's score leads the section; your own rating comes after it. */}
      {feedback.rating_count > 0 ? (
        <div className="st-rating-summary" aria-label={`${average} from ${feedback.rating_count} ${feedback.rating_count === 1 ? 'rating' : 'ratings'}`}>
          <strong aria-hidden="true">{average}</strong>
          <div aria-hidden="true">
            <Stars value={feedback.rating_average} />
            <span>{feedback.rating_count} {feedback.rating_count === 1 ? 'rating' : 'ratings'}</span>
          </div>
        </div>
      ) : (
        <p className="st-review-empty">No ratings yet.</p>
      )}

      {!canRate ? (
        <div className="st-review-eligibility st-review-gate">
          <span>
            {feedback.review_eligibility === 'handle_required'
              ? 'Choose a handle for your Möbius account in Settings to rate or review this app.'
              : feedback.review_eligibility === 'account_required' || account === 'signed_out'
                ? 'Sign in to your Möbius account in Settings to rate or review this app.'
                : account === 'unchecked'
                  ? 'Your Möbius account couldn’t be checked. Settings › Accounts › Möbius shows whether you’re signed in.'
                  : 'Install this app to leave verified feedback.'}
          </span>
          {onOpenMobiusAccount && accountAction ? (
            <button type="button" className="st-btn st-btn-secondary" onClick={onOpenMobiusAccount}>
              {accountAction}
            </button>
          ) : null}
        </div>
      ) : null}
      <form
        className="st-review-form"
        onSubmit={async (event) => {
          event.preventDefault()
          if (!canRate || !rating || busy) return
          const body = draft.trim()
          if (await onSubmitFeedback?.(rating, body || null)) setDraft(body)
        }}
      >
        <div className="st-rating-picker" role="group" aria-label="Rate this app">
          <span>{rating ? 'Your rating' : feedback.rating_count ? 'Add your rating' : 'Not rated yet'}</span>
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              type="button"
              key={value}
              aria-label={`${value} ${value === 1 ? 'star' : 'stars'}`}
              aria-pressed={rating === value}
              disabled={busy || !canRate}
              onClick={() => setRating(value)}
            >
              <StarIcon filled={value <= rating} />
            </button>
          ))}
        </div>
        {canRate ? <>
          <label htmlFor="st-review-draft">Add a written review (optional)</label>
          <textarea
            id="st-review-draft"
            value={draft}
            maxLength={4000}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="What was useful? What should improve?"
            disabled={busy}
          />
          {removingWrittenReview ? (
            <p id="st-review-removal-hint" className="st-review-eligibility">
              Saving with an empty box removes your public written review. Your stars stay.
            </p>
          ) : null}
          <button
            type="submit"
            className="st-btn st-btn-secondary"
            disabled={busy || !rating}
            aria-describedby={removingWrittenReview ? 'st-review-removal-hint' : undefined}
          >
            {busy ? 'Saving…' : removingWrittenReview ? 'Remove written review' : feedback.user_review ? 'Update review' : 'Post review'}
          </button>
        </> : null}
      </form>
      {error ? <div className="st-community-feedback-error" role="alert">{error}</div> : null}

      {feedback.reviews_error ? (
        <p className="st-review-empty" role="alert">{feedback.reviews_error}</p>
      ) : !feedback.reviews_loaded ? (
        <p className="st-review-empty">Loading ratings &amp; reviews…</p>
      ) : reviews.length ? (
        <div className="st-review-list">
          {reviews.slice(0, 6).map((review, index) => (
            <article key={review.id || index}>
              <div className="st-review-who">
                <strong>@{review.author_handle || 'mobius-user'}</strong>
                <Stars value={review.stars} label={`${review.stars} out of 5 stars`} />
              </div>
              {review.review_text ? <p>{review.review_text}</p> : <p className="is-quiet">Rated without a written review.</p>}
            </article>
          ))}
        </div>
      ) : (
        <p className="st-review-empty">No public feedback entries to show.</p>
      )}
    </section>
  )
}
