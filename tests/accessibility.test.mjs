import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const updateReview = readFileSync(new URL('../ui/UpdateReviewModal.jsx', import.meta.url), 'utf8')
const catalogList = readFileSync(new URL('../ui/CatalogList.jsx', import.meta.url), 'utf8')
const spotlight = readFileSync(new URL('../ui/Spotlight.jsx', import.meta.url), 'utf8')
const theme = readFileSync(new URL('../theme.js', import.meta.url), 'utf8')
const categoryBrowse = readFileSync(new URL('../ui/CategoryBrowse.jsx', import.meta.url), 'utf8')
const catalogCard = readFileSync(new URL('../ui/CatalogCard.jsx', import.meta.url), 'utf8')
const libraryActions = readFileSync(new URL('../ui/LibraryActions.jsx', import.meta.url), 'utf8')
const libraryTabs = readFileSync(new URL('../ui/LibraryTabs.jsx', import.meta.url), 'utf8')
const detailView = readFileSync(new URL('../ui/DetailView.jsx', import.meta.url), 'utf8')

const app = readFileSync(new URL('../index.jsx', import.meta.url), 'utf8')

test('update review restores its opener independently of busy-state effects', () => {
  assert.match(updateReview, /openerRef\.current = document\.activeElement/)
  assert.match(updateReview, /document\.contains\(opener\)/)
  assert.match(updateReview, /\}, \[\]\)\n\n  useEffect\(\(\) => \{/)
})

