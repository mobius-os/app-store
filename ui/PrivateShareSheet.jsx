/* Share privately: invite people by GitHub username to install one of your
   unpublished apps, manage who has it, send updates, or stop sharing. */
import { useRef, useState } from 'react'
import { githubLogin, personRow, privateSharingProblem } from '../private-sharing.js'
import { Go, PersonAvatar } from './PrivateInvites.jsx'
import { useSheetFocus } from './sheetFocus.js'

// `actions` (from the Store, so tests can supply their own) each return a
// promise and throw the platform's error:
//   share(appId, invite?)     create the private copy, or send the current version; then invite
//   invite(appId, login)      invite one GitHub account (again, once expired)
//   remove(appId, login)      cancel an invite or remove someone who joined
//   stop(appId)               remove everyone
// `actions.confirms`: Möbius asks the owner to confirm each change itself, so Stop
// does not ask here too, and a first invite is one change with its share. An
// action the owner cancelled there throws `cancelled` and nothing is said.
// After any change the sheet calls onChanged so the Store re-reads the share.
export function PrivateShareSheet({
  app, share, github, loadError = '', actions, onChanged, onToast, onOpenGithubSettings, onClose, token,
}) {
  const sheetRef = useRef(null)
  const inputRef = useRef(null)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState('')
  const [problem, setProblem] = useState(null)
  const [confirmStop, setConfirmStop] = useState(false)
  useSheetFocus({ sheetRef, initialRef: inputRef, onClose, busy: !!busy })
  const name = app.name || 'this app'
  const blocked = github && (!github.connected || github.privateAccess === false)
  const login = githubLogin(value)

  async function run(key, work, { login: who = '' } = {}) {
    if (busy) return false
    setBusy(key)
    setProblem(null)
    try {
      const message = await work()
      onChanged?.()
      if (message) onToast?.(message)
      return true
    } catch (error) {
      // Even a cancelled change may follow one that went through (the share before its first invite).
      onChanged?.()
      if (!error?.cancelled) setProblem(privateSharingProblem(error, { login: who }))
      return false
    } finally {
      setBusy('')
    }
  }

  // The first invite creates the private copy on the owner's GitHub.
  const invite = (event) => {
    event.preventDefault()
    if (!login) return
    void run('invite', async () => {
      if (!share && actions.confirms) await actions.share(app.id, login)
      else {
        if (!share) await actions.share(app.id)
        await actions.invite(app.id, login)
      }
      setValue('')
      return `Invited @${login} · they’ll see it in Library › Shared`
    }, { login })
  }
  const personAction = (person) => {
    const row = personRow(person)
    if (row.action === 'again') {
      return run(`person:${person.login}`, async () => {
        await actions.invite(app.id, person.login)
        return `Invited @${person.login} again`
      }, { login: person.login })
    }
    return run(`person:${person.login}`, async () => {
      await actions.remove(app.id, person.login)
      return row.action === 'cancel' ? 'Invite cancelled' : `@${person.login} removed`
    }, { login: person.login })
  }
  const sendUpdate = () => run('send', async () => {
    await actions.share(app.id)
    return 'Update sent · they’ll see it in Updates'
  })
  const stop = async () => {
    const ok = await run('stop', async () => {
      await actions.stop(app.id)
      return `Stopped sharing ${name}`
    })
    if (ok) onClose()
  }

  const people = share?.people || []
  return (
    <div className="st-scrim" onClick={busy ? null : onClose} role="dialog" aria-modal="true" aria-labelledby="st-pv-share-title">
      <div className="st-sheet st-pv-sheet" ref={sheetRef} onClick={event => event.stopPropagation()}>
        <div className="st-pv-sheet-top">
          <button type="button" className="st-see" onClick={onClose} disabled={!!busy}>Done</button>
        </div>
        <h3 className="st-sheet-title" id="st-pv-share-title">Share {name} privately</h3>
        <p className="st-sheet-body">
          Invited people need GitHub. They can edit the shared copy, but Send update replaces their changes.
        </p>
        {blocked ? (
          <div className="st-lib-notice st-pv-notice" role="status">
            <span className="st-lib-notice-copy">
              <strong>{github.connected ? 'Turn on private GitHub access' : 'Connect GitHub first'}</strong>
              <span>Your app is shared from a private repository on your GitHub.</span>
            </span>
            <Go label="Open GitHub settings" onClick={onOpenGithubSettings} />
          </div>
        ) : null}
        {loadError ? <div className="st-notice is-warning" role="status">{loadError}</div> : null}
        <form className="st-pv-field" onSubmit={invite}>
          <input ref={inputRef} className="st-lib-input" value={value} onChange={event => setValue(event.target.value)}
            aria-label="GitHub username" placeholder="GitHub username" autoCapitalize="none" autoCorrect="off"
            spellCheck={false} autoComplete="off" disabled={!!blocked} />
          <button type="submit" className="st-btn st-btn-primary" disabled={!login || !!busy || !!blocked}>
            {busy === 'invite' ? 'Inviting…' : 'Invite'}
          </button>
        </form>
        {problem ? (
          <div className="st-notice is-warning st-pv-problem" role="alert">
            <span>{problem.message}</span>
            {problem.problems.length ? <ul>{problem.problems.map((item, index) => <li key={index}>{item}</li>)}</ul> : null}
            {problem.settings ? <Go label="Open GitHub settings" onClick={onOpenGithubSettings} /> : null}
          </div>
        ) : null}
        {share && share.peopleAvailable === false && !blocked ? (
          <p className="st-lib-note">GitHub couldn’t list who has this app right now.</p>
        ) : null}
        {people.length ? (
          <>
            <ul className="st-pv-people" aria-label="People">
              {people.map(person => {
                const row = personRow(person)
                return (
                  <li className="st-pv-person" key={person.login}>
                    <PersonAvatar login={person.login} avatarUrl={person.avatarUrl} token={token} />
                    <span className="st-pv-who">
                      <strong>@{person.login}</strong>
                      <span className={`st-pv-status${row.tone ? ` is-${row.tone}` : ''}`}>{row.status}</span>
                    </span>
                    <Go label={busy === `person:${person.login}` ? 'Working…' : row.label} disabled={!!busy}
                      onClick={() => personAction(person)} ariaLabel={`${row.label} @${person.login}`} />
                  </li>
                )
              })}
            </ul>
          </>
        ) : null}
        {share?.hasUnsentChanges ? (
          <div className="st-pv-actrow">
            <span><strong>Send update</strong></span>
            <Go label={busy === 'send' ? 'Sending…' : 'Send'} disabled={!!busy} onClick={sendUpdate} ariaLabel="Send update" />
          </div>
        ) : null}
        {share ? (
          <div className="st-pv-actrow">
            {confirmStop ? (
              <>
                <span><strong>Stop sharing {name}?</strong><span>Everyone loses access. Copies already installed keep working.</span></span>
                <span className="st-pv-actions">
                  <Go label={busy === 'stop' ? 'Stopping…' : 'Stop sharing'} disabled={!!busy} onClick={stop} />
                  <Go label="Keep sharing" disabled={!!busy} onClick={() => setConfirmStop(false)} />
                </span>
              </>
            ) : (
              <>
                <span><strong>Stop sharing</strong></span>
                <Go label={busy === 'stop' ? 'Stopping…' : 'Stop'} disabled={!!busy}
                  onClick={() => (actions.confirms ? stop() : setConfirmStop(true))} ariaLabel="Stop sharing" />
              </>
            )}
          </div>
        ) : null}
      </div>
    </div>
  )
}
