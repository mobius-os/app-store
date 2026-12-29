/* Library › Shared: private app invitations received and sent, and the
   install sheet an accepted invite opens. */
import { ArrowRotateCw, Check, ChevronDown, ChevronRight, Lock, TriangleExclamationErrorWarning } from '@openai/apps-sdk-ui/components/Icon'
import { useEffect, useRef, useState } from 'react'
import { proxyUrl } from '../api.js'
import { checkedInstallDigest } from '../domain.js'
import { inviteAgeText, privateSharingProblem } from '../private-sharing.js'
import { CapabilityContract } from './CapabilityContract.jsx'
import { IconBox, installedIconUrl } from './IconBox.jsx'
import { useSheetFocus } from './sheetFocus.js'

// The Store's quiet "Action ›" link.
export function Go({ label, onClick, disabled = false, ariaLabel }) {
  return (
    <button type="button" className="st-lib-go" onClick={onClick} disabled={disabled} aria-label={ariaLabel}>
      {label}<ChevronRight width={16} height={16} aria-hidden="true" />
    </button>
  )
}

// Avatars come through the Store's authenticated proxy (the app frame may
// not load GitHub images directly), once per address for the session. A
// failed read leaves the initial showing.
const avatarReads = new Map()
function readAvatar(url, token) {
  if (!avatarReads.has(url)) {
    avatarReads.set(url, fetch(proxyUrl(url, { width: 72 }), { headers: { Authorization: `Bearer ${token}` } })
      .then(res => (res.ok ? res.blob() : null))
      .then(blob => (blob && blob.size && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : null))
      .catch(() => null))
  }
  return avatarReads.get(url)
}

// A GitHub person: their initial, with their avatar over it when it loads.
export function PersonAvatar({ login, avatarUrl, token, className = 'st-pv-avatar' }) {
  const [src, setSrc] = useState(null)
  useEffect(() => {
    if (!avatarUrl || !token) return undefined
    let live = true
    readAvatar(avatarUrl, token).then(url => { if (live) setSrc(url) })
    return () => { live = false }
  }, [avatarUrl, token])
  return (
    <span className={className} aria-hidden="true">
      <span>{String(login || '?').slice(0, 1).toUpperCase()}</span>
      {src ? <img src={src} alt="" onError={(event) => { event.currentTarget.hidden = true }} /> : null}
    </span>
  )
}

// The install sheet's picture: the app's initial, with the sharer's avatar on
// its corner.
function InviteIcon({ name, from, token }) {
  return (
    <span className="st-pv-icon" aria-hidden="true">
      {String(name || '?').slice(0, 1).toUpperCase()}
      <PersonAvatar login={from?.login} avatarUrl={from?.avatarUrl} token={token} className="st-pv-icon-badge" />
    </span>
  )
}

