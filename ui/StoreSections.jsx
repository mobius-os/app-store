import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight } from '@openai/apps-sdk-ui/components/Icon'
import { catalogCategory, catalogKind, creatorStorefront, storeCategory, storeDisplayName } from '../domain.js'
import { InstalledSeal, appPrimaryAction, progressStageFor } from './CatalogCard.jsx'
import { StatusBadge } from './StatusBadge.jsx'
import { LibraryStatus, libraryStatusAria } from './LibraryStatus.jsx'
import { ProgressFill } from './ProgressFill.jsx'
import { CategoryIcon } from './CategoryBrowse.jsx'
import { IconBox } from './IconBox.jsx'
import { listingFor, listingHero } from './Spotlight.jsx'
import { CatalogStoreImage, CreatorPicture, StoreImage } from './StoreImage.jsx'

// The Store's building blocks: one section heading grammar, featured
// cards on real listing art, sideways rows of app rows, panels and the
// category list. Every app action goes through appPrimaryAction, so a
// featured card and a row can never disagree about Open or maintenance status.

export function SectionHead({ id, title, sub, seeAll, onSeeAll, arrows }) {
  return (
    <div className="st-sh">
      <div className="st-sh-text">
        <h2 id={id} className="st-sh-title">{title}</h2>
        {sub ? <p className="st-sh-sub">{sub}</p> : null}
      </div>
      <div className="st-sh-tools">
        {arrows}
        {onSeeAll ? (
          <button type="button" className="st-see" data-focus-return={`see-all:${id}`} onClick={onSeeAll} aria-label={`${seeAll || 'See all'} ${title}`}>
            {seeAll || 'See all'}
          </button>
        ) : null}
      </div>
    </div>
  )
}

// A sideways shelf of app rows, three rows deep, with real scroll arrows.
export function RowShelf({ id, title, sub, items, renderRow, onSeeAll }) {
  const rowRef = useRef(null)
  const [edges, setEdges] = useState({ start: true, end: true })
  useEffect(() => {
    const row = rowRef.current
    if (!row) return undefined
    const measure = () => setEdges({ start: row.scrollLeft <= 1, end: row.scrollLeft + row.clientWidth >= row.scrollWidth - 1 })
    const resize = new ResizeObserver(measure)
    resize.observe(row)
    measure()
    row.addEventListener('scroll', measure, { passive: true })
    return () => { resize.disconnect(); row.removeEventListener('scroll', measure) }
  }, [items.length])
  if (!items.length) return null
  const move = (direction) => rowRef.current?.scrollBy({
    left: direction * rowRef.current.clientWidth * 0.9,
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  })
  const arrows = edges.start && edges.end ? null : (
    <>
      <button type="button" className="st-arrow" aria-label={`Previous ${title}`} disabled={edges.start} onClick={() => move(-1)}><ChevronLeft width={16} height={16} /></button>
      <button type="button" className="st-arrow" aria-label={`Next ${title}`} disabled={edges.end} onClick={() => move(1)}><ChevronRight width={16} height={16} /></button>
    </>
  )
  return (
    <section className="st-sec" aria-labelledby={`st-sh-${id}`}>
      <SectionHead id={`st-sh-${id}`} title={title} sub={sub} onSeeAll={onSeeAll} arrows={arrows} />
      <div className={`st-rowshelf${items.length <= 6 ? ' is-fit' : ''}`} ref={rowRef}>{items.map(renderRow)}</div>
    </section>
  )
}

