import { useEffect, useState } from 'react'
import { proxyUrl } from '../api.js'
import { catalogRepoIdentity } from '../domain.js'
import { useNearView } from './nearView.js'

// Process-lifetime cache of proxied external icons, keyed by the source
// (raw.githubusercontent) URL. Each entry is the in-flight (or settled)
// fetch promise resolving to a blob: object URL, so a card that mounts,
// unmounts, and re-mounts (store re-open, view switch, the card + the
// open-detail hero both showing the same app) reuses the one fetch instead
// of paying another proxy → GitHub round-trip. The shell service worker also
// keeps proxy image responses across document reloads; this Map is the faster
// same-document tier that avoids even recreating the object URL.
//
// The object URL is deliberately NEVER revoked: the cache OWNS it for the
// life of the page, which is what lets it outlive component unmounts. The
// icon set is tiny + bounded by the catalog size, so the leak is negligible
// and bounded; revoking would defeat the cache. Failures are NOT cached
// (the rejected promise is dropped from the Map) so a transient proxy/GitHub
// hiccup retries on the next mount rather than pinning the card to its
// letter fallback forever.
const _iconBlobCache = new Map()
const _resolvedIconBlobCache = new Map()

// Icons render at 44-128px, so the proxy is asked for a small copy.
const ICON_WIDTH = 256
// The app page's cover draws the icon at up to 240px.
const COVER_ICON_WIDTH = 512
const blobKey = (srcUrl, width) => (width === ICON_WIDTH ? srcUrl : `${width}|${srcUrl}`)

function loadIconBlob(srcUrl, token, width = ICON_WIDTH) {
  const key = blobKey(srcUrl, width)
  const cached = _iconBlobCache.get(key)
  if (cached) return cached
  const p = fetch(proxyUrl(srcUrl, { width }), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  })
    .then(r => {
      if (!r.ok) throw new Error(`icon ${r.status}`)
      return r.blob()
    })
    .then(blob => {
      const objectUrl = URL.createObjectURL(blob)
      _resolvedIconBlobCache.set(key, objectUrl)
      return objectUrl
    })
    .catch(err => {
      // Drop the failed promise so the next mount can retry.
      if (_iconBlobCache.get(key) === p) _iconBlobCache.delete(key)
      throw err
    })
  _iconBlobCache.set(key, p)
  return p
}

// Resolve the icon URL for an item, and flag whether it is an external
// (public-git-host) URL or a same-origin one. External icons can't be used
// as a direct <img src> under prod's img-src 'self' data: CSP — they have
// to be fetched through the server proxy and turned into a blob: object URL.
//
// Priority:
//  1. installed_icon_url — a same-origin, browser-cacheable downscaled icon.
//     This can be used as the <img> src on the FIRST render, so a refresh does
//     not briefly paint a letter while React fetches + blobs the remote copy.
//     App updates advance the icon route's ETag, so this remains fresh.
//  2. External catalog preview — the listing's base + manifest.icon, fetched via proxy.
//     This remains the discovery path for apps that are not installed yet.
export function appIcon(item) {
  if (item.installed_icon_url) return { url: item.installed_icon_url, external: false }
  const base = item.picture_base || item.raw_base
  if (item.manifest && item.manifest.icon && base) {
    return { url: base + item.manifest.icon, external: true }
  }
  return { url: null, external: false }
}

// Installed icon URLs are immutable identities, not merely endpoints. The app
// row's updated_at changes whenever an install/update can replace the stored
// icon, so including it in the URL lets the browser keep the bytes indefinitely
// while a changed app naturally requests a new URL.
// `size` null asks for the full-size file, for the app page's large icon.
export function installedIconUrl(app, size = 128) {
  if (!app?.id) return null
  const query = [size ? `size=${size}` : '', app.updated_at ? `v=${encodeURIComponent(app.updated_at)}` : ''].filter(Boolean).join('&')
  return `/api/apps/${app.id}/icon${query ? `?${query}` : ''}`
}

// Real stores show every icon as the same rounded square. Many Möbius icons
// are cut-out illustrations on a transparent background, so those get a tile
// behind them; full-bleed square icons are shown as they are. The answer is
// read once from the icon's corner pixels and cached per image.
const _cutoutCache = new Map()

