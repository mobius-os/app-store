import { useStoredList } from '../stored-list.js'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight, Check, ChevronLeft, ChevronRight, DotsVertical, Folder, Plus,
  X,
} from '@openai/apps-sdk-ui/components/Icon'
import { catalogCardDescription, catalogCategory, catalogPublisher as catalogPublisherName, needsYouReason, retiredNote, shortDate, storeCategory, storeDisplayName } from '../domain.js'
import { RowMenu } from './CatalogCard.jsx'
import { AppCover } from './DetailView.jsx'
import { IconBox, installedIconUrl, useIconTone } from './IconBox.jsx'
import { StoreImage } from './StoreImage.jsx'
import { useSourceChanges } from './LibraryUpdateInfo.jsx'
import { listingHero } from './Spotlight.jsx'
import { SectionHead } from './StoreSections.jsx'
import { SharedAccessRemoved } from './PrivateInvites.jsx'
import { FixChatButton, UpdateButton, agentWorks, workingFor } from './LibraryActions.jsx'
import { ASKING_TITLE, FIXING_TITLE, PAUSED_TITLE, UpdateNote, fixTitle, fixingReason } from './UpdateReviewModal.jsx'
import { sharedByText } from '../private-sharing.js'
import { MISMATCH_TITLE, NEEDS_NEWER_MOBIUS, missingInstalledAdditions } from '../compatibility.js'
import { MissingAdditions } from './MissingAdditions.jsx'
import { RETIRED_LABEL, RetiredNotice } from './RetiredNotice.jsx'
import { offersNewHistory } from '../update-batch.js'
import { useGlide } from './glide.js'

// Library: the last opened app as a cover, then every installed app in one
// plain list, and the Updates page. It only arranges what Library already
// knows. `update` is one app's update, run where its button is: the state and
// handlers UpdateButton and UpdateNote take (see UpdateReviewModal.jsx).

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

const longDate = value => {
  const time = parseStamp(value)
  return Number.isFinite(time) ? new Date(time).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : ''
}

// Installed apps, last opened first; apps never opened follow by name.
export function byLastOpened(items, lifecycleById) {
  const at = item => parseStamp(appOf(item, lifecycleById)?.last_opened_at) || 0
  return [...items].sort((a, b) => at(b) - at(a) || nameOf(a).localeCompare(nameOf(b)))
}