// One shelf whose heading is a row of tabs (Our picks, Top rated): the
// titles themselves switch the rows below, which sit on the page like every
// other shelf instead of in a boxed panel. A single tab is a plain heading.
// The owner keeps `selected`, because opening See all or an app replaces this
// shelf and Back has to find the same tab and opener again. A choice is always
// the shelf on show: when a refresh takes the chosen one away, the shelf that
// replaces it becomes the choice, so the old one can't return over it.
export function TabbedShelf({ id, label, tabs, selected, onSelect, renderRow, onSeeAll }) {
  const tabRefs = useRef({})
  const seeAllRef = useRef(null)
  const headingRef = useRef(null)
  const focusLost = useRef(false)
  const tabbed = tabs.length > 1
  // A refresh can add or remove a shelf. Removing the focused tab, or the
  // panel holding the focused row, would drop keyboard focus onto the page,
  // so note it while that part is still in the document and move focus within
  // the shelf.
  const noteRemovedFocus = useCallback((node) => {
    if (!node) return undefined
    return () => { if (node.contains(node.ownerDocument.activeElement)) focusLost.current = true }
  }, [])
  useLayoutEffect(() => {
    if (!focusLost.current) return
    focusLost.current = false
    if (seeAllRef.current) seeAllRef.current.focus()
    else if (headingRef.current) {
      headingRef.current.tabIndex = -1
      headingRef.current.focus()
    }
  })
  const current = tabs.find((tab) => tab.id === selected) || tabs[0]
  const shown = current?.id
  useLayoutEffect(() => { if (selected && shown && shown !== selected) onSelect(shown) }, [shown, selected, onSelect])
  if (!current) return null
  const tabId = (tab) => `st-tabshelf-${id}-${tab.id}`
  const choose = (index) => {
    const tab = tabs[(index + tabs.length) % tabs.length]
    onSelect(tab.id)
    tabRefs.current[tab.id]?.focus()
  }
  const onKeyDown = (event, index) => {
    const target = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key]
    if (target === undefined) return
    event.preventDefault()
    choose(target)
  }
  const rows = <div className="st-grid3">{current.items.map((item, index) => renderRow(item, index, current.id))}</div>
  // The shelf's label changes with its tabs, so Back matches openers by its stable id.
  return (
    <section className="st-sec st-tabshelf" data-focus-scope={`st-tabshelf-${id}`}
      aria-label={tabbed ? label : undefined} aria-labelledby={tabbed ? undefined : tabId(current)}>
      <div className="st-sh">
        {tabbed ? (
          <div className="st-tabshelf-tabs" role="tablist" aria-label={label} ref={noteRemovedFocus}>
            {tabs.map((tab, index) => {
              const active = tab.id === current.id
              return (
                <button key={tab.id} type="button" role="tab" id={tabId(tab)} className="st-tabshelf-tab"
                  aria-selected={active} aria-controls={`${tabId(tab)}-panel`} tabIndex={active ? 0 : -1}
                  ref={(node) => { tabRefs.current[tab.id] = node }}
                  onClick={() => onSelect(tab.id)} onKeyDown={(event) => onKeyDown(event, index)}>
                  {tab.title}
                </button>
              )
            })}
          </div>
        ) : <h2 id={tabId(current)} className="st-sh-title" ref={headingRef}>{current.title}</h2>}
        <div className="st-sh-tools">
          {onSeeAll ? (
            <button type="button" className="st-see" data-focus-return={`see-all:${current.id}`} ref={seeAllRef}
              onClick={() => onSeeAll(current.id)} aria-label={`See all ${current.title}`}>See all</button>
          ) : null}
        </div>
      </div>
      {/* Every tab controls a panel that exists; only the selected one has rows.
          A single shelf keeps the same keyed panel, so a refresh that adds or
          removes a tab leaves the surviving rows, and their focus, in place. */}
      {tabs.map((tab) => (
        <div key={tab.id} className="st-tabshelf-panel" ref={noteRemovedFocus} hidden={tab.id !== current.id}
          {...(tabbed ? { role: 'tabpanel', id: `${tabId(tab)}-panel`, 'aria-labelledby': tabId(tab) } : {})}>
          {tab.id === current.id ? rows : null}
        </div>
      ))}
    </section>
  )
}

// Featured cards use the listing's banner art only; a screenshot of an app's
// screen is too busy behind a title.
function artFor(item) {
  const hero = listingFor(item)?.hero
  return (typeof hero === 'string' ? hero : hero?.path) || ''
}
export function hasFeatureArt(item) { return !!artFor(item) }