function isCutoutIcon(img) {
  try {
    const size = 24
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return false
    ctx.drawImage(img, 0, 0, size, size)
    const { data } = ctx.getImageData(0, 0, size, size)
    const alphaAt = (x, y) => data[(y * size + x) * 4 + 3]
    const probes = [[1, 1], [size - 2, 1], [1, size - 2], [size - 2, size - 2], [size >> 1, 0], [0, size >> 1]]
    return probes.filter(([x, y]) => alphaAt(x, y) < 200).length >= 3
  } catch {
    return false
  }
}

// Store artwork drawn for these exact community listings. Their packages
// and installed icons are unchanged.
const EDITORIAL_ICONS = {
  'irfancodecta/give-me-money': () => <svg className="st-icon-img" viewBox="0 0 64 64">
    <rect width="64" height="64" rx="14" fill="#133b31" />
    <circle cx="32" cy="33" r="21" fill="#197653" stroke="#50d399" strokeWidth="2" />
    <circle cx="32" cy="30" r="17" fill="#77e6aa" />
    <path d="M37 24c-1-2-9-3-9 2 0 4 9 2 9 7 0 5-9 5-11 2m6-15v20" fill="none" stroke="#144936" strokeWidth="3" strokeLinecap="round" />
  </svg>,
  'irfancodecta/pines-key-rush': () => <svg className="st-icon-img" viewBox="0 0 64 64">
    <rect width="64" height="64" rx="14" fill="#1e3c3a" />
    <circle cx="45" cy="17" r="6" fill="#ffd797" />
    <path d="M20 11 11 25h5L9 34h25l-7-9h5L23 11Z" fill="#9ae2b0" />
    <path d="M14 37h37v14H14z" fill="#fcf1d7" />
    <path d="M23 37v14m9-14v14m9-14v14" stroke="#1e3c3a" strokeWidth="2" />
    <path d="M23 37v8m9-8v8m9-8v8" stroke="#1e3c3a" strokeWidth="5" />
  </svg>,
}

const TILE_CLASS = { hero: 'st-hero-icon', cover: 'st-cover-icon' }

export function IconBox({ item, size = 'normal', token }) {
  const Art = EDITORIAL_ICONS[catalogRepoIdentity(item)]
  if (Art) return <span className={TILE_CLASS[size] || 'st-icon-wrap'} aria-hidden="true"><Art /></span>
  const { url, external } = appIcon(item)
  // An installed icon keeps its tile when an update gives it a new address.
  return <IconTile key={external ? url : url?.split('?')[0]} item={item} size={size} token={token} url={url} external={external} />
}

// The picture to show for an installed icon. After an update the new one loads
// out of sight first, so the icon never blinks out while it arrives.
function useSteadyIcon(url, failed, onReplace) {
  const [shown, setShown] = useState(url)
  useEffect(() => {
    if (url === shown) return undefined
    const replace = () => { setShown(url); onReplace() }
    if (!url || !shown || failed || typeof Image !== 'function') { replace(); return undefined }
    let live = true
    const img = new Image()
    img.onload = () => {
      if (!live) return
      if (!_cutoutCache.has(url)) _cutoutCache.set(url, isCutoutIcon(img))
      replace()
    }
    img.src = url
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, shown, failed])
  return shown
}

