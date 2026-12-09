/* Library › Invites: received and sent private app invitations, and the
   install sheet an accepted invite opens. */
import { ChevronRight, Lock, TriangleExclamationErrorWarning } from '@openai/apps-sdk-ui/components/Icon'
import { useEffect, useRef, useState } from 'react'
import { proxyUrl } from '../api.js'
import { checkedInstallDigest } from '../domain.js'
import { inviteAgeText, privateSharingProblem } from '../private-sharing.js'
import { CapabilityContract } from './CapabilityContract.jsx'
import { useSheetFocus } from './sheetFocus.js'

// The Store's quiet "Action ›" link.
export function Go({ label, onClick, disabled = false, ariaLabel }) {
  return (
    <button type="button" className="st-pv-go" onClick={onClick} disabled={disabled} aria-label={ariaLabel}>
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

// The repository is unreadable before accepting, so an invite has no app
// icon yet: a quiet placeholder with the sharer's avatar on its corner.
function InviteIcon({ name, from, token, known = false }) {
  return (
    <span className={`st-pv-icon${known ? '' : ' is-unknown'}`} aria-hidden="true">
      {known ? String(name || '?').slice(0, 1).toUpperCase() : '?'}
      <PersonAvatar login={from?.login} avatarUrl={from?.avatarUrl} token={token} className="st-pv-icon-badge" />
    </span>
  )
}

export function PrivateInvitesPanel({ sentShares, onRefreshSent, ...received }) {
  const [view, setView] = useState('received')
  const showSent = view === 'sent'
  return (
    <div className="st-pv-invites">
      {sentShares ? (
        <div className="st-pv-switch" role="group" aria-label="Invitation direction">
          <button type="button" aria-pressed={!showSent} onClick={() => setView('received')}>Received</button>
          <button type="button" aria-pressed={showSent} onClick={() => {
            if (showSent) return
            setView('sent')
            void onRefreshSent()
          }}>Sent</button>
        </div>
      ) : null}
      {showSent ? (
        <SentInvites shares={sentShares} onRefresh={onRefreshSent}
          onOpenGithubSettings={received.onOpenGithubSettings} token={received.token} />
      ) : <ReceivedInvites {...received} />}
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

function SentInvites({ shares, onRefresh, onOpenGithubSettings, token }) {
  const entries = shares.items.flatMap(share =>
    (share.sentInvites || []).map(invite => ({ share, invite })),
  ).sort((a, b) => b.invite.invitedAt.localeCompare(a.invite.invitedAt))
  const incomplete = shares.items.some(share => !share.peopleAvailable)
  const canCheck = shares.github?.privateAccess
  const loading = shares.available === null && !shares.error
  // Without private access the owner leaves for Settings › GitHub; coming
  // back re-reads, so the notice clears once access is on. That read asks
  // only Möbius (GitHub isn't called without access), so no throttle.
  const awaitingAccess = shares.available === true && !canCheck
  useEffect(() => {
    if (!awaitingAccess) return undefined
    const onReturn = () => {
      if (document.visibilityState !== 'hidden') void onRefresh()
    }
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    return () => {
      window.removeEventListener('focus', onReturn)
      document.removeEventListener('visibilitychange', onReturn)
    }
  }, [awaitingAccess, onRefresh])
  return (
    <>
      <div className="st-libbar">
        <p>Invitations you’ve sent for private apps.</p>
        {shares.available !== false ? (
          <Go label={shares.loading ? 'Checking…' : 'Refresh'} disabled={shares.loading} onClick={onRefresh} />
        ) : null}
      </div>
      {shares.error ? (
        <div className="st-notice is-warning" role="status">{shares.error}{entries.length ? ' Showing last known statuses.' : ''}</div>
      ) : loading ? (
        <p className="st-pv-summary" role="status">Checking sent invitations…</p>
      ) : shares.available === false ? (
        <p className="st-pv-summary" role="status">Sent invitations aren’t available on this version of Möbius.</p>
      ) : !canCheck ? (
        <div className="st-pv-notice" role="status">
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
      {entries.length ? (
        <div className="st-pv-list" role="list" aria-label="Sent invitations">
          {entries.map(({ share, invite }) => {
            const age = inviteAgeText(invite.invitedAt)
            return (
              <div className="st-pv-row st-pv-sent-row" role="listitem" key={`${share.appId}:${invite.login}`}>
                <PersonAvatar login={invite.login} avatarUrl={invite.avatarUrl} token={token} />
                <span className="st-pv-copy">
                  <span className="st-pv-name">{share.appName}</span>
                  <span className="st-pv-reason">To @{invite.login}{age ? ` · sent ${age}` : ''}</span>
                </span>
                <span className="st-pv-pill">{SENT_STATUS[invite.status]}</span>
              </div>
            )
          })}
        </div>
      ) : canCheck && !shares.error && !incomplete ? (
        <div className="st-libempty"><b>No sent invites yet</b><span>Invites you send from Share privately will appear here.</span></div>
      ) : null}
      {entries.some(({ invite }) => invite.status === 'closed') ? (
        <p className="st-pv-note">GitHub doesn’t say why an invitation closed, so “No longer pending” doesn’t mean it was declined.</p>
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
  // One filled button per screen: the first thing to act on gets it.
  let filledUsed = false
  const primary = () => {
    if (filledUsed) return false
    filledUsed = true
    return true
  }
  const rows = [
    ...pendingInstalls.map(entry => {
      const filled = primary()
      const busy = busyId === entry.repository
      return (
        <div className="st-pv-row" role="listitem" key={`accepted:${entry.repository}`} data-private-accepted={entry.repository}>
          <InviteIcon name={entry.appName} from={entry.from} token={token} known />
          <span className="st-pv-copy">
            <span className="st-pv-name">{entry.appName}</span>
            <span className="st-pv-reason">From @{entry.from?.login} · accepted</span>
            <span className="st-pv-summary">Not installed yet.</span>
          </span>
          <span className="st-pv-actions">
            {filled
              ? <button type="button" className="st-btn st-btn-primary st-pv-act" disabled={!!busyId} onClick={() => onGet(entry)}>Get</button>
              : <Go label="Get" disabled={!!busyId} onClick={() => onGet(entry)} />}
            <Go label={busy ? 'Leaving…' : 'Leave'} disabled={!!busyId} onClick={() => onLeave(entry)}
              ariaLabel={`Leave ${entry.appName}`} />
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
            <InviteIcon name={invite.appName} from={invite.from} token={token} />
            <span className="st-pv-copy">
              <span className="st-pv-name">{invite.appName}</span>
              <span className="st-pv-reason st-pv-warn">From {from} · expired</span>
              <span className="st-pv-summary">Invites last 7 days. Ask {from} to invite you again.</span>
            </span>
            <span className="st-pv-actions">
              <Go label={busy ? 'Dismissing…' : 'Dismiss'} disabled={!!busyId} onClick={() => onDecline(invite)}
                ariaLabel={`Dismiss ${invite.appName}`} />
            </span>
          </div>
        )
      }
      const filled = primary()
      const age = inviteAgeText(invite.invitedAt)
      return (
        <div className="st-pv-row" role="listitem" key={invite.id} data-private-invite={invite.id}>
          <InviteIcon name={invite.appName} from={invite.from} token={token} />
          <span className="st-pv-copy">
            <span className="st-pv-name">{invite.appName}</span>
            <span className="st-pv-reason">From {from}{age ? ` · ${age}` : ''}</span>
            {invite.summary ? <span className="st-pv-summary">{invite.summary}</span> : null}
          </span>
          <span className="st-pv-actions">
            {filled
              ? <button type="button" className="st-btn st-btn-primary st-pv-act" disabled={!!busyId} onClick={() => onAccept(invite)}
                  aria-label={`Accept ${invite.appName}`}>{busy ? 'Accepting…' : 'Accept'}</button>
              : <Go label={busy ? 'Accepting…' : 'Accept'} disabled={!!busyId} onClick={() => onAccept(invite)} ariaLabel={`Accept ${invite.appName}`} />}
            <Go label="Decline" disabled={!!busyId} onClick={() => onDecline(invite)} ariaLabel={`Decline ${invite.appName}`} />
          </span>
        </div>
      )
    }),
  ]
  return (
    <>
      <div className="st-libbar"><p>Apps people have shared with you privately. Only the people they invite can install them.</p></div>
      {!privateAccess ? (
        <div className="st-pv-notice" role="status">
          <Lock width={18} height={18} aria-hidden="true" />
          <span className="st-pv-notice-copy">
            <strong>Turn on private GitHub access to see invites</strong>
            <span>Apps shared with you live in private GitHub repositories. Möbius can read them once you allow private access.</span>
          </span>
          <Go label="Open GitHub settings" onClick={onOpenGithubSettings} />
        </div>
      ) : null}
      {problem ? (
        <div className="st-pv-notice is-error" role="alert">
          <TriangleExclamationErrorWarning width={18} height={18} aria-hidden="true" />
          <span className="st-pv-notice-copy">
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
      ) : privateAccess && !problem ? (
        <div className="st-libempty"><b>No invites right now</b><span>When someone shares an app with you, it shows up here.</span></div>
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
          <InviteIcon name={name} from={entry.from} token={token} known />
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
    <div className="st-pv-notice st-pv-removed" role="status">
      <Lock width={18} height={18} aria-hidden="true" />
      <span className="st-pv-notice-copy">
        <strong>{who} stopped sharing this app.</strong>
        <span>It keeps working, with all your data, but it won’t get updates any more.</span>
      </span>
      {onUninstall ? <Go label="Uninstall" onClick={onUninstall} /> : null}
    </div>
  )
}
