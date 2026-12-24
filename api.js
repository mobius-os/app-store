import { LISTING_LIMITS, STORE_CATEGORY_IDS } from './constants.js'
import { sleep } from './sleep.js'
import { publicationListingFacts, textWithinByteLimit, validateManifestUrl } from './domain.js'

export const SETUP_COMPLETIONS_KEY = 'mobius:setup-complete:v1'
export const SYSTEM_SETUP_READY_KEY = 'mobius:system-setup-ready:v1'

function communityHeaders(token, idempotencyKey = '') {
  return {
    Authorization: `Bearer ${token}`,
    ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
  }
}

// A version 4 UUID. `crypto.randomUUID` exists only in secure contexts, so a
// Möbius served over plain HTTP builds one from random bytes instead.
export function randomUuid() {
  const native = globalThis.crypto?.randomUUID?.()
  if (native) return native
  const bytes = new Uint8Array(16)
  if (globalThis.crypto?.getRandomValues) globalThis.crypto.getRandomValues(bytes)
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function communityRequestKey(action) {
  return `store:${action}:${randomUuid()}`.slice(0, 127)
}

async function communityResponse(response, fallback) {
  if (response.ok) return response.status === 204 ? {} : response.json()
  throw await responseErrorOf(response, fallback)
}

export async function loadCommunityIdentity(token) {
  const response = await fetch('/api/community/identity', {
    headers: communityHeaders(token),
  })
  return communityResponse(response, 'Community identity could not be loaded.')
}

// App Store inherits the platform-owned GitHub connection through the same
// read-only capability used by Contribute. The stored credential never enters
// the iframe; this endpoint returns only GitHub's public user profile.
export async function loadLocalGithubIdentity(token) {
  const response = await fetch('/api/community/github-status', {
    headers: communityHeaders(token),
  })
  if (!response.ok) {
    const detail = await readErrorDetail(response, 'GitHub connection could not be checked.')
    throw new Error(detail)
  }
  const profile = await response.json()
  return {
    connected: profile?.connected === true && !!profile?.login,
    login: String(profile?.login || ''),
  }
}

export async function loadCommunityApps(token, { query = '', limit = 50, offset = 0, sort = '', signal } = {}) {
  const params = new URLSearchParams({ q: query, limit: String(limit), offset: String(offset) })
  if (sort) params.set('sort', sort)
  const response = await fetch(`/api/community/apps?${params}`, {
    signal,
    headers: communityHeaders(token),
  })
  return communityResponse(response, 'Community apps could not be loaded.')
}

export async function loadCommunityApp(token, appId, { signal } = {}) {
  const response = await fetch(`/api/community/apps/${encodeURIComponent(appId)}`, {
    signal,
    headers: communityHeaders(token),
  })
  return communityResponse(response, 'This app could not be refreshed.')
}

export async function loadCommunityReviews(token, appId) {
  const response = await fetch(`/api/community/apps/${encodeURIComponent(appId)}/reviews`, {
    headers: communityHeaders(token),
  })
  return communityResponse(response, 'Ratings and reviews could not be loaded.')
}

export async function loadEditorialSpotlight(token) {
  const response = await fetch('/api/community/editorial/spotlight', {
    headers: communityHeaders(token),
  })
  return communityResponse(response, 'Spotlight could not be refreshed.')
}

function fileDataBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('That image could not be read.'))
    reader.onload = () => {
      const encoded = String(reader.result || '').split(',', 2)[1]
      if (!encoded) reject(new Error('That image is empty.'))
      else resolve(encoded)
    }
    reader.readAsDataURL(file)
  })
}

export async function uploadEditorialArtwork(token, file) {
  if (!file || file.size <= 0) throw new Error('Choose an artwork image.')
  if (file.size > 1_350_000) throw new Error('Artwork must be 1.35 MB or smaller.')
  const supported = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/avif'])
  if (!supported.has(file.type)) throw new Error('Use PNG, JPEG, WebP, or AVIF artwork.')
  const response = await fetch('/api/community/editorial/assets', {
    method: 'POST',
    headers: {
      ...communityHeaders(token, communityRequestKey('editorial-artwork')),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      mime_type: file.type,
      data_base64: await fileDataBase64(file),
    }),
  })
  return communityResponse(response, 'Spotlight artwork could not be uploaded.')
}

export async function publishEditorialSpotlight(token, items) {
  const response = await fetch('/api/community/editorial/spotlight', {
    method: 'PUT',
    headers: {
      ...communityHeaders(token, communityRequestKey('editorial-feed')),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ items }),
  })
  return communityResponse(response, 'Spotlight could not be published.')
}

export async function loadCommunityPublications(token, { limit = 100, offset = 0 } = {}) {
  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) })
  const response = await fetch(`/api/community/publications?${params}`, {
    headers: communityHeaders(token),
  })
  return communityResponse(response, 'Publication status could not be loaded.')
}

// Ratings and release facts live on each public listing. One reader per
// session reads them a few at a time across all callers, after the base rows
// have rendered, so many apps never burst requests and one slow listing never
// holds the others. A read that fails or hangs past the timeout reports
// `unavailable` rather than looking like "no ratings". A listing read in the
// last minute is reused across tab visits, and a caller asking for an app
// already being read joins that read. Only `force` (for example after the
// owner's own review) starts a new read: it aborts the one in progress, and
// only the newest read of an app may report, so older facts never win.
const PUBLICATION_LISTING_CONCURRENCY = 4
const PUBLICATION_LISTING_TIMEOUT_MS = 15_000
const PUBLICATION_LISTING_FRESH_MS = 60_000

export function createPublicationListingReader(token, onListing, {
  concurrency = PUBLICATION_LISTING_CONCURRENCY,
  timeoutMs = PUBLICATION_LISTING_TIMEOUT_MS,
  freshMs = PUBLICATION_LISTING_FRESH_MS,
  now = () => Date.now(),
} = {}) {
  const generation = new Map()
  const readyAt = new Map()
  // The queued or running read of each app: { id, turn, controller, settled }.
  const pending = new Map()
  const queue = []
  let active = 0

  async function readOne(id, signal) {
    try {
      return publicationListingFacts(await loadCommunityApp(token, id, { signal }))
    } catch {
      return { status: 'unavailable' }
    }
  }

  function finish(job) {
    if (pending.get(job.id) === job) pending.delete(job.id)
    job.done()
  }

  function pump() {
    while (active < concurrency && queue.length) {
      const job = queue.shift()
      if (job.controller.signal.aborted) { finish(job); continue }
      active += 1
      const timer = setTimeout(() => job.controller.abort(), timeoutMs)
      readOne(job.id, job.controller.signal).then((listing) => {
        if (generation.get(job.id) !== job.turn) return
        if (listing.status === 'ready') readyAt.set(job.id, now())
        else readyAt.delete(job.id)
        onListing(job.id, listing)
      }).finally(() => { clearTimeout(timer); active -= 1; finish(job); pump() })
    }
  }

  function schedule(id) {
    const turn = (generation.get(id) || 0) + 1
    generation.set(id, turn)
    const job = { id, turn, controller: new AbortController() }
    job.settled = new Promise((done) => { job.done = done })
    pending.set(id, job)
    queue.push(job)
    return job.settled
  }

  return function read(rows, { force = false } = {}) {
    const ids = [...new Set((rows || [])
      .filter((row) => row?.status === 'live' && typeof row.community_app_id === 'string' && row.community_app_id)
      .map((row) => row.community_app_id))]
      .filter((id) => force || !(now() - (readyAt.get(id) ?? -Infinity) < freshMs))
    const settled = ids.map((id) => {
      const current = pending.get(id)
      if (current && !force) return current.settled
      current?.controller.abort()
      return schedule(id)
    })
    pump()
    return Promise.all(settled)
  }
}

export async function loadLocalPublicationPreview(token, appId) {
  const params = new URLSearchParams({ app_id: String(appId) })
  const response = await fetch(`/api/community/publications/github/preview?${params}`, {
    headers: communityHeaders(token),
  })
  return normalizePublicationPreview(
    await communityResponse(response, 'This app listing could not be prepared.'),
  )
}