function IconTile({ item, size, token, url, external }) {
  const width = size === 'cover' ? COVER_ICON_WIDTH : ICON_WIDTH
  const tileClass = TILE_CLASS[size]
  const [errored, setErrored] = useState(false)
  // For external icons, the blob: object URL the proxy fetch produced.
  // Same-origin icons render directly from `url`.
  // A cover starts from the card's small copy, if loaded, until its own arrives.
  const [blobUrl, setBlobUrl] = useState(() => (
    external && url ? (_resolvedIconBlobCache.get(blobKey(url, width)) || _resolvedIconBlobCache.get(url) || null) : null
  ))
  // A remote icon already fetched this session paints at once; otherwise it
  // waits until its spot is about to scroll into view.
  const [viewRef, near] = useNearView(!!(external && url && !blobUrl))
  const letterClass = tileClass ? 'st-hero-icon-letter' : 'st-icon-letter'
  const name = (item.manifest && item.manifest.name) || item.name || '?'
  const letter = name.charAt(0).toUpperCase()

  // Fetch external icons through the proxy and expose them as a blob: URL,
  // routed through the process-lifetime cache so a remount (store re-open,
  // view switch, card + hero both showing the same app) reuses the one
  // fetch. The cache owns the object URL for the life of the page — this
  // effect must NOT revoke it on cleanup, only stop applying a late result
  // to a stale mount. A cache hit resolves synchronously-fast (already a
  // settled promise) so the icon paints without a second round-trip.
  useEffect(() => {
    if (!url || !external) { setBlobUrl(null); return }
    if (!near) return
    let cancelled = false
    setErrored(false)
    loadIconBlob(url, token, width)
      .then(objectUrl => { if (!cancelled) setBlobUrl(objectUrl) })
      .catch(() => {
        if (cancelled) return
        // A cover keeps the card's small copy when its own can't load.
        const small = _resolvedIconBlobCache.get(url)
        if (small) setBlobUrl(small)
        else setErrored(true)
      })
    return () => { cancelled = true }
  }, [url, external, token, near, width])

  const steady = useSteadyIcon(external ? null : url, errored, () => setErrored(false))
  const src = external ? blobUrl : steady
  const [painted, setPainted] = useState(false)
  const [cutout, setCutout] = useState(() => (src ? _cutoutCache.get(src) : undefined))
  useEffect(() => { setCutout(src ? _cutoutCache.get(src) : undefined) }, [src])
  if (src && !errored) {
    // wrapClass must be re-evaluated now that we know we have an image.
    const imgWrapClass = `${tileClass || 'st-icon-wrap'}${cutout ? ' is-cutout' : ''}${painted ? '' : ' st-icon-loading'}`
    return (
      <div className={imgWrapClass}>
        <img src={src} alt="" className="st-icon-img" loading="lazy" decoding="async"
             onLoad={(event) => {
               // Every copy of an icon reads the shared answer, measured once.
               if (!_cutoutCache.has(src)) _cutoutCache.set(src, isCutoutIcon(event.currentTarget))
               setCutout(_cutoutCache.get(src))
               setPainted(true)
             }}
             onError={() => setErrored(true)} />
      </div>
    )
  }

  // A known icon that is still resolving is not an iconless app. Previously
  // this branch painted the letter first and replaced it a frame later even on
  // a warm cache hit, making the cache visibly useless. Keep the final icon's
  // footprint reserved instead; letters are now only the true no-icon/error
  // fallback.
  if (url && external && !errored) {
    const loadingWrapClass = `${tileClass || 'st-icon-wrap'} st-icon-loading`
    return <div ref={viewRef} className={loadingWrapClass} aria-hidden="true" />
  }
  const letterWrapClass = tileClass ? `${tileClass} is-letter` : 'st-icon-wrap st-icon-wrap--letter'
  return (
    <div className={letterWrapClass}>
      <span className={letterClass}>{letter}</span>
    </div>
  )
}

// A colour sampled once from each icon, so an app can tint its own page. Null
// when an icon has none or cannot be read.
const _toneCache = new Map()
const _edgeCache = new Map()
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

// The colour along the top of a cover, so the header can carry on from it.
function sampleEdge(img) {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = 1; canvas.height = 1
    const ctx = canvas.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, img.naturalWidth, img.naturalHeight * .05, 0, 0, 1, 1)
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
    return a < 200 ? null : `rgb(${r}, ${g}, ${b})`
  } catch {
    return null
  }
}

export const useIconTone = url => useSampled(url, sampleTone, _toneCache)
export const useEdgeTone = url => useSampled(url, sampleEdge, _edgeCache)

function useSampled(url, sample, cache) {
  const [tone, setTone] = useState(() => (url ? cache.get(url) || null : null))
  useEffect(() => {
    if (!url || cache.has(url) || typeof Image !== 'function') { setTone(url ? cache.get(url) || null : null); return undefined }
    let live = true
    const img = new Image()
    // Icons are served with open CORS; ask for a readable copy for the canvas.
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      const value = sample(img)
      cache.set(url, value)
      if (live) setTone(value)
    }
    img.onerror = () => { cache.set(url, null) }
    // A distinct address: the same icon already painted by a plain <img> sits
    // in the browser cache without CORS, and reusing it would taint the canvas.
    img.src = /^(blob|data):/.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}tone=1`
    return () => { live = false }
  }, [url, sample, cache])
  return tone
}