// A featured card on the app's real listing art: icon tile, label, name,
// one line and the app's own action.
export function FeatureCard({ item, kicker, appId, token, onPick, actionProps, libraryRoute, onOpenLibraryRoute }) {
  const art = artFor(item)
  const [artSettled, setArtSettled] = useState('')
  const artKey = `${item.raw_base || ''}:${art}`
  const artLoaded = useCallback(() => setArtSettled(artKey), [artKey])
  const name = storeDisplayName(item.manifest?.name || item.name)
  // The card follows the same tap, button and seal rules as browse rows: a
  // tap opens the app page, even for an installed app.
  const primary = appPrimaryAction(item, actionProps)
  const { lifecycle } = primary
  const tagline = listingFor(item)?.tagline || item.summary || item.manifest?.description || ''
  return (
    <article className={`st-fcard${catalogKind(item) === 'games' ? ' is-game' : ''}${art && artSettled !== artKey ? ' is-art-loading' : ''}`}>
      {art ? (item.community
        ? <StoreImage item={item} path={art} token={token} alt="" className="st-fcard-art" onLoad={artLoaded} onFailure={artLoaded} />
        : <CatalogStoreImage storeAppId={appId} path={art} alt="" className="st-fcard-art" onLoad={artLoaded} onFailure={artLoaded} />) : null}
      <button type="button" className="st-fcard-open" data-focus-return={`feature:${item.id}`}
        onClick={event => libraryRoute ? onOpenLibraryRoute(libraryRoute, event.currentTarget)
          : primary.tapOpensApp ? primary.launch() : onPick(item)}
        title={name}
        aria-label={libraryRoute ? libraryStatusAria(name, libraryRoute, actionProps.updateStage)
          : primary.tapOpensApp ? `${name} — open app` : `${name} — open details`} />
      <div className="st-fcard-copy">
        <div className="st-fcard-who">
          <span className="st-fcard-tile-slot">
            <span className="st-fcard-tile"><IconBox item={item} token={token} /></span>
            {primary.installed ? <InstalledSeal update={lifecycle.cardVariant === 'update'} /> : null}
          </span>
          <div className="st-fcard-heading">
            <div className="st-fcard-kicker">{kicker}</div>
            <h3 className="st-fcard-name" title={name}>{name}</h3>
          </div>
        </div>
        {!libraryRoute && lifecycle.setupNeedsAttention ? <StatusBadge tone="warning">Setup needed</StatusBadge> : null}
        <div className="st-fcard-row">
          <p className="st-fcard-tag">{tagline}</p>
          {libraryRoute ? <LibraryStatus route={libraryRoute} updateStage={actionProps.updateStage} />
            : primary.showsButton && !['update', 'resolve'].includes(lifecycle.actionKind) ? (
            <button type="button" className="st-pill is-light" data-tone="primary" disabled={primary.disabled} onClick={primary.run}
              aria-label={`${primary.busyLabel || primary.shortLabel} ${name}`}>
              <ProgressFill busy={!!primary.busyLabel} label={progressStageFor(actionProps.busyActionKind, actionProps.updateStage).label}>{primary.shortLabel}</ProgressFill>
            </button>
          ) : null}
        </div>
      </div>
    </article>
  )
}

// Categories as a tidy list: tinted glyph, name, how many apps, chevron.
export function CategoryList({ groups, onSelect, limit = 0, compactOnly = false, expanded = false, onToggle }) {
  const collapsed = limit && !expanded
  return (
    <>
      <div className="st-catlist">
        {groups.map(({ category, items }, index) => (
          <button key={category.id} type="button" className={`st-catrow${collapsed && index >= limit ? (compactOnly ? ' is-compact-overflow' : ' is-hidden') : ''}`} data-focus-return={`category:${category.id}`} onClick={() => onSelect(category.id)}
            style={{ '--cat': category.color }}>
            <CategoryIcon category={category} size="sm" />
            <span className="st-catrow-name">{category.title}</span>
            <span className="st-catrow-count">{items.length}</span>
            <ChevronRight width={15} height={15} aria-hidden="true" className="st-catrow-chev" />
          </button>
        ))}
      </div>
      {limit && groups.length > limit && onToggle ? (
        <button type="button" className={`st-see st-catlist-more${compactOnly ? ' is-compact-only' : ''}`} aria-expanded={expanded} onClick={onToggle}>
          {expanded ? 'Show fewer' : 'All categories'}
        </button>
      ) : null}
    </>
  )
}