// New previews include an editable draft even when the listing is unfinished.
// Older previews contain only a validated listing; preserve its fields too.
export function normalizePublicationPreview(preview) {
  if (!preview || typeof preview !== 'object') return preview
  return {
    ...preview,
    ready: typeof preview.ready === 'boolean' ? preview.ready : !!preview.listing,
    draft: preview.draft || { ...preview.listing, hero: preview.listing?.hero?.path || '' },
    checklist: Array.isArray(preview.checklist) ? preview.checklist : [],
    // `asset_base` points at the revision's static/ folder while listing
    // paths are repository-relative (`static/store/…`); the root is its parent.
    asset_root: preview.asset_root || String(preview.asset_base || '').replace(/static\/$/, ''),
  }
}

export async function saveLocalListing(token, appId, listing) {
  const response = await fetch(`/api/apps/${encodeURIComponent(appId)}/store-listing`, {
    method: 'PUT',
    headers: { ...communityHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify(listing),
  })
  return communityResponse(response, 'The listing could not be saved.')
}

const LISTING_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp'])
const LISTING_IMAGE_MAX_SIDE = 2400
const LISTING_IMAGE_KEEP_BYTES = 1_500_000

// Read one chosen listing image as base64, shrinking a large photo or phone
// screenshot so a full listing stays a small upload. Small PNGs are sent
// untouched so interface screenshots stay pixel-exact.
export async function prepareListingImage(file) {
  if (!file || file.size <= 0) throw new Error('That image is empty.')
  if (!LISTING_IMAGE_TYPES.has(file.type)) throw new Error('Use a PNG, JPEG, or WebP image.')
  let bitmap = null
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new Error('That image could not be read.')
  }
  const longest = Math.max(bitmap.width, bitmap.height)
  if (file.size <= LISTING_IMAGE_KEEP_BYTES && longest <= LISTING_IMAGE_MAX_SIDE) {
    bitmap.close?.()
    const data = await fileDataBase64(file)
    return { data, url: `data:${file.type};base64,${data}` }
  }
  const scale = Math.min(1, LISTING_IMAGE_MAX_SIDE / longest)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.9))
  if (!blob) throw new Error('That image could not be prepared.')
  const data = await fileDataBase64(blob)
  return { data, url: `data:${blob.type};base64,${data}` }
}

export async function registerCommunityRevision(
  token,
  { repository, commitSha, publicIdentity = 'github', historyRestartReason = '' },
) {
  // The publisher's one-sentence reason for a release that does not follow
  // on from the listing's previous one. Sent only when given: without it the
  // platform refuses such a release (release_history_restarted).
  const reason = String(historyRestartReason || '').trim()
  const response = await fetch('/api/community/apps', {
    method: 'POST',
    headers: {
      ...communityHeaders(token, communityRequestKey('register')),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      repository,
      commit_sha: commitSha,
      public_identity: publicIdentity,
      ...(reason ? { history_restart_reason: reason } : {}),
    }),
  })
  return communityResponse(response, 'This GitHub release could not be listed.')
}

export async function publishLocalAppToGithub(token, appId, repositoryName) {
  const response = await fetch('/api/community/publications/github', {
    method: 'POST',
    headers: {
      ...communityHeaders(token, communityRequestKey('publish-local')),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      app_id: appId,
      repository_name: repositoryName,
      confirm_source_public: true,
      public_identity: 'github',
    }),
  })
  const payload = await communityResponse(response, 'This local app could not be published.')
  // The route names the accepted revision it actually published; the request
  // cannot pin one, so callers compare it with the revision the owner reviewed.
  const published = response.headers.get('X-Mobius-Accepted-Source-Commit') || payload?.accepted_commit || ''
  return { ...payload, published_commit: String(published).toLowerCase() }
}

// Looks on GitHub for the accepted version under this repository name, for a
// publish whose answer was lost. It sends no source: `{ found, publication }`.
export async function findPublishedSource(token, appId, repositoryName) {
  const response = await fetch('/api/community/publications/github/find', {
    method: 'POST',
    headers: { ...communityHeaders(token), 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: appId, repository_name: repositoryName }),
  })
  return communityResponse(response, 'GitHub could not be checked just now.')
}

export async function saveCommunityReview(token, appId, stars, reviewText = null) {
  const response = await fetch(`/api/community/apps/${encodeURIComponent(appId)}/review`, {
    method: 'PUT',
    headers: {
      ...communityHeaders(token, communityRequestKey('review')),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ stars, review_text: reviewText }),
  })
  return communityResponse(response, 'Your rating or review could not be saved.')
}

export async function withdrawCommunityApp(token, appId) {
  const response = await fetch(`/api/community/apps/${encodeURIComponent(appId)}/withdraw`, {
    method: 'POST',
    headers: communityHeaders(token, communityRequestKey('withdraw')),
  })
  return communityResponse(response, 'This app could not be withdrawn.')
}

export async function recordCommunityInstall(token, appId, revisionId, localAppId) {
  const response = await fetch(
    `/api/community/apps/${encodeURIComponent(appId)}/revisions/${encodeURIComponent(revisionId)}/installs`,
    {
      method: 'POST',
      headers: {
        ...communityHeaders(token, communityRequestKey('install')),
        'Content-Type': 'application/json',
      },
      // The owner may open the newly installed app before Store's iframe settles.
      keepalive: true,
      body: JSON.stringify({ local_app_id: localAppId }),
    },
  )
  return communityResponse(response, 'This exact release could not be preserved.')
}

export function openInstalledApp(id, { intent, onUnembedded } = {}) {
  if (window.parent === window) {
    if (onUnembedded) onUnembedded()
    return
  }
  const msg = { type: 'moebius:open-app', appId: id }
  if (typeof intent === 'string' && intent) msg.intent = intent
  window.parent.postMessage(
    msg,
    window.location.origin,
  )
}

export function readSetupCompletions() {
  if (typeof window === 'undefined' || !window.localStorage) return {}
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SETUP_COMPLETIONS_KEY) || '{}')
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

export function hasConnectedProvider(status) {
  if (!status || typeof status !== 'object') return false
  return Object.values(status).some((value) => value && value.configured)
}

export function readSystemSetupReady() {
  if (typeof window === 'undefined' || !window.localStorage) return false
  try {
    const parsed = JSON.parse(window.localStorage.getItem(SYSTEM_SETUP_READY_KEY) || 'null')
    return !!(parsed && typeof parsed === 'object' && parsed.completedAt)
  } catch {
    return false
  }
}

export function openSystemSettings(section = 'ai-providers', onUnembedded) {
  if (window.parent === window) {
    if (onUnembedded) onUnembedded()
    return
  }
  window.parent.postMessage(
    { type: 'moebius:open-settings', section },
    window.location.origin,
  )
}

// GET /api/apps/ returns the full app list. Catalog matching happens by
// canonical manifest identity in domain.js; this helper keeps the existing
// state intact on transient failures by throwing instead of returning [].
export async function loadInstalledApps(token, opts = {}) {
  const retries = opts.retries ?? 2
  const delayMs = opts.retryDelayMs ?? 250
  return await withReadDeadline(opts, async ({ signal, wait }) => {
    let lastError = null

    for (let attempt = 0; attempt <= retries; attempt++) {
      let r
      try {
        r = await fetch('/api/apps/', {
          signal,
          headers: { Authorization: `Bearer ${token}` },
        })
      } catch (err) {
        lastError = err
        if (!signal.aborted && attempt < retries && retryableFetchError(err)
          && await wait(retryDelay(null, attempt, delayMs))) continue
        throw new Error(transientFetchMessage('Installed apps'))
      }

      if (r.ok) return await jsonWithin(r, signal, 'Installed apps')
      if (attempt < retries && retryableFetchStatus(r.status)
        && await wait(retryDelay(r, attempt, delayMs))) continue
      throw new Error(`Installed apps could not be loaded (${r.status}).`)
    }

    throw new Error(lastError?.message || 'Installed apps could not be loaded.')
  })
}

// Browser background probes have a wall-clock deadline and degrade to unknown
// when it expires. This is independent of the server's Git inactivity bound
// and notify-updates.py's socket inactivity timeout; neither is a total deadline.
export const UPDATE_CHECK_DEADLINE_MS = 120_000

