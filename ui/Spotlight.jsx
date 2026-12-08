import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, PauseSm, PlaySm } from '@openai/apps-sdk-ui/components/Icon'
import { catalogCategory, storeCategory, storeDisplayName } from '../domain.js'
import { IconBox } from './IconBox.jsx'
import { InstalledSeal } from './InstalledSeal.jsx'
import { LibraryStatus, libraryStatusAria } from './LibraryStatus.jsx'
import { CatalogStoreImage, StoreImage } from './StoreImage.jsx'

export function listingFor(item) {
  return item.community
    ? item.manifest?.store
    : item.listing || item.manifest?.store
}

export function listingHero(item) {
  const hero = listingFor(item)?.hero
  return typeof hero === 'string' ? hero : hero?.path
}

// The Store's top carousel. Each slide plays for six seconds, shown by its
// progress segment filling; the segment's animation end is what advances, so
// pausing and resuming continue exactly where they were. It pauses for hover,
// touch, keyboard focus, a hidden page, reduced motion, or the owner's pause.
// The owner's Play outranks the hover, touch and focus pauses: the pointer is
// necessarily over the carousel when they press it, so it would otherwise stay
// frozen. That override lasts until the pointer and focus have both left.
// Swipe, the arrows, or a segment jump straight to an entry.
const SWIPE_MIN_PX = 40

