/* ListingEditor shows everything a Store listing still needs and lets the owner
   fill each part in by hand or hand that part to an agent. Saving writes the
   listing into the app's own source, so the publish review reads it back. */
import {
  CheckCircleFilled, Circle, ImageSquare, Plus, Sparkles, Trash,
} from '@openai/apps-sdk-ui/components/Icon'
import React, { useEffect, useId, useRef, useState } from 'react'
import { LISTING_LIMITS, STORE_CATEGORIES } from '../constants.js'
import { licenseName, utf8Length } from '../domain.js'

const {
  taglineBytes: TAGLINE_MAX,
  descriptionBytes: DESCRIPTION_MAX,
  altBytes: ALT_MAX,
  captionBytes: CAPTION_MAX,
  screenshots: MAX_SCREENSHOTS,
} = LISTING_LIMITS

function Counter({ value, max, id }) {
  const used = utf8Length(value.trim())
  return <span id={id} className={`st-edit-count${used > max ? ' is-over' : ''}`}>{used}/{max} bytes</span>
}

// A real file input inside its label, visually hidden: keyboard, screen
// readers, and test drivers all reach the actual control.
function ImagePicker({ label, onPick, disabled, children, className = '' }) {
  return (
    <label className={`${className} st-file-picker${disabled ? ' is-disabled' : ''}`}>
      <input type="file" className="st-visually-hidden" aria-label={label} disabled={disabled}
             accept="image/png,image/jpeg,image/webp"
             onChange={(event) => {
               const file = event.target.files?.[0]
               event.target.value = ''
               if (file) onPick(file)
             }} />
      {children}
    </label>
  )
}

export const OWNER_CHOICES = ['category', 'license']

