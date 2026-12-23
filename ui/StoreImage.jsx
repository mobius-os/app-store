/* StoreImage renders accepted listing artwork from local or remote app packages. */
import { useEffect, useState } from 'react'
import { proxyUrl } from '../api.js'
import { useNearView } from './nearView.js'

const remoteImages = new Map()
const CATALOG_ASSET_RE = /^[a-z0-9][a-z0-9._-]*\.(?:png|webp|jpe?g)$/i
const EDITORIAL_ASSET_PATH_RE = /^\/v1\/community\/editorial\/assets\/[0-9a-f]{64}\.(?:png|webp|jpe?g|avif)$/

function hostedEditorialAssetUrl(value) {
  try {
    const url = new URL(String(value || ''))
    return url.protocol === 'https:'
      && url.hostname === 'www.mobius.you'
      && !url.search
      && !url.hash
      && EDITORIAL_ASSET_PATH_RE.test(url.pathname)
      ? url.toString()
      : ''
  } catch {
    return ''
  }
}

// Listing art is at most a wide banner; profile pictures are small.
const ART_WIDTH = 1400
const PICTURE_WIDTH = 160

function remoteImage(url, token, width = ART_WIDTH, retry = 0) {
  const key = `${width}|${url}|${retry}`
  if (remoteImages.has(key)) return remoteImages.get(key)
  const request = fetch(proxyUrl(url, { width }), {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    ...(retry ? { cache: 'reload' } : {}),
  })
    .then((response) => {
      if (!response.ok) throw new Error(`listing image ${response.status}`)
      return response.blob()
    })
    .finally(() => {
      if (remoteImages.get(key) === request) remoteImages.delete(key)
    })
  remoteImages.set(key, request)
  return request
}

export function storeAssetSource(manifest, logicalPath) {
  const value = String(logicalPath || '').trim()
  if (!value) return ''
  const mapped = manifest?.static_assets?.[value]
  return typeof mapped === 'string' && mapped ? mapped : value
}

const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/

// The published revision's exact GitHub tree always carries the listing
// media, so it is the honest fallback when the registry mirror serves only
// the install closure. Pinned to the revision commit, never a moving branch.
function githubRawAssetUrl(item, source) {
  const repository = String(item?.repository || '').trim()
  const commit = String(item?.latest_revision?.commit_sha || '').trim().toLowerCase()
  if (!GITHUB_REPO_RE.test(repository) || !COMMIT_SHA_RE.test(commit)) return ''
  return `https://raw.githubusercontent.com/${repository}/${commit}/${source}`
}

// Ordered candidates for one listing asset: local install (asset route serves
// paths relative to static/), then the registry mirror, then the pinned
// GitHub revision tree.
export function storeAssetUrls(item, logicalPath) {
  const source = storeAssetSource(item?.manifest, logicalPath)
  if (!source) return []
  if (/^https:\/\//i.test(source)) {
    const hosted = hostedEditorialAssetUrl(source)
    return hosted ? [hosted] : []
  }
  const urls = []
  if (item?.local_asset_base) {
    // Two local layouts exist: installed apps materialize declared assets at
    // their full logical path, while an authored app's static/store media is
    // served relative to its static/ root. Try both.
    urls.push(`${item.local_asset_base}${logicalPath}`)
    if (source.startsWith('static/')) {
      urls.push(`${item.local_asset_base}${source.slice('static/'.length)}`)
    }
  }
  if (item?.raw_base) urls.push(`${item.raw_base}${source}`)
  const github = githubRawAssetUrl(item, source)
  if (github) urls.push(github)
  return urls
}

export function storeAssetUrl(item, logicalPath) {
  return storeAssetUrls(item, logicalPath)[0] || ''
}

export function catalogAssetFilename(value) {
  const filename = String(value || '').trim()
  return CATALOG_ASSET_RE.test(filename) ? filename : ''
}

// Catalogs (bundled and hosted) name curated artwork by its original .png
// filename. This package ships those files re-encoded as WebP, so map the
// known names to the packaged file; unknown names pass through unchanged.
const PACKAGED_WEBP_ASSETS = new Set([
  'artifacts-screen', 'beat-machine-hero', 'beat-machine-screen', 'connect-hero',
  'connect-screen', 'connections-screen', 'cuberun-screen', 'habits-screen',
  'integrations-suggestions-screen', 'maps-hero', 'maps-screen', 'news-screen',
  'notes-screen', 'openrouter-home-screen', 'openrouter-models-screen',
  'openrouter-picker-screen', 'openrouter-rankings-screen', 'skills-screen',
  'tandem-screen', 'tasks-screen', 'voice-hero', 'voice-screen', 'workflows-screen',
])