// GET /api/apps/{id}/update-check — the backend's git-native "does the app
// repo's actual content differ from the recorded upstream?" probe. It is
// authoritative over the client-side semver compare precisely because it
// catches a release that shipped new content without bumping mobius.json's
// version. Returns source-provenance facts or null:
//   available true/false — the authoritative content comparison
//   pendingUpdateState  — none, needs_resolution, replay_pending, or unknown
//   null                — UNKNOWN: the app has no repo or the fetch failed. The
//                         caller keeps it usable and never guesses from version.
// NEVER throws and NEVER retries: it runs from focus/visibility listeners whose
// callers have no rejection handler, so a read-only availability probe must
// degrade to null rather than let a rejection escape and strand the grid.
// A check that outlives UPDATE_CHECK_DEADLINE_MS is likewise null: the Store
// could not check right now, which is not an error.
export async function fetchUpdateCheck(appId, token, candidateManifestUrl = '') {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), UPDATE_CHECK_DEADLINE_MS)
  try {
    const query = candidateManifestUrl
      ? `?manifest_url=${encodeURIComponent(validateManifestUrl(candidateManifestUrl))}`
      : ''
    const r = await fetch(`/api/apps/${appId}/update-check${query}`, {
      signal: controller.signal,
      headers: { Authorization: `Bearer ${token}` },
    })
    if (!r.ok) return null
    const body = await r.json()
    return {
      available: typeof body?.update_available === 'boolean'
        ? body.update_available
        : null,
      pendingUpdateState: body.pending_update_state,
      upstreamVersion: body?.upstream_version || null,
      ...(body?.local_version ? { localVersion: body.local_version } : {}),
      ...(['widens', 'changed', 'unchanged'].includes(body?.access_change) ? { accessChange: body.access_change } : {}),
      installedSourceRevision: body?.installed_source_revision || null,
      candidateSourceDigest: body?.candidate_source_digest || null,
      // Why a fetched candidate is not offered (identity_mismatch,
      // repository_moved, or a newer code read the same way); null otherwise.
      candidateRejected: typeof body?.candidate_rejected?.message === 'string' && body.candidate_rejected.message
        ? { code: String(body.candidate_rejected.code || ''), message: body.candidate_rejected.message }
        : null,
      checkedAt: body?.checked_at || null,
      // "removed": the app's private source no longer lets this owner read
      // it (its sharer removed them or stopped sharing). Updates stop there.
      ...(body?.source_access === 'removed' ? { sourceAccess: 'removed' } : {}),
      // The chat fitting a blocked update, live now. A Möbius that predates it
      // says nothing.
      ...(typeof body?.resolver?.chat_id === 'string' ? {
        resolver: { chatId: body.resolver.chat_id, running: !!body.resolver.running, asking: !!body.resolver.awaiting_owner },
      } : {}),
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function loadProviderStatus(token, opts = {}) {
  const retries = opts.retries ?? 1
  const delayMs = opts.retryDelayMs ?? 250
  return await withReadDeadline(opts, async ({ signal, wait }) => {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const r = await fetch('/api/auth/providers/status', {
          signal,
          headers: { Authorization: `Bearer ${token}` },
        })
        if (r.ok) return await r.json()
        if (!retryableFetchStatus(r.status) || attempt === retries) return null
      } catch (err) {
        if (signal.aborted || !retryableFetchError(err) || attempt === retries) return null
      }
      if (!await wait(retryDelay(null, attempt, delayMs))) return null
    }
    return null
  })
}

export async function loadUpdateAgentChoices(token, { signal: externalSignal } = {}) {
  const headers = { Authorization: `Bearer ${token}` }
  return withReadDeadline({ signal: externalSignal }, async ({ signal }) => {
    const [modelsResponse, prefsResponse, statusResponse] = await Promise.all([
      fetch('/api/models', { headers, signal }),
      fetch('/api/owner/model-prefs', { headers, signal }),
      fetch('/api/auth/providers/status', { headers, signal }),
    ])
    if (!modelsResponse.ok) throw await responseErrorOf(modelsResponse, 'Could not load agent models')
    const models = await jsonWithin(modelsResponse, signal, 'agent models')
    if (!prefsResponse.ok) throw await responseErrorOf(prefsResponse, 'Could not load model preferences')
    const prefs = await jsonWithin(prefsResponse, signal, 'model preferences')
    if (!statusResponse.ok) throw await responseErrorOf(statusResponse, 'Could not load provider status')
    const status = await jsonWithin(statusResponse, signal, 'provider status')
    return {
      providers: models.providers || {}, hiddenIds: prefs.hidden_ids || [], recentIds: prefs.recent_ids || [], status,
      savedAgent: prefs.selected_agent || null,
    }
  })
}

export function visibleUpdateAgentChoices(choices) {
  const hidden = new Set(choices?.hiddenIds || [])
  const recent = new Map((choices?.recentIds || []).map((id, index) => [id, index]))
  const rows = Object.entries(choices?.providers || {}).flatMap(([provider, models]) =>
    (choices?.status?.[provider]?.configured === true && choices.status[provider].available !== false ? models : [])
      .filter(model => model.available !== false && !hidden.has(model.id))
      .map(model => ({ provider, ...model })))
    .sort((left, right) => (recent.get(left.id) ?? Infinity) - (recent.get(right.id) ?? Infinity))
  const saved = choices?.savedAgent
  const selected = rows.find(row => row.provider === saved?.provider && row.id === saved?.model) || null
  return { rows, selected }
}

// External resources (catalog manifests + icons) live on public git hosts
// (raw.githubusercontent.com etc). Prod's CSP is connect-src 'self' /
// img-src 'self' data:, so a direct fetch() or <img src="https://…"> to
// those hosts is BLOCKED. Everything external goes through the same-origin
// server proxy instead, which is authenticated (Bearer) and same-origin
// (so it clears the connect-src 'self' rule). The proxy streams the raw
// upstream body back with the upstream status + content-type, so callers
// treat the response exactly like a direct fetch.
// `width` asks the proxy for an image no wider than that many pixels; a
// Möbius without image downscaling ignores it and returns the original.
export function proxyUrl(extUrl, { width } = {}) {
  const sized = Number.isInteger(width) && width > 0 ? `&w=${width}` : ''
  return `/api/proxy?url=${encodeURIComponent(extUrl)}${sized}`
}

function retryableFetchStatus(status) {
  return status === 408 || (status >= 500 && status < 600)
}

function retryableFetchError(error) {
  if (!error) return false
  if (error.name === 'AbortError') return true
  const msg = String(error.message || error)
  return /failed to fetch|networkerror|network request failed|load failed|fetch failed/i.test(msg)
}

function retryDelay(_res, attempt, fallbackMs) {
  return fallbackMs * (attempt + 1)
}

function rateLimitMessage(url, res) {
  let host = 'upstream'
  try { host = new URL(url).hostname } catch {}
  const service = host.includes('github') ? 'GitHub' : host
  const retryAfter = Number(res.headers?.get?.('retry-after'))
  if (Number.isFinite(retryAfter) && retryAfter > 0) {
    const seconds = Math.ceil(retryAfter)
    return `${service} rate-limited this request. Try again in ${seconds} second${seconds === 1 ? '' : 's'}.`
  }
  return `${service} rate-limited this request. Please wait a minute and try again.`
}

// Reads the Store waits on (installed apps, provider status, the registry and
// its manifests) share one deadline across every attempt, retry delay and body
// read, so a stalled connection ends in a clear error instead of a page that
// never settles. Retries never extend it.
export const READ_DEADLINE_MS = 8_000

// `wait(ms)` is a retry delay inside the deadline. It answers false at once
// when the delay would not end before the deadline, so the read reports its
// last answer (a server status) rather than an unreachable server.
async function withReadDeadline(opts, read) {
  const deadlineMs = opts.deadlineMs ?? READ_DEADLINE_MS
  const deadlineAt = Date.now() + deadlineMs
  const controller = new AbortController()
  const abort = () => controller.abort()
  opts.signal?.addEventListener('abort', abort, { once: true })
  if (opts.signal?.aborted) controller.abort()
  const timer = setTimeout(() => controller.abort(), deadlineMs)
  const { signal } = controller
  const wait = async ms => {
    if (ms >= deadlineAt - Date.now()) return false
    await sleep(ms, signal)
    return !signal.aborted
  }
  try {
    return await read({ signal, wait })
  } finally {
    clearTimeout(timer)
    opts.signal?.removeEventListener('abort', abort)
  }
}