test('a retry needs a fresh check and confirmation; agent review stays available', () => {
  const controller = readFileSync(new URL('../update-batch.js', import.meta.url), 'utf8')
  // Try again re-checks the release (read-only) and never resubmits it.
  assert.match(controller, /async retry\(id\) \{[\s\S]*?await check\(\[entry\.item\]\)/)
  assert.match(controller, /const approved = state\.entries\.filter\(entry => entry\.status === 'ready'\)/)
  assert.match(updateReview, /onClick=\{onConfirm\} disabled=\{locked\}/)
  assert.match(updateReview, /Review with agent/)
  assert.match(app, /onAskAgent=\{handleAgentUpdateReview\}/)
  assert.match(app, /buildUpdateReviewMessage\(context\)/)
  assert.match(app, /buildUpdateFailureMessage\(\{ \.\.\.context, error: entry\.error \}\)/)
})

test('Discover, Apps, Games and Library form one keyboard-navigable tab set', () => {
  assert.match(app, /const order = \['browse', 'apps', 'games', 'library'\]/)
  assert.match(app, /role="tablist" aria-label="Store sections"/)
  for (const [id, label] of [['browse', 'Discover'], ['apps', 'Apps'], ['games', 'Games'], ['library', 'Library']]) {
    assert.match(app, new RegExp(`\\{ id: '${id}', label: '${label}' \\}`))
  }
  assert.match(app, /id=\{`st-tab-\$\{id\}`\}/)
  assert.match(app, /aria-selected=\{selected\}/)
  // Publishing is Library's Your apps tab, so there is no separate page.
  assert.doesNotMatch(app, /tab === 'publish'/)
  assert.match(app, /className="st-upload-btn" onClick=\{\(\) => openYourApps\('choose'\)\}/)
  // The panel is a tabpanel only while tabs are shown: a creator page hides them.
  assert.match(app, /role=\{creatorOpen \? undefined : 'tabpanel'\}/)
  // Wider screens label the panel by its header tab; phones (no header tabs)
  // name it directly, and the bottom bar adds Search.
  assert.match(app, /aria-labelledby=\{phone \|\| creatorOpen \? undefined : `st-tab-\$\{tab\}`\}/)
  assert.match(app, /aria-label=\{phone && !creatorOpen \? PHONE_TABS\.find/)
  assert.match(app, /const PHONE_TABS = \[\.\.\.STORE_TABS, \{ id: 'search', label: 'Search' \}\]/)
})

test('provider setup status never gates the baked catalog first paint', () => {
  const initialLoadStart = app.indexOf('const remoteCatalogPromise = fetchCatalog')
  const catalogMergeStart = app.indexOf('// Resolve the catalog SOURCE', initialLoadStart)
  const initialPaint = app.slice(initialLoadStart, catalogMergeStart)

  assert.ok(initialLoadStart >= 0 && catalogMergeStart > initialLoadStart)
  assert.match(initialPaint, /const providerStatusPromise = loadProviderStatus\(token\)/)
  assert.doesNotMatch(initialPaint, /await providerStatusPromise/)
  assert.match(initialPaint, /setLoadingCatalog\(false\)[\s\S]*providerStatusPromise\.then/)
})

test('App Store preserves its reviewed immersive hold gesture', () => {
  assert.match(app, /window\.mobius\.immersive\.holdToToggle/)
})

test('small accent text uses the text-safe accent, not the decorative one', () => {
  // The decorative --accent is about 3.3:1 on the light page; the shell's
  // --accent-text is contrast-adjusted for text in every theme.
  assert.match(theme, /--st-accent-text: var\(--accent-text, var\(--accent\)\);/)
  for (const selector of ['.st-link-btn', '.st-pagehead-eyebrow', '.st-search-cancel', '.st-mine-status.is-accent', '.st-card-installed.is-update',
    '.st-check-agent', '.st-bottombar-tab.is-active', '.st-mobius-back']) {
    const escaped = selector.replace(/[.-]/g, '\\$&')
    assert.match(theme, new RegExp(`\\n\\s*${escaped} \\{[^}]*?color: var\\(--st-accent-text\\);`), `${selector} base rule`)
  }
})

test('Store colours come from the theme roles, not hand-typed fallbacks of them', () => {
  // --accent-fg is a core role on every Möbius release, and warnings go through
  // the Store's one --st-warning fallback, so no rule re-types those colours.
  assert.doesNotMatch(theme, /var\(--accent-fg, #fff\)/)
  assert.doesNotMatch(theme, /var\(--orange\b/)
})

test('Discover keeps its pausable auto-advancing spotlight carousel at the top', () => {
  assert.match(catalogList, /hostedSpotlights\.length \? hostedSpotlights : bundledSpotlights\(items\)/)
  assert.match(catalogList, /Array\.isArray\(spotlightFeed\?\.items\)/)
  assert.match(spotlight, /className="st-spotlight-stage"/)
  assert.match(spotlight, /className="st-spotlight-pagination"/)
  assert.match(spotlight, /aria-current=\{index === activeIndex/)
  // The visible six-second progress segment is the clock: its end advances,
  // and pausing pauses the same animation, so the two can never disagree.
  assert.match(spotlight, /onAnimationEnd=\{\(\) => go\(activeIndex \+ 1\)\}/)
  assert.match(spotlight, /st-spotlight-fill\$\{autoPaused \? ' is-paused' : ''\}/)
  assert.match(theme, /animation: st-spot-fill 6s linear forwards/)
  assert.match(theme, /\.st-spotlight-fill\.is-paused \{ animation-play-state: paused/)
  // Reduced motion renders no running segment, so nothing advances by itself.
  assert.match(spotlight, /const playing = count > 1 && !reducedMotion/)
  assert.match(spotlight, /prefers-reduced-motion: reduce/)
  assert.match(spotlight, /document\.visibilityState !== 'hidden'/)
  assert.match(spotlight, /onMouseEnter=/)
  assert.match(spotlight, /onFocusCapture=/)
  assert.match(spotlight, /onTouchStart=/)
  assert.match(spotlight, /`Pause \$\{title\.toLowerCase\(\)\}`/)
  assert.match(spotlight, /`Resume \$\{title\.toLowerCase\(\)\}`/)
  assert.doesNotMatch(spotlight, /setInterval|autoPlay|autoplay/)
  assert.match(spotlight, /className="st-spotlight-open"/)
  assert.match(catalogList, /renderCard\(item, 'row'\)/)
  assert.doesNotMatch(catalogList, /role="button"/)
  assert.doesNotMatch(categoryBrowse, /role="button"/)
})

test('shared-listing refresh stays accessible without inserting a visible progress row', () => {
  assert.match(catalogList, /aria-busy=\{searchLoading \|\| undefined\}/)
  assert.match(catalogList, /className="st-sr-only" role="status" aria-live="polite"/)
  assert.doesNotMatch(catalogList, /st-registry-progress/)
  // Only the existing zero-results card may show a pending message; refreshes
  // must not insert a progress row into the shelves or above actual results.
  const browsing = catalogList.slice(catalogList.indexOf('// Each app has one category'))
  assert.doesNotMatch(browsing, />Searching shared listings…</)
})

test('search uses the existing empty state for pending and unavailable results', () => {
  const search = catalogList.slice(catalogList.indexOf("if (view === 'search') {"), catalogList.indexOf('// Each app has one category'))
  assert.match(app, /communitySearch\?\.term === query\.trim\(\)/)
  assert.match(search, /searchingShared \? <b>Searching shared listings…<\/b>[\s\S]*?sharedUnavailable \?[\s\S]*?Nothing matches/)
  assert.match(search, /items\.length > 0 && sharedUnavailable/)
  assert.match(search, /onClick=\{retrySharedSearch\}/)
  assert.match(search, /!searchingShared && !sharedUnavailable \? loadMore/)
})

test('browse cards reserve accepted screenshots for the app description', () => {
  assert.doesNotMatch(catalogCard, /StoreImage|st-card-preview|listingScreenshot/)
  assert.match(detailView, /st-detail-gallery[\s\S]*className=\{`st-detail-desc[^`]*`\}>\{listingDescription\}<\/p>/)
  assert.match(detailView, /listingScreenshots\.map/)
  assert.match(detailView, /function ScreenshotViewer/)
})

test('catalog cards use one labelled icon action without repeating routine lifecycle text', () => {
  assert.match(catalogCard, /ArrowRotateCw, ArrowUpRight, Chat, Check, DotsVertical, Download/)
  assert.match(catalogCard, /aria-label=\{`\$\{actionLabel\} \$\{m\.name\}`\}/)
  assert.match(catalogCard, /title=\{actionLabel\}/)
  assert.match(catalogCard, /\['unavailable', 'conflict', 'rejected', 'unverified'\]\.includes\(lifecycle\.key\)/)
  assert.doesNotMatch(catalogCard, />\s*\{actionLabel\}\s*<\/button>/)
})

test('Browse keeps update controls in Library instead of spending discovery space', () => {
  // Update all lives only above the Library Updates tab: not in the header and
  // never inside Discover's content. The Library tab's count says updates wait.
  assert.equal(app.match(/<UpdateAllButton /g)?.length, 1)
  assert.match(app, /libraryTab === 'update' && updateAllCount > 0 \? \(\s*<div className="st-libbar">/)
  assert.doesNotMatch(app, /st-tab-updateall/)
  assert.match(app, /<div className="st-tablist" role="tablist" aria-label="Store sections"/)
})

test('Library exposes one Update all action and keyboard-reachable tabs', () => {
  assert.match(libraryActions, /: 'Update all'/)
  assert.match(libraryActions, /aria-label=\{`Update all/)
  assert.match(libraryTabs, /role="tablist" aria-label="Library"/)
  assert.match(libraryTabs, /aria-selected=\{selected\}/)
  assert.match(libraryTabs, /tabIndex=\{selected \? 0 : -1\}/)
  assert.match(libraryTabs, /event\.key !== 'ArrowLeft' && event\.key !== 'ArrowRight'/)
})

test('the Library navigation, Updates rows, and bulk review use the same update group', () => {
  assert.match(app, /listedUpdates = libraryGroups\.find\(group => group\.id === 'updates'\)/)
  assert.match(app, /updateItems = listedUpdates\.filter/)
  assert.match(app, /update: listedUpdates\.length \+ \(selfListedInUpdates \? 1 : 0\)/)
  assert.equal(app.match(/id === 'library' && libraryCounts\.update > 0/g)?.length, 2)
  assert.match(catalogList, /groups = libraryGroups \|\| libraryCollections/)
  assert.match(catalogList, /tab === 'update' \? groupItems\('updates'\)/)
})

test('Discover leads with the Spotlight carousel, then featured cards, rated and picked panels, rankings, honest shelves and categories', () => {
  const home = catalogList.slice(catalogList.indexOf('if (discover) {'))
  const order = ['<Spotlight ', 'title="Highest rated"', 'title="Our picks"', "rankedShelf('trending'", "rankedShelf('most-downloaded'", 'id="updated"', 'id="arrivals"', '<CategoryList ']
    .map(marker => home.indexOf(marker))
  assert.ok(order.every(index => index >= 0), String(order))
  assert.deepEqual([...order].sort((a, b) => a - b), order)
})

test('Store text links take the text-safe accent from one Store token in their base rules', () => {
  // The decorative --accent is about 3.3:1 on the light page; the shell's
  // --accent-text is contrast-adjusted for text. Fixing the base rule keeps
  // every "See all" (shelves, category list, Library) and listing link right.
  assert.match(theme, /--st-accent-text: var\(--accent-text, var\(--accent\)\);/)
  for (const selector of ['.st-see', '.st-lnk', '.st-dh-dev']) {
    const escaped = selector.replace(/[.-]/g, '\\$&')
    assert.match(theme, new RegExp(`\\n${escaped} \\{[^}]*?color: var\\(--st-accent-text\\);`), `${selector} base rule`)
  }
})

test('a Needs you reason uses the text-safe warning colour, not a fixed amber', () => {
  // A fixed #e8b45a is about 1.9:1 on the light theme's rows; the shell's
  // --warning-text is contrast-adjusted for text in every theme.
  const rule = theme.match(/\n\.st-libpane \.st-card\.is-list \.st-card-reason \{[^}]*\}/)?.[0] || ''
  assert.match(rule, /color: var\(--warning-text, var\(--text\)\);/)
  assert.doesNotMatch(rule, /#e8b45a|--orange/)
})

test('the Library tab underline stays under its label while room is kept for the badge', () => {
  // The slot adds 50px of right padding; the underline ends 2px past the
  // label, as every other tab's does (16px padding, 14px inset).
  const desktop = theme.match(/@media \(min-width: 900px\) \{\n  \.st-tab\.has-count-slot \{ padding-right: 50px; \}[^@]*?\n\}/)?.[0] || ''
  assert.match(desktop, /\.st-tab\.has-count-slot::after \{ right: 48px; \}/)
})
