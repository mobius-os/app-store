// Human-facing release label for diagnostics. The Store's self-update banner
// uses verified source provenance, not this value, to decide availability.
export const STORE_VERSION = '1.30.2'
export const STORE_SELF = {
  manifest_url: 'https://raw.githubusercontent.com/mobius-os/app-store/main/mobius.json',
  raw_base: 'https://raw.githubusercontent.com/mobius-os/app-store/main/',
}

// Which free licenses publishing offers, their names and their order
// (recommended first) are the platform's: its listing review returns them as
// `license_options`. The Store adds only a plain-language meaning per SPDX id;
// a license it has no words for yet shows by name alone.
export const LICENSE_SUMMARIES = Object.freeze({
  MIT: 'Anyone can use, change and share your app, even commercially, as long as your name stays on it.',
  'Apache-2.0': 'Just as open as MIT, and also promises people can use any patents in your app.',
  'GPL-3.0-or-later': 'Anyone can use and change it, but anything they share built from it must stay open under the same license.',
})

// What a Möbius that requires a license but predates `license_options`
// accepts. Remove once every supported platform sends the list.
export const FALLBACK_LICENSE_OPTIONS = Object.freeze([
  Object.freeze({ spdx: 'MIT', name: 'MIT License' }),
  Object.freeze({ spdx: 'Apache-2.0', name: 'Apache License 2.0' }),
  Object.freeze({ spdx: 'GPL-3.0-or-later', name: 'GNU GPL v3.0 or later' }),
])

// The platform's Store listing contract, in UTF-8 bytes as the publisher
// checks it. Catalog text is bounded here, never at a display width: cards and
// banners shorten it when they render, and the detail view shows it whole.
export const LISTING_LIMITS = Object.freeze({
  taglineBytes: 120,
  descriptionBytes: 4000,
  altBytes: 300,
  captionBytes: 120,
  screenshots: 5,
})

// Hosts we recognize as common public manifest sources. The paste-a-URL
// flow silently trusts these; anything else triggers a soft warning in
// the install confirm modal. This is UX-only — the backend's SSRF
// defenses are the actual security boundary.
export const TRUSTED_HOSTS = new Set([
  'raw.githubusercontent.com',
  'www.mobius.you',
  'codeberg.org',
  'git.sr.ht',
  'gitlab.com',
])


// Human-language explanations for the permission strings. `tag` is the
// 1-word badge that sits next to each row's title; `summary` is the
// short user-facing prose; `hint` is the muted helper line that spells
// out the practical consequence the user is actually granting.
export const PERM_EXPLAIN = {
  chat_log_access: {
    none: {
      tag: 'None',
      summary: 'Cannot read your chat history.',
      hint: 'The app cannot use the chat-history API.',
    },
    summary: {
      tag: 'Redacted',
      summary: 'Reads a redacted view of your chats.',
      hint: 'Conversation text can be read, but tool calls, hidden reasoning, attachments, file paths, and detected secrets are removed by the platform.',
    },
    full: {
      tag: 'Full requested',
      summary: 'Requests full chat-history access.',
      hint: 'Möbius currently serves only the redacted view; unredacted access is reserved and not yet enabled.',
    },
    unknown: {
      tag: 'Unsupported',
      summary: 'Requests an unrecognized chat-history access level.',
      hint: 'This manifest is invalid and cannot be installed until its publisher uses a supported access level.',
    },
  },
  system_prompt: {
    true: {
      tag: 'Every chat',
      summary: 'Adds instructions the agent follows in every chat.',
      hint: 'These app-provided instructions become part of the agent’s system prompt while the app is live. Install or removal applies on the next turn.',
    },
  },
  skills: {
    true: {
      tag: 'Shared',
      summary: 'Adds reusable instructions to the shared skills library.',
      hint: 'The agent can load these guides for relevant work while the app is active. Uninstall deactivates app-owned copies without discarding user edits.',
    },
  },
  embeds_agent: {
    true: {
      tag: 'In app',
      summary: 'Includes an agent experience inside this app.',
      hint: 'The app can start and continue agent chats through its own interface.',
    },
  },
  cross_app_access: {
    none: {
      tag: 'None',
      summary: 'Cannot read or write other apps\' data.',
      hint: 'Keeps this app entirely sandboxed — it only sees its own files.',
    },
    read: {
      tag: 'Read',
      summary: 'Reads other apps\' stored data.',
      hint: 'Can browse files written by your other mini-apps, but cannot change them.',
    },
    write: {
      tag: 'Read + write',
      summary: 'Reads and writes other apps\' stored data.',
      hint: 'Can edit, add, or delete files belonging to your other mini-apps.',
    },
  },
  manage_apps: {
    true: {
      tag: 'Manages apps',
      summary: 'Can install and uninstall apps on your behalf.',
      hint: 'Lets the app call Install and Uninstall directly — grant only to apps you trust to manage your install set (e.g. the App Store itself).',
    },
    false: {
      tag: 'No',
      summary: 'Cannot install or uninstall apps.',
      hint: 'This app cannot add or remove apps from your install set.',
    },
  },
  share_with_apps: {
    none: {
      tag: 'Private',
      summary: 'Other apps cannot access this app\'s data.',
      hint: 'Anything this app stores stays inside this app.',
    },
    read: {
      tag: 'Readable',
      summary: 'Other apps can read this app\'s data.',
      hint: 'Other mini-apps you install can see this app\'s files but cannot modify them.',
    },
    write: {
      tag: 'Read + write',
      summary: 'Other apps can read and write this app\'s data.',
      hint: 'Other mini-apps can change or delete files this app stores.',
    },
  },
}

