import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight, Check, ChevronLeft, ChevronRight, DotsVertical, Folder, Plus,
  TriangleExclamationErrorWarning, X,
} from '@openai/apps-sdk-ui/components/Icon'
import { catalogCardDescription, catalogCategory, catalogPublisher as catalogPublisherName, needsYouReason, storeCategory, storeDisplayName } from '../domain.js'
import { IconBox, installedIconUrl } from './IconBox.jsx'
import { CatalogStoreImage, StoreImage } from './StoreImage.jsx'
import { libraryStatusAria } from './LibraryStatus.jsx'
import { SectionHead } from './StoreSections.jsx'
import { useStoredList } from '../stored-list.js'
import { sharedByText } from '../private-sharing.js'
import { SharedAccessRemoved } from './PrivateInvites.jsx'

// Library home: the owner's own collection of apps, in the spirit of a game
// library. It only arranges what Library already knows. Every maintenance
// action (Fix, Review update, Update) still happens on the existing Needs you
// and Updates rows or through the exact same row action, never a copy.

const COLLECTIONS_KEY = 'library-collections.json'
const MAX_COLLECTION_NAME = 40

const appOf = (item, lifecycleById) => lifecycleById.get(item.id)?.installedApp || null
const nameOf = item => storeDisplayName(item.manifest?.name || item.name || item.id)
const iconItem = (item, app) => (app ? { ...item, installed_icon_url: installedIconUrl(app) } : item)

// The platform stores naive UTC timestamps; anything with a zone is kept.
export function parseStamp(value) {
  if (!value) return NaN
  const text = String(value)
  return Date.parse(/(?:Z|[+-]\d\d:?\d\d)$/.test(text) ? text : `${text}Z`)
}

const dayIndex = time => {
  const d = new Date(time)
  return Math.floor(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 864e5)
}

// "Today", "Yesterday", "3 days ago", then a short date.
export function relativeDay(value, now = Date.now()) {
  const time = parseStamp(value)
  if (!Number.isFinite(time)) return ''
  const days = dayIndex(now) - dayIndex(time)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  return new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

const clockTime = value => {
  const time = parseStamp(value)
  return Number.isFinite(time) ? new Date(time).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : ''
}

const longDate = value => {
  const time = parseStamp(value)
  return Number.isFinite(time) ? new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''
}

function recentApps(items, lifecycleById) {
  return items
    .map(item => ({ item, app: appOf(item, lifecycleById) }))
    .map(entry => ({ ...entry, at: parseStamp(entry.app?.last_opened_at) }))
    .filter(entry => Number.isFinite(entry.at))
    .sort((a, b) => b.at - a.at)
    .slice(0, 10)
}

// Suggested collections follow the Store's own categories; apps without one
// share "More apps". Owner collections come first and are kept as written.
export function suggestedCollections(items) {
  const byCategory = new Map()
  for (const item of items) {
    const category = storeCategory(catalogCategory(item))
    const key = category?.id || 'more'
    if (!byCategory.has(key)) byCategory.set(key, { id: `cat:${key}`, name: category?.title || 'More apps', suggested: true, items: [] })
    byCategory.get(key).items.push(item.id)
  }
  return [...byCategory.values()].sort((a, b) => (a.id === 'cat:more') - (b.id === 'cat:more') || b.items.length - a.items.length)
}

export function cleanCollections(value) {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    const name = String(entry?.name || '').trim().slice(0, MAX_COLLECTION_NAME)
    const id = String(entry?.id || '')
    if (!name || !/^own:[a-z0-9-]{1,40}$/.test(id)) return []
    const items = Array.isArray(entry.items) ? [...new Set(entry.items.filter(v => typeof v === 'string'))] : []
    return [{ id, name, items }]
  })
}