export function isPackagedCatalogAsset(filename) {
  const match = /^(.+)\.png$/i.exec(catalogAssetFilename(filename))
  return !!match && PACKAGED_WEBP_ASSETS.has(match[1])
}

// Where the subject of a banner sits. Most keep it to the right, as Spotlight
// expects; this one is centred. Narrow screens crop the sides to this point.
const CATALOG_ART_FOCUS = { 'connect-hero.png': '57% 45%' }
export function catalogArtFocus(filename) { return CATALOG_ART_FOCUS[filename] }

export function packagedCatalogAssetName(filename) {
  const match = /^(.+)\.png$/i.exec(filename)
  return match && PACKAGED_WEBP_ASSETS.has(match[1]) ? `${match[1]}.webp` : filename
}

// A curated listing's gallery. `screenshots` is read by every Store build, so
// it may only name art that older Store packages ship too; images added later
// go in `packaged_screenshots`, which older builds ignore and this build shows
// only when its own package carries the file.
export function catalogListingScreenshots(listing) {
  const shots = Array.isArray(listing?.screenshots) ? listing.screenshots : []
  const packaged = Array.isArray(listing?.packaged_screenshots) ? listing.packaged_screenshots : []
  return [
    ...shots,
    ...packaged.filter((shot) => isPackagedCatalogAsset(shot?.src)),
  ]
}

export function catalogAssetUrl(storeAppId, filename) {
  const id = Number(storeAppId)
  const safeFilename = catalogAssetFilename(filename)
  if (!Number.isInteger(id) || id <= 0 || !safeFilename) return ''
  return `/app-assets/by-id/${id}/previews/${encodeURIComponent(packagedCatalogAssetName(safeFilename))}`
}

// The header sits on the top of an app page's cover. Its faintest text is the
// tabs: white or black at these strengths, the --muted that theme.js sets on [data-over].
export const HEADER_INK = { light: { value: 255, soft: .84 }, dark: { value: 0, soft: .74 } }

const channelLight = (value) => { const v = value / 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }
const luminance = (rgb) => .2126 * channelLight(rgb[0]) + .7152 * channelLight(rgb[1]) + .0722 * channelLight(rgb[2])

function softContrast({ value, soft }, art) {
  const text = luminance(art.map((channel) => channel + (value - channel) * soft))
  const behind = luminance(art)
  return (Math.max(text, behind) + .05) / (Math.min(text, behind) + .05)
}

// Returns the text colour that stays readable across the strip of art behind
// the header ('light' or 'dark'), or 'solid' when neither does or the picture
// can't be read, so the header keeps its own bar.
export function headerInkFor(strip) {
  let light = Infinity
  let dark = Infinity
  for (let i = 0; i + 3 < strip.length; i += 4) {
    if (strip[i + 3] < 250) return 'solid'
    const art = [strip[i], strip[i + 1], strip[i + 2]]
    light = Math.min(light, softContrast(HEADER_INK.light, art))
    dark = Math.min(dark, softContrast(HEADER_INK.dark, art))
  }
  const best = Math.max(light, dark)
  if (!Number.isFinite(best) || best < 4.5) return 'solid'
  return light >= dark ? 'light' : 'dark'
}

// The part of a picture shown in the top `height` pixels of a box it covers
// (object-fit: cover), in the picture's own pixels. `position` is the computed
// object-position: wide and narrow boxes crop different parts away.
export function coverStrip(picture, box, position, height) {
  const scale = Math.max(box.width / picture.width, box.height / picture.height)
  const [left, top] = position.split(' ')
  const cropped = (offset, shown, whole) => {
    const pixels = offset.endsWith('%') ? (shown - whole * scale) * parseFloat(offset) / 100 : parseFloat(offset)
    return -pixels / scale
  }
  return {
    x: cropped(left, box.width, picture.width), y: cropped(top, box.height, picture.height),
    width: box.width / scale, height: height / scale,
  }
}

// The app frame has its own origin, so pixels are only readable from a copy
// requested with CORS. The cover waits for this answer before it fades in, so a
// slow copy gives up (null) and the header keeps its own bar.
const INK_WAIT_MS = 1500
export function readableCopy(src) {
  return new Promise((resolve) => {
    setTimeout(() => resolve(null), INK_WAIT_MS)
    const image = document.createElement('img')
    image.crossOrigin = 'anonymous'
    image.onerror = () => resolve(null)
    image.onload = () => resolve(image)
    image.src = src
  })
}

