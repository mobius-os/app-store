// An app and this Möbius can disagree in two directions: the app wants
// something this Möbius does not have yet, or something Möbius has removed.
// Every install and update refusal is sorted here once, so each screen says the
// same thing and offers the one step that helps.

export const NEEDS_NEWER_MOBIUS = 'needs_newer_mobius'
export const APP_OUTDATED = 'app_outdated'

// The refusals of a Möbius that sends no code. Those are the very versions this
// has to work on, so these sentences stay even though no newer Möbius needs them.
const UNCODED = [
  [NEEDS_NEWER_MOBIUS, /^Unknown capability `|^This app requires capabilities this Möbius build does not provide:/],
  [APP_OUTDATED, /^Manifest permission `permissions\.[^`]+`.* has been removed[;.]/],
]

export function mismatchCode(code, message) {
  if (code === NEEDS_NEWER_MOBIUS || code === APP_OUTDATED) return code
  if (code) return null
  return UNCODED.find(([, said]) => said.test(message || ''))?.[0] || null
}

export const MISMATCH_TITLE = {
  [NEEDS_NEWER_MOBIUS]: 'Needs a newer Möbius',
  [APP_OUTDATED]: 'Not ready for your Möbius',
}

export const INSTALL_MISMATCH_TEXT = {
  [NEEDS_NEWER_MOBIUS]: 'This app uses something your Möbius doesn’t have yet. Update Möbius in Settings, under Updates, then add the app.',
  [APP_OUTDATED]: 'This app uses something Möbius has removed. Its maker needs to update it before you can add it.',
}

export const UPDATE_MISMATCH_TEXT = {
  [NEEDS_NEWER_MOBIUS]: 'The new version needs a newer Möbius.',
  [APP_OUTDATED]: 'The new version uses something Möbius has removed, so its maker needs to update it.',
}

// What the app adds to Möbius's own screens that `contract`, the declaration
// this Möbius accepted, left out: the titles the owner would have seen. Möbius
// drops a place it does not know instead of refusing the app. One that still
// shows somewhere is not missing.
export function missingAdditions(manifest, contract) {
  const declared = manifest?.contributes
  const accepted = contract?.contributes
  const titles = ['actions', 'components'].flatMap(kind => {
    const entries = Array.isArray(declared?.[kind]) ? declared[kind] : []
    return entries
      .filter(entry => Array.isArray(entry?.in) && entry.in.length && typeof entry.title === 'string' && entry.title.trim())
      .filter(entry => !accepted?.[kind]?.find(row => row?.id === entry.id)?.in?.length)
      .map(entry => entry.title.trim())
  })
  return [...new Set(titles)]
}

// The same for an app that is already installed. The listing describes the
// installed release only when their versions agree. An app added before Möbius
// learned about additions has none on record although Möbius knows them now
// (its row then carries `contributes`): a newer Möbius is not what it needs.
export function missingInstalledAdditions(manifest, app) {
  if (!app || !manifest || app.version !== manifest.version) return []
  if ('contributes' in app && !app.capability_contract?.contributes) return []
  return missingAdditions(manifest, app.capability_contract)
}

export function missingAdditionsText(titles) {
  const named = titles.map(title => `“${title}”`)
  const list = named.length > 1 ? `${named.slice(0, -1).join(', ')} and ${named.at(-1)}` : named[0]
  return `${list} ${named.length > 1 ? 'need' : 'needs'} a newer Möbius. Everything else works.`
}

// Settings › Updates. A Möbius that cannot open it directly would fall back to
// AI providers, so there the link lands on the nearest group above it.
export function mobiusUpdatesSection(runtimeFeatures) {
  return runtimeFeatures?.settingsUpdates ? 'updates' : 'customization'
}