// Owner collections live in the Store's own storage, beside Saved. Every edit
// is applied to a fresh, version-checked read (see stored-list.js), so another
// device's collections, a cold cache or an unsettled first read never lose one.
export function useLibraryCollections(onError) {
  const failed = useCallback(() => onError?.('Your collections could not be saved. Try again.'), [onError])
  const { value: own, status, update } = useStoredList(COLLECTIONS_KEY, cleanCollections, failed)
  const ownRef = useRef(own)
  ownRef.current = own
  const create = useCallback((name, itemId) => {
    const clean = String(name || '').trim().slice(0, MAX_COLLECTION_NAME)
    if (!clean) return null
    const id = `own:${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    update(list => [...list, { id, name: clean, items: itemId ? [itemId] : [] }])
    return id
  }, [update])
  // A toggle records the membership the owner chose from what they saw, so a
  // retried write cannot flip it back.
  const toggle = useCallback((collectionId, itemId) => {
    const shown = ownRef.current.find(c => c.id === collectionId)
    const include = !shown?.items.includes(itemId)
    update(list => list.map(c => c.id !== collectionId ? c : {
      ...c,
      items: include
        ? (c.items.includes(itemId) ? c.items : [...c.items, itemId])
        : c.items.filter(id => id !== itemId),
    }))
  }, [update])
  const addItems = useCallback((collectionId, itemIds) => {
    update(list => list.map(c => c.id !== collectionId ? c
      : { ...c, items: [...new Set([...c.items, ...itemIds])] }))
  }, [update])
  const remove = useCallback((collectionId) => {
    update(list => list.filter(c => c.id !== collectionId))
  }, [update])
  return { own, status, create, toggle, addItems, remove }
}

// A poster colour sampled once from each icon, so every app gets its own
// soft fade. Falls back to a neutral surface when an icon cannot be read.
const _toneCache = new Map()
function sampleTone(img) {
  try {
    const size = 24
    const canvas = document.createElement('canvas')
    canvas.width = size; canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, size, size)
    const { data } = ctx.getImageData(0, 0, size, size)
    const counts = new Map()
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b, a] = [data[i], data[i + 1], data[i + 2], data[i + 3]]
      if (a < 200) continue
      const max = Math.max(r, g, b), min = Math.min(r, g, b)
      const light = (max + min) / 510
      const sat = max === min ? 0 : (max - min) / (255 - Math.abs(max + min - 255))
      if (light < 0.15 || light > 0.85 || sat < 0.25) continue
      const key = `${r >> 5},${g >> 5},${b >> 5}`
      const entry = counts.get(key) || { n: 0, r: 0, g: 0, b: 0 }
      entry.n += 1; entry.r += r; entry.g += g; entry.b += b
      counts.set(key, entry)
    }
    let best = null
    for (const entry of counts.values()) if (!best || entry.n > best.n) best = entry
    return best ? `rgb(${Math.round(best.r / best.n)}, ${Math.round(best.g / best.n)}, ${Math.round(best.b / best.n)})` : null
  } catch {
    return null
  }
}

function useIconTone(url) {
  const [tone, setTone] = useState(() => (url ? _toneCache.get(url) || null : null))
  useEffect(() => {
    if (!url || _toneCache.has(url) || typeof Image !== 'function') { setTone(url ? _toneCache.get(url) || null : null); return undefined }
    let live = true
    const img = new Image()
    // Icons are served with open CORS; ask for a readable copy for the canvas.
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const value = sampleTone(img)
      _toneCache.set(url, value)
      if (live) setTone(value)
    }
    img.onerror = () => { _toneCache.set(url, null) }
    // A distinct address: the same icon already painted by a plain <img> sits
    // in the browser cache without CORS, and reusing it would taint the canvas.
    img.src = `${url}${url.includes('?') ? '&' : '?'}tone=1`
    return () => { live = false }
  }, [url])
  return tone
}

function Poster({ item, app, token, children }) {
  const tone = useIconTone(installedIconUrl(app))
  return (
    <div className="st-lib-poster" style={tone ? { '--lib-tone': tone } : undefined}>
      <div className="st-lib-poster-icon"><IconBox item={iconItem(item, app)} token={token} /></div>
      {children}
    </div>
  )
}

function StatusFlag({ route, name, selected, onOpenRoute }) {
  if (!route) return null
  const label = route.category === 'needs'
    ? <><TriangleExclamationErrorWarning width={12} height={12} aria-hidden="true" /> Needs you</>
    : <><i className="st-lib-dot" aria-hidden="true" /> Update</>
  if (!onOpenRoute) return <span className="st-lib-flag">{label}</span>
  return (
    <button type="button" className="st-lib-flag st-lib-cover-status" aria-label={libraryStatusAria(name, route)}
      tabIndex={selected ? 0 : -1} aria-hidden={!selected || undefined}
      data-focus-return={selected ? `recent-status:${route.itemId}` : undefined}
      onMouseDown={event => { if (!selected) event.preventDefault() }}
      onClick={event => onOpenRoute(route, event.currentTarget)}>
      {label}
    </button>
  )
}

function Capsule({ item, lifecycleById, routeFor, token, sub, onSelect }) {
  const app = appOf(item, lifecycleById)
  const name = nameOf(item)
  return (
    <button type="button" className="st-lib-capsule" onClick={() => onSelect(item)} aria-label={`${name} — open in Library`}
      data-lib-capsule={item.id} data-status={routeFor(item.id)?.category || 'ready'}>
      <Poster item={item} app={app} token={token}><StatusFlag route={routeFor(item.id)} /></Poster>
      <span className="st-lib-capsule-name">{name}</span>
      <span className="st-lib-capsule-sub">{sub}</span>
    </button>
  )
}

function coverOffset(rail, cover) {
  return cover.offsetLeft - (rail.clientWidth - cover.offsetWidth) / 2
}

function nearestCover(rail) {
  let nearest = 0
  let distance = Infinity
  Array.from(rail.children).forEach((cover, i) => {
    const gap = Math.abs(coverOffset(rail, cover) - rail.scrollLeft)
    if (gap < distance) { nearest = i; distance = gap }
  })
  return nearest
}

function RecentCoverflow({ entries, routeFor, token, onOpenInstalled, onOpenRoute }) {
  const railRef = useRef(null)
  const count = entries.length
  const repeats = count > 1
  const middle = repeats ? count : 0
  const [position, setPosition] = useState(middle)
  const recent = position % count
  const lastOpened = Math.round(position / count) * count

  useLayoutEffect(() => {
    const rail = railRef.current
    rail.scrollLeft = coverOffset(rail, rail.children[middle])
    setPosition(middle)
    if (!repeats) return undefined

    // Let native swipes and scroll snapping finish before jumping from an
    // outer copy to the identical position in the middle of the rail.
    const rebase = () => {
      const current = nearestCover(rail)
      const canonical = middle + current % count
      if (current === canonical) return
      rail.scrollLeft = coverOffset(rail, rail.children[canonical])
      setPosition(canonical)
    }
    rail.addEventListener('scrollend', rebase)
    return () => rail.removeEventListener('scrollend', rebase)
  }, [count, middle, repeats])

  useLayoutEffect(() => {
    const rail = railRef.current
    if (rail.contains(document.activeElement)) {
      rail.children[position]?.querySelector('.st-lib-cover-open')?.focus({ preventScroll: true })
    }
  }, [position])

  const show = next => {
    const rail = railRef.current
    rail.scrollLeft = coverOffset(rail, rail.children[next])
    setPosition(next)
  }
  const step = direction => {
    if (!repeats) return
    const rail = railRef.current
    const at = nearestCover(rail)
    const next = at + direction
    // The arrows also wrap if the browser did not deliver scrollend.
    show(next >= 0 && next < rail.children.length ? next : middle + at % count + direction)
  }

  return (
    <section className="st-lib-sec st-lib-coverflow" aria-labelledby="st-lib-recent">
      <div className="st-lib-sech"><h2 id="st-lib-recent">Jump back in</h2>
        {repeats ? <div className="st-lib-cover-nav">
          <button type="button" className="st-icon-btn" onClick={() => step(-1)}
            aria-label="Previous recent app"><ChevronLeft width={18} height={18} aria-hidden="true" /></button>
          <button type="button" className="st-icon-btn" onClick={() => step(1)}
            aria-label="Next recent app"><ChevronRight width={18} height={18} aria-hidden="true" /></button>
        </div> : null}
      </div>
      <span className="st-sr-only" aria-live="polite">
        {nameOf(entries[recent].item)}{recent === 0 ? ', last opened' : ''}
      </span>
      <div className="st-lib-cover-rail" ref={railRef} role="group" aria-label="Recent apps"
        onScroll={event => setPosition(nearestCover(event.currentTarget))} onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          step(event.key === 'ArrowLeft' ? -1 : 1)
        }}>
        {(repeats ? [...entries, ...entries, ...entries] : entries).map(({ item, app }, i) => {
          const selected = i === position
          const name = nameOf(item)
          return (
            <div key={`${Math.floor(i / count)}:${item.id}`} className="st-lib-cover"
              data-side={selected ? 'center' : i < position ? 'left' : 'right'}>
              <div className="st-lib-cover-face">
                <button type="button" className="st-lib-cover-open" tabIndex={selected ? 0 : -1}
                  aria-current={selected || undefined} aria-hidden={!selected || undefined} aria-label={`Open ${name}`}
                  aria-describedby={i === lastOpened ? 'st-lib-last-opened' : undefined}
                  onMouseDown={event => { if (!selected) event.preventDefault() }}
                  onClick={() => selected ? onOpenInstalled(app.id) : show(i)}>
                  <Poster item={item} app={app} token={token}>
                    {i === lastOpened ? <span id="st-lib-last-opened" className="st-lib-flag st-lib-cover-last">Last opened</span> : null}
                    <span className="st-lib-cover-name">{name}</span>
                  </Poster>
                </button>
                <StatusFlag route={routeFor(item.id)} name={name} selected={selected} onOpenRoute={onOpenRoute} />
              </div>
            </div>
          )
        })}
      </div>
    </section>
  )
}

function NewCollectionForm({ onCreate, onCancel, autoFocus = true }) {
  const [name, setName] = useState('')
  const submit = (event) => {
    event.preventDefault()
    if (name.trim()) onCreate(name.trim())
  }
  return (
    <form className="st-lib-newcol" onSubmit={submit}>
      <input className="st-lib-input" value={name} maxLength={MAX_COLLECTION_NAME} autoFocus={autoFocus}
        onChange={e => setName(e.target.value)} placeholder="Collection name" aria-label="Collection name"
        onKeyDown={e => { if (e.key === 'Escape') onCancel() }} />
      <button type="submit" className="st-btn st-btn-primary" disabled={!name.trim()}>Create</button>
      <button type="button" className="st-see" onClick={onCancel}>Cancel</button>
    </form>
  )
}

function CollectionTiles({ collections, itemsById, lifecycleById, token, onOpenCollection }) {
  return (
    <div className="st-lib-tiles">
      {collections.map(collection => {
        const members = collection.items.map(id => itemsById.get(id)).filter(Boolean)
        return (
          <button key={collection.id} type="button" className="st-lib-tile" onClick={() => onOpenCollection(collection.id)}>
            <span className="st-lib-fan" aria-hidden="true">
              {members.slice(0, 4).map(item => <IconBox key={item.id} item={iconItem(item, appOf(item, lifecycleById))} token={token} />)}
              {!members.length ? <Folder width={22} height={22} /> : null}
            </span>
            <span className="st-lib-tile-name">{collection.name}</span>
            <span className="st-lib-tile-sub">{members.length === 1 ? '1 app' : `${members.length} apps`}</span>
          </button>
        )
      })}
    </div>
  )
}

export function LibraryHome({
  items, lifecycleById, routeFor, token, needs, collections, onCreateCollection, onOpenCollection,
  onOpenInstalled, onOpenRoute, onPublish, publishRef, yours, allSet = null,
}) {
  const itemsById = useMemo(() => new Map(items.map(item => [item.id, item])), [items])
  const recents = useMemo(() => recentApps(items, lifecycleById), [items, lifecycleById])
  const [adding, setAdding] = useState(false)
  return (
    <div className="st-lib-home">
      {allSet ? <LibraryAllSet count={allSet.count} checkedAt={allSet.checkedAt} /> : null}
      {needs.length ? (
        <section className="st-lib-sec" aria-labelledby="st-lib-needs">
          <div className="st-lib-sech"><h2 id="st-lib-needs">Needs you</h2></div>
          <div className="st-lib-needs">
            {needs.map(entry => (
              <button key={entry.id} type="button" className="st-lib-need" onClick={(event) => onOpenRoute(entry.route, event.currentTarget)}
                aria-label={`${entry.name} — ${entry.reason}; open in Needs you`}>
                <span className="st-lib-need-icon">{entry.icon}</span>
                <span className="st-lib-need-copy"><span className="st-lib-need-name">{entry.name}</span><span className="st-lib-need-reason">{entry.reason}</span></span>
                <span className="st-lib-go">{entry.action}<ChevronRight width={16} height={16} aria-hidden="true" /></span>
              </button>
            ))}
          </div>
        </section>
      ) : null}

      {recents.length ? <RecentCoverflow key={recents[0].item.id} entries={recents} routeFor={routeFor}
        token={token} onOpenInstalled={onOpenInstalled} onOpenRoute={onOpenRoute} /> : null}

      <section className="st-lib-sec" aria-labelledby="st-lib-cols">
        <div className="st-lib-sech"><h2 id="st-lib-cols">Collections</h2>
          {adding ? null : <button type="button" className="st-see" onClick={() => setAdding(true)}>New collection</button>}</div>
        {adding ? <div className="st-lib-formrow"><NewCollectionForm onCreate={(name) => { onCreateCollection(name); setAdding(false) }} onCancel={() => setAdding(false)} /></div> : null}
        <CollectionTiles collections={collections} itemsById={itemsById} lifecycleById={lifecycleById} token={token}
          onOpenCollection={onOpenCollection} />
      </section>

      <section className="st-lib-sec st-lib-yours" aria-labelledby="st-lib-yours">
        <div className="st-lib-sech"><h2 id="st-lib-yours">Your apps</h2>
          <button ref={publishRef} type="button" className="st-see" onClick={onPublish} data-focus-return="publish">Publish an app</button></div>
        {yours}
      </section>
    </div>
  )
}

// Every installed app as a poster, newest first or A–Z.
export function LibraryInstalledGrid({ items, lifecycleById, routeFor, token, onSelect }) {
  const [sort, setSort] = useState('recent')
  const sorted = useMemo(() => [...items].sort(sort === 'az'
    ? (a, b) => nameOf(a).localeCompare(nameOf(b))
    : (a, b) => (parseStamp(appOf(b, lifecycleById)?.last_opened_at) || 0) - (parseStamp(appOf(a, lifecycleById)?.last_opened_at) || 0)),
  [items, lifecycleById, sort])
  return (
    <div className="st-lib-installed">
      <div className="st-lib-installed-toolbar">
        <div className="st-libbar">
          <p>{items.length === 1 ? '1 app' : `${items.length} apps`} from the Store.</p>
        </div>
        <div className="st-lib-sort" role="group" aria-label="Sort">
          Sort:
          <button type="button" aria-pressed={sort === 'recent'} onClick={() => setSort('recent')}>Recent</button>
          <span aria-hidden="true">·</span>
          <button type="button" aria-pressed={sort === 'az'} onClick={() => setSort('az')}>A–Z</button>
        </div>
      </div>
      <div className="st-lib-grid">
        {sorted.map(item => <Capsule key={item.id} item={item} lifecycleById={lifecycleById} routeFor={routeFor} token={token} onSelect={onSelect}
          sub={sort === 'az' ? (storeCategory(catalogCategory(item))?.title || 'App') : (relativeDay(appOf(item, lifecycleById)?.last_opened_at) || 'Not opened yet')} />)}
      </div>
    </div>
  )
}

function CollectionAppPicker({ apps, lifecycleById, token, onAdd, onCancel }) {
  const [selected, setSelected] = useState([])
  const picked = apps.filter(item => selected.includes(item.id))
  const submit = (event) => {
    event.preventDefault()
    if (picked.length) onAdd(picked.map(item => item.id))
  }
  return (
    <form id="st-lib-picker-form" className="st-lib-picker-form" onSubmit={submit}
      onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onCancel() } }}>
      {apps.length ? (
        <fieldset>
          <legend>Choose apps and games</legend>
          {apps.map((item, index) => (
            <div key={item.id} className="st-lib-picker-option">
              <div aria-hidden="true"><IconBox item={iconItem(item, appOf(item, lifecycleById))} token={token} /></div>
              <label>
                <span>{nameOf(item)}</span>
                <input type="checkbox" autoFocus={index === 0} checked={selected.includes(item.id)} onChange={event => {
                  const checked = event.target.checked
                  setSelected(ids => checked ? [...ids, item.id] : ids.filter(id => id !== item.id))
                }} />
              </label>
            </div>
          ))}
        </fieldset>
      ) : <p className="st-lib-note">No other installed apps in your Library to add.</p>}
      <div className="st-lib-picker-actions">
        {apps.length ? <button type="submit" className="st-btn st-btn-primary" disabled={!picked.length}>
          {picked.length ? `Add ${picked.length} ${picked.length === 1 ? 'app' : 'apps'}` : 'Add selected apps'}
        </button> : null}
        <button type="button" className="st-see" autoFocus={!apps.length} onClick={onCancel}>{apps.length ? 'Cancel' : 'Close'}</button>
      </div>
    </form>
  )
}

export function LibraryCollectionPage({ collection, items, lifecycleById, routeFor, token, onSelect, onBack, onAddItems, onRemove }) {
  const [addingApps, setAddingApps] = useState(false)
  const addButton = useRef(null)
  const itemsById = useMemo(() => new Map(items.map(item => [item.id, item])), [items])
  const members = collection.items.map(id => itemsById.get(id)).filter(Boolean)
  const apps = addingApps ? items.filter(item => !collection.items.includes(item.id))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b))) : []
  const closePicker = () => {
    setAddingApps(false)
    addButton.current?.focus()
  }
  return (
    <div className="st-lib-collection">
      <button type="button" className="st-backlink" onClick={onBack}><ChevronLeft width={18} height={18} aria-hidden="true" /> Library</button>
      <div className="st-lib-sech"><h2>{collection.name}</h2></div>
      {collection.suggested ? <p className="st-lib-note">Suggested from the Store’s categories.</p> : (
        <>
          <div className="st-lib-picker-actions">
            <button type="button" className="st-see st-lib-addcol" ref={addButton} aria-expanded={addingApps}
              aria-controls={addingApps ? 'st-lib-picker-form' : undefined} onClick={() => setAddingApps(open => !open)}>
              <Plus width={16} height={16} aria-hidden="true" /> Add apps
            </button>
            <button type="button" className="st-see st-lib-quiet" onClick={() => onRemove(collection.id)}>Delete collection</button>
          </div>
          {addingApps ? <CollectionAppPicker apps={apps} lifecycleById={lifecycleById} token={token}
            onCancel={closePicker} onAdd={ids => { onAddItems(collection.id, ids); closePicker() }} /> : null}
        </>
      )}
      {members.length ? (
        <div className="st-lib-grid">
          {members.map(item => <Capsule key={item.id} item={item} lifecycleById={lifecycleById} routeFor={routeFor} token={token}
            onSelect={onSelect} sub={relativeDay(appOf(item, lifecycleById)?.last_opened_at) || 'Not opened yet'} />)}
        </div>
      ) : <p className="st-lib-note">No apps here yet. You can also add apps from their Library pages.</p>}
    </div>
  )
}

export function LibraryAppPage({
  item, lifecycleById, routeFor, token, storeAppId, action, ownCollections, suggested, onBack, onOpenInstalled, onOpenRoute,
  onDetails, onUninstall, onToggleCollection, onCreateCollection, accessChange, shared = null, sourceRemoved = false,
}) {
  // `shared`: an app someone shared privately ({ fromLogin, access });
  // `sourceRemoved`: its update check found that private source closed.
  const app = appOf(item, lifecycleById)
  const lifecycle = lifecycleById.get(item.id)
  const name = nameOf(item)
  const route = routeFor(item.id)
  const [menu, setMenu] = useState(false)
  const [adding, setAdding] = useState(false)
  const reason = needsYouReason(lifecycle)
  const widens = accessChange === 'widens'
  const opened = app?.last_opened_at
  const openedText = opened ? `${relativeDay(opened)}${relativeDay(opened).length < 10 ? `, ${clockTime(opened)}` : ''}` : 'Not yet'
  const category = storeCategory(catalogCategory(item))?.title || 'App'
  const catalogListing = item.listing && typeof item.listing === 'object' ? item.listing : null
  const listing = catalogListing || (item.manifest?.store && typeof item.manifest.store === 'object' ? item.manifest.store : null)
  const firstShot = Array.isArray(listing?.screenshots) ? listing.screenshots[0] : null
  const shotPath = typeof firstShot === 'string' ? firstShot : firstShot?.src
  const timeline = [
    route?.category === 'needs' ? { hot: true, text: reason || 'Needs your attention', when: 'Now' } : null,
    route?.category === 'update' ? { hot: true, text: widens ? 'An update is ready and asks for more access' : 'An update is ready', when: 'Now' } : null,
    opened ? { text: `You opened ${name}`, when: openedText } : null,
    app?.updated_at && app.updated_at !== app.created_at ? { text: `Updated to ${app.version}`, when: longDate(app.updated_at) } : null,
    app?.created_at ? { text: 'Installed', when: longDate(app.created_at) } : null,
  ].filter(Boolean)
  const memberOf = new Set([...ownCollections, ...suggested].filter(c => c.items.includes(item.id)).map(c => c.id))
  const runAction = (event) => (action?.showMaintenance && !action.disabled ? action.run() : onOpenRoute(route, event.currentTarget))
  const actionLabel = route?.category === 'needs' ? (action?.showMaintenance ? action.reviewLabel : 'Open in Needs you') : 'Review update'
  return (
    <div className="st-lib-app">
      <button type="button" className="st-backlink" onClick={onBack}><ChevronLeft width={18} height={18} aria-hidden="true" /> Library</button>
      <div className="st-dh">
        <div className="st-dh-icon-slot"><IconBox item={iconItem(item, app)} size="hero" token={token} /></div>
        <div className="st-dh-text">
          <h2 className="st-dh-name">{name}</h2>
          <div className="st-dh-meta">
            <span className="st-dh-dev">{shared ? sharedByText(shared) : catalogPublisherName(item)}</span>
            <span className="st-dh-separator" aria-hidden="true">·</span>
            <span className="st-dh-category">{category}</span>
          </div>
          <p className="st-dh-sub">{catalogCardDescription(item, 120)}</p>
          <div className="st-dh-acts">
            <button type="button" className="st-dbtn is-primary" disabled={!app} onClick={() => app && onOpenInstalled(app.id)}>Open</button>
            <div className="st-lib-menuwrap">
              <button type="button" className="st-icon-btn" aria-label={`More for ${name}`} aria-expanded={menu} onClick={() => setMenu(v => !v)}>
                <DotsVertical width={18} height={18} aria-hidden="true" />
              </button>
              {menu ? (
                <div className="st-lib-menu" role="menu">
                  <button type="button" role="menuitem" onClick={() => { setMenu(false); onDetails(item) }}><ArrowUpRight width={16} height={16} aria-hidden="true" /> Store page</button>
                  {app && onUninstall ? <button type="button" role="menuitem" className="is-danger" onClick={() => { setMenu(false); onUninstall(app) }}><X width={16} height={16} aria-hidden="true" /> Uninstall</button> : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </div>
      {app && (shared?.access === 'removed' || sourceRemoved) ? (
        <SharedAccessRemoved shared={shared} onUninstall={onUninstall ? () => onUninstall(app) : null} />
      ) : null}
      <div className="st-strip st-lib-strip">
        <div><span>Last opened</span><strong>{openedText}</strong></div>
        <div><span>Version</span><strong>{app?.version || item.manifest?.version || '—'}</strong></div>
        <div><span>Installed</span><strong>{longDate(app?.created_at) || '—'}</strong></div>
      </div>
      {route ? (
        <section className="st-sec" aria-labelledby="st-lib-app-state">
          <SectionHead id="st-lib-app-state" title={route.category === 'needs' ? 'Needs you' : 'Update ready'} />
          <div className="st-lib-notice">
            <TriangleExclamationErrorWarning width={18} height={18} aria-hidden="true" />
            <div className="st-lib-notice-copy">
              <strong>{route.category === 'needs' ? (reason || 'Needs your attention') : 'A new version is ready'}</strong>
              <span>{route.category === 'needs' ? 'Nothing changes until you look at it.'
                : widens ? 'It asks for more access than your version. You’ll see exactly what changes before it installs.'
                  : accessChange === 'changed' ? 'It changes what the app can access. You’ll see the difference before it installs.'
                    : accessChange === 'unchanged' ? 'Same access as now. You’ll review the release before it installs.'
                      : 'You’ll review the release and its access before it installs.'}</span>
            </div>
            <button type="button" className="st-lib-go" disabled={action?.disabled && action?.showMaintenance} onClick={runAction}>
              {actionLabel}<ChevronRight width={16} height={16} aria-hidden="true" />
            </button>
          </div>
        </section>
      ) : null}
      {shotPath ? (
        <section className="st-sec" aria-labelledby="st-lib-app-preview">
          <SectionHead id="st-lib-app-preview" title="Preview" />
          <div className="st-lib-shot">
            {catalogListing
              ? <CatalogStoreImage storeAppId={storeAppId} path={shotPath} alt={`${name} screenshot`} />
              : <StoreImage item={item} path={shotPath} token={token} alt={`${name} screenshot`} />}
          </div>
        </section>
      ) : null}
      <section className="st-sec" aria-labelledby="st-lib-app-cols">
        <SectionHead id="st-lib-app-cols" title="Collections" />
        <div className="st-lib-chips">
          {suggested.filter(c => memberOf.has(c.id)).map(c => <span key={c.id} className="st-lib-chip">{c.name}</span>)}
          {ownCollections.map(c => (
            <button key={c.id} type="button" className={`st-lib-chip is-toggle${memberOf.has(c.id) ? ' is-on' : ''}`}
              aria-pressed={memberOf.has(c.id)} onClick={() => onToggleCollection(c.id, item.id)}>
              {memberOf.has(c.id) ? <Check width={12} height={12} aria-hidden="true" /> : <Plus width={12} height={12} aria-hidden="true" />} {c.name}
            </button>
          ))}
        </div>
        {adding ? <div className="st-lib-formrow"><NewCollectionForm onCreate={(n) => { onCreateCollection(n, item.id); setAdding(false) }} onCancel={() => setAdding(false)} /></div>
          : <button type="button" className="st-see st-lib-addcol" onClick={() => setAdding(true)}>Add to a new collection</button>}
      </section>
      <section className="st-sec" aria-labelledby="st-lib-app-activity">
        <SectionHead id="st-lib-app-activity" title="Recent activity" />
        <ol className="st-lib-timeline">
          {timeline.map((entry, i) => <li key={i} className={entry.hot ? 'is-hot' : ''}><span>{entry.text}</span><time>{entry.when}</time></li>)}
        </ol>
      </section>
      <section className="st-sec" aria-labelledby="st-lib-app-about">
        <SectionHead id="st-lib-app-about" title="About" />
        <p className="st-lib-about">{item.manifest?.description || item.description || catalogCardDescription(item, 300)}</p>
        <button type="button" className="st-see" onClick={() => onDetails(item)}>See the full Store page</button>
      </section>
    </div>
  )
}

// When an update finishes, it ticks off here instead of silently leaving the
// list. Only updates that finished while the Store was open are listed.
export function LibraryJustUpdated({ items, lifecycleById, token }) {
  if (!items.length) return null
  return (
    <section className="st-lib-accessgroup st-lib-justupdated" aria-label="Just updated">
      <h3 className="st-lib-grouptitle">Just updated <span>{items.length}</span></h3>
      <ul className="st-lib-done-list">
        {items.map(item => (
          <li key={item.id} className="st-lib-done">
            <span className="st-lib-done-icon"><IconBox item={iconItem(item, appOf(item, lifecycleById))} token={token} /></span>
            <span className="st-lib-done-name">{storeDisplayName(item.manifest?.name || item.name)}</span>
            <span className="st-lib-done-state"><Check width={16} height={16} aria-hidden="true" />Updated</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function sinceText(value, now = Date.now()) {
  const at = value ? new Date(value).getTime() : NaN
  if (!Number.isFinite(at)) return ''
  const minutes = Math.round((now - at) / 60000)
  if (minutes < 1) return 'checked just now'
  if (minutes < 60) return `checked ${minutes} min ago`
  const date = new Date(at)
  const time = date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return new Date(now).toDateString() === date.toDateString() ? `checked today at ${time}` : `checked ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}

// Nothing needs the owner and nothing is waiting: say so, calmly, with the
// real count and the real time of the last check.
export function LibraryAllSet({ count, checkedAt }) {
  const since = sinceText(checkedAt)
  return (
    <section className="st-lib-allset" aria-label="Library status">
      <span className="st-lib-allset-mark" aria-hidden="true"><Check width={22} height={22} /></span>
      <strong>You’re all set</strong>
      <span>{count === 1 ? '1 app up to date' : `${count} apps up to date`}{since ? ` · ${since}` : ''}</span>
    </section>
  )
}