// Both directions on one page: what people shared with you, then what you
// shared. A side with nothing to show or say is left out.
export function PrivateInvitesPanel({ sentShares, onRefreshSent, installed = [], onManageShare = null, checkingReceived = false, ...received }) {
  const { invites, pendingInstalls, privateAccess, error, onRetry, onOpenGithubSettings, token } = received
  const canRead = !!sentShares
  const awaitingAccess = sentShares?.available === true && !sentShares.github?.privateAccess
  const reads = useRef({})
  reads.current = { sent: onRefreshSent, received: privateAccess ? null : onRetry }
  useEffect(() => { if (canRead) void reads.current.sent?.() }, [canRead])
  // Without private access the owner leaves for Settings › GitHub; coming
  // back re-reads both sides, so the notice clears once access is on. Möbius
  // refuses those reads without calling GitHub, so no throttle.
  const lacksAccess = awaitingAccess || !privateAccess
  useEffect(() => {
    if (!lacksAccess) return undefined
    const onReturn = () => {
      if (document.visibilityState === 'hidden') return
      void reads.current.sent?.()
      void reads.current.received?.()
    }
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => {
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [lacksAccess])

  const showReceived = !checkingReceived && (!privateAccess || !!error || invites.length > 0 || pendingInstalls.length > 0)
  const groups = sentByApp(sentShares?.items || [])
  const incomplete = !!sentShares?.items.some(share => !share.peopleAvailable)
  // Missing access is said once: by the received side when it lacks it too.
  const sentNeedsAccess = awaitingAccess && privateAccess
  // What you shared waits for what was shared with you, which sits above it.
  const showSent = !checkingReceived && !!sentShares && (groups.length > 0 || !!sentShares.error || sentNeedsAccess)
  const checking = checkingReceived || (!!sentShares && sentShares.available === null && !sentShares.error)
  return (
    <div className="st-pv-invites">
      {showReceived ? (
        <section aria-labelledby="st-pv-received">
          <h2 id="st-pv-received" className="st-pv-heading">Shared with you</h2>
          <ReceivedInvites {...received} />
        </section>
      ) : null}
      {showSent ? (
        <section aria-labelledby="st-pv-sent">
          <SentInvites shares={sentShares} groups={groups} incomplete={incomplete} needsAccess={sentNeedsAccess}
            onRefresh={onRefreshSent} installed={installed} onManage={onManageShare}
            onOpenGithubSettings={onOpenGithubSettings} token={token} />
        </section>
      ) : null}
      {showReceived || showSent ? null : checking ? (
        <p className="st-pv-none" role="status">Checking shared apps…</p>
      ) : (
        <p className="st-pv-none">Nothing shared yet. Apps you share privately, and apps people share with you, show up here.</p>
      )}
    </div>
  )
}

const SENT_STATUS = {
  invited: 'Pending',
  joined: 'Accepted',
  expired: 'Expired',
  closed: 'No longer pending',
  unknown: 'Status unavailable',
}

// Everyone an app was sent to, and anyone else who has it: a person added on
// github.com has access without an invite Möbius sent.
function sharePeople({ sentInvites, people }) {
  const invited = new Set(sentInvites.map(person => person.login.toLowerCase()))
  return [...sentInvites, ...people.filter(person => !invited.has(person.login.toLowerCase()))]
}

// One entry per app you share. The app and the person invited last come
// first; an app shared with nobody yet stays, so it can still be managed.
function sentByApp(shares) {
  return shares
    .map(share => ({
      share,
      people: sharePeople(share).sort((a, b) => b.invitedAt.localeCompare(a.invitedAt)),
    }))
    .sort((a, b) => lastSent(b).localeCompare(lastSent(a)))
}

const lastSent = ({ share, people }) => people[0]?.invitedAt || share.sentAt

// The closed row's answer. A count is only true when GitHub could say who
// joined.
function sentSummary(share, people) {
  if (!share.peopleAvailable) return SENT_STATUS.unknown
  if (!people.length) return 'Nobody yet'
  return `${people.filter(person => person.status === 'joined').length} of ${people.length} accepted`
}

function sentStatus(invite) {
  const age = invite.status === 'invited' ? inviteAgeText(invite.invitedAt) : ''
  return `${SENT_STATUS[invite.status]}${age ? ` · sent ${age}` : ''}`
}

// The first few people's pictures, overlapping, then how many more.
const STACKED_PEOPLE = 3
function PeopleStack({ people, token }) {
  const more = people.length - STACKED_PEOPLE
  return (
    <span className="st-pv-stack" aria-hidden="true">
      {people.slice(0, STACKED_PEOPLE).map(person =>
        <PersonAvatar key={person.login} login={person.login} avatarUrl={person.avatarUrl} token={token} />)}
      {more > 0 ? <span className="st-pv-avatar">+{more}</span> : null}
    </span>
  )
}

// One app you share, on one line. It opens to name each person and their
// status, with the way to change who has it.
function SentApp({ share, people, app, onManage, token }) {
  const [open, setOpen] = useState(false)
  const panelId = `st-pv-people-${share.appId}`
  return (
    <div role="listitem">
      <button type="button" className="st-pv-sentapp" aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(value => !value)}>
        <IconBox item={{ name: share.appName, installed_icon_url: installedIconUrl(app) }} token={token} />
        <span className="st-pv-copy">
          <span className="st-lib-need-name">{share.appName}</span>
          <span className="st-lib-need-reason">{sentSummary(share, people)}</span>
        </span>
        <PeopleStack people={people} token={token} />
        <ChevronDown className="st-pv-chevron" width={18} height={18} aria-hidden="true" />
      </button>
      {open ? (
        <div className="st-pv-sentopen" id={panelId}>
          {people.length ? (
            <ul className="st-pv-sentpeople" aria-label={`People invited to ${share.appName}`}>
              {people.map(invite => (
                <li className="st-pv-sentperson" key={invite.login}>
                  <PersonAvatar login={invite.login} avatarUrl={invite.avatarUrl} token={token} />
                  <span className="st-pv-who">
                    <strong>@{invite.login}</strong>
                    <span className="st-pv-status">
                      {invite.status === 'joined' ? <Check width={14} height={14} aria-hidden="true" /> : null}{sentStatus(invite)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {people.some(person => person.status === 'closed') ? (
            <p className="st-pv-note">GitHub doesn’t say why an invitation closed, so “No longer pending” doesn’t mean it was declined.</p>
          ) : null}
          {app && onManage ? <Go label="Manage" onClick={() => onManage(app)} ariaLabel={`Manage who has ${share.appName}`} /> : null}
        </div>
      ) : null}
    </div>
  )
}

function SentInvites({ shares, groups, incomplete, needsAccess, onRefresh, installed, onManage, onOpenGithubSettings, token }) {
  return (
    <>
      <div className="st-pv-headrow">
        <h2 id="st-pv-sent" className="st-pv-heading">Shared by you</h2>
        <button type="button" className="st-pv-refresh" aria-label="Refresh" title="Refresh" aria-busy={shares.loading || undefined}
          disabled={shares.loading} onClick={onRefresh}><ArrowRotateCw width={18} height={18} aria-hidden="true" /></button>
      </div>
      {shares.error ? (
        <div className="st-notice is-warning" role="status">{shares.error}{groups.length ? ' Showing last known statuses.' : ''}</div>
      ) : needsAccess ? (
        <div className="st-lib-notice st-pv-notice" role="status">
          <Lock width={18} height={18} aria-hidden="true" />
          <span className="st-lib-notice-copy">
            <strong>Connect GitHub with private access</strong>
            <span>Private access is needed to check who has accepted your invitations.</span>
          </span>
          <Go label="Open GitHub settings" onClick={onOpenGithubSettings} />
        </div>
      ) : incomplete ? (
        <p className="st-pv-summary" role="status">Some invitation statuses couldn’t be checked on GitHub.</p>
      ) : null}
      {groups.length ? (
        <div className="st-pv-groups" role="list" aria-label="Sent invitations">
          {groups.map(({ share, people }) => (
            <SentApp key={share.appId} share={share} people={people} token={token} onManage={onManage}
              app={installed.find(item => String(item.id) === share.appId)} />
          ))}
        </div>
      ) : null}
    </>
  )
}

function ReceivedInvites({
  invites, pendingInstalls, privateAccess, busyId, onAccept, onDecline, onGet, onLeave, onOpenGithubSettings, token,
  error = null, onRetry = null,
}) {
  // A failed read keeps whatever was last listed, with a way to try again
  // and, when the GitHub connection is the problem, a way to fix it.
  const problem = error ? privateSharingProblem(error) : null
  // The first thing to act on is the screen's one primary button; the others
  // look the same, so two invites never seem to offer different answers.
  let primaryUsed = false
  const actClass = () => {
    const name = `st-btn st-pv-act${primaryUsed ? '' : ' st-btn-primary'}`
    primaryUsed = true
    return name
  }
  const rows = [
    ...pendingInstalls.map(entry => {
      const busy = busyId === entry.repository
      return (
        <div className="st-pv-row" role="listitem" key={`accepted:${entry.repository}`} data-private-accepted={entry.repository}>
          <PersonAvatar login={entry.from?.login} avatarUrl={entry.from?.avatarUrl} token={token} className="st-pv-avatar is-sender" />
          <span className="st-pv-copy">
            <span className="st-lib-need-name">{entry.appName}</span>
            <span className="st-lib-need-reason">From @{entry.from?.login} · accepted</span>
            <span className="st-pv-summary">Not installed yet.</span>
          </span>
          <span className="st-pv-actions">
            <button type="button" className={actClass()} disabled={!!busyId} onClick={() => onGet(entry)}
              aria-label={`Get ${entry.appName}`}>Get</button>
            <button type="button" className="st-btn st-btn-ghost" disabled={!!busyId} onClick={() => onLeave(entry)}
              aria-label={`Leave ${entry.appName}`}>{busy ? 'Leaving…' : 'Leave'}</button>
          </span>
        </div>
      )
    }),
    ...invites.map(invite => {
      const busy = busyId === invite.id
      const from = invite.from?.login ? `@${invite.from.login}` : 'someone'
      if (invite.expired) {
        return (
          <div className="st-pv-row is-expired" role="listitem" key={invite.id} data-private-invite={invite.id}>
            <PersonAvatar login={invite.from?.login} avatarUrl={invite.from?.avatarUrl} token={token} className="st-pv-avatar is-sender" />
            <span className="st-pv-copy">
              <span className="st-lib-need-name">{invite.appName}</span>
              <span className="st-lib-need-reason st-pv-warn">From {from} · expired</span>
              <span className="st-pv-summary">Invites last 7 days. Ask {from} to invite you again.</span>
            </span>
            <span className="st-pv-actions">
              <button type="button" className="st-btn st-btn-ghost" disabled={!!busyId} onClick={() => onDecline(invite)}
                aria-label={`Dismiss ${invite.appName}`}>{busy ? 'Dismissing…' : 'Dismiss'}</button>
            </span>
          </div>
        )
      }
      const age = inviteAgeText(invite.invitedAt)
      return (
        <div className="st-pv-row" role="listitem" key={invite.id} data-private-invite={invite.id}>
          <PersonAvatar login={invite.from?.login} avatarUrl={invite.from?.avatarUrl} token={token} className="st-pv-avatar is-sender" />
          <span className="st-pv-copy">
            <span className="st-lib-need-name">{invite.appName}</span>
            <span className="st-lib-need-reason">From {from}{age ? ` · ${age}` : ''}</span>
            {invite.summary ? <span className="st-pv-summary">{invite.summary}</span> : null}
          </span>
          <span className="st-pv-actions">
            <button type="button" className={actClass()} disabled={!!busyId} onClick={() => onAccept(invite)}
              aria-label={`Accept ${invite.appName}`}>{busy ? 'Accepting…' : 'Accept'}</button>
            <button type="button" className="st-btn st-btn-ghost" disabled={!!busyId} onClick={() => onDecline(invite)}
              aria-label={`Decline ${invite.appName}`}>Decline</button>
          </span>
        </div>
      )
    }),
  ]
  return (
    <>
      {!privateAccess ? (
        <div className="st-lib-notice st-pv-notice" role="status">
          <Lock width={18} height={18} aria-hidden="true" />
          <span className="st-lib-notice-copy">
            <strong>Turn on private GitHub access to see invites</strong>
            <span>Apps shared with you live in private GitHub repositories. Möbius can read them once you allow private access.</span>
          </span>
          <Go label="Open GitHub settings" onClick={onOpenGithubSettings} />
        </div>
      ) : null}
      {problem ? (
        <div className="st-lib-notice st-pv-notice" role="alert">
          <TriangleExclamationErrorWarning width={18} height={18} aria-hidden="true" />
          <span className="st-lib-notice-copy">
            <strong>Couldn’t load invites</strong>
            <span>{problem.message}</span>
          </span>
          <span className="st-pv-notice-actions">
            {onRetry ? <Go label="Try again" onClick={onRetry} /> : null}
            {problem.settings ? <Go label="Open GitHub settings" onClick={onOpenGithubSettings} /> : null}
          </span>
        </div>
      ) : null}
      {rows.length ? (
        <div className="st-pv-list" role="list" aria-label="Invites">{rows}</div>
      ) : null}
    </>
  )
}

// After Accept: the Store's usual access list, then Get. Not now gives the
// access back on GitHub. Closing the sheet keeps the accepted app in Invites.
export function InviteInstallSheet({ entry, review, busy, error, onGet, onLeave, onClose, onRetryReview, token }) {
  const sheetRef = useRef(null)
  const closeRef = useRef(null)
  useSheetFocus({ sheetRef, initialRef: closeRef, onClose, busy })
  const preview = review?.preview
  const name = preview?.manifest?.name || entry.appName
  const version = preview?.manifest?.version
  const from = entry.from?.login ? `@${entry.from.login}` : 'its owner'
  const ready = !!checkedInstallDigest(review)
  return (
    <div className="st-scrim" onClick={busy ? null : onClose} role="dialog" aria-modal="true" aria-labelledby="st-pv-install-title">
      <div className="st-sheet st-pv-sheet" ref={sheetRef} onClick={event => event.stopPropagation()}>
        <div className="st-pv-sheet-top">
          <button type="button" className="st-see" ref={closeRef} onClick={onClose} disabled={busy}>Close</button>
        </div>
        <div className="st-pv-sheet-head">
          <InviteIcon name={name} from={entry.from} token={token} />
          <div>
            <h3 className="st-sheet-title" id="st-pv-install-title">{name}</h3>
            <div className="st-pv-muted">Shared privately by {from}</div>
            <span className="st-pv-pill"><Lock width={12} height={12} aria-hidden="true" />Private{version ? ` · version ${version}` : ''}</span>
          </div>
        </div>
        <div className="st-pv-label">This app can</div>
        <CapabilityContract review={review} onRetry={onRetryReview} />
        <p className="st-pv-note">You’ll get {from}’s updates in Library › Updates, and you review each one before it installs.</p>
        {error ? <div className="st-notice is-warning" role="alert">{error}</div> : null}
        <button type="button" className="st-btn st-btn-primary st-pv-block" disabled={!ready || busy} onClick={onGet}>
          {busy === 'install' ? 'Installing…' : 'Get'}
        </button>
        <div className="st-pv-center">
          <Go label={busy === 'leave' ? 'Leaving…' : 'Not now — leave this app'} disabled={!!busy} onClick={onLeave} />
        </div>
      </div>
    </div>
  )
}

// On an installed shared app's Library page, once the sharer removed this
// owner or stopped sharing.
export function SharedAccessRemoved({ shared, onUninstall }) {
  const who = shared?.fromLogin ? `@${shared.fromLogin}` : 'The owner'
  return (
    <div className="st-lib-notice st-pv-removed" role="status">
      <Lock width={18} height={18} aria-hidden="true" />
      <span className="st-lib-notice-copy">
        <strong>{who} stopped sharing this app.</strong>
        <span>It keeps working, with all your data, but it won’t get updates any more.</span>
      </span>
      {onUninstall ? <Go label="Uninstall" onClick={onUninstall} /> : null}
    </div>
  )
}