// Which text colour reads on `shown`, the cover's picture as laid out now, in
// its top `height` pixels. `copy` is its readable copy.
export function headerInkOver(shown, copy, height) {
  if (!copy) return 'solid'
  try {
    const strip = coverStrip({ width: copy.naturalWidth, height: copy.naturalHeight },
      { width: shown.clientWidth, height: shown.clientHeight }, getComputedStyle(shown).objectPosition, height)
    const canvas = document.createElement('canvas')
    canvas.width = 24
    canvas.height = 3
    const context = canvas.getContext('2d')
    context.drawImage(copy, strip.x, strip.y, strip.width, strip.height, 0, 0, 24, 3)
    return headerInkFor(context.getImageData(0, 0, 24, 3).data)
  } catch { return 'solid' }
}

// Curated official artwork belongs to the App Store package rather than the
// app it depicts. Keeping this route separate from StoreImage means community
// artwork remains bound to the exact app revision the owner reviews.
function retrySource(url, retry) {
  return retry ? `${url}${url.includes('?') ? '&' : '?'}image_retry=${retry}` : url
}

export function CatalogStoreImage({ storeAppId, path, alt = '', className = '', loading = 'lazy', retry = 0, onLoad, onFailure }) {
  const url = catalogAssetUrl(storeAppId, path)
  const [failed, setFailed] = useState(false)

  useEffect(() => setFailed(false), [url])
  useEffect(() => { if (!url || failed) onFailure?.() }, [url, failed, onFailure])

  if (!url || failed) return <span className={`${className} st-store-image-placeholder`} aria-hidden="true" />
  return <img src={retrySource(url, retry)} alt={alt} className={className} loading={loading} decoding="async"
    onLoad={onLoad} onError={() => setFailed(true)} />
}

export function StoreImage({ item, path, token, alt = '', className = '', loading = 'lazy', retry = 0, onLoad, onFailure }) {
  const urls = storeAssetUrls(item, path)
  const candidatesKey = urls.join('|')
  const [attempt, setAttempt] = useState(0)
  const [src, setSrc] = useState('')
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    setAttempt(0)
    setSrc('')
    setFailed(false)
  }, [candidatesKey])
  useEffect(() => { if (failed) onFailure?.() }, [failed, onFailure])

  const url = urls[attempt] || ''
  const external = /^https:\/\//i.test(url)
  const [viewRef, near] = useNearView(external)

  useEffect(() => {
    if (!url) { setSrc(''); setFailed(true); return }
    if (!external) { setSrc(retrySource(url, retry)); return }
    if (!near) return
    let active = true
    let objectUrl = ''
    remoteImage(url, token, ART_WIDTH, retry)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob)
        if (active) setSrc(objectUrl)
        else URL.revokeObjectURL(objectUrl)
      })
      .catch(() => {
        if (!active) return
        if (attempt + 1 < urls.length) setAttempt((a) => a + 1)
        else setFailed(true)
      })
    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
    // candidatesKey covers urls; attempt selects within them.
  }, [url, external, token, attempt, candidatesKey, near, retry]) // eslint-disable-line react-hooks/exhaustive-deps

  const advance = () => {
    if (attempt + 1 < urls.length) { setSrc(''); setAttempt((a) => a + 1) }
    else setFailed(true)
  }

  if (!src || failed) return <span ref={viewRef} className={`${className} st-store-image-placeholder`} aria-hidden="true" />
  return <img src={src} alt={alt} className={className} loading={loading} decoding="async" onLoad={onLoad} onError={advance} />
}

// Account pictures use the same authenticated image transport as listing art.
// Failure is ordinary: the creator initial remains visible underneath.
export function CreatorPicture({ url, token, name }) {
  const [image, setImage] = useState(null)
  useEffect(() => {
    let active = true
    let reader
    setImage(null)
    if (url) remoteImage(url, token, PICTURE_WIDTH).then(blob => {
      if (!active || !blob.type.startsWith('image/')) return
      reader = new FileReader()
      reader.onload = () => { if (active) setImage({ url, src: reader.result }) }
      reader.readAsDataURL(blob)
    }).catch(() => { /* Keep the initial if a profile picture cannot be read. */ })
    return () => { active = false; if (reader?.readyState === 1) reader.abort() }
  }, [url, token])
  if (!image || image.url !== url) return null
  return <img src={image.src} alt={`${name} profile picture`} onError={() => setImage(null)} />
}
