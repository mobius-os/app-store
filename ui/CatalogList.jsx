import { useState } from 'react'
import { ChevronLeft } from '@openai/apps-sdk-ui/components/Icon'
import { EDITORIAL_COLLECTIONS, STORE_CATEGORIES } from '../constants.js'
import { CatalogCard } from './CatalogCard.jsx'
import { CatalogSkeleton } from './CatalogSkeleton.jsx'
import {
  catalogCategory, catalogKind, newArrivals, libraryCollections, bundledSpotlights,
  rankedApps, recentUpdates, sortCategoryApps, storeCategory, highestRated,
} from '../domain.js'
import { CategoryIcon, CategorySort } from './CategoryBrowse.jsx'
import { CategoryList, CreatorStorefront, FeatureCard, RowShelf, SectionHead, TabbedShelf, hasFeatureArt } from './StoreSections.jsx'
import { Spotlight, listingFor } from './Spotlight.jsx'
import { SelfUpdateRow } from './SelfUpdate.jsx'

// Editorial shelves appear only with enough apps to be a real selection.
const MIN_SHELF_APPS = 3

const CURATED_PICK_IDS = [
  'pages',
  'news',
  'notes',
  'tasks',
  'reflection',
  'integrations',
]

function listingScreenshot(item) {
  const screenshot = listingFor(item)?.screenshots?.[0]
  return typeof screenshot === 'string' ? screenshot : screenshot?.src || screenshot?.path
}

function editorialArtworkUrl(value) {
  try {
    const url = new URL(String(value || ''))
    return url.protocol === 'https:' && url.hostname === 'www.mobius.you'
      ? url.toString()
      : ''
  } catch {
    return ''
  }
}

function itemManifestId(item) {
  return String(item?.manifest?.id || item?.id || '').toLowerCase()
}