// One discovery taxonomy for the Apps and Games tabs. `id` is the stable value
// a creator writes in `mobius.json` `store.category`; `kind` picks the tab;
// `color` is the category's icon hue, shown Google Play style as a colored
// glyph on a soft tint of itself. Titles and copy may change freely, ids never.
// The Store's server keeps this list and sends it with every page of apps. Until
// the first page arrives the Store shows the last list it got, or this one.
export let STORE_CATEGORIES = Object.freeze([
  { id: 'productivity', kind: 'apps', title: 'Productivity', color: '#3b82f6' },
  { id: 'everyday', kind: 'apps', title: 'Everyday', color: '#16a34a' },
  { id: 'create', kind: 'apps', title: 'Create', color: '#db2777' },
  { id: 'explore', kind: 'apps', title: 'Learn & explore', color: '#d97706' },
  { id: 'money', kind: 'apps', title: 'Money & work', color: '#0d9488' },
  { id: 'news', kind: 'apps', title: 'News & social', color: '#ea580c' },
  { id: 'agent', kind: 'apps', title: 'Agent tools', color: '#65a30d' },
  // Categories below stay out of browsing until an app is filed under one;
  // creators can pick them when they publish.
  { id: 'health', kind: 'apps', title: 'Health & fitness', color: '#ef4444' },
  { id: 'photo', kind: 'apps', title: 'Photo & video', color: '#8b5cf6' },
  { id: 'audio', kind: 'apps', title: 'Music & audio', color: '#ec4899' },
  { id: 'travel', kind: 'apps', title: 'Travel & places', color: '#0ea5e9' },
  { id: 'home', kind: 'apps', title: 'Home & family', color: '#f59e0b' },
  { id: 'shopping', kind: 'apps', title: 'Shopping', color: '#14b8a6' },
  { id: 'utilities', kind: 'apps', title: 'Utilities', color: '#64748b' },
  { id: 'developer', kind: 'apps', title: 'Build & run Möbius', color: '#7c5cf0' },
  { id: 'action', kind: 'games', title: 'Action', color: '#e11d48' },
  { id: 'puzzle', kind: 'games', title: 'Puzzle & brain', color: '#ca8a04' },
  { id: 'worlds', kind: 'games', title: 'Worlds', color: '#0891b2' },
  { id: 'music', kind: 'games', title: 'Music', color: '#c026d3' },
  { id: 'strategy', kind: 'games', title: 'Strategy', color: '#2563eb' },
  { id: 'racing', kind: 'games', title: 'Racing', color: '#f97316' },
  { id: 'sports', kind: 'games', title: 'Sports', color: '#16a34a' },
  { id: 'board', kind: 'games', title: 'Cards & board', color: '#b45309' },
  { id: 'adventure', kind: 'games', title: 'Adventure', color: '#0d9488' },
  { id: 'word', kind: 'games', title: 'Word', color: '#7c3aed' },
  { id: 'party', kind: 'games', title: 'Party & casual', color: '#db2777' },
])
const SAVED_CATEGORIES_KEY = 'store:categories:v1'
export function setStoreCategories(list) {
  if (!Array.isArray(list)) return
  const known = list.filter((category) => (
    /^[a-z][a-z0-9-]{0,39}$/.test(category?.id) && ['apps', 'games'].includes(category.kind)
    && typeof category.title === 'string' && /^#[0-9a-f]{6}$/.test(category.color)
  ))
  if (!known.length) return
  STORE_CATEGORIES = Object.freeze(known)
  try { window.localStorage.setItem(SAVED_CATEGORIES_KEY, JSON.stringify(known)) } catch {}
}
try { setStoreCategories(JSON.parse(window.localStorage.getItem(SAVED_CATEGORIES_KEY))) } catch {}

export const EDITORIAL_COLLECTIONS = [
  { id: 'trending', title: 'Trending this week' },
  { id: 'most-downloaded', title: 'Most downloaded' },
  { id: 'picks', title: 'Our picks' },
  { id: 'top-rated', title: 'Top rated' },
  { id: 'updated', title: 'Recently updated' },
  { id: 'arrivals', title: 'New arrivals' },
  { id: 'uncategorized', title: 'More apps' },
]
