import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {catalogPublisher, libraryCollections, libraryTabCounts, bundledSpotlights} from '../domain.js'
import {officialItems, officialRow} from './official-apps.mjs'

test('an app keeps the owner of its repository, not the person behind its community feedback', () => {
  assert.equal(catalogPublisher({repository:'mobius-os/app-kanban',community_feedback:{author:{handle:'example-publisher'}}}), 'mobius-os')
  assert.equal(catalogPublisher({repository:'example/published-app'}), 'example')
})
test('only an app from a mobius-os repository is credited to mobius-os', () => {
  const claims = {manifest:{author:'mobius-os'}, publisher:{handle:'mobius-os'}, community:{author:{handle:'mobius-os'}}}
  assert.equal(catalogPublisher({...claims, repository:'mobius-os/app-maps'}), 'mobius-os')
  assert.equal(catalogPublisher({...claims, repository:'someone/maps'}), 'someone')
  assert.equal(catalogPublisher({...claims, manifest_url:'https://gitlab.com/someone/maps/-/raw/main/mobius.json'}), 'Community')
  assert.equal(catalogPublisher({manifest:{author:'Someone'}}), 'Someone', 'other names stay as written')
  for (const author of [['mobius-os'], [['mobius-os']], {name:'mobius-os'}, 7, '', ' mobius-os ']) {
    assert.equal(catalogPublisher({manifest:{author}}), 'Community', `an author written as ${JSON.stringify(author)}`)
  }
})
test('Library counts each installed app once across Needs you and Updates, even when both tabs contain it', () => {
  const rows = ['fix', 'setup', 'setup-and-update', 'ready', 'alias', 'uninstalled',
    ...Array.from({ length: 6 }, (_, index) => `update-${index}`)].map(id => ({ id, name: id }))
  const states = new Map([
    ['fix', { key: 'conflict', installedApp: { id: 1 }, hasUpdate: true, pendingUpdateState: 'needs_resolution' }],
    ['setup', { key: 'installed', setupNeedsAttention: true, installedApp: { id: 2 } }],
    ['setup-and-update', { key: 'update', setupNeedsAttention: true, installedApp: { id: 3 } }],
    ['ready', { key: 'installed', installedApp: { id: 4 } }],
    ['alias', { key: 'update', installedApp: { id: '3' } }],
    ...Array.from({ length: 6 }, (_, index) => [`update-${index}`, { key: 'update', installedApp: { id: index + 5 } }]),
  ])
  const groups = libraryCollections(rows, states)
  assert.deepEqual(groups.map(group => group.id), ['attention', 'updates', 'installed'])
  const [attention, updates, installed] = groups.map(group => group.items.map(item => item.id))
  assert.deepEqual(attention, ['setup', 'setup-and-update'])
  assert.ok(updates.includes('fix'), 'an update blocked by the owner\'s changes is still one tap')
  assert.deepEqual(updates.filter(id => attention.includes(id)), ['setup-and-update'])
  assert.equal(installed.length, 10)
  assert.equal(installed.includes('alias'), false)
  assert.deepEqual(libraryTabCounts(groups, { selfWaits: true, savedCount: 2 }), {
    needs: 2, update: 9, installed: 10, saved: 2, invites: 0,
  })
  assert.equal(libraryTabCounts(groups, { inviteCount: 2 }).invites, 2, 'Invites counts its own rows')
  assert.deepEqual(libraryCollections([], states), [])
})
test('category and detail navigation require host ownership and support reversible back levels', () => {
  const source=readFileSync(new URL('../index.jsx',import.meta.url),'utf8')
  assert.match(source,/nav.open\('app-store-collection'/)
  assert.match(readFileSync(new URL('../store-navigation.js',import.meta.url),'utf8'), /nav.open\('app-store-detail'/)
  assert.match(source,/status !== 'owned'/)
  // Forward returns to the tab the collection was opened from.
  assert.match(source,/const fromTab = DISCOVERY_TABS\.has\(tab\) \? tab : 'browse'/)
  assert.match(source,/onForward: \(\) => \{\s*setTab\(fromTab\)/)
  assert.doesNotMatch(source,/nav-push ack timeout|Older shell without ack/)
})

test('community people are named by their Möbius handle or GitHub login', async () => {
  const { communityPersonName } = await import('../domain.js')
  assert.equal(communityPersonName({ kind: 'github', login: 'octo' }, 'Möbius user'), 'octo')
  assert.equal(communityPersonName({ handle: 'ada', login: 'octo' }, 'Möbius user'), 'ada')
  assert.equal(communityPersonName('lin', 'Möbius user'), 'lin')
  assert.equal(communityPersonName(null, 'Möbius user'), 'Möbius user')
})

test('Connect is fourth in bundled Spotlight, not Our picks', () => {
  assert.deepEqual(bundledSpotlights(officialItems()).map(item => item.id), ['voice', 'maps', 'beat-machine', 'connect'])
  const source = readFileSync(new URL('../ui/CatalogList.jsx', import.meta.url), 'utf8')
  assert.match(source, /hostedSpotlights.length\s*\? hostedSpotlights/)
  assert.match(source, /itemManifestId\(item\) !== 'connect'/)
  assert.match(source, /!spotlightIds.has\(item.id\)/)
})

test('bundled Spotlight has explicit order and requires artwork from one of our own apps', () => {
  const rows = heroes => officialItems(Object.entries(heroes).map(([id, hero]) => officialRow({ id, store: { hero } })))
  const ids = heroes => bundledSpotlights(rows(heroes)).map(item => item.id)
  const heroes = { unrelated: 'u.webp', connect: 'c.webp', 'beat-machine': 'b.webp', maps: 'm.webp', voice: 'v.webp' }
  assert.deepEqual(ids(heroes), ['voice', 'maps', 'beat-machine', 'connect'])
  assert.deepEqual(ids({ ...heroes, maps: undefined }), ['voice', 'beat-machine', 'connect'])
  assert.deepEqual(ids({ ...heroes, voice: { path: 'v.webp' } }), ['voice', 'maps', 'beat-machine', 'connect'])
  assert.deepEqual(bundledSpotlights(rows(heroes).map(item => ({ ...item, collection: 'community' }))), [])
  assert.deepEqual(bundledSpotlights([]), [])
})

test('categories show a colored icon on a soft tint of its hue, never dots or glow halos', async () => {
  const { STORE_CATEGORIES } = await import('../constants.js')
  assert.ok(STORE_CATEGORIES.every((category) => /^#[0-9a-f]{6}$/.test(category.color)))
  const theme = readFileSync(new URL('../theme.js', import.meta.url), 'utf8')
  assert.match(theme, /\.st-cat-icon \{[\s\S]*?background: color-mix\(in srgb, var\(--cat, var\(--muted\)\) 20%, transparent\)/)
  assert.doesNotMatch(theme, /st-cat-dot|st-shelf-badge/)
  // No glow halos (a frosted backdrop-filter bar is fine).
  assert.doesNotMatch(theme, /[^-]filter: blur\(/)
})

test('every Store category has its own icon, so a newly used category never shows up blank', async () => {
  const {STORE_CATEGORIES} = await import('../constants.js')
  const source = readFileSync(new URL('../ui/CategoryBrowse.jsx', import.meta.url), 'utf8')
  const icons = source.slice(source.indexOf('const CATEGORY_ICONS = {'), source.indexOf('}', source.indexOf('const CATEGORY_ICONS = {')))
  for (const {id} of STORE_CATEGORIES) assert.match(icons, new RegExp(`\\n  ${id}: [A-Z]`), id)
  assert.equal(new Set(STORE_CATEGORIES.map(({id}) => id)).size, STORE_CATEGORIES.length)
})
test('a creator page keeps its Back control and the shell menu, not Store section tabs', () => {
  const source=readFileSync(new URL('../index.jsx',import.meta.url),'utf8')
  assert.match(source,/const creatorOpen = !detail && discoveryTab && String\(activeCollection \|\| ''\)\.startsWith\('dev:'\)/)
  assert.match(source,/\{phone && barsHidden \? \(\s*<div className=\{`st-phonebar/)
  assert.match(source,/\{phone \|\| creatorOpen \? null : <div className="st-header" data-compact-menu=/)
  assert.match(source,/\{creatorOpen \? null : <nav className="st-bottombar"/)
  assert.match(source,/const storePanel = !creatorOpen && !searchResults && !phone/)
  // Opened from the phone Search tab, the search field and suggestions stay behind too.
  assert.match(source,/\(phone && tab === 'search' && !creatorOpen\)/)
  assert.match(source,/\{tab === 'search' && !query\.trim\(\) && !creatorOpen \? \(/)
  // Back sits in the app page's fixed bar, above the scrolling page.
  assert.match(source,/\{creatorOpen \? \(\s*<div className="st-lnav"[^\n]*>\s*<button type="button" className="st-backlink" onClick=\{closeCollection\}>/)
})
