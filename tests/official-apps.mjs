// Möbius's own apps as the Store's registry lists them, for the tests.
import { communityCatalogItems } from '../domain.js'

export function officialRow({ id, name = id, category = 'productivity', repository = `mobius-os/app-${id}`, store, ...manifest }) {
  const commit = 'a'.repeat(40)
  const raw = `https://raw.githubusercontent.com/${repository}/${commit}/`
  return {
    id: `app_${id}`,
    repository,
    repository_url: `https://github.com/${repository}`,
    publisher: { kind: 'github', login: 'mobius-os' },
    manifest: {
      id, name, version: '1.0.0', description: `${name} for Möbius.`, author: 'mobius-os', license: 'MIT', icon: 'icon.png',
      ...manifest,
      store: {
        tagline: `${name} tagline.`, description: `${name} for Möbius.`, category, featured: false,
        screenshots: [{ src: 'static/store/screen.webp', alt: `${name} on a phone` }],
        ...store,
      },
    },
    latest_revision: { id: `rev_${id}`, commit_sha: commit, manifest_url: `${raw}mobius.json`, raw_base: raw, created_at: '2026-12-24T10:00:00+00:00' },
    created_at: '2026-12-24T10:00:00+00:00',
    updated_at: '2026-12-24T10:00:00+00:00',
  }
}

const hero = id => ({ hero: `static/store/${id}-hero.webp` })
export const OFFICIAL_ROWS = [
  { id: 'voice', name: 'Voice', category: 'everyday', store: hero('voice') },
  { id: 'connect', name: 'Connect', category: 'developer', store: hero('connect') },
  { id: 'maps', name: 'Maps', category: 'travel', store: hero('maps'), previous_id: 'mapbook' },
  { id: 'beat-machine', name: 'Beat Machine', category: 'audio', store: hero('beat-machine') },
  {
    id: 'memory', name: 'Memory', store: {
      setup: {
        required: true, scope: 'system', section: 'background-agents', label: 'Background agent',
        description: 'Choose a background model.', action: 'Open background agents',
      },
    },
  },
  {
    id: 'contribute', name: 'Contribute', category: 'developer', embeds_agent: true, store: {
      setup: { required: true, scope: 'app', label: 'GitHub', description: 'Connect GitHub.', action: 'Set up in Contribute' },
    },
  },
  { id: 'integrations', name: 'Integrations', category: 'developer' },
  { id: 'reflection', name: 'Reflection', category: 'developer' },
  { id: 'pages', name: 'Pages', category: 'create' },
  { id: 'news', name: 'News', category: 'news' },
  { id: 'notes', name: 'Notes' },
  { id: 'tasks', name: 'Tasks' },
  { id: 'skills', name: 'Skills' },
  { id: 'workout', name: 'Workout', category: 'health', previous_id: 'gym' },
  { id: 'kanban', name: 'Kanban', package_id: 'urn:uuid:5a1ea2de-5e0f-4bc5-93bb-7c86a2ba0c55' },
  { id: 'social', name: 'Social', category: 'news', previous_id: 'common', package_id: 'urn:uuid:33fae9ec-b2fb-4351-8a4e-85bcc362b546' },
  { id: 'cuberun', name: 'CubeRun', category: 'action' },
].map(officialRow)

export const officialItems = (rows = OFFICIAL_ROWS) => communityCatalogItems({ items: rows })
export const officialManifest = id => OFFICIAL_ROWS.find(row => row.manifest.id === id).manifest

// The Store's one request for its own apps, told apart from the pages it browses.
export const isOfficialRead = path => path.startsWith('/api/community/apps?')
  && new URLSearchParams(path.split('?')[1]).get('q') === 'mobius-os'

// The copy a device keeps from an earlier visit.
export const SAVED_OFFICIAL_APPS = { 'store:official-apps:v1': JSON.stringify(officialItems()) }