async function jsonWithin(res, signal, kind) {
  try {
    return await res.json()
  } catch (error) {
    throw signal.aborted ? new Error(transientFetchMessage(kind)) : error
  }
}

function transientFetchMessage(kind) {
  return `${kind} could not be reached. Check the connection and try again.`
}

export async function fetchManifest(url, token, opts = {}) {
  const manifestUrl = validateManifestUrl(url)
  const retries = opts.retries ?? 2
  const delayMs = opts.retryDelayMs ?? 350
  return await withReadDeadline(opts, async ({ signal, wait }) => {
    let lastError = null

    for (let attempt = 0; attempt <= retries; attempt++) {
      let r
      try {
        r = await fetch(proxyUrl(manifestUrl), {
          cache: 'no-cache',
          signal,
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })
      } catch (error) {
        lastError = new Error(transientFetchMessage('Manifest'))
        if (signal.aborted || !retryableFetchError(error) || attempt === retries
          || !await wait(retryDelay(null, attempt, delayMs))) break
        continue
      }
      if (r.ok) return await jsonWithin(r, signal, 'Manifest')

      if (r.status === 429) {
        lastError = new Error(rateLimitMessage(manifestUrl, r))
        break
      }

      lastError = new Error(`Manifest fetch failed: ${r.status}`)
      if (!retryableFetchStatus(r.status) || attempt === retries
        || !await wait(retryDelay(r, attempt, delayMs))) break
    }

    throw lastError || new Error('Manifest fetch failed')
  })
}

// Fetch the web registry (catalog.json) via the proxy and return a validated
// list of catalog entries, or throw. Schema 1 is the only supported contract;
// each entry must carry a string id and https
// manifest_url + raw_base; malformed entries are dropped rather than trusted.
// Top-level `name`/`description`/`summary` (sanitized) pass through as
// discovery copy. `collection` gives curated catalogs a stable browse shelf;
// callers derive a shelf from categories when it is absent.
// Release manifests never belong in the live registry. The caller merges these
// discovery fields over the checked-in CATALOG, preserving its generated
// snapshot for known apps and fetching only genuinely new entries. Resolves to
// `{ apps, communityCategories }`.
export async function fetchCatalog(url, token, opts = {}) {
  const retries = opts.retries ?? 2
  const delayMs = opts.retryDelayMs ?? 350
  const body = await withReadDeadline(opts, async ({ signal, wait }) => {
    let r
    let lastError = null
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        r = await fetch(proxyUrl(url), {
          cache: 'no-cache',
          signal,
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })
      } catch (error) {
        lastError = new Error(transientFetchMessage('Catalog'))
        if (signal.aborted || !retryableFetchError(error) || attempt === retries
          || !await wait(retryDelay(null, attempt, delayMs))) throw lastError
        continue
      }
      if (r.ok || !retryableFetchStatus(r.status) || attempt === retries) break
      if (!await wait(retryDelay(r, attempt, delayMs))) break
    }
    if (!r) throw lastError || new Error('Catalog fetch failed')
    if (!r.ok) throw new Error(`Catalog fetch failed: ${r.status}`)
    return await jsonWithin(r, signal, 'Catalog')
  })
  if (body?.schema !== 1 || !Array.isArray(body.apps)) {
    throw new Error('Catalog schema is unsupported')
  }
  const raw = body.apps
  const httpsStr = (v) => typeof v === 'string' && /^https:\/\//.test(v)
  const sameHost = (a, b) => { try { return new URL(a).host === new URL(b).host } catch { return false } }
  const cleanString = (value) => typeof value === 'string' ? value.trim() || undefined : undefined
  const cleanList = (list) => {
    if (!Array.isArray(list)) return []
    const seen = new Set()
    const out = []
    for (const raw of list) {
      if (typeof raw !== 'string') continue
      const value = cleanString(raw)
      if (!value) continue
      const key = value.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(value)
    }
    return out
  }
  const normalizeSetup = (setup) => {
    if (!setup || typeof setup !== 'object' || Array.isArray(setup)) return null
    const scope = ['system', 'app', 'none'].includes(setup.scope) ? setup.scope : 'app'
    const rawSection = cleanString(setup.section)
    const section = ['ai-providers', 'background-agents', 'image-generation', 'models'].includes(rawSection)
      ? rawSection
      : (scope === 'system' ? 'background-agents' : '')
    const fields = cleanList(setup.fields)
    return {
      required: setup.required === true,
      scope,
      section,
      label: cleanString(setup.label) || (scope === 'system' ? 'System setup' : 'Setup'),
      description: cleanString(setup.description) || '',
      action: cleanString(setup.action) || (scope === 'system' ? 'Open Settings' : 'Open app'),
      fields,
    }
  }
  const cleanAsset = (value) => typeof value === 'string'
    && /^[a-z0-9][a-z0-9._-]*\.(?:png|webp|jpe?g)$/i.test(value.trim())
    ? value.trim()
    : undefined
  const normalizeListing = (listing) => {
    if (!listing || typeof listing !== 'object' || Array.isArray(listing)) return null
    const hero = cleanAsset(typeof listing.hero === 'string' ? listing.hero : listing.hero?.path)
    const cleanShots = (list, limit) => {
      const shots = []
      if (!Array.isArray(list)) return shots
      for (const rawShot of list.slice(0, Math.max(0, limit))) {
        const src = cleanAsset(typeof rawShot === 'string' ? rawShot : rawShot?.src)
        if (!src) continue
        shots.push({
          src,
          alt: textWithinByteLimit(rawShot?.alt, LISTING_LIMITS.altBytes) || '',
          label: textWithinByteLimit(rawShot?.label, LISTING_LIMITS.captionBytes) || '',
        })
      }
      return shots
    }
    const screenshots = cleanShots(listing.screenshots, LISTING_LIMITS.screenshots)
    // Store builds released before this list existed drop it here, so it can
    // name curated art that only newer Store packages ship.
    const packagedScreenshots = cleanShots(
      listing.packaged_screenshots,
      LISTING_LIMITS.screenshots - screenshots.length,
    )
    const tagline = textWithinByteLimit(listing.tagline, LISTING_LIMITS.taglineBytes)
    const description = textWithinByteLimit(listing.description, LISTING_LIMITS.descriptionBytes)
    if (!hero && screenshots.length === 0 && packagedScreenshots.length === 0 && !tagline && !description) return null
    return {
      ...(hero ? { hero } : {}),
      ...(screenshots.length ? { screenshots } : {}),
      ...(packagedScreenshots.length ? { packaged_screenshots: packagedScreenshots } : {}),
      ...(tagline ? { tagline } : {}),
      ...(description ? { description } : {}),
      featured: listing.featured === true,
    }
  }
  const seen = new Set()
  const entries = []
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue
    if (typeof e.id !== 'string' || !e.id) continue
    if (!httpsStr(e.manifest_url) || !httpsStr(e.raw_base)) continue
    // raw_base MUST share the manifest's host. The manifest is what the user
    // reviews and trusts on install, so the source + icon files it pulls must
    // come from the SAME origin — otherwise a registry could show a benign,
    // trusted-host manifest while sourcing code from an attacker origin.
    if (!sameHost(e.manifest_url, e.raw_base)) continue
    // First id wins; drop later duplicates so card / update / version state
    // can't collide on a repeated React key.
    if (seen.has(e.id)) continue
    seen.add(e.id)
    const audience = e.audience === 'developer' || e.audience === 'general'
      ? e.audience
      : null
    const collection = [
      'productivity', 'everyday', 'create', 'explore', 'play', 'developer',
    ].includes(e.collection) ? e.collection : null
    const category = STORE_CATEGORY_IDS.includes(e.category) ? e.category : null
    // The catalog summary plays the listing tagline's role, so it shares its bound.
    const summary = textWithinByteLimit(e.summary, LISTING_LIMITS.taglineBytes)
    const preview = typeof e.preview === 'string' && /^[a-z0-9][a-z0-9._-]*\.png$/i.test(e.preview)
      ? e.preview
      : undefined
    const listing = normalizeListing(e.listing)
    entries.push({
      id: e.id,
      name: cleanString(e.name),
      description: textWithinByteLimit(e.description, LISTING_LIMITS.descriptionBytes),
      ...(summary ? { summary } : {}),
      ...(preview ? { preview } : {}),
      ...(listing ? { listing } : {}),
      repo: typeof e.repo === 'string' ? e.repo : undefined,
      manifest_url: e.manifest_url,
      raw_base: e.raw_base,
      ...(audience ? { audience } : {}),
      ...(collection ? { collection } : {}),
      ...(category ? { category } : {}),
      categories: cleanList(e.categories),
      keywords: cleanList(e.keywords),
      capabilities: cleanList(e.capabilities),
      setup: normalizeSetup(e.setup),
    })
  }
  // Store-assigned categories for community listings, keyed by lowercase
  // GitHub owner/repo. Unknown repositories or categories are dropped.
  const communityCategories = {}
  const assigned = body.community_categories
  if (assigned && typeof assigned === 'object' && !Array.isArray(assigned)) {
    for (const [repo, value] of Object.entries(assigned)) {
      const key = repo.trim().toLowerCase()
      if (/^[a-z0-9_.-]+\/[a-z0-9_.-]+$/.test(key) && STORE_CATEGORY_IDS.includes(value)) {
        communityCategories[key] = value
      }
    }
  }
  return { apps: entries, communityCategories }
}