// Creator portfolios reuse the catalog's real identity, artwork and detail
// navigation. No install action lives here: exploring always opens the app page.
export function CreatorStorefront({ name, items, appId, token, onPick, hasMore, loadingMore, onLoadMore, filter = 'all', onFilter,
  libraryRouteFor = () => null, onOpenLibraryRoute, lifecycleById = new Map(), updateStages = {} }) {
  const creator = creatorStorefront(items, name)
  const work = creator.items.filter(item => filter === 'all' || catalogKind(item) === filter)
  const hasGames = creator.items.some(item => catalogKind(item) === 'games')
  const hasApps = creator.items.some(item => catalogKind(item) === 'apps')
  const art = item => {
    const listing = listingFor(item)
    const shot = listing?.screenshots?.[0]
    return listingHero(item) || (typeof shot === 'string' ? shot : shot?.src || shot?.path) || ''
  }
  const picture = (item, path, className, loading = 'lazy') => item.community
    ? <StoreImage item={item} path={path} token={token} alt="" className={className} loading={loading} />
    : <CatalogStoreImage storeAppId={appId} path={path} alt="" className={className} loading={loading} />
  const featured = creator.featured
  const featuredRoute = featured && libraryRouteFor(featured.id)
  return (
    <div className="st-creator">
      <header className="st-creator-profile">
        <div className="st-creator-avatar"><span aria-hidden="true">{Array.from(name)[0]?.toUpperCase() || '?'}</span><CreatorPicture url={creator.picture} token={token} name={name} /></div>
        <div className="st-creator-identity">
          <span className="st-creator-kicker">{creator.handle ? 'Möbius creator' : 'Creator'}</span>
          <h1>{name}</h1>
          {creator.categories.length ? <p>{creator.categories.slice(0, 3).join(' · ')}</p> : null}
          <span className="st-creator-meta">{creator.items.length} {creator.items.length === 1 ? 'published app' : 'published apps'}{hasMore ? ' loaded' : ''}</span>
        </div>
        {creator.githubUrl ? <a className="st-creator-source" href={creator.githubUrl} target="_blank" rel="noopener noreferrer">GitHub <ArrowUpRight width={16} height={16} aria-hidden="true" /></a> : null}
      </header>
      {featured ? (
        <section className="st-creator-feature" aria-labelledby="st-creator-feature-title">
          {featuredRoute ? (
            <button type="button" className="st-creator-feature-route" data-focus-return={`creator-feature:${featured.id}`}
              onClick={event => onOpenLibraryRoute(featuredRoute, event.currentTarget)}
              aria-label={libraryStatusAria(featured.manifest.name, featuredRoute, updateStages[featured.id])} />
          ) : null}
          {picture(featured, listingHero(featured), 'st-creator-feature-art', 'eager')}
          <div className="st-creator-feature-copy">
            <span className="st-creator-kicker">Explore their work</span>
            <h2 id="st-creator-feature-title">{featured.manifest.name}</h2>
            <p>{listingFor(featured)?.tagline || featured.summary || featured.manifest.description}</p>
            {featuredRoute ? (
              <LibraryStatus route={featuredRoute} updateStage={updateStages[featured.id]} />
            ) : <button type="button" data-focus-return={`creator-feature:${featured.id}`} onClick={() => onPick(featured)}>Explore the app <ArrowUpRight width={18} height={18} aria-hidden="true" /></button>}
            <span>{storeCategory(catalogCategory(featured))?.title}{featured.manifest.version ? ` · v${featured.manifest.version}` : ''}</span>
          </div>
        </section>
      ) : null}
      <section className="st-creator-work" aria-labelledby="st-creator-work-title">
        <div className="st-creator-work-head">
          <h2 id="st-creator-work-title">Made by {name}</h2>
          {hasApps && hasGames ? (
            <div className="st-creator-filters" role="group" aria-label="Filter creator apps">
              {[['all', 'All work'], ['games', 'Games'], ['apps', 'Apps & tools']].map(([id, label]) => (
                <button key={id} type="button" aria-pressed={filter === id} onClick={() => onFilter(id)}>{label}</button>
              ))}
            </div>
          ) : null}
        </div>
        <p className="st-sr-only" role="status">{work.length} {work.length === 1 ? 'app' : 'apps'}</p>
        <div className="st-creator-grid">
          {work.map(item => {
            const route = libraryRouteFor(item.id)
            return (
            <button type="button" key={item.id} className="st-creator-card" data-focus-return={`creator-card:${item.id}`}
              onClick={event => route ? onOpenLibraryRoute(route, event.currentTarget) : onPick(item)}
              aria-label={route ? libraryStatusAria(item.manifest.name, route, updateStages[item.id]) : `${item.manifest.name} — open details`}>
              <div className="st-creator-art">{art(item) ? picture(item, art(item), 'st-creator-card-art') : <div className="st-creator-no-art"><IconBox item={item} size="hero" token={token} /></div>}</div>
              <div className="st-creator-card-info">
                <div className="st-icon-slot">
                  <IconBox item={item} token={token} />
                  {lifecycleById.get(item.id)?.cardVariant === 'update' ? <InstalledSeal update /> : null}
                </div>
                <div><h3>{item.manifest.name}</h3><span>{storeCategory(catalogCategory(item))?.title || (catalogKind(item) === 'games' ? 'Game' : 'App')}{item.manifest.version ? ` · v${item.manifest.version}` : ''}</span></div>
              </div>
              <p>{listingFor(item)?.tagline || item.summary || item.manifest.description}</p>
              {route ? <LibraryStatus route={route} updateStage={updateStages[item.id]} /> : null}
            </button>
            )
          })}
        </div>
        {!work.length ? <p className="st-empty-text">No published apps to show yet.</p> : null}
        {hasMore && onLoadMore ? <div className="st-catalog-more"><button type="button" className="st-btn st-btn-secondary" disabled={loadingMore} onClick={onLoadMore}>{loadingMore ? 'Loading more…' : 'Load more community apps'}</button></div> : null}
      </section>
    </div>
  )
}