// `agent` is the one agent working on this listing, if any: rows it was asked
// for show its progress instead of a second request, and asking for another
// part adds that part to the same agent's chat. The category and the license
// are the owner's own choices: their rows lead to the editor's pickers
// (`onChoose[id]`, given only while that picker is shown) and are never handed
// to an agent. The payments item is about the owner's payouts, which nothing in
// the listing settles: its row asks again (`payments`: `{ checking, failed,
// onCheck }`).
export function ListingChecklist({ checklist, agentBusy, agent = null, onAgent, onViewAgent, onChoose = {}, payments = null }) {
  // An optional part left out is done. One that isn't done has a problem (a
  // banner that can't be used), and holds back publishing like any other.
  const required = checklist.filter((item) => !item.optional || !item.done)
  const done = required.filter((item) => item.done).length
  const onlyPayments = done < required.length && required.every((item) => item.done || item.id === 'payments')
  // An agent can't do any of what's left.
  const onlyOwner = done < required.length
    && required.every((item) => item.done || item.id === 'payments' || OWNER_CHOICES.includes(item.id))
  const parts = agent?.parts || []
  const working = (id) => !!agent && (parts.includes('all') || parts.includes(id))
  // Möbius refuses new requests while the agent's question card is open.
  const askDisabled = agentBusy || !!agent?.awaitingOwner
  const agentNote = agent?.awaitingOwner ? 'Needs your answer' : 'Agent working…'
  return (
    <section className="st-checklist" aria-label="What this listing needs">
      <div className="st-checklist-head">
        <div>
          <strong>{done === required.length ? 'Everything needed is here' : `${required.length - done} of ${required.length} still needed`}</strong>
          <span>
            {agent
              ? (agent.awaitingOwner
                ? 'The agent has a question for you in its chat.'
                : 'An agent is working on this listing. Its parts appear here as it finishes them.')
              : onlyPayments
                ? 'The listing itself is done. What’s left is about your payouts.'
                : onlyOwner
                  ? 'What’s left is up to you.'
                  : 'Fill these in below, or hand any part to an agent.'}
          </span>
        </div>
        {agent || !onlyOwner ? (
          <div className="st-checklist-actions">
            {agent ? (
              <button type="button" className={`st-btn ${agent.awaitingOwner ? 'st-btn-primary' : 'st-btn-secondary'} st-agent-status`}
                      onClick={onViewAgent}>
                {agent.awaitingOwner ? null : <span className="st-agent-pulse" aria-hidden="true" />}
                {agent.awaitingOwner ? 'Answer the agent' : 'View agent work'}
              </button>
            ) : null}
            {!parts.includes('all') && !onlyOwner ? (
              <button type="button" className="st-btn st-btn-secondary" disabled={askDisabled}
                      onClick={() => onAgent('')}>
                <Sparkles width="16" height="16" aria-hidden="true" />
                {agentBusy ? 'Opening agent…' : agent ? 'Do the rest too' : 'Do it all with an agent'}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <ul>
        {checklist.map((item) => {
          const automatic = item.automatic === true
          return (
            <li key={item.id} className={item.done ? 'is-done' : ''}>
              {item.done
                ? <CheckCircleFilled className="st-check-icon is-done" width="20" height="20" aria-hidden="true" />
                : <Circle className="st-check-icon" width="20" height="20" aria-hidden="true" />}
              <div>
                <span className="st-check-label">
                  {item.label}{item.optional ? <small> · optional</small> : null}
                </span>
                {!item.done && item.message ? <span className="st-check-note">{item.message}</span> : null}
                {!item.done && item.id === 'payments' && payments?.failed ? (
                  <span className="st-check-note" role="alert">This could not be checked just now. Try again in a moment.</span>
                ) : null}
              </div>
              {!item.done && item.id === 'payments' && payments ? (
                <button type="button" className="st-check-agent" aria-disabled={payments.checking} aria-busy={payments.checking}
                        aria-label={`${item.label}: check again`} onClick={payments.checking ? undefined : payments.onCheck}>
                  {payments.checking ? 'Checking…' : 'Check again'}
                </button>
              ) : item.done || automatic ? <span /> : OWNER_CHOICES.includes(item.id) ? (
                onChoose[item.id] ? (
                  <button type="button" className="st-check-agent" onClick={onChoose[item.id]}>
                    Choose below
                  </button>
                ) : <span />
              ) : working(item.id) ? (
                <button type="button" className="st-check-agent is-working" onClick={onViewAgent}
                        aria-label={`${item.label}: ${agentNote} View the agent’s chat`}>
                  {agent.awaitingOwner ? null : <span className="st-agent-pulse" aria-hidden="true" />}
                  {agentNote}
                </button>
              ) : (
                <button type="button" className="st-check-agent" disabled={askDisabled}
                        onClick={() => onAgent(item.id)}>
                  Ask an agent
                </button>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

// `saveBlocked` explains why saving waits (an agent is still changing this
// listing's source); the owner can keep editing meanwhile. `onImagePending`
// hears whether a chosen image is still on its way into `draft`.
export function ListingEditor({
  draft, setDraft, app, detailsNeedAgent, saving, saveError, dirty, saveBlocked = '',
  onPrepareImage, onImagePending, onSave,
  licensing,
}) {
  const [imageError, setImageError] = useState('')
  const [preparing, setPreparing] = useState('')
  // A prepared screenshot that isn't in the draft yet, under the key it will
  // have there. It waits for a free slot: a newer listing can fill the last one
  // while the image is prepared.
  const [readyShot, setReadyShot] = useState(null)
  const pickSession = useRef(0)
  useEffect(() => () => { pickSession.current += 1 }, [])
  const imagePending = !!preparing || !!readyShot
  useEffect(() => {
    onImagePending?.(imagePending)
    return () => onImagePending?.(false)
  }, [imagePending, onImagePending])
  const ids = useId()
  const busy = saving || !!preparing

  async function pick(slot, file, apply) {
    const session = pickSession.current
    setImageError('')
    setPreparing(slot)
    // Said at once: an answer landing before the next render must not close
    // the form this image is on its way into.
    onImagePending?.(true)
    try {
      const image = await onPrepareImage(file)
      if (session === pickSession.current) apply(image)
    } catch (error) {
      if (session === pickSession.current) setImageError(error instanceof Error ? error.message : 'That image could not be used.')
    } finally {
      if (session === pickSession.current) setPreparing('')
    }
  }

  const update = (patch) => setDraft((current) => ({ ...current, ...patch }))
  const updateShot = (key, patch) => setDraft((current) => ({
    ...current,
    screenshots: current.screenshots.map((shot) => (shot.key === key ? { ...shot, ...patch } : shot)),
  }))
  const shots = draft.screenshots
  const shotAdded = !!readyShot && shots.some((shot) => shot.key === readyShot.key)
  const shotHeld = !!readyShot && !shotAdded && shots.length >= MAX_SCREENSHOTS
  useEffect(() => {
    if (!readyShot) return
    // It stops waiting only once the draft shows it.
    if (shotAdded) { setReadyShot(null); return }
    // Whether there is room is asked of the very draft it is added to, which
    // can be newer than the one on screen.
    setDraft((current) => (
      current.screenshots.length >= MAX_SCREENSHOTS || current.screenshots.some((shot) => shot.key === readyShot.key)
        ? current
        : { ...current, screenshots: [...current.screenshots, readyShot] }))
  }, [readyShot, shotAdded, shots])
  const overLimit = utf8Length(draft.tagline.trim()) > TAGLINE_MAX
    || utf8Length(draft.description.trim()) > DESCRIPTION_MAX
    || shots.some((shot) => utf8Length(shot.alt.trim()) > ALT_MAX || utf8Length(shot.label.trim()) > CAPTION_MAX)

  return (
    <form className="st-listing-editor" onSubmit={(event) => { event.preventDefault(); onSave() }}>
      <div className="st-edit-identity">
        <div className="st-edit-icon">
          {draft.icon?.url ? <img src={draft.icon.url} alt="" /> : <ImageSquare width="24" height="24" aria-hidden="true" />}
        </div>
        <div>
          <strong>{app?.name}</strong>
          <ImagePicker label="Change app icon" className="st-link-btn" disabled={busy}
                       onPick={(file) => pick('icon', file, (image) => update({ icon: image, iconChanged: true }))}>
            {preparing === 'icon' ? 'Preparing…' : draft.icon?.url ? 'Change icon' : 'Add an icon'}
          </ImagePicker>
        </div>
      </div>
      <p className="st-edit-hint">Use a square, app-specific icon with one clear mark. Check that it reads at the preview size; generic placeholders and fine detail are hard to recognize.</p>

      <label className="st-edit-field" htmlFor={`${ids}-tagline`}>
        <span className="st-edit-label">Tagline <Counter value={draft.tagline} max={TAGLINE_MAX} /></span>
        <input id={`${ids}-tagline`} value={draft.tagline} maxLength={TAGLINE_MAX * 2}
               placeholder="One line on what it does for you"
               onChange={(event) => update({ tagline: event.target.value })} />
      </label>

      <label className="st-edit-field" htmlFor={`${ids}-description`}>
        <span className="st-edit-label">Description <Counter value={draft.description} max={DESCRIPTION_MAX} /></span>
        <textarea id={`${ids}-description`} rows={5} value={draft.description}
                  placeholder="What it does, who it is for, and what stays private."
                  onChange={(event) => update({ description: event.target.value })} />
      </label>

      {typeof draft.category === 'string' ? (
        <CategoryPicker value={draft.category} onChange={(category) => update({ category })} />
      ) : null}

      {typeof draft.license === 'string' ? (
        <LicensePicker value={draft.license} licensing={licensing} onChange={(license) => update({ license })} />
      ) : null}

      <fieldset className="st-edit-field">
        <legend className="st-edit-label">Screenshots <span className="st-edit-count">{shots.length}/{MAX_SCREENSHOTS}</span></legend>
        <p className="st-edit-hint">Everything here becomes public. Show demo or empty data, not your own.</p>
        <div className="st-edit-shots">
          {shots.map((shot, index) => (
            <div className="st-edit-shot" key={shot.key}>
              <div className="st-edit-shot-image">
                {shot.url ? <img src={shot.url} alt="" /> : <span>File missing. Remove it or add it again.</span>}
                <button type="button" className="st-edit-remove" disabled={busy}
                        aria-label={`Remove screenshot ${index + 1}`}
                        onClick={() => update({ screenshots: shots.filter((item) => item.key !== shot.key) })}>
                  <Trash width="16" height="16" aria-hidden="true" />
                </button>
              </div>
              <label className="st-edit-field" htmlFor={`${ids}-${index}-alt`}>
                <span className="st-edit-label">What it shows <Counter id={`${ids}-${index}-alt-count`} value={shot.alt} max={ALT_MAX} /></span>
                <input id={`${ids}-${index}-alt`} aria-label={`Screenshot ${index + 1}: what it shows`} value={shot.alt}
                       aria-describedby={`${ids}-${index}-alt-count`} aria-invalid={utf8Length(shot.alt.trim()) > ALT_MAX}
                       placeholder="What this shows (required)"
                       onChange={(event) => updateShot(shot.key, { alt: event.target.value })} />
              </label>
              <label className="st-edit-field" htmlFor={`${ids}-${index}-caption`}>
                <span className="st-edit-label">Caption <Counter id={`${ids}-${index}-caption-count`} value={shot.label} max={CAPTION_MAX} /></span>
                <input id={`${ids}-${index}-caption`} aria-label={`Screenshot ${index + 1}: caption`} value={shot.label}
                       aria-describedby={`${ids}-${index}-caption-count`} aria-invalid={utf8Length(shot.label.trim()) > CAPTION_MAX}
                       placeholder="Caption (optional)"
                       onChange={(event) => updateShot(shot.key, { label: event.target.value })} />
              </label>
            </div>
          ))}
          {shots.length < MAX_SCREENSHOTS ? (
            <ImagePicker label="Add a screenshot" className="st-edit-add" disabled={busy}
                         onPick={(file) => pick('shot', file, (image) => (
                           setReadyShot({ key: `new-${Date.now()}`, ...image, alt: '', label: '' })))}>
              <Plus width="20" height="20" aria-hidden="true" />
              <span>{preparing === 'shot' ? 'Preparing…' : 'Add screenshot'}</span>
            </ImagePicker>
          ) : null}
        </div>
        {shotHeld ? (
          <div className="st-edit-held" role="status">
            <img src={readyShot.url} alt="" />
            <span>There are already {MAX_SCREENSHOTS} screenshots. Remove one to add this one.</span>
            <button type="button" className="st-link-btn" onClick={() => setReadyShot(null)}>Don’t add it</button>
          </div>
        ) : null}
      </fieldset>

      <fieldset className="st-edit-field">
        <legend className="st-edit-label">Banner image <small>optional</small></legend>
        {draft.hero?.url ? (
          <div className="st-edit-hero">
            <img src={draft.hero.url} alt="" />
            <button type="button" className="st-edit-remove" disabled={busy}
                    aria-label="Remove banner image" onClick={() => update({ hero: null })}>
              <Trash width="16" height="16" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <ImagePicker label="Add a banner image" className="st-edit-add is-wide" disabled={busy}
                       onPick={(file) => pick('hero', file, (image) => update({ hero: image }))}>
            <ImageSquare width="20" height="20" aria-hidden="true" />
            <span>{preparing === 'hero' ? 'Preparing…' : 'Add a wide banner'}</span>
          </ImagePicker>
        )}
      </fieldset>

      {imageError ? <p className="st-edit-error" role="alert">{imageError}</p> : null}
      {saveError ? <p className="st-edit-error" role="alert">{saveError}</p> : null}
      <div className="st-edit-actions">
        <span>{detailsNeedAgent
          ? 'An agent needs to set up this app’s details before the listing can be saved.'
          : shotHeld ? 'Choose what to do with your new screenshot before saving.'
          : saveBlocked && dirty ? saveBlocked
            : dirty ? 'Saving updates the app’s source; nothing is published.' : 'All changes saved.'}</span>
        <button type="submit" className="st-btn st-btn-primary"
                disabled={!dirty || busy || !!readyShot || overLimit || detailsNeedAgent || !!saveBlocked}>
          {saving ? 'Saving…' : 'Save listing'}
        </button>
      </div>
    </form>
  )
}

// How others may use the app once its source is public. Publishing requires
// one; saving writes the choice and the license's full text into the source.
// `licensing` is listingLicensing's options and the license the source
// declares now, plus the platform's refusal of the last save, if it refused.
function LicensePicker({ value, licensing, onChange }) {
  const ids = useId()
  const { options, declared, refusal } = licensing
  const current = options.some((license) => license.id === declared) ? declared : ''
  const changing = !!declared && value !== declared
  return (
    <fieldset className="st-edit-field st-edit-license">
      <legend className="st-edit-label">License</legend>
      <p className="st-edit-hint">Publishing makes your app’s source public. Choose how others may use it.</p>
      {changing ? (
        <p className="st-edit-hint is-needed">
          {current
            ? `This app’s license is currently ${licenseName(licensing, declared)}.`
            : `This app currently declares ${declared}, which the Store doesn’t offer.`}
          {' '}
          {value ? `Saving changes it to ${licenseName(licensing, value)}.` : 'Choosing one of these changes the app’s license.'}
        </p>
      ) : null}
      <div className="st-license-options" role="radiogroup" aria-label="License">
        {options.map((license, index) => {
          const checked = value === license.id
          return (
            <label key={license.id} className={`st-license-option${checked ? ' is-active' : ''}`}>
              <input type="radio" name={`${ids}-license`} value={license.id} checked={checked}
                     onChange={() => onChange(license.id)} />
              <span className="st-license-copy">
                <span className="st-license-title">
                  {license.name}
                  {index === 0 ? <span className="st-license-badge">Recommended</span> : null}
                </span>
                {license.summary ? <span className="st-license-summary">{license.summary}</span> : null}
              </span>
            </label>
          )
        })}
      </div>
      {refusal && value !== current ? (
        <div className="st-license-refusal" role="alert">
          <p className="st-edit-error">{refusal}</p>
          <button type="button" className="st-link-btn" onClick={() => onChange(current)}>
            {current ? `Keep ${licenseName(licensing, current)}` : 'Keep the current license'}
          </button>
        </div>
      ) : !value ? <p className="st-edit-hint is-needed">Pick a license to publish this app.</p> : null}
    </fieldset>
  )
}

// Where the app appears in the Store: first App or Game, then one category.
function CategoryPicker({ value, onChange }) {
  const current = STORE_CATEGORIES.find((category) => category.id === value)
  const [browsingKind, setBrowsingKind] = useState(null)
  const shownKind = browsingKind || current?.kind || 'apps'
  const choices = STORE_CATEGORIES.filter((category) => category.kind === shownKind)
  return (
    <fieldset className="st-edit-field st-edit-category">
      <legend className="st-edit-label">Category</legend>
      <p className="st-edit-hint">Choose where people find your app in the Store.</p>
      <div className="st-edit-kind" role="group" aria-label="App or game">
        {[['apps', 'App'], ['games', 'Game']].map(([id, label]) => (
          <button key={id} type="button" className={shownKind === id ? 'is-active' : ''} aria-pressed={shownKind === id}
            onClick={() => setBrowsingKind(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="st-cat-chips is-wrap" role="radiogroup" aria-label={shownKind === 'games' ? 'Game category' : 'App category'}>
        {choices.map((category) => (
          <button key={category.id} type="button" role="radio" aria-checked={value === category.id}
            className={`st-cat-chip${value === category.id ? ' is-active' : ''}`} style={{ '--cat': category.color }}
            onClick={() => { if (value !== category.id) onChange(category.id); setBrowsingKind(null) }}>
            {category.title}
          </button>
        ))}
      </div>
      <p className={`st-edit-hint${current ? '' : ' is-needed'}`}>{current
        ? `Shows under ${current.kind === 'games' ? 'Games' : 'Apps'} › ${current.title}.`
        : 'Pick a category to publish this app.'}</p>
    </fieldset>
  )
}