function installRequestBody({
  manifest_url, manifest, raw_base, reviewed_capability_digest,
  reviewed_source_digest, update_app_id, reviewed_upstream_commit,
  accept_history_restart,
}) {
  const body = {}
  if (manifest_url) {
    body.manifest_url = manifest_url
  } else {
    if (manifest) body.manifest = manifest
    if (raw_base) body.raw_base = raw_base
  }
  if (reviewed_capability_digest) {
    body.reviewed_capability_digest = reviewed_capability_digest
  }
  if (reviewed_source_digest) {
    body.reviewed_source_digest = reviewed_source_digest
  }
  // An update installs exactly the commit its review showed, already fetched
  // on the instance, instead of fetching the branch again.
  if (update_app_id && reviewed_upstream_commit) {
    body.update_app_id = update_app_id
    body.reviewed_upstream_commit = reviewed_upstream_commit
    // The owner's explicit acceptance of a release whose history the
    // publisher restarted. The platform honours it only for this exact
    // reviewed commit, so it is never sent without one.
    if (accept_history_restart === true) body.accept_history_restart = true
  }
  return body
}

export async function previewApp({ manifest_url, manifest, raw_base, token }) {
  const res = await fetch('/api/apps/preview', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(installRequestBody({ manifest_url, manifest, raw_base })),
  })
  return await readJsonOrThrow(res, 'Capability preview failed')
}

export class CapabilityChangedError extends Error {
  constructor(detail) {
    super(detail?.message || 'The app capabilities changed. Review them and try again.')
    this.name = 'CapabilityChangedError'
    this.code = 'capability_changed'
    this.preview = {
      manifest: detail?.manifest,
      capability_contract: detail?.capability_contract,
      capability_digest: detail?.capability_digest,
      access_rows: detail?.access_rows,
      // The platform that sent these rows built them; no earlier record exists.
      installed_access_rows: Array.isArray(detail?.access_rows) ? [] : undefined,
      installed_contract: null,
      capability_diff: { unknown_previous: true, added: [], removed: [], changed: [] },
    }
  }
}

export class UpdateChangedError extends Error {
  constructor(detail = {}) {
    super(detail.message || 'The app source changed after review.')
    this.name = 'UpdateChangedError'
    this.code = 'update_changed'
  }
}

export async function installApp({
  manifest_url, manifest, raw_base, token, reviewed_capability_digest,
  reviewed_source_digest, update_app_id, reviewed_upstream_commit,
  accept_history_restart,
}) {
  const body = installRequestBody({
    manifest_url, manifest, raw_base, reviewed_capability_digest,
    reviewed_source_digest, update_app_id, reviewed_upstream_commit,
    accept_history_restart,
  })
  const res = await fetch('/api/apps/install', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text()
    let parsed = null
    try { parsed = text ? JSON.parse(text) : null } catch {}
    const detail = parsed?.detail ?? parsed
    if (res.status === 409 && detail?.code === 'capability_changed') {
      throw new CapabilityChangedError(detail)
    }
    if (res.status === 409 && detail?.code === 'update_changed') {
      throw new UpdateChangedError(detail)
    }
    throw responseError(res.status, text)
  }
  const out = await res.json()
  return {
    id: out.id,
    slug: out.slug,
    name: out.name,
    version: out.version,
    mode: out.mode,
    divergence: out.divergence,
    conflict_paths: out.conflict_paths || [],
    warnings: out.warnings || [],
    updated_at: out.updated_at,
  }
}

function formatErrorDetail(detail) {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    const messages = detail.map((entry) => {
      if (typeof entry === 'string') return entry
      const location = Array.isArray(entry?.loc) ? entry.loc.join('.') : ''
      const message = typeof entry?.msg === 'string' ? entry.msg : ''
      return [location, message].filter(Boolean).join(': ')
    }).filter(Boolean)
    if (messages.length) return messages.join('; ')
  }
  if (detail && typeof detail === 'object') {
    if (typeof detail.message === 'string' && detail.message.trim()) {
      return detail.message.trim()
    }
    try { return JSON.stringify(detail) } catch {}
  }
  return ''
}

/** Read a failed response body exactly once, then decode JSON when possible. */
export async function readErrorDetail(res, fallback) {
  const text = await res.text()
  if (!text) return fallback || `HTTP ${res.status}`
  try {
    const body = JSON.parse(text)
    return formatErrorDetail(body?.detail ?? body) || fallback || `HTTP ${res.status}`
  } catch {
    return text
  }
}

// Statuses the platform's installer itself treats as transient.
const TRANSIENT_STATUSES = new Set([429, 502, 503, 504])

// A failed response as an Error that keeps the server's structured detail:
// `status`, its `code`, and whether the same request may later succeed
// (`retryable`: the detail says so, or the status is transient).
export function responseError(status, text, fallback) {
  let detail = null
  let message = text || ''
  try {
    const body = text ? JSON.parse(text) : null
    detail = body?.detail ?? body
    message = formatErrorDetail(detail)
  } catch {}
  const error = new Error(message || fallback || `HTTP ${status}`)
  error.status = status
  error.detail = detail
  error.code = typeof detail?.code === 'string' ? detail.code : null
  error.retryable = detail?.retryable === true || TRANSIENT_STATUSES.has(status)
  return error
}

async function responseErrorOf(res, fallback) {
  return responseError(res.status, await res.text().catch(() => ''), fallback)
}

export async function readJsonOrThrow(res, fallback) {
  if (res.ok) return await res.json()
  throw await responseErrorOf(res, fallback || `HTTP ${res.status}`)
}

// Read-only preview of the currently published candidate. This fetches the
// incoming release before anything is applied. Reviewing an update is
// user-initiated, so there is deliberately no client deadline: the server
// bounds its own candidate fetch, the caller shows progress, and `signal`
// lets the owner cancel. A candidate install would refuse is a 409 whose
// detail is `{code, message}` (identity_mismatch, repository_moved).
export async function loadUpdateCandidatePreview(appId, manifestUrl, token, { signal } = {}) {
  const query = manifestUrl
    ? `?manifest_url=${encodeURIComponent(manifestUrl)}`
    : ''
  const res = await fetch(`/api/apps/${appId}/update-candidate-preview${query}`, {
    signal,
    headers: { Authorization: `Bearer ${token}` },
  })
  return await readJsonOrThrow(res, 'Update changes could not be loaded')
}

export async function createConflictResolverChat(appId, resolutionPolicy, token, agent = null) {
  const res = await fetch(`/api/apps/${appId}/conflict-resolver-chat`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ resolution_policy: resolutionPolicy, ...(agent ? { agent } : {}) }),
  })
  return await readJsonOrThrow(res, 'Could not open resolver chat')
}