export function Spotlight({ appId, token, spotlights, onPick, title = 'Spotlight', paused = false, initialItemId = null,
  libraryRouteFor = () => null, onOpenLibraryRoute, lifecycleById = new Map(), updateStages = {} }) {
  const [{ index: spotlightIndex, previousId }, setSlide] = useState(() => ({ index: Math.max(0, spotlights.findIndex(item => item.id === initialItemId)), previousId: null }))
  const [hoverPaused, setHoverPaused] = useState(false)
  const [focusPaused, setFocusPaused] = useState(false)
  const [touchPaused, setTouchPaused] = useState(false)
  const [userPaused, setUserPaused] = useState(false)
  const [userResumed, setUserResumed] = useState(false)
  const [reducedMotion, setReducedMotion] = useState(() => !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches)
  const [pageVisible, setPageVisible] = useState(true)
  const [appVisible, setAppVisible] = useState(() => window.mobius?.visible !== false)
  const touchStart = useRef(null)
  const count = spotlights.length
  const activeIndex = count ? Math.min(spotlightIndex, count - 1) : 0
  const active = spotlights[activeIndex]
  const playing = count > 1 && !reducedMotion
  const presencePaused = hoverPaused || focusPaused || touchPaused
  const autoPaused = paused || userPaused || !pageVisible || !appVisible || (presencePaused && !userResumed)

  // Once the pointer and focus have left, hovering pauses again as usual.
  useEffect(() => {
    if (!presencePaused) setUserResumed(false)
  }, [presencePaused])

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const syncMotion = () => setReducedMotion(!!media?.matches)
    const syncVisibility = () => setPageVisible(document.visibilityState !== 'hidden')
    syncMotion()
    syncVisibility()
    media?.addEventListener?.('change', syncMotion)
    document.addEventListener('visibilitychange', syncVisibility)
    const stopAppVisibility = window.mobius?.onVisibilityChange?.(setAppVisible)
    return () => {
      media?.removeEventListener?.('change', syncMotion)
      document.removeEventListener('visibilitychange', syncVisibility)
      stopAppVisibility?.()
    }
  }, [])

  if (!active) return null
  const libraryRoute = libraryRouteFor(active.id)
  const updateStage = updateStages[active.id]
  const hasUpdateSeal = lifecycleById.get(active.id)?.cardVariant === 'update'
  const go = (index) => {
    const next = ((index % count) + count) % count
    if (next !== activeIndex) setSlide({ index: next, previousId: active.id })
  }
  const previous = !reducedMotion && previousId !== active.id && spotlights.find(item => item.id === previousId)
  const headingId = title === 'Spotlight' ? 'st-spotlights-title' : `st-spotlights-title-${title.replace(/\W+/g, '-').toLowerCase()}`
  const category = storeCategory(catalogCategory(active))
  const name = storeDisplayName(active.manifest?.name || active.name)
  return (
    <section
      className={`st-spotlights${userResumed ? ' is-resumed' : ''}`}
      aria-labelledby={headingId}
      aria-roledescription="carousel"
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocusCapture={() => setFocusPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocusPaused(false)
      }}
    >
      {/* The page title already introduces the carousel; its name stays for
          screen readers so the carousel region is still labelled. */}
      <h2 id={headingId} className="st-sr-only">{title}</h2>
      <div
        className="st-spotlight-stage"
        aria-label={`${title} app ${activeIndex + 1} of ${count}`}
        onTouchStart={(event) => {
          touchStart.current = event.touches[0]?.clientX ?? null
          setTouchPaused(true)
        }}
        onTouchCancel={() => { touchStart.current = null; setTouchPaused(false) }}
        onTouchEnd={(event) => {
          const start = touchStart.current
          const end = event.changedTouches[0]?.clientX
          touchStart.current = null
          setTouchPaused(false)
          if (count < 2 || start == null || end == null || Math.abs(end - start) < SWIPE_MIN_PX) return
          go(activeIndex + (end < start ? 1 : -1))
        }}
      >
        {previous ? <SpotlightArt key={previous.id} item={previous} appId={appId} token={token} outgoing /> : null}
        <SpotlightArt key={active.id} item={active} appId={appId} token={token} transition={!!previous} />
        <article className="st-spotlight-slide" aria-labelledby={`st-spotlight-${active.id}`} aria-roledescription="slide">
          <div className="st-spotlight-slide-shade" />
          {libraryRoute ? (
            <button type="button" className="st-spotlight-route" data-focus-return={`spotlight:${active.id}`}
              onClick={event => onOpenLibraryRoute(libraryRoute, event.currentTarget)}
              aria-label={libraryStatusAria(name, libraryRoute, updateStage)} />
          ) : null}
          <div className="st-spotlight-slide-copy">
            {hasUpdateSeal ? (
              <span className="st-spotlight-icon-slot"><IconBox item={active} token={token} /><InstalledSeal update /></span>
            ) : <IconBox item={active} token={token} />}
            <div className="st-spotlight-slide-text">
              <span className="st-spotlight-kicker">{category ? category.title : 'Featured story'}</span>
              <h3 id={`st-spotlight-${active.id}`}>{name}</h3>
              <p>{listingFor(active)?.tagline || active.summary || active.description}</p>
            </div>
            {libraryRoute ? <LibraryStatus route={libraryRoute} updateStage={updateStage} />
              : <button type="button" className="st-spotlight-open" data-focus-return={`spotlight:${active.id}`} onClick={() => onPick(active)}
                  aria-label={`Explore ${name}`}>Explore</button>}
          </div>
        </article>
        {count > 1 ? (
          <>
            <button type="button" className="st-spotlight-arrow is-prev" aria-label="Previous spotlight app"
              onClick={() => go(activeIndex - 1)}>
              <ChevronLeft width={20} height={20} aria-hidden="true" />
            </button>
            <button type="button" className="st-spotlight-arrow is-next" aria-label="Next spotlight app"
              onClick={() => go(activeIndex + 1)}>
              <ChevronRight width={20} height={20} aria-hidden="true" />
            </button>
            <div className="st-spotlight-pagination" role="group" aria-label={`Choose a ${title.toLowerCase()} app`}>
              {spotlights.map((item, index) => (
                <button
                  type="button"
                  key={item.id}
                  className={index === activeIndex ? 'is-active' : index < activeIndex ? 'is-seen' : ''}
                  aria-label={`Show ${item.manifest?.name || item.name}`}
                  aria-current={index === activeIndex ? 'true' : undefined}
                  onClick={() => go(index)}
                >
                  <span className="st-spotlight-track" aria-hidden="true">
                    {index === activeIndex && playing ? (
                      <span
                        key={`${item.id}-${activeIndex}`}
                        className={`st-spotlight-fill${autoPaused ? ' is-paused' : ''}`}
                        onAnimationEnd={() => { if (!autoPaused) go(activeIndex + 1) }}
                      />
                    ) : null}
                  </span>
                </button>
              ))}
              {playing ? <button
                type="button"
                className="st-spotlight-toggle"
                aria-label={userPaused ? `Resume ${title.toLowerCase()}` : `Pause ${title.toLowerCase()}`}
                aria-pressed={userPaused}
                onClick={() => {
                  setUserResumed(userPaused)
                  setUserPaused(!userPaused)
                }}
              >
                {userPaused
                  ? <PlaySm width={18} height={18} aria-hidden="true" />
                  : <PauseSm width={18} height={18} aria-hidden="true" />}
              </button> : null}
            </div>
          </>
        ) : null}
      </div>
    </section>
  )
}

// Keep the last artwork fully opaque beneath the next until it has loaded;
// fading the top layer alone blends the two without a dip to the page color.
function SpotlightArt({ item, appId, token, outgoing = false, transition = false }) {
  const [settled, setSettled] = useState(false)
  const finish = useRef(() => setSettled(true)).current
  const path = item.editorial_artwork_url || listingHero(item)
  const Image = item.community || item.editorial_artwork_url ? StoreImage : CatalogStoreImage
  return (
    <div className={`st-spotlight-art${outgoing ? ' is-outgoing' : ''}${transition && !settled ? ' is-pending' : ''}`} aria-hidden="true">
      <Image item={item} storeAppId={appId} path={path} token={token} alt="" className="st-spotlight-slide-image"
        loading="eager" onLoad={finish} onFailure={finish} />
    </div>
  )
}
