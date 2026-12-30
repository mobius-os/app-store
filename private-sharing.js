// Private sharing: the plain words and small decisions behind Library's
// Invites, an installed shared app's "Shared by" line, and the Share
// privately sheet. Pure functions over the shapes api.js returns; no I/O.

// GitHub repository invitations lapse after seven days.
export const INVITE_LIFETIME_DAYS = 7
const DAY_MS = 86_400_000

const stamp = value => {
  const time = Date.parse(value || '')
  return Number.isFinite(time) ? time : null
}

// "today", "yesterday", "3 days ago"; empty when the time is unknown.
export function inviteAgeText(invitedAt, now = Date.now()) {
  const at = stamp(invitedAt)
  if (at === null) return ''
  const days = Math.max(0, Math.floor((now - at) / DAY_MS))
  return days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
}

// One person in the Share privately sheet: their status line and the one
// action their row offers.
export function personRow(person, now = Date.now()) {
  if (person.status === 'joined') return { status: 'Joined', tone: 'ok', action: 'remove', label: 'Remove' }
  if (person.status === 'expired') return { status: 'Invite expired', tone: '', action: 'again', label: 'Invite again' }
  // The platform names the expiry; older answers only the invite time.
  const invited = stamp(person.invitedAt)
  const expires = stamp(person.expiresAt) ?? (invited === null ? null : invited + INVITE_LIFETIME_DAYS * DAY_MS)
  const left = expires === null ? null : Math.ceil((expires - now) / DAY_MS)
  const status = left === null ? 'Invited'
    : left <= 1 ? 'Invited · expires today'
      : `Invited · expires in ${left} days`
  return { status, tone: '', action: 'cancel', label: 'Cancel' }
}

// A GitHub username as typed: an optional leading @, surrounding spaces and
// a pasted profile URL are forgiven. Empty when it cannot be a username.
export function githubLogin(input) {
  let value = String(input || '').trim()
  const profile = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)\/?$/i.exec(value)
  if (profile) value = profile[1]
  value = value.replace(/^@/, '')
  return /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(value) ? value : ''
}

// The status line under one of your apps in Library › Your apps.
export function shareStatusLine(share) {
  if (!share) return 'Not published'
  const people = share.people.length
  if (!people) return 'Shared privately · nobody yet'
  return `Shared privately · ${people} ${people === 1 ? 'person' : 'people'}`
}

// What a failed share, invite or invite answer means for the owner, by the
// platform's error code. `settings` asks for a way to Settings › GitHub.
export function privateSharingProblem(error, { login = '' } = {}) {
  const code = error?.code || ''
  switch (code) {
    case 'github_private_access_required':
      return { message: 'Private sharing needs Möbius to reach your private GitHub repositories. Turn on private access in Settings › GitHub.', settings: true, problems: [] }
    case 'app_published_publicly':
      return { message: 'This app is already public in the Store, so anyone can install it. Share privately is for apps you haven’t published.', problems: [] }
    case 'no_accepted_commit':
      return { message: 'There’s no finished version of this app to share yet. Apply your changes first, then try again.', problems: [] }
    case 'publication_check_failed':
      return { message: 'This app can’t be shared until these are fixed:', problems: Array.isArray(error.problems) ? error.problems : [] }
    case 'github_user_not_found':
      return { message: login ? `There’s no GitHub account called @${login}.` : 'There’s no GitHub account with that username.', problems: [] }
    case 'cannot_invite_self':
      return { message: 'That’s your own GitHub account. Invite someone else.', problems: [] }
    case 'not_shared_yet':
    case 'share_not_found':
      return { message: 'This app isn’t shared yet. Try inviting again.', problems: [] }
    case 'github_reconnect_required':
      return { message: 'Your GitHub connection needs to be renewed. Reconnect it in Settings › GitHub.', settings: true, problems: [] }
    case 'github_account_changed':
      // Möbius says which it was: another account than the share's own, or one switched after the owner confirmed.
      return { message: error.message || 'A different GitHub account is connected now. Check it in Settings › GitHub.', settings: true, problems: [] }
    case 'repository_unavailable':
      return { message: 'The private copy of this app on your GitHub can’t be reached. It may have been deleted or renamed.', problems: [] }
    case 'github_invite_refused':
      return { message: login ? `GitHub wouldn’t invite @${login}. Check the username and try again.` : 'GitHub wouldn’t send that invite.', problems: [] }
    case 'invite_not_found':
      return { message: 'That invite is no longer open.', problems: [] }
    case 'invite_expired':
      return { message: 'This invite expired. Ask the sender to invite you again.', problems: [] }
    case 'app_not_found':
      return { message: 'This app isn’t installed any more.', problems: [] }
    case 'github_rate_limited':
      return { message: 'GitHub is busy right now. Try again in a minute.', problems: [] }
    case 'github_request_failed':
    case 'github_unavailable':
      return { message: 'GitHub didn’t answer. Try again in a moment.', problems: [] }
    default:
      return { message: error?.message || 'Something went wrong. Try again.', problems: [] }
  }
}

// Accepted shares the owner has not installed yet. The platform's list is the
// record (it covers apps accepted on github.com, or whose accept answer never
// arrived); `justAccepted` bridges an accept this session until the platform
// lists it. Installed ones, ones left, and ones whose access is gone drop out.
export function acceptedNotInstalled(pending = [], receivedApps = [], justAccepted = []) {
  const key = repository => String(repository || '').toLowerCase()
  const installed = new Set(receivedApps.map(app => key(app.repository)).filter(Boolean))
  const seen = new Set()
  return [...(Array.isArray(pending) ? pending : []), ...(Array.isArray(justAccepted) ? justAccepted : [])]
    .filter(entry => {
      if (!entry || typeof entry.repository !== 'string' || !entry.repository
        || typeof entry.manifestUrl !== 'string' || !entry.manifestUrl || entry.access === 'removed') return false
      const id = key(entry.repository)
      if (installed.has(id) || seen.has(id)) return false
      seen.add(id)
      return true
    })
}

// The Library tab's quiet dot: an invite you can still accept, or an
// accepted app waiting to be installed. Expired invites never raise it.
export function invitesWaiting(invites, pendingInstalls = []) {
  return (invites || []).filter(invite => !invite.expired).length + (pendingInstalls || []).length
}

// "Shared by @maya-dev" for an installed shared app, by installed app id.
export function sharedByIndex(receivedApps) {
  return new Map((receivedApps || []).map(app => [String(app.appId), app]))
}

export function sharedByText(shared) {
  return shared?.fromLogin ? `Shared by @${shared.fromLogin}` : shared ? 'Shared privately' : ''
}