// The Store categories an app page names it under; apps without one share
// "More apps".
export function suggestedCollections(items) {
  const byCategory = new Map()
  for (const item of items) {
    const category = storeCategory(catalogCategory(item))
    const key = category?.id || 'more'
    if (!byCategory.has(key)) byCategory.set(key, { id: `cat:${key}`, name: category?.title || 'More apps', items: [] })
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

function Poster({ item, app, token }) {
  const tone = useIconTone(installedIconUrl(app))
  return (
    <div className="st-lib-poster" style={tone ? { '--lib-tone': tone } : undefined}>
      <div className="st-lib-poster-icon"><IconBox item={iconItem(item, app)} token={token} /></div>
    </div>
  )
}

function Capsule({ item, lifecycleById, routeFor, token, sub, onSelect }) {
  const app = appOf(item, lifecycleById)
  const name = nameOf(item)
  return (
    <button type="button" className="st-lib-capsule" onClick={() => onSelect(item)} aria-label={`${name} — open in Library`}
      data-lib-capsule={item.id} data-status={routeFor(item.id)?.category || 'ready'}>
      <Poster item={item} app={app} token={token} />
      <span className="st-lib-capsule-name">{name}</span>
      <span className="st-lib-capsule-sub">{sub}</span>
    </button>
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

// The app you used last, as the page's cover.
export function LibraryHero({ item, lifecycleById, token, onOpen }) {
  const app = appOf(item, lifecycleById)
  const art = listingHero(item) || ''
  const tone = useIconTone(installedIconUrl(app))
  return (
    <section className="st-lib-hero" aria-labelledby="st-lib-hero-name">
      <AppCover key={`${item.id}:${art}`} art={art} item={item}
        iconItem={{ ...item, installed_icon_url: installedIconUrl(app, null) }} hue={tone} wash={[34, 54]} token={token} />
      <div className="st-lib-hero-text">
        <div>
          <span>Last opened</span>
          <h2 id="st-lib-hero-name">{nameOf(item)}</h2>
          <p>{retiredNote(item) ? RETIRED_LABEL : catalogCardDescription(item, 90)}</p>
        </div>
        <button type="button" className="st-flow-main" aria-label={`Open ${nameOf(item)}`} onClick={() => onOpen(app.id)}>Open</button>
      </div>
    </section>
  )
}

// `restart`: the app started its code over, so the update asks first.
const UPDATE_SUBS = { busy: 'Updating', done: 'Up to date', warned: 'Up to date', fixing: FIXING_TITLE, ask: 'Asks for more access', restart: 'Needs your OK', failed: 'Didn’t update', blocked: MISMATCH_TITLE[NEEDS_NEWER_MOBIUS] }
const updateSub = state => UPDATE_SUBS[state?.kind === 'ask' && offersNewHistory(state.entry) ? 'restart' : state?.kind]

// Said the whole time: the row is still updating, and an agent does it.
const AgentWorking = () => <span className="st-lines is-agent"><span className="st-sr-only">{FIXING_TITLE}</span><span className="is-now" aria-hidden="true">{FIXING_TITLE}</span></span>

function AppRow({ item, lifecycleById, route, update, shared, token, onOpen, onPage, onUninstall }) {
  const app = appOf(item, lifecycleById)
  const name = nameOf(item)
  const opened = relativeDay(app?.last_opened_at)
  const fix = update?.state.kind === 'fixing' ? update.fix : null
  const status = fix?.asking ? ['needs', 'Needs your answer'] : fix?.paused ? [undefined, PAUSED_TITLE] : updateSub(update?.state) ? [['done', 'warned', 'fixing'].includes(update.state.kind) ? undefined : 'update', updateSub(update.state)]
    : update?.state.kind === 'ready' || route?.category === 'update' ? (retiredNote(item) ? null : ['update', 'Update ready'])
      : route?.category === 'needs' ? ['needs', needsYouReason(lifecycleById.get(item.id)) || 'Needs your attention']
      : null
  const sub = status?.[1] || (retiredNote(item) ? RETIRED_LABEL : '') || sharedByText(shared)
    || (opened ? `Opened ${/^(Today|Yesterday)$/.test(opened) ? opened.toLowerCase() : opened}` : 'Not opened yet')
  return (
    <li className="st-lib-row" data-lib-app={item.id}>
      <button type="button" className="st-lib-row-open" onClick={() => onOpen(app.id)}>
        <IconBox item={iconItem(item, app)} token={token} />
        <span className="st-lib-row-copy">
          <span className="st-lib-row-name">{name}</span>
          <span className="st-lib-row-sub" data-status={status?.[0]}>{agentWorks(update?.state, fix) ? <AgentWorking /> : sub}</span>
        </span>
      </button>
      {update ? <UpdateButton name={name} {...update} /> : null}
      {fix?.asking || fix?.paused ? <FixChatButton name={name} fix={fix} onOpen={update.onOpenFix} /> : null}
      <RowMenu name={name} focusReturn={`more:${item.id}`} items={[
        { label: 'App page', ariaLabel: `${name} page in Library`, run: () => onPage(item) },
        ...(onUninstall ? [{ label: 'Uninstall', ariaLabel: `Uninstall ${name}`, run: () => onUninstall(app), danger: true }] : []),
      ]} />
      {update && update.state.kind !== 'fixing' ? <UpdateNote name={name} inRow {...update} /> : null}
    </li>
  )
}

export function LibraryHome({
  items, heroId = null, lifecycleById, routeFor, updateFor, sharedFor, token, asking = [], onOpenAsking, needs, onOpenNeeds, onOpenRoute,
  ownCollections, onOpenCollection, onOpenInstalled, onSelect, onUninstall,
}) {
  const itemsById = useMemo(() => new Map(items.map(item => [item.id, item])), [items])
  const sorted = useMemo(() => byLastOpened(items, lifecycleById), [items, lifecycleById])
  // The cover's own app is only listed while it has an update to show.
  const rows = sorted.filter(item => item.id !== heroId || updateFor?.(item))
  return (
    <div className="st-lib-home">
      {asking.length ? (
        <button type="button" className="st-lib-needsline" onClick={() => onOpenAsking(asking)}>
          <span className="st-lib-needsicons" aria-hidden="true">{asking.slice(0, 3).map(entry => <span key={entry.id}>{entry.icon}</span>)}</span>
          <span className="st-lib-row-copy">
            <span className="st-lib-row-name">{ASKING_TITLE}</span>
            <span className="st-lib-row-sub">About {asking.length === 1 ? `the ${asking[0].name} update` : `updating ${asking.map(entry => entry.name).join(', ')}`}</span>
          </span>
          <span className="st-lib-go">Answer<ChevronRight width={16} height={16} aria-hidden="true" /></span>
        </button>
      ) : null}
      {needs.length ? (
        <button type="button" className="st-lib-needsline" data-focus-return="library-needs"
          onClick={event => (needs.length === 1 ? onOpenRoute(needs[0].route, event.currentTarget) : onOpenNeeds())}>
          <span className="st-lib-needsicons" aria-hidden="true">{needs.slice(0, 3).map(entry => <span key={entry.id}>{entry.icon}</span>)}</span>
          <span className="st-lib-row-copy">
            <span className="st-lib-row-name">{needs.length === 1 ? `${needs[0].name} needs you` : `${needs.length} apps need you`}</span>
            <span className="st-lib-row-sub">{needs.length === 1 ? needs[0].reason : needs.map(entry => entry.name).join(', ')}</span>
          </span>
          <span className="st-lib-go">Review<ChevronRight width={16} height={16} aria-hidden="true" /></span>
        </button>
      ) : null}
      {items.length ? (
        <ul className="st-lib-rows" aria-label="Your apps">
          {rows.map(item => <AppRow key={item.id} item={item} lifecycleById={lifecycleById} route={routeFor(item.id)} update={updateFor?.(item)}
            shared={sharedFor?.(item)} token={token} onOpen={onOpenInstalled} onPage={onSelect} onUninstall={onUninstall} />)}
        </ul>
      ) : <div className="st-libempty"><b>No apps yet</b><span>Browse the Store to find your first one.</span></div>}
      {ownCollections.length ? (
        <section className="st-lib-sec" aria-labelledby="st-lib-cols">
          <div className="st-lib-sech"><h2 id="st-lib-cols">Collections</h2></div>
          <CollectionTiles collections={ownCollections} itemsById={itemsById} lifecycleById={lifecycleById} token={token}
            onOpenCollection={onOpenCollection} />
        </section>
      ) : null}
    </div>
  )
}

const changeCount = count => `${count} ${count === 1 ? 'change' : 'changes'}`

// One update: tapping the row says what changed, its button updates it right
// here, so the row itself stays as it is. An app Möbius has in hand keeps its
// place and says what goes on.
function UpdateRow({ id, name, icon, version, changes, blocked, update, open, onToggle, onCheck, checking }) {
  const items = changes?.items || []
  const { state } = update || {}
  const fix = state?.kind === 'fixing' ? update.fix || {} : null
  const working = agentWorks(state, fix)
  const sub = fix ? fix.asking ? 'Needs your answer' : fix.paused ? 'Not finished yet' : null
    : state?.sub || (['busy', 'done'].includes(state?.kind) ? null : updateSub(state)) || [items.length ? changeCount(items.length) : version ? `Version ${version}` : 'New version', shortDate(changes?.date)]
      .filter(Boolean).join(' · ')
  return (
    <div className="st-up-item" data-open={open || undefined}>
      <div className="st-up-row" data-library-item={id} data-glide={id} tabIndex={-1}>
        <button type="button" className="st-lib-row-open" aria-expanded={open} aria-controls={`st-up-${id}`} onClick={() => onToggle(id)}>
          {icon}
          <span className="st-lib-row-copy">
            <span className="st-lib-row-name">{name}{working && fix.at ? <i className="st-up-since">{workingFor(fix.at)}</i> : null}</span>
            <span className={`st-lib-row-sub${working ? ' is-working' : ''}`} data-status={fix?.asking ? 'needs' : undefined}>
              {working ? <AgentWorking /> : sub}<ChevronRight className="st-up-chevron" width={14} height={14} aria-hidden="true" />
            </span>
          </span>
        </button>
        <UpdateButton name={name} {...update} />
        {fix ? working ? null : <FixChatButton name={name} fix={fix} onOpen={update.onOpenFix} /> : <UpdateNote name={name} inRow {...update} />}
      </div>
      {open ? (
        <div className="st-up-more" id={`st-up-${id}`}>
          {fix ? <p>{fix.paused ? 'This update isn’t finished.' : fixingReason([fix])} Your version keeps working meanwhile.</p>
            : blocked ? <p>You changed this app yourself, so Möbius will fit the update around your changes.</p> : null}
          {items.length ? (
            <ul>
              {items.slice(0, 3).map((text, index) => <li key={index}>{text}</li>)}
              {items.length > 3 ? <li>and {items.length - 3} more</li> : null}
            </ul>
          ) : blocked || fix ? null : <p>{changes ? 'The list of changes can’t be read right now.' : 'Reading what changed…'}</p>}
          {fix && update.onRetry ? (
            <button type="button" className="st-lib-go" disabled={update.disabled} onClick={update.onRetry}>
              Try the update again<ChevronRight width={16} height={16} aria-hidden="true" />
            </button>
          ) : null}
          {onCheck && state?.kind === 'ready' && !blocked ? (
            <button type="button" className="st-lib-go" disabled={checking} onClick={onCheck}>
              {checking ? 'Opening a chat…' : 'Have an agent check it first'}<ChevronRight width={16} height={16} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}

function AppUpdateRow({ item, lifecycleById, check, token, ...row }) {
  const lifecycle = lifecycleById.get(item.id)
  const changes = useSourceChanges({ ...useUpdateSource(item, lifecycle, check, row.update), token })
  return (
    <UpdateRow id={item.id} name={nameOf(item)} version={check?.upstreamVersion} changes={changes} blocked={lifecycle?.key === 'conflict'}
      icon={<IconBox item={iconItem(item, lifecycle?.installedApp)} token={token} />} {...row} />
  )
}

// Where an app's change list starts: the installed revision, unless a pending
// receipt points at the offered commit instead.
export function updateSource(item, lifecycle, check) {
  const settled = !check?.pendingUpdateState || check.pendingUpdateState === 'none'
  return {
    manifestUrl: item?.manifest_url,
    since: settled ? check?.installedSourceRevision || lifecycle?.installedApp?.upstream_commit || null : null,
    revision: check?.candidateSourceDigest || check?.checkedAt || check?.upstreamVersion || '',
  }
}

// While an app updates, and just after, its row keeps saying what it got.
function useUpdateSource(item, lifecycle, check, update) {
  const kept = useRef(null)
  if (!kept.current || !['busy', 'done'].includes(update?.state.kind)) kept.current = updateSource(item, lifecycle, check)
  return kept.current
}

// What the page is about right now, from what each row is doing.
function updatesHeading(updates) {
  const of = (...kinds) => updates.filter(update => kinds.includes(update?.state.kind))
  const apps = count => `${count} ${count === 1 ? 'app' : 'apps'}`
  const fixes = of('fixing').map(update => update.fix)
  const working = fixes.filter(fix => !fix?.asking && !fix?.paused)
  const busy = of('busy').length
  // The Store waiting its turn has been asked for already.
  const offered = of('ready').filter(update => !update.state.sub).length
  const ready = offered + of('failed').length
  if (busy && !offered) return { title: `Updating ${apps(busy + working.length)}` }
  const failed = of('failed').length
  if (failed && failed === ready) return { title: `${apps(failed)} didn’t update`, all: failed }
  if (ready) return { title: `${ready} ${ready === 1 ? 'update' : 'updates'} ready`, all: ready }
  const asks = of('ask').length
  if (asks) return { title: `${apps(asks)} ${asks === 1 ? 'needs' : 'need'} your answer` }
  if (!fixes.length) {
    const blocked = of('blocked').length
    if (blocked) return { title: `${blocked} ${blocked === 1 ? 'update needs' : 'updates need'} a newer Möbius` }
    const noted = of('warned').length
    if (noted) return { title: `${apps(noted)} updated with a note` }
    // Only rows ticking off are left; the page says when that is over.
    return { title: 'Finishing up' }
  }
  const one = fixes.find(fix => fix?.asking) || working[0] || fixes[0]
  return { title: one === working[0] ? `Updating ${apps(working.length)}` : fixTitle(one), text: one?.asking ? 'Your version keeps working meanwhile.'
    : one?.paused ? 'Open the chat when you want Möbius to go on. Your version keeps working meanwhile.'
      : `${fixingReason(working)} That takes longer, and your version keeps working meanwhile.` }
}

export function LibraryUpdates({
  items, lifecycleById, updateChecks, updateFor, self = null, selfUpdate = null, appId, token, disabled = false, openId = null,
  onUpdateAll, lost = null, onResend, onCheck, checkingId = null, allSet,
}) {
  const [open, setOpen] = useState(openId)
  const glideRef = useGlide()
  useEffect(() => { if (openId) setOpen(openId) }, [openId])
  const toggle = id => setOpen(current => (current === id ? null : id))
  const checkOf = item => updateChecks?.[lifecycleById.get(item.id)?.installedApp?.id]
  // Known before anything starts, so no row changes places while it updates.
  const widens = item => checkOf(item)?.accessChange === 'widens'
  const selfWidens = self?.accessChange === 'widens'
  const rows = items.map(item => ({ item, update: updateFor(item) }))
  const updates = [...(self ? [selfUpdate] : []), ...rows.map(row => row.update)]
  // One question at a time; the next one opens once this one is answered.
  const asking = updates.find(update => update?.state.kind === 'ask')
  const turn = update => (update && update !== asking && update.state.kind === 'ask' ? { ...update, waits: true } : update)
  const group = asksMore => {
    const own = rows.filter(row => widens(row.item) === asksMore)
      // A question Möbius has comes first: only the owner can move it on.
      .sort((a, b) => Number(!!b.update?.fix?.asking) - Number(!!a.update?.fix?.asking))
    const store = self && selfWidens === asksMore
    if (!own.length && !store) return null
    return (
      <div className="st-up-list">
        {store ? <UpdateRow id="store" name="App Store" version={self.releaseName} blocked={self.kind === 'conflict'}
          changes={self.notes.status === 'loading' ? null : { items: self.notes.items, date: self.notes.releasedAt }}
          icon={<IconBox item={{ name: 'App Store', installed_icon_url: `/api/apps/${appId}/icon?size=128` }} token={token} />}
          open={open === 'store'} onToggle={toggle} update={turn(selfUpdate)} /> : null}
        {own.map(({ item, update }) => <AppUpdateRow key={item.id} item={item} lifecycleById={lifecycleById} check={checkOf(item)} update={turn(update)}
          token={token} open={open === item.id} onToggle={toggle} onCheck={() => onCheck(item)} checking={checkingId === item.id} />)}
      </div>
    )
  }
  const more = group(true)
  const moreCount = items.filter(widens).length + (selfWidens ? 1 : 0)
  const { title, text, all = 0 } = updatesHeading(updates)
  return (
    <div ref={glideRef} className="st-libpane st-up">
      {lost ? (
        <button type="button" className="st-lib-go" onClick={() => onResend(lost)}>
          Your last updates may not have started. Try again<ChevronRight width={16} height={16} aria-hidden="true" />
        </button>
      ) : null}
      {updates.length ? (
        <>
          <div className="st-up-head">
            <div>
              <h2 aria-live="polite">{title}</h2>
              {text ? <p>{text}</p> : null}
            </div>
            {all > 1 ? <button type="button" className="st-flow-main" disabled={disabled} data-focus-return="library-update-all"
              aria-label={`Update all ${all} apps`} onClick={onUpdateAll}>Update all</button> : null}
          </div>
          {group(false)}
          {more ? (
            <section aria-labelledby="st-up-access">
              <h3 id="st-up-access">{moreCount === 1 ? 'This one asks' : 'These ask'} for more access</h3>
              {more}
            </section>
          ) : null}
        </>
      ) : <LibraryAllSet {...allSet} />}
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
      <div className="st-lib-picker-actions">
        <button type="button" className="st-see st-lib-addcol" ref={addButton} aria-expanded={addingApps}
          aria-controls={addingApps ? 'st-lib-picker-form' : undefined} onClick={() => setAddingApps(open => !open)}>
          <Plus width={16} height={16} aria-hidden="true" /> Add apps
        </button>
        <button type="button" className="st-see st-lib-quiet" onClick={() => onRemove(collection.id)}>Delete collection</button>
      </div>
      {addingApps ? <CollectionAppPicker apps={apps} lifecycleById={lifecycleById} token={token}
        onCancel={closePicker} onAdd={ids => { onAddItems(collection.id, ids); closePicker() }} /> : null}
      {members.length ? (
        <div className="st-lib-grid">
          {members.map(item => <Capsule key={item.id} item={item} lifecycleById={lifecycleById} routeFor={routeFor} token={token}
            onSelect={onSelect} sub={relativeDay(appOf(item, lifecycleById)?.last_opened_at) || 'Not opened yet'} />)}
        </div>
      ) : <p className="st-lib-note">No apps here yet. You can also add apps from their Library pages.</p>}
    </div>
  )
}

const PAGE_UPDATE = {
  ready: 'Update ready', busy: 'Getting the new version', done: 'Up to date', warned: 'Up to date', failed: 'Update ready', fixing: 'Getting the new version',
  blocked: 'The new version needs a newer Möbius',
}

// An app's own page updates it in place, with what is new underneath.
export function AppPageUpdate({ item, name, lifecycle, check, update, token }) {
  const { kind } = update.state
  const changes = useSourceChanges({ ...useUpdateSource(item, lifecycle, check, update), token })
  const items = changes?.items || []
  return (
    <section className="st-lib-state" aria-label="Update">
      {PAGE_UPDATE[kind] && (kind !== 'fixing' || agentWorks(update.state, update.fix)) ? (
        <div className="st-lib-state-row">
          <div>
            <b>{PAGE_UPDATE[kind]}</b>
            {items.length ? <ul>{items.slice(0, 3).map((text, index) => <li key={index}>{text}</li>)}</ul> : null}
          </div>
          <UpdateButton name={name} {...update} />
        </div>
      ) : null}
      <UpdateNote name={name} {...update} inRow={kind === 'blocked'} />
    </section>
  )
}

export function LibraryAppPage({
  item, lifecycleById, routeFor, token, action, ownCollections, suggested, onBack, onOpenInstalled, onOpenRoute,
  onDetails, onOpenDeveloper, onUninstall, onToggleCollection, onCreateCollection, update = null, check = null,
  // An app someone shared privately: { fromLogin, access }. `sourceRemoved`:
  // its update check found the private source closed to this owner.
  shared = null, sourceRemoved = false, preview = null, onUpdateMobius,
}) {
  const app = appOf(item, lifecycleById)
  const lifecycle = lifecycleById.get(item.id)
  const name = nameOf(item)
  const route = routeFor(item.id)
  const [menu, setMenu] = useState(false)
  const [adding, setAdding] = useState(false)
  const reason = needsYouReason(lifecycle)
  const opened = app?.last_opened_at
  const openedText = opened ? relativeDay(opened) : 'Not yet'
  const category = storeCategory(catalogCategory(item))?.title || 'App'
  const listing = item.manifest?.store && typeof item.manifest.store === 'object' ? item.manifest.store : null
  const firstShot = Array.isArray(listing?.screenshots) ? listing.screenshots[0] : null
  const shotPath = typeof firstShot === 'string' ? firstShot : firstShot?.src
  const timeline = [
    opened ? { text: `You opened ${name}`, when: openedText } : null,
    app?.updated_at && app.updated_at !== app.created_at ? { text: `Updated to ${app.version}`, when: longDate(app.updated_at) } : null,
    app?.created_at ? { text: 'Installed', when: longDate(app.created_at) } : null,
  ].filter(Boolean)
  const memberOf = new Set([...ownCollections, ...suggested].filter(c => c.items.includes(item.id)).map(c => c.id))
  const runAction = (event) => (action?.showMaintenance && !action.disabled ? action.run() : onOpenRoute(route, event.currentTarget))
  const actionLabel = action?.showMaintenance ? action.reviewLabel : 'Open in Needs you'
  return (
    <div className="st-lib-app">
      <button type="button" className="st-backlink" onClick={onBack}><ChevronLeft width={18} height={18} aria-hidden="true" /> Library</button>
      <div className="st-dh">
        <div className="st-dh-icon-slot"><IconBox item={iconItem(item, app)} size="hero" token={token} /></div>
        <div className="st-dh-text">
          <h2 className="st-dh-name">{name}</h2>
          <div className="st-dh-meta">
            {shared ? <span className="st-dh-dev">{sharedByText(shared)}</span>
              : <button type="button" className="st-dh-dev" data-focus-return="developer" onClick={() => onOpenDeveloper(catalogPublisherName(item))}>{catalogPublisherName(item)}</button>}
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
      {shared?.access === 'removed' || sourceRemoved ? (
        <SharedAccessRemoved shared={shared} onUninstall={app && onUninstall ? () => onUninstall(app) : null} />
      ) : null}
      <RetiredNotice item={item} onUninstall={app && onUninstall ? () => onUninstall(app) : null} />
      <MissingAdditions titles={missingInstalledAdditions(preview, app)} onUpdateMobius={onUpdateMobius} />
      <div className="st-strip st-lib-strip">
        <div><span>Last opened</span><strong>{openedText}</strong></div>
        <div><span>Version</span><strong>{app?.version || item.manifest?.version || '—'}</strong></div>
        <div><span>Installed</span><strong>{longDate(app?.created_at) || '—'}</strong></div>
      </div>
      {update ? <AppPageUpdate item={item} name={name} lifecycle={lifecycle} check={check} update={update} token={token} /> : null}
      {route?.category === 'needs' && (!update || lifecycle.setupNeedsAttention) ? (
        <section className="st-lib-state" aria-label="Needs you">
          <div className="st-lib-state-row">
            <div><b>{reason || 'Needs your attention'}</b></div>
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
            <StoreImage item={item} path={shotPath} token={token} alt={`${name} screenshot`} />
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

// No update is waiting: say so, calmly, with the real time of the last check.
// `count` is only the apps that check called up to date; `waiting` have an
// update that needs a newer Möbius; `unchecked` are the ones it could not look
// at, so nothing is claimed about them.
export function LibraryAllSet({ count, unchecked = 0, waiting = 0, checking = false, checkedAt }) {
  const since = sinceText(checkedAt)
  if (checking) return <section className="st-lib-allset" aria-label="Updates"><h2>Checking for updates</h2></section>
  const missed = unchecked === 1 ? '1 app couldn’t be checked' : `${unchecked} apps couldn’t be checked`
  if (unchecked && !count && !waiting) return (
    <section className="st-lib-allset" aria-label="Updates">
      <h2>Couldn’t check for updates</h2>
      <p>{missed}. The Store tries again by itself.</p>
    </section>
  )
  return (
    <section className="st-lib-allset" aria-label="Updates">
      <Check className="st-flow-mark" width={44} height={44} aria-hidden="true" />
      <h2>{unchecked || waiting ? 'No updates found' : 'You’re all set'}</h2>
      {count ? <p>{count === 1 ? '1 app is up to date' : `${unchecked || waiting ? '' : 'All '}${count} apps are up to date`}{since ? ` · ${since}` : ''}</p> : null}
      {waiting ? <p>{waiting === 1 ? 'The update for 1 app needs a newer Möbius' : `The updates for ${waiting} apps need a newer Möbius`}</p> : null}
      {unchecked ? <p>{missed}</p> : null}
    </section>
  )
}