export async function createConflictResolverBatch(appIds, resolutionPolicy, token, agent = null) {
  const res = await fetch('/api/apps/conflict-resolver-batch', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ app_ids: appIds, resolution_policy: resolutionPolicy, ...(agent ? { agent } : {}) }),
  })
  if (res.status === 409) {
    const error = await responseErrorOf(res, 'Could not open resolver chat')
    // Apps already bound to a running resolver reuse that chat; `app_ids`
    // names only the apps it covers.
    if (error.code === 'conflict_resolver_running' && error.detail?.chat_id) {
      return {
        chat_id: error.detail.chat_id, app_ids: error.detail.app_ids || [], started: false, existing: true,
        // Why the chat is reused (for example, it is still resolving an
        // earlier update): shown instead of the generic resolving note.
        message: typeof error.detail.message === 'string' ? error.detail.message : '',
      }
    }
    throw error
  }
  return await readJsonOrThrow(res, 'Could not open resolver chat')
}

// Whether an update-batch request failed because this Möbius has no batch
// routes (it predates mobius-os/mobius#1843), rather than for a reason the
// routes gave. Only FastAPI's generic answers count: "Not Found" or "Method
// Not Allowed", or the 422 an older `GET /api/apps/{app_id}` route gives when
// it reads "update-batches" as an app id. "App not found." is a real answer.
export function batchRoutesMissing(error) {
  const detail = error?.detail
  if (error?.status === 404) return detail === 'Not Found'
  if (error?.status === 405) return detail === 'Method Not Allowed'
  if (error?.status === 422 && Array.isArray(detail)) {
    return detail.some(item => Array.isArray(item?.loc) && item.loc[0] === 'path' && item.loc.includes('app_id'))
  }
  return false
}

// Server-run update batches (platform: POST/GET /api/apps/update-batches).
// The batch id is chosen here, so resending the same request after a lost
// answer attaches to the batch already running instead of starting another.
export async function submitUpdateBatch(payload, token) {
  const res = await fetch('/api/apps/update-batches', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  return await readJsonOrThrow(res, 'The updates could not be started.')
}

export async function loadUpdateBatches(token) {
  const res = await fetch('/api/apps/update-batches', { headers: { Authorization: `Bearer ${token}` } })
  return await readJsonOrThrow(res, 'Update progress could not be loaded.')
}

export async function loadUpdateBatch(id, token, { signal } = {}) {
  const res = await fetch(`/api/apps/update-batches/${encodeURIComponent(id)}`, {
    signal, headers: { Authorization: `Bearer ${token}` },
  })
  return await readJsonOrThrow(res, 'Update progress could not be loaded.')
}

// Server-sent events: one `data: <snapshot>` frame per change, comment
// keepalives in between, ending after the `complete` snapshot. Resolves when
// the stream ends; the caller re-reads and reconnects if work remains.
export async function watchUpdateBatch(id, token, onSnapshot, { signal } = {}) {
  const res = await fetch(`/api/apps/update-batches/${encodeURIComponent(id)}/events`, {
    signal, headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
  })
  if (!res.ok) throw await responseErrorOf(res, 'Update progress stream unavailable.')
  if (!res.body) throw new Error('Update progress stream unavailable.')
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const deliver = frame => {
    const data = frame.split('\n').filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).replace(/^ /, '')).join('\n')
    if (!data) return false
    const snapshot = JSON.parse(data)
    onSnapshot(snapshot)
    return snapshot?.phase === 'complete'
  }
  try {
    while (!signal?.aborted) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n?/g, '\n')
      let boundary
      while ((boundary = buffer.indexOf('\n\n')) !== -1) {
        const frame = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        if (deliver(frame)) return
      }
    }
    if (!signal?.aborted && buffer.trim()) deliver(buffer)
  } finally {
    reader.cancel().catch(() => {})
  }
}

export async function createAppChat(title, token, { ownerVisible = false, agent = null, archiveOnGoalComplete = false, scope = '' } = {}) {
  const res = await fetch('/api/app-chats', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title, owner_visible: ownerVisible, ...(agent || {}),
      ...(archiveOnGoalComplete ? { archive_on_goal_complete: true } : {}),
      ...(scope ? { scope } : {}),
    }),
  })
  return await readJsonOrThrow(res, 'Could not create review chat')
}

// Send one request to the scope's single owner-visible agent chat. Möbius
// creates or reuses that chat under a per-scope lock and admits `first` as its
// first turn in the same step, so two panes or devices asking at once still
// reach one agent. A chat that already started gets `followUp` instead.
// Deleting the chat releases the scope; the Store never cancels one.
export async function sendToScopedAgentChat(token, { title, scope, scopeLabel, first, followUp }) {
  const res = await fetch('/api/app-chats/start', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title, scope, ...(scopeLabel ? { scope_label: scopeLabel } : {}), owner_visible: true, content: first,
    }),
  })
  if (!res.ok) {
    const error = await responseErrorOf(res, 'Could not start the agent.')
    if (error.code === 'scope_cancelled') {
      error.message = 'Möbius closed this agent conversation, so it cannot take new requests.'
    }
    throw error
  }
  const started = await res.json()
  const chatId = started?.chat_id ? String(started.chat_id) : ''
  if (!chatId) throw new Error('Could not start the agent.')
  if (started.outcome !== 'reused') return { chatId, reused: false }
  await seedChatMessage(chatId, followUp, token)
  return { chatId, reused: true }
}