export function CatalogList({
  appId,
  selfUpdate = null,
  libraryTab = null,
  libraryGroups = null,
  sameAccessAction = null,
  categoryBackLabel = null,
  items,
  installed,
  updateChecks,
  onPick,
  onRetry,
  onUpdate,
  onOpenInstalled,
  onRateApp,
  onUninstall,
  pickOpensApp = false,
  libraryRouteFor = () => null,
  onOpenLibraryRoute,
  onRetryInstalled,
  busy,
  busyItemId,
  // Apps a server update batch is applying right now.
  updatingItemIds = [],
  busyActionKind,
  checkingUpdateItemId = null,
  errors,
  errorRetries,
  onAskAgentError,
  agentErrorItemId = null,
  onReviewUpdate,
  token,
  installedUnavailable = false,
  setupCompletions = {},
  systemSetupReady = false,
  emptyTitle = 'No apps',
  emptyText = 'No apps in the catalog yet.',
  loadingMore = false,
  searchLoading = false,
  sharedSearchStatus = 'ready',
  meaningSearching = false,
  onRetrySharedSearch,
  hasMore = false,
  onLoadMore,
  // discover | apps | games | search | library
  view = 'discover',
  spotlightFeed = null,
  spotlightBackItem = null,
  // The selected Our picks / Top rated tab, kept by the Store across views.
  highlightTab = null,
  onHighlightTab,
  activeCollection = null,
  onOpenCollection,
  onCloseCollection,
  shelfScrollRef,
  lifecycleById = new Map(),
  layout = 'grid',
  savedItems = [],
  savedStatus = 'ready',
  // A Library row's own byline, when it has one ("Shared by @login").
  bylineFor = null,
  updateStages = {},
  searchQuery = '',
  allItems = [],
  creatorFilter = { name: '', value: 'all' },
  onCreatorFilter,
  shelfCategory = 'all',
  // Registry rankings by sort ('trending', 'installs'): ordered community ids.
  communityRankings = {},
  onShelfCategory,
  categorySort = 'top',
  onCategorySort,
  onBrowseCategory,
  onOpenTab,
  // The shared listings have not answered yet. The shelves wait for them, so
  // they appear once in their final arrangement instead of reshuffling.
  browsePending = false,
}) {
  const [showAllCategories, setShowAllCategories] = useState(false)
  const discover = view === 'discover'
  const shelves = discover || view === 'apps' || view === 'games'
  const hostedSpotlights = discover && Array.isArray(spotlightFeed?.items)
    ? spotlightFeed.items.flatMap((entry) => {
        const item = items.find((candidate) => itemManifestId(candidate) === String(entry?.app_id || '').toLowerCase())
        if (!item) return []
        return [{
          ...item,
          editorial_artwork_url: editorialArtworkUrl(entry?.artwork_url),
        }]
      })
    : []
  const spotlights = !discover ? []
    : hostedSpotlights.length ? hostedSpotlights : bundledSpotlights(items)

  // A creator is a destination, not a filter on the tab beneath it. Use the
  // full loaded catalog even when reached from a search or the Games tab.
  if (String(activeCollection || '').startsWith('dev:')) {
    const name = activeCollection.slice(4)
    return <CreatorStorefront key={name} name={name} items={allItems} appId={appId} token={token}
      filter={creatorFilter.name === name ? creatorFilter.value : 'all'} onFilter={value => onCreatorFilter?.(name, value)}
      onPick={onPick} libraryRouteFor={libraryRouteFor} onOpenLibraryRoute={onOpenLibraryRoute}
      updateStages={updateStages} lifecycleById={lifecycleById} hasMore={hasMore} loadingMore={loadingMore} onLoadMore={onLoadMore} />
  }

  if (items.length === 0 && !activeCollection && view !== 'search' && !libraryTab) {
    return (
      <div className="st-empty">
        <div className="st-empty-title">{emptyTitle}</div>
        <p className="st-empty-text">{emptyText}</p>
      </div>
    )
  }
  const renderCard = (item, cardLayout = layout, showRatingCount = false, listNote = '') => (
    <CatalogCard
      key={item.id}
      item={item}
      showRatingCount={showRatingCount}
      listNote={listNote}
      lifecycleState={cardLayout === 'list' ? lifecycleById.get(item.id) : undefined}
      installed={installed}
      updateChecks={updateChecks}
      onPick={onPick}
      libraryRoute={cardLayout !== 'list' || listNote === 'installed' ? libraryRouteFor(item.id) : null}
      onOpenLibraryRoute={onOpenLibraryRoute}
      onRetry={onRetry}
      onUpdate={onUpdate}
      onOpenInstalled={onOpenInstalled}
      onRateApp={onRateApp}
      onUninstall={onUninstall}
      pickOpensApp={pickOpensApp}
      onRetryInstalled={onRetryInstalled}
      busy={busyItemId === item.id || checkingUpdateItemId === item.id || updatingItemIds.includes(item.id)}
      busyActionKind={busyItemId === item.id
        ? busyActionKind
        : checkingUpdateItemId === item.id ? 'checking_update'
          : updatingItemIds.includes(item.id) ? 'update' : null}
      blocked={(busy && busyItemId !== item.id) ||
        (checkingUpdateItemId !== null && checkingUpdateItemId !== item.id)}
      error={errors?.[item.id]}
      onRetryError={errorRetries?.[item.id] || null}
      onAskAgentError={onAskAgentError}
      askingAgentAboutError={agentErrorItemId === item.id}
      onReviewUpdate={onReviewUpdate}
      token={token}
      installedUnavailable={installedUnavailable}
      setupCompletions={setupCompletions}
      systemSetupReady={systemSetupReady}
      layout={cardLayout}
      updateStage={updateStages[item.id] || null}
      byline={bylineFor?.(item) || ''}
    />
  )
  // Every featured card and row shares the same action wiring as CatalogCard.
  const actionPropsFor = (item) => ({
    installed, updateChecks, installedUnavailable, setupCompletions, systemSetupReady,
    onOpenInstalled, onReviewUpdate, onRetryInstalled, onUpdate,
    busy: busyItemId === item.id || checkingUpdateItemId === item.id || updatingItemIds.includes(item.id),
    blocked: (busy && busyItemId !== item.id) || (checkingUpdateItemId !== null && checkingUpdateItemId !== item.id),
    busyActionKind: busyItemId === item.id ? busyActionKind
      : checkingUpdateItemId === item.id ? 'checking_update'
        : updatingItemIds.includes(item.id) ? 'update' : null,
    updateStage: updateStages[item.id] || null,
  })
  const row = (item) => renderCard(item, 'row')
  const grid3 = (list) => <div className="st-grid3">{list.map(row)}</div>
  const feature = (item, kicker) => item ? (
    <FeatureCard key={item.id} item={item} kicker={kicker} appId={appId} token={token} onPick={onPick}
      libraryRoute={libraryRouteFor(item.id)} onOpenLibraryRoute={onOpenLibraryRoute} actionProps={actionPropsFor(item)} />
  ) : null
  const loadMore = hasMore && onLoadMore ? (
    <div className="st-catalog-more">
      <button type="button" className="st-btn st-btn-secondary" onClick={onLoadMore} disabled={loadingMore}>
        {loadingMore ? 'Loading more…' : 'Load more community apps'}
      </button>
    </div>
  ) : null

  if (layout === 'list') {
    // Library: one focused list per tab. Search shows every match in one list.
    const groups = libraryGroups || libraryCollections(items, lifecycleById)
    const groupItems = (id) => groups.find((group) => group.id === id)?.items || []
    const tab = libraryTab || 'installed'
    const selfHere = selfUpdate?.pending
    const listed = tab === 'needs' ? groupItems('attention')
      : tab === 'update' ? groupItems('updates')
        : tab === 'saved' ? []
          : [...items].sort((a, b) => (a.manifest?.name || a.name || a.id).localeCompare(b.manifest?.name || b.name || b.id))
    const EMPTY = {
      needs: ['Nothing needs you', 'No apps are waiting for setup, a retry, or an update fix.'],
      update: ['You’re all set', 'Every app is up to date. If an update needs you first, it’s under Needs you.'],
      // Saved community apps appear once their listings have loaded.
      saved: savedStatus === 'loading'
        ? ['Finding your saved apps', 'They show here as soon as the Store’s listings load.']
        : savedStatus === 'failed'
          ? ['Saved apps could not load', 'Check your connection, then open Saved again.']
          : ['Nothing saved yet', 'Use the bookmark on any app page to keep it here for later.'],
      installed: searchQuery?.trim() ? [emptyTitle, emptyText] : ['No apps installed', 'Browse the Store to find an app.'],
    }
    if (tab === 'saved' && savedItems.length) {
      // Saved rows are Library rows like every other tab: one action and More.
      return (
        <div className={`st-libpane is-${tab}`} aria-busy={searchLoading || undefined}>
          <div className="st-lib-panel">{savedItems.map((item) => renderCard(item, 'list', false, 'saved'))}</div>
        </div>
      )
    }
    if (!listed.length && !selfHere) {
      const [title, text] = EMPTY[tab]
      return (
        <div className={`st-libpane is-${tab}`}>
          <div className="st-libempty"><b>{title}</b><span>{text}</span></div>
        </div>
      )
    }
    if (tab === 'update') {
      // Updates split by what they would change to the app's access. Only a
      // verified "unchanged" counts as same access; a change that does not
      // widen, or a check that could not compare, gets its own honest group.
      const ACCESS_GROUPS = [
        ['widens', 'Asks for more access'],
        ['changed', 'Changes access'],
        ['unchanged', 'Same access as now'],
        ['unknown', 'Access not checked'],
      ]
      const kindOf = (change) => (['widens', 'changed', 'unchanged'].includes(change) ? change : 'unknown')
      const accessOf = (item) => {
        const installedId = lifecycleById.get(item.id)?.installedApp?.id
        return kindOf(installedId != null ? updateChecks?.[installedId]?.accessChange : null)
      }
      const selfKind = selfHere ? kindOf(selfUpdate.accessChange) : null
      const groupsByAccess = ACCESS_GROUPS
        .map(([kind, title]) => ({
          kind, title, rows: listed.filter(item => accessOf(item) === kind), self: selfKind === kind,
        }))
        .filter(({ rows, self }) => rows.length || self)
      return (
        <div className={`st-libpane is-${tab}`} aria-busy={searchLoading || undefined}>
          {groupsByAccess.map(({ kind, title, rows, self }) => (
            <section key={kind} className="st-lib-accessgroup" aria-label={title}>
              <div className="st-lib-grouphead">
                <h3 className="st-lib-grouptitle">{title} <span>{rows.length + (self ? 1 : 0)}</span></h3>
                {kind === 'unchanged' ? sameAccessAction : null}
              </div>
              <div className="st-lib-panel">
                {self ? <SelfUpdateRow self={selfUpdate} appId={appId} /> : null}
                {rows.map((item) => renderCard(item, 'list', false, tab))}
              </div>
            </section>
          ))}
        </div>
      )
    }
    if (tab === 'needs') {
      // Needs you splits the same way: updates that need a fix first, then
      // apps whose setup is unfinished. The App Store's own conflict is a fix.
      const fixes = (item) => ['conflict', 'rejected', 'unverified', 'unavailable'].includes(lifecycleById.get(item.id)?.key)
      const groupsByKind = [
        ['Updates to review', listed.filter(fixes), !!selfHere],
        ['Finish setup', listed.filter((item) => !fixes(item)), false],
      ].filter(([, rows, self]) => rows.length || self)
      return (
        <div className={`st-libpane is-${tab}`} aria-busy={searchLoading || undefined}>
          {groupsByKind.map(([title, rows, self]) => (
            <section key={title} className="st-lib-accessgroup" aria-label={title}>
              <h3 className="st-lib-grouptitle">{title} <span>{rows.length + (self ? 1 : 0)}</span></h3>
              <div className="st-lib-panel">
                {self ? <SelfUpdateRow self={selfUpdate} appId={appId} /> : null}
                {rows.map((item) => renderCard(item, 'list', false, tab))}
              </div>
            </section>
          ))}
        </div>
      )
    }
    return (
      <div className={`st-libpane is-${tab}`} aria-busy={searchLoading || undefined}>
        <div className="st-lib-panel">
          {selfHere ? <SelfUpdateRow self={selfUpdate} appId={appId} /> : null}
          {listed.map((item) => renderCard(item, 'list', false, tab))}
        </div>
      </div>
    )
  }

  if (view === 'search') {
    const q = String(searchQuery || '').trim()
    const searchingShared = sharedSearchStatus === 'loading'
    const sharedUnavailable = sharedSearchStatus === 'unavailable'
    const retrySharedSearch = (event) => {
      // Retry replaces the error state: don't leave keyboard focus on a removed button.
      event.currentTarget.closest('.st-catalog-sections')?.querySelector('h1')?.focus()
      onRetrySharedSearch()
    }
    const retry = onRetrySharedSearch
      ? <button type="button" className="st-see" onClick={retrySharedSearch}>Retry shared search</button>
      : null
    const lower = q.toLowerCase()
    const allGroups = STORE_CATEGORIES.map((category) => ({ category, items: [] }))
    const counts = new Map()
    for (const item of allItems) counts.set(catalogCategory(item), (counts.get(catalogCategory(item)) || 0) + 1)
    const usedCategories = allGroups.filter(({ category }) => counts.get(category.id))
      .map((group) => ({ ...group, items: { length: counts.get(group.category.id) } }))
    const matchingCategories = usedCategories.filter(({ category }) => category.title.toLowerCase().includes(lower))
    const suggestions = [...usedCategories].sort((a, b) => b.items.length - a.items.length).slice(0, 6)
    const chips = (groups) => (
      <div className="st-chips2">
        {groups.map(({ category }) => (
          <button key={category.id} type="button" onClick={() => onBrowseCategory(category.id)} style={{ '--cat': category.color }}>
            <CategoryIcon category={category} size="sm" />{category.title}
          </button>
        ))}
      </div>
    )
    return (
      <div className="st-catalog-sections is-v2">
        <span className="st-sr-only" role="status" aria-live="polite">
          {searchingShared ? 'Searching shared listings.'
            : !items.length && meaningSearching ? 'Searching by meaning.'
              : sharedUnavailable ? 'Shared listings are unavailable.' : `${items.length} results`}
        </span>
        <div className="st-qhead">
          <h1 className="st-pagehead-title" tabIndex={-1}>Results for “{q}”</h1>
          {items.length > 0 ? <span>{items.length} {items.length === 1 ? 'result' : 'results'}</span> : null}
          {items.length > 0 && sharedUnavailable ? <span>Shared listings unavailable. {retry}</span> : null}
          {items.length > 0 && meaningSearching ? <span>Searching by meaning…</span> : null}
        </div>
        {matchingCategories.length ? chips(matchingCategories) : null}
        {items.length ? (
          <section className="st-sec" style={{ marginTop: 20 }} aria-label="Results">{grid3(items)}</section>
        ) : (
          <div className="st-qempty">
            {searchingShared ? <b>Searching shared listings…</b>
              : meaningSearching ? <b>Searching by meaning…</b>
              : sharedUnavailable ? <>
                <b>Shared listings unavailable</b>
                <p>No available listings match this search. {retry}</p>
              </> : <>
                <b>Nothing matches “{q}”</b>
                <p>Try a shorter word, or browse a category.</p>
                {chips(suggestions)}
              </>}
          </div>
        )}
        {!searchingShared && !sharedUnavailable ? loadMore : null}
      </div>
    )
  }

  // Each app has one category; a tab shows only its own kind of app.
  const byCategory = new Map(STORE_CATEGORIES.map((category) => [category.id, []]))
  const uncategorized = []
  for (const item of items) {
    const id = catalogCategory(item)
    if (byCategory.has(id)) byCategory.get(id).push(item)
    else uncategorized.push(item)
  }
  const categoryGroups = (kind) => STORE_CATEGORIES
    .filter((category) => !kind || category.kind === kind)
    .map((category) => ({ category, items: sortCategoryApps(byCategory.get(category.id), 'top') }))
    .filter((group) => group.items.length > 0)
  const pool = view === 'apps' || view === 'games'
    ? items.filter((item) => catalogKind(item) === view)
    : items

  const spotlightIds = new Set(spotlights.map((item) => item.id))
  const pickPool = discover ? items.filter((item) => !spotlightIds.has(item.id) && itemManifestId(item) !== 'connect') : []
  const pickRank = new Map(CURATED_PICK_IDS.map((id, index) => [id, index]))
  const picks = discover
    ? [...pickPool].sort((a, b) => {
        const aRank = pickRank.has(a.id) ? pickRank.get(a.id) : CURATED_PICK_IDS.length
        const bRank = pickRank.has(b.id) ? pickRank.get(b.id) : CURATED_PICK_IDS.length
        if (aRank !== bRank) return aRank - bRank
        const screenshotDelta = Number(!!listingScreenshot(b)) - Number(!!listingScreenshot(a))
        if (screenshotDelta !== 0) return screenshotDelta
        return items.indexOf(a) - items.indexOf(b)
      })
    : []
  // Our picks are the hand-picked apps; others only top up a short list.
  const pickedCount = pickPool.filter((item) => pickRank.has(item.id)).length
  const ourPicks = picks.slice(0, Math.max(4, pickedCount))
  // Editorial placements are discovery lenses, not separate catalogs: every
  // highlighted app also stays in its category.
  const editorialItems = {
    trending: rankedApps(pool, communityRankings.trending),
    'most-downloaded': rankedApps(pool, communityRankings.installs),
    picks: ourPicks,
    'top-rated': highestRated(pool),
    updated: recentUpdates(pool),
    arrivals: newArrivals(pool),
    uncategorized,
  }
  const collectionFor = (id) => {
    const editorial = EDITORIAL_COLLECTIONS.find((group) => group.id === id)
    if (editorial) return { ...editorial, items: editorialItems[id] || [] }
    const category = storeCategory(id)
    if (category) return { id, title: category.title, description: category.description, items: sortCategoryApps(byCategory.get(id), 'top') }
    return { id, title: 'Apps', items: [] }
  }

  // The Store reads community listings a window at a time, so a collection or
  // category page offers the rest instead of stopping at the loaded window.
  if (activeCollection) {
    const selected = collectionFor(activeCollection)
    return (
      <div className="st-collection-view">
        <button type="button" className="st-backlink" onClick={onCloseCollection}>
          <ChevronLeft width={18} height={18} aria-hidden="true" /> Back
        </button>
        <div className="st-pagehead">
          {selected.kicker ? <small className="st-pagehead-eyebrow">{selected.kicker}</small> : null}
          <h1 className="st-pagehead-title">{selected.title}</h1>
          <p className="st-pagehead-sub">{selected.items.length} apps{hasMore ? ' loaded' : ''}</p>
        </div>
        {selected.items.length
          ? <div className="st-grid3">{selected.items.map((item) => renderCard(item, 'row', false, activeCollection === 'updated' ? 'updated' : ''))}</div>
          : <p className="st-empty-text">No apps match in this collection.</p>}
        {loadMore}
      </div>
    )
  }

  // Biggest categories first, as on Discover, so "Top categories" means it.
  const tabCategories = (view === 'games' ? categoryGroups('games') : categoryGroups('apps'))
    .sort((a, b) => b.items.length - a.items.length || STORE_CATEGORIES.indexOf(a.category) - STORE_CATEGORIES.indexOf(b.category))
  const selectedCategory = (view === 'apps' || view === 'games') ? storeCategory(shelfCategory) : null
  const sectionBusy = (
    <span className="st-sr-only" role="status" aria-live="polite">
      {searchLoading ? 'Refreshing shared listings.' : ''}
    </span>
  )
  const rankedShelf = (id, title) => {
    const list = collectionFor(id).items
    if (list.length < MIN_SHELF_APPS) return null
    return (
      <RowShelf key={id} id={id} title={title} items={list.slice(0, 12)}
        renderRow={(item) => <div className="st-ranked" key={item.id}><span className="st-rank" aria-hidden="true">{list.indexOf(item) + 1}</span>{row(item)}</div>}
        onSeeAll={() => onOpenCollection(id)} />
    )
  }

  if (browsePending && !activeCollection && !selectedCategory) {
    return (
      <div className="st-catalog-sections is-v2" aria-busy="true">
        <span className="st-sr-only" role="status">Loading the Store.</span>
        {discover ? <Spotlight appId={appId} token={token} spotlights={spotlights} onPick={onPick} initialItemId={spotlightBackItem}
          libraryRouteFor={libraryRouteFor} onOpenLibraryRoute={onOpenLibraryRoute} lifecycleById={lifecycleById} updateStages={updateStages} /> : null}
        <CatalogSkeleton layout="shelves" count={discover ? 4 : 6} />
      </div>
    )
  }

  if (discover) {
    const shown = new Set()
    // Our picks and Top rated share one shelf on the page background, two
    // rows of three apps each; their titles become tabs once both exist.
    const highlightTabs = [
      { id: 'picks', title: 'Our picks', items: editorialItems.picks.slice(0, 6) },
      { id: 'top-rated', title: 'Top rated', items: editorialItems['top-rated'].slice(0, 6) },
    ].filter((tab) => tab.items.length)
    const picks = highlightTabs.find((tab) => tab.id === 'picks')?.items || []
    const topRated = highlightTabs.find((tab) => tab.id === 'top-rated')?.items || []
    picks.concat(topRated).forEach((item) => shown.add(item.id))
    const updated = editorialItems.updated.filter((item) => !shown.has(item.id)).slice(0, 12)
    updated.forEach((item) => shown.add(item.id))
    const eligibleArrivals = editorialItems.arrivals.filter((item) => !shown.has(item.id))
    const arrivals = eligibleArrivals.slice(0, eligibleArrivals.length >= 6 ? 6 : 3)
    const appCategories = categoryGroups('apps')
      .sort((a, b) => b.items.length - a.items.length || STORE_CATEGORIES.indexOf(a.category) - STORE_CATEGORIES.indexOf(b.category))
    return (
      <div className="st-catalog-sections is-v2" aria-busy={searchLoading || undefined}>
        {sectionBusy}
        <Spotlight appId={appId} token={token} spotlights={spotlights} onPick={onPick} initialItemId={spotlightBackItem}
          libraryRouteFor={libraryRouteFor} onOpenLibraryRoute={onOpenLibraryRoute} lifecycleById={lifecycleById} updateStages={updateStages} />
        {picks.length || topRated.length ? (
          <TabbedShelf id="highlights" label="Store highlights" tabs={highlightTabs}
            selected={highlightTab} onSelect={onHighlightTab} onSeeAll={onOpenCollection}
            renderRow={(item, index, tab) => tab === 'picks' ? row(item) : (
              <div className="st-ranked" key={item.id}><span className="st-rank" aria-hidden="true">{index + 1}</span>{renderCard(item, 'row', true)}</div>
            )} />
        ) : null}
        {rankedShelf('trending', 'Trending')}
        {rankedShelf('most-downloaded', 'Most downloaded')}
        <RowShelf id="updated" title="Recently updated" sub="Fresh versions from their creators." items={updated}
          renderRow={(item) => renderCard(item, 'row', false, 'updated')} onSeeAll={() => onOpenCollection('updated')} />
        <RowShelf id="arrivals" title="New arrivals" sub="Just published to the Store." items={arrivals}
          renderRow={row} onSeeAll={() => onOpenCollection('arrivals')} />
        <section className="st-sec" aria-labelledby="st-sh-cats">
          <SectionHead id="st-sh-cats" title="Top app categories" />
          <CategoryList groups={appCategories} onSelect={onBrowseCategory} limit={9}
            expanded={showAllCategories} onToggle={() => setShowAllCategories((value) => !value)} />
        </section>
        {loadMore}
      </div>
    )
  }

  if (!shelves) return null
  const kindLabel = view === 'games' ? 'games' : 'apps'
  if (selectedCategory) {
    const categoryItems = sortCategoryApps(byCategory.get(selectedCategory.id), categorySort)
    return (
      <div className="st-catalog-sections is-v2" aria-busy={searchLoading || undefined}>
        {sectionBusy}
        <button type="button" className="st-backlink" onClick={() => onShelfCategory('all')}>
          <ChevronLeft width={18} height={18} aria-hidden="true" /> {categoryBackLabel || (view === 'games' ? 'Games' : 'Apps')}
        </button>
        <div className="st-pagehead">
          <h1 className="st-pagehead-title">{selectedCategory.title}</h1>
          {selectedCategory.description ? <p className="st-pagehead-sub">{selectedCategory.description}</p> : null}
        </div>
        <CategorySort value={categorySort} onChange={onCategorySort} />
        {categoryItems.length ? grid3(categoryItems) : <p className="st-empty-text">No {kindLabel} in this category yet.</p>}
        {loadMore}
      </div>
    )
  }
  const featured = pool.filter(hasFeatureArt).slice(0, 2)
  const featuredIds = new Set(featured.map(item => item.id))
  const shelvesByCategory = tabCategories.map(group => ({
    ...group, items: group.items.filter(item => !featuredIds.has(item.id)),
  }))
  const smallerShelves = shelvesByCategory.filter(group => group.items.length === 1).flatMap(group => group.items)
  const moreApps = [...smallerShelves, ...editorialItems.uncategorized.filter(item => !featuredIds.has(item.id) && catalogKind(item) === view)]
  return (
    <div className="st-catalog-sections is-v2" aria-busy={searchLoading || undefined}>
      {sectionBusy}
      {featured.length ? (
        <div className="st-today">{featured.map(item => feature(item, view === 'games' ? 'Featured game' : 'Featured'))}</div>
      ) : null}
      <section className="st-sec" aria-labelledby={`st-sh-${view}-cats`}>
        <SectionHead id={`st-sh-${view}-cats`} title="Top categories" />
        <CategoryList groups={tabCategories} onSelect={onShelfCategory}
          limit={6} compactOnly expanded={showAllCategories} onToggle={() => setShowAllCategories(value => !value)} />
      </section>
      {rankedShelf('trending', 'Trending')}
      {rankedShelf('most-downloaded', 'Most downloaded')}
      {shelvesByCategory.filter(group => group.items.length >= 2).map(({ category, items: categoryItems }) => (
        <section className="st-sec" key={category.id} aria-labelledby={`st-sh-${category.id}`}>
          <SectionHead id={`st-sh-${category.id}`} title={category.title}
            onSeeAll={categoryItems.length > 6 ? () => onShelfCategory(category.id) : undefined} />
          {grid3(categoryItems.slice(0, 6))}
        </section>
      ))}
      {moreApps.length ? (
        <section className="st-sec" aria-labelledby="st-sh-uncategorized">
          <SectionHead id="st-sh-uncategorized" title={view === 'games' ? 'More games' : 'More apps'} />
          {grid3(moreApps)}
        </section>
      ) : null}
      {loadMore}
    </div>
  )
}
