import React, { useEffect, useRef, useState } from 'react'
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

const FOCUS_TARGETS = {
  write: ['textarea'],
  retry: ['[type=submit]'],
  closed: ['.st-review-edit', '.st-rating-picker [aria-pressed=true]', '.st-rating-picker button'],
}

export function CommunityFeedback({ feedback, account, canRate = false, onSubmitFeedback, onOpenMobiusAccount, busy, error }) {
  const [rating, setRating] = useState(feedback?.user_review?.stars || 0)
  const accountAction = reviewAccountAction(feedback?.review_eligibility, account)
  const [draft, setDraft] = useState(feedback?.user_review?.review_text || '')
  const [editing, setEditing] = useState(false)
  const [focusNext, setFocusNext] = useState('')
  const formRef = useRef(null)
  useEffect(() => {
    setRating(feedback?.user_review?.stars || 0)
  }, [feedback?.user_review?.stars])
  useEffect(() => {
    setDraft(feedback?.user_review?.review_text || '')
  }, [feedback?.user_review?.review_text])
  // Opening, closing and saving each remove or disable the focused control, so
  // focus moves on once its next place is there and enabled. Someone who went
  // elsewhere meanwhile, in the Store or the Möbius shell around it, stays there.
  useEffect(() => {
    if (!focusNext || busy) return
    setFocusNext('')
    const form = formRef.current
    const active = document.activeElement
    if (!form || !document.hasFocus() || (active && active !== document.body && !form.contains(active))) return
    const target = FOCUS_TARGETS[focusNext].map(selector => form.querySelector(selector)).find(Boolean)
    target?.focus({ preventScroll: true })
  }, [focusNext, busy])
  if (!feedback?.id || !feedback?.revision_id) return null
  const reviews = Array.isArray(feedback.reviews) ? feedback.reviews : []
  const average = feedback.rating_average > 0 ? feedback.rating_average.toFixed(1) : '—'
  const ratings = `${feedback.rating_count} ${feedback.rating_count === 1 ? 'rating' : 'ratings'}`
  const savedStars = feedback.user_review?.stars || 0
  const savedText = feedback.user_review?.review_text || ''
  const removingWrittenReview = !!savedText && !draft.trim()
  const close = () => {
    setEditing(false)
    setFocusNext('closed')
  }
  return (
    <section className="st-part st-community-feedback" aria-labelledby="st-community-feedback-title">
      <div className="st-part-head">
        <h2 id="st-community-feedback-title" className="st-sh-title" tabIndex={-1}>Ratings &amp; reviews</h2>
        {feedback.rating_count > 0 ? (
          <div className="st-rating-summary" aria-label={`${average} from ${ratings}`}>
            <strong aria-hidden="true">{average}</strong>
            <div aria-hidden="true">
              <Stars value={feedback.rating_average} />
              <span>{ratings}</span>
            </div>
          </div>
        ) : <p className="st-sh-sub">No ratings yet</p>}
      </div>
      <div className="st-part-body">
      {!canRate ? (
        <div className="st-review-eligibility st-review-gate">
          <span>
            {feedback.review_eligibility === 'handle_required'
              ? 'Choose a handle for your Möbius account in Settings to rate or review this app.'
              : feedback.review_eligibility === 'account_required' || account === 'signed_out'
                ? 'Sign in to your Möbius account in Settings to rate or review this app.'
                : account === 'unchecked'
                  ? 'Your Möbius account couldn’t be checked. Settings › Accounts › Möbius shows whether you’re signed in.'
                  : 'Add this app to rate it.'}
          </span>
          {onOpenMobiusAccount && accountAction ? (
            <button type="button" className="st-btn st-btn-secondary" onClick={onOpenMobiusAccount}>
              {accountAction}
            </button>
          ) : null}
        </div>
      ) : null}
      {canRate ? (
        <form
          ref={formRef}
          className="st-review-form"
          onSubmit={async (event) => {
            event.preventDefault()
            if (!editing || !rating || busy) return
            const body = draft.trim()
            if (await onSubmitFeedback?.(rating, body || null)) { setDraft(body); close() }
            else setFocusNext('retry')
          }}
        >
          {/* Stars alone until one is picked; the writing box then stays until Save or Cancel. */}
          <div className="st-rating-line">
            <div className="st-rating-picker" role="group" aria-label="Rate this app">
              <span>{savedStars ? 'Your rating' : 'Rate this app'}</span>
              <span className="st-rating-stars">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    type="button"
                    key={value}
                    aria-label={`${value} ${value === 1 ? 'star' : 'stars'}`}
                    aria-pressed={rating === value}
                    disabled={busy}
                    onClick={() => { setRating(value); setEditing(true) }}
                  >
                    <StarIcon filled={value <= rating} />
                  </button>
                ))}
              </span>
            </div>
            {savedStars && !editing ? (
              <button type="button" className="st-lnk st-review-edit" onClick={() => { setEditing(true); setFocusNext('write') }}>{savedText ? 'Edit your review' : 'Write a review'}</button>
            ) : null}
          </div>
          {editing ? (
            <div className="st-review-write">
              <label htmlFor="st-review-draft">Add a written review (optional)</label>
              <textarea
                id="st-review-draft"
                value={draft}
                maxLength={4000}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="What was useful? What should improve?"
                disabled={busy}
              />
              <div className="st-review-send">
                <p id="st-review-hint">{removingWrittenReview
                  ? 'Saving with an empty box removes your public written review. Your stars stay.'
                  : 'Shown publicly under your Möbius handle.'}</p>
                <button type="button" className="st-dbtn is-link" disabled={busy}
                  onClick={() => { setRating(savedStars); setDraft(savedText); close() }}>Cancel</button>
                <button type="submit" className="st-btn st-btn-secondary" disabled={busy || !rating} aria-describedby="st-review-hint">
                  {busy ? 'Saving…' : removingWrittenReview ? 'Remove written review' : feedback.user_review ? 'Update review' : 'Post review'}
                </button>
              </div>
            </div>
          ) : null}
        </form>
      ) : null}
      {error ? <div className="st-community-feedback-error" role="alert">{error}</div> : null}

      {feedback.reviews_error ? (
        <p className="st-review-empty" role="alert">{feedback.reviews_error}</p>
      ) : !feedback.reviews_loaded ? (
        feedback.rating_count > 0 ? <p className="st-review-empty">Loading reviews…</p> : null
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
      ) : null}
      </div>
    </section>
  )
}