// The Store's newest chat in one scope (most recent first from the server),
// with whether its agent is working now or waiting for the owner; null when
// there is none. Rows are matched by their own scope: a Möbius that predates
// scoped chats ignores the filter, and following an unrelated chat would show
// another agent's progress on this listing.
export async function latestScopedAppChat(scope, token) {
  const res = await fetch(`/api/app-chats?${new URLSearchParams({ scope })}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  const rows = await readJsonOrThrow(res, 'Could not read the agent chat')
  const chat = Array.isArray(rows) ? rows.find((row) => row?.scope === scope) : null
  return chat?.id ? { id: chat.id, running: !!chat.running, awaitingOwner: !!chat.awaiting_owner } : null
}

export async function seedChatMessage(chatId, content, token) {
  const res = await fetch(`/api/chats/${chatId}/messages`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ content }),
  })
  if (!res.ok) {
    await readJsonOrThrow(res, 'Could not seed chat message')
  }
}

// `preview` reads the chat beside the Store (over it on a phone) instead of
// leaving for it; its own "Open chat" goes there.
export function openChat(chatId, { preview = false } = {}) {
  window.parent.postMessage(
    { type: 'moebius:open-chat', chatId, ...(preview ? { preview: true } : {}) },
    window.location.origin,
  )
}

// Apps uninstalled within their recovery window. Only a hint for the app page, so a failure shows no note.
export async function fetchUninstalledApps(token) {
  const res = await fetch('/api/apps/uninstalled', { headers: { Authorization: `Bearer ${token}` } })
  if (!res.ok) return []
  const rows = await res.json()
  return Array.isArray(rows) ? rows : []
}

// What changed in an app, read from its public GitHub repository through the
// proxy. The proxy adds no GitHub credentials, so every read spends the
// server's shared anonymous allowance: each answer is kept for the session
// (a failed read is not, so it can be tried again), and anything unreadable (a
// non-GitHub source, rate limits, offline) resolves to null. Nothing that
// installs or updates an app depends on these reads.
const githubReads = new Map()
function readGithubOnce(key, read) {
  if (!githubReads.has(key)) {
    githubReads.set(key, read().catch(() => null).then((result) => {
      if (!result) githubReads.delete(key)
      return result
    }))
  }
  return githubReads.get(key)
}

async function readGithubJson(url, token) {
  const res = await fetch(proxyUrl(url), { headers: { Authorization: `Bearer ${token}` } })
  return res.ok ? res.json() : null
}

function commitDate(commit) {
  return commit?.commit?.committer?.date || commit?.commit?.author?.date || ''
}

// A run of GitHub commits (newest first) as the changes people care about:
// merges and Möbius's own bookkeeping commits are left out, and each subject
// reads as a plain sentence.
const CHANGE_BOOKKEEPING = /^(apply app source|install\b|initialize app repo|merge (pull request|branch|remote))/i
export function commitChanges(commits) {
  return (Array.isArray(commits) ? commits : [])
    .filter((c) => !(Array.isArray(c?.parents) && c.parents.length > 1))
    .map((c) => ({ text: readableChange(String(c?.commit?.message || '').split('\n')[0]), date: commitDate(c) }))
    .filter((c) => c.text && !CHANGE_BOOKKEEPING.test(c.text))
}

// A commit subject as a plain sentence: no "fix(scope):" prefix and no
// trailing pull request number.
function readableChange(subject) {
  const text = subject.trim()
    .replace(/\s*\(#\d+\)$/, '')
    .replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, '')
  return text ? text[0].toUpperCase() + text.slice(1) : ''
}

function compareUrl(repo, from, to) {
  return `https://api.github.com/repos/${repo}/compare/${encodeURIComponent(from)}...${encodeURIComponent(to)}`
}

// The change list behind an app's own update: the changes between the
// installed revision and the candidate commit, newest first, plus the
// candidate's date.
export function fetchReleaseNotes({ manifestUrl, fromCommit, toCommit, token }) {
  const repo = githubRefOf(manifestUrl)?.repo
  if (!repo || !toCommit) return Promise.resolve(null)
  return readGithubOnce(`notes|${repo}|${fromCommit || ''}|${toCommit}`, async () => {
    if (fromCommit && fromCommit !== toCommit) {
      const body = await readGithubJson(compareUrl(repo, fromCommit, toCommit), token)
      if (!body) return null
      const commits = Array.isArray(body.commits) ? body.commits : []
      return { notes: commitChanges([...commits].reverse()).map((c) => c.text), releasedAt: commitDate(commits[commits.length - 1]) }
    }
    const body = await readGithubJson(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(toCommit)}`, token)
    return body ? { notes: [], releasedAt: commitDate(body) } : null
  })
}

// The changes behind an app's listed version, newest first: either since
// `sinceCommit` (the installed revision) or the latest few up to the listed
// ref.
// One history read per source and starting point, trimmed per caller. A
// caller that pins an update candidate (cacheRevision) reads again when the
// candidate changes; a caller without one reuses the newest pinned read, so a
// Library row and the app page's What's new share one GitHub request.
const recentRevisionKeys = new Map()
export function fetchRecentChanges({ manifestUrl, sinceCommit = null, token, limit = 5, cacheRevision = '' }) {
  const at = githubRefOf(manifestUrl)
  if (!at) return Promise.resolve(null)
  const base = `recent|${at.repo}|${at.ref}|${sinceCommit || ''}`
  const key = cacheRevision ? `${base}|${cacheRevision}` : (recentRevisionKeys.get(base) || base)
  if (cacheRevision) recentRevisionKeys.set(base, key)
  const full = () => readGithubOnce(key, async () => {
    const body = await readGithubJson(sinceCommit
      ? compareUrl(at.repo, sinceCommit, at.ref)
      : `https://api.github.com/repos/${at.repo}/commits?sha=${encodeURIComponent(at.ref)}&per_page=30`, token)
    if (!body) return null
    const commits = sinceCommit
      ? (Array.isArray(body.commits) ? [...body.commits].reverse() : [])
      : (Array.isArray(body) ? body : [])
    // A comparison can truncate its commit list. Only a complete response
    // provides the source tip's real date, not just the first change we show.
    const tip = sinceCommit && commits.length && Number(body?.total_commits) === commits.length ? commits[0] : null
    return { items: commitChanges(commits), sourceDate: commitDate(tip), historyUrl: `https://github.com/${at.repo}/commits/${at.ref}` }
  })
  return readGithubOnce(`${key}|${limit}`, () => full()
    .then(result => result && { ...result, items: result.items.slice(0, limit), more: result.items.length > limit }))
}

// { repo: "owner/repo", ref } for a manifest served from raw.githubusercontent.com.
export function githubRefOf(manifestUrl) {
  try {
    const url = new URL(manifestUrl)
    if (url.hostname !== 'raw.githubusercontent.com') return null
    const [owner, repo, ref] = url.pathname.split('/').filter(Boolean)
    return owner && repo && ref ? { repo: `${owner}/${repo}`, ref } : null
  } catch {
    return null
  }
}

// ── Private sharing ──────────────────────────────────────────────────────────
// Platform routes (see the private-sharing contract): the sharer's
// /api/private-shares and the invitee's /api/private-invites. Every call and
// every response shape the Store relies on lives in this block, so a platform
// shape change is adjusted here and nowhere else. Callers receive the small
// camelCase shapes below, never raw responses.
//
// Other Möbius servers do not have these routes yet. A list read answering
// FastAPI's generic 404/405 (no `code`) means "not on this Möbius", and the
// Store then hides Share privately and Invites entirely, as it already falls
// back when the update-batch routes are missing. A 404 or 409 that names a
// `code` (github_user_not_found, github_private_access_required) is a real
// answer from routes that exist.

// The platform answers `{detail, code}` (code beside a string detail) or
// FastAPI's `{detail: {code, message}}`; both read the same way here.
// `problems` carries publication_check_failed's list, whatever it is called.
export function privateSharingError(status, text, fallback = '') {
  let body = null
  try { body = text ? JSON.parse(text) : null } catch {}
  const detail = body && typeof body === 'object' && 'detail' in body ? body.detail : body
  const nested = detail && typeof detail === 'object' && !Array.isArray(detail) ? detail : {}
  const code = [body?.code, nested.code].find(value => typeof value === 'string' && value) || null
  const message = (typeof detail === 'string' && detail.trim())
    || (typeof nested.message === 'string' && nested.message.trim())
    || (typeof body?.message === 'string' && body.message.trim())
    || (!body && text && !/^\s*</.test(text) ? String(text).trim().slice(0, 300) : '')
    || fallback || `HTTP ${status}`
  const list = [body?.problems, nested.problems, nested.checklist, body?.checklist, nested.issues, body?.issues]
    .find(Array.isArray) || []
  const problems = list
    .filter(item => !(item && typeof item === 'object' && item.done === true))
    .map(item => (typeof item === 'string' ? item
      : [item?.label || item?.title, item?.message || item?.detail].filter(value => typeof value === 'string' && value).join(': ')))
    .filter(Boolean)
  const error = new Error(message)
  error.status = status
  error.code = code
  error.detail = detail
  error.problems = problems
  return error
}

// A list read that tells us this Möbius has no private-sharing routes.
// Only for GET list probes: a mutation's plain 404 ("App not found.") is an
// ordinary failure, not absence.
export function privateRoutesMissing(error) {
  return !!error && (error.status === 404 || error.status === 405 || error.malformed === true) && !error.code
}

async function privateSharingRequest(token, path, { method = 'GET', body, fallback } = {}) {
  const res = await fetch(path, {
    method,
    headers: {
      ...communityHeaders(token),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })
  if (!res.ok) throw privateSharingError(res.status, await res.text().catch(() => ''), fallback)
  if (res.status === 204) return null
  const text = await res.text().catch(() => '')
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    // An HTML page where JSON belongs: a server that routes /api/* to its app
    // shell rather than to these routes.
    const error = new Error(fallback || 'Unexpected answer from Möbius.')
    error.status = res.status
    error.malformed = true
    throw error
  }
}

const trimmed = value => (typeof value === 'string' ? value.trim() : '')
const PERSON_STATUSES = new Set(['invited', 'joined', 'expired'])
const SENT_INVITE_STATUSES = new Set([...PERSON_STATUSES, 'closed', 'unknown'])
const RECEIVED_ACCESS = new Set(['ok', 'removed', 'unknown'])

// GET /api/private-shares `github`: {connected, login, private_access}.
function privateGithub(raw) {
  return {
    connected: raw?.connected === true,
    login: trimmed(raw?.login),
    privateAccess: raw?.private_access === true,
  }
}

// Person: {login, avatar_url, status: invited|joined|expired, invited_at,
// expires_at (only while invited)}.
export function privatePerson(raw) {
  const login = trimmed(raw?.login)
  if (!login) return null
  return {
    login,
    avatarUrl: trimmed(raw.avatar_url),
    status: PERSON_STATUSES.has(raw.status) ? raw.status : 'invited',
    invitedAt: trimmed(raw.invited_at),
    expiresAt: trimmed(raw.expires_at),
  }
}

// Share: {app_id, app_name, repository, repository_url, sent_commit,
// source_commit, accepted_commit, has_unsent_changes, sent_at,
// people: [Person], people_available}. `people_available` is false when
// GitHub could not list them (then `people` is empty, not "nobody").
export function privateShare(raw) {
  if (raw?.app_id == null || raw.app_id === '') return null
  const people = (Array.isArray(raw.people) ? raw.people : []).map(privatePerson).filter(Boolean)
  const sentInvites = Array.isArray(raw.sent_invites)
    ? raw.sent_invites.flatMap(entry => {
        const person = privatePerson(entry)
        if (!person) return []
        return [{ ...person, status: SENT_INVITE_STATUSES.has(entry.status) ? entry.status : 'unknown' }]
      })
    : people.filter(person => person.status !== 'joined' || person.invitedAt)
  return {
    appId: String(raw.app_id),
    appName: trimmed(raw.app_name),
    repository: trimmed(raw.repository),
    repositoryUrl: trimmed(raw.repository_url),
    sentCommit: trimmed(raw.sent_commit),
    acceptedCommit: trimmed(raw.accepted_commit),
    hasUnsentChanges: raw.has_unsent_changes === true,
    sentAt: trimmed(raw.sent_at),
    people,
    sentInvites,
    peopleAvailable: raw.people_available !== false,
  }
}

// Invite: {id, repository, from: {login, avatar_url}, app_name, summary,
// invited_at, expired}.
export function privateInvite(raw) {
  if (raw?.id == null || raw.id === '') return null
  const repository = trimmed(raw.repository)
  return {
    id: String(raw.id),
    repository,
    from: { login: trimmed(raw.from?.login), avatarUrl: trimmed(raw.from?.avatar_url) },
    appName: trimmed(raw.app_name) || repository.split('/').pop() || 'Shared app',
    summary: trimmed(raw.summary),
    invitedAt: trimmed(raw.invited_at),
    expired: raw.expired === true,
  }
}

// One installed app whose source is a private GitHub repository:
// {app_id, repository, from_login, access: ok|removed|unknown}.
export function receivedPrivateApp(raw) {
  if (raw?.app_id == null || raw.app_id === '') return null
  return {
    appId: String(raw.app_id),
    repository: trimmed(raw.repository),
    fromLogin: trimmed(raw.from_login),
    access: RECEIVED_ACCESS.has(raw.access) ? raw.access : 'unknown',
  }
}

// One accepted share not installed yet, as the platform knows it (accepted
// here or on github.com): {repository, from_login, from_avatar_url, app_name,
// accepted_at, manifest_url, access}. Shaped like the entry Accept opens.
export function pendingPrivateInstall(raw) {
  const repository = trimmed(raw?.repository)
  if (!repository) return null
  let manifestUrl
  try { manifestUrl = validateManifestUrl(raw.manifest_url) } catch { return null }
  return {
    repository,
    manifestUrl,
    appName: trimmed(raw.app_name) || repository.split('/').pop() || 'Shared app',
    from: { login: trimmed(raw.from_login), avatarUrl: trimmed(raw.from_avatar_url) },
    acceptedAt: trimmed(raw.accepted_at),
    access: RECEIVED_ACCESS.has(raw.access) ? raw.access : 'unknown',
  }
}

// Reads resolve to `{ available: false }` only on a Möbius without the routes
// and throw on any other failure (a coded 409, 429, 502, or no answer), so a
// caller keeps the feature with what it last knew and can try again.
const UNAVAILABLE = Object.freeze({ available: false })

export async function loadPrivateShares(token) {
  try {
    const body = await privateSharingRequest(token, '/api/private-shares', { fallback: 'Private shares could not be loaded.' })
    if (!body || typeof body !== 'object' || !Array.isArray(body.shares)) return UNAVAILABLE
    return { available: true, github: privateGithub(body.github), shares: body.shares.map(privateShare).filter(Boolean) }
  } catch (error) {
    if (privateRoutesMissing(error)) return UNAVAILABLE
    if (error.code === 'github_private_access_required') {
      return { available: true, github: { connected: true, login: '', privateAccess: false }, shares: [] }
    }
    throw error
  }
}

export async function loadPrivateInvites(token) {
  try {
    const body = await privateSharingRequest(token, '/api/private-invites', { fallback: 'Invites could not be loaded.' })
    if (!body || typeof body !== 'object' || !Array.isArray(body.invites)) return UNAVAILABLE
    return { available: true, privateAccess: true, invites: body.invites.map(privateInvite).filter(Boolean) }
  } catch (error) {
    if (privateRoutesMissing(error)) return UNAVAILABLE
    if (error.code === 'github_private_access_required') return { available: true, privateAccess: false, invites: [] }
    throw error
  }
}

// Installed shared apps and accepted shares still waiting to be installed.
// The platform answers from its own records even when GitHub can't be asked
// (then `access` is "unknown"), so any thrown error here is a failed read and
// the caller keeps the list it last had.
export async function loadReceivedPrivateApps(token) {
  try {
    const body = await privateSharingRequest(token, '/api/private-invites/received', { fallback: 'Shared apps could not be checked.' })
    const rows = Array.isArray(body) ? body : Array.isArray(body?.apps) ? body.apps : null
    if (!rows) return UNAVAILABLE
    const pending = Array.isArray(body?.pending) ? body.pending : []
    return {
      available: true,
      apps: rows.map(receivedPrivateApp).filter(Boolean),
      pending: pending.map(pendingPrivateInstall).filter(Boolean),
    }
  } catch (error) {
    if (privateRoutesMissing(error)) return UNAVAILABLE
    throw error
  }
}

// First call creates the private repository; later calls send the app's
// current accepted version ("Send update"). Resolves to the Share.
export async function sharePrivately(token, appId, { repositoryName = '' } = {}) {
  const body = await privateSharingRequest(token, `/api/private-shares/${encodeURIComponent(appId)}`, {
    method: 'POST',
    body: repositoryName ? { repository_name: repositoryName } : {},
    fallback: 'This app could not be shared.',
  })
  return privateShare(body)
}

export async function invitePrivatePerson(token, appId, login) {
  const body = await privateSharingRequest(token, `/api/private-shares/${encodeURIComponent(appId)}/people`, {
    method: 'POST', body: { login }, fallback: 'That person could not be invited.',
  })
  return privatePerson(body)
}

// Cancels a pending invitation or removes someone who joined.
export async function removePrivatePerson(token, appId, login) {
  await privateSharingRequest(token, `/api/private-shares/${encodeURIComponent(appId)}/people/${encodeURIComponent(login)}`, {
    method: 'DELETE', fallback: 'That person could not be removed.',
  })
}

// Removes everyone; the private repository stays on the sharer's GitHub.
export async function stopPrivateShare(token, appId) {
  await privateSharingRequest(token, `/api/private-shares/${encodeURIComponent(appId)}`, {
    method: 'DELETE', fallback: 'Sharing could not be stopped.',
  })
}

// Accepting on GitHub is what lets this Möbius read the app; the Store then
// runs its ordinary access review and install with `manifestUrl`.
export async function acceptPrivateInvite(token, inviteId) {
  const body = await privateSharingRequest(token, `/api/private-invites/${encodeURIComponent(inviteId)}/accept`, {
    method: 'POST', fallback: 'This invite could not be accepted.',
  })
  const manifestUrl = validateManifestUrl(body?.manifest_url)
  return { repository: trimmed(body?.repository), manifestUrl }
}

export async function declinePrivateInvite(token, inviteId) {
  await privateSharingRequest(token, `/api/private-invites/${encodeURIComponent(inviteId)}/decline`, {
    method: 'POST', fallback: 'This invite could not be declined.',
  })
}

// Gives back access after accepting (Not now, or Leave).
export async function leavePrivateApp(token, repository) {
  await privateSharingRequest(token, '/api/private-invites/leave', {
    method: 'POST', body: { repository }, fallback: 'You could not leave this app.',
  })
}
