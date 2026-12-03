import { TriangleExclamationErrorWarning } from '@openai/apps-sdk-ui/components/Icon'
import { shortDate } from '../domain.js'
import { StatusBadge } from './StatusBadge.jsx'

const versionLabel = value => /^v/i.test(value) ? value : `v${value}`

export function LibraryUpdateInfo({ from, to, sourceDate, note, accessChange, showAccess = true }) {
  const same = !!(from && to && versionLabel(from) === versionLabel(to))
  const date = same ? shortDate(sourceDate) : ''
  const summary = same ? 'Rebuilt'
    : from && to ? `${versionLabel(from)} → ${versionLabel(to)}`
      : to ? versionLabel(to) : 'Update available'
  const widens = accessChange === 'widens'
  const access = !showAccess || accessChange === 'unchanged' ? ''
    : widens ? 'Requests broader access'
      : accessChange === 'changed' ? 'Changes app access' : 'Access not verified'

  return (
    <div className="st-card-update-summary">
      <div className="st-card-update-line" title={[summary, date, note].filter(Boolean).join(' · ')}>
        <span className="st-card-update-version">{summary}</span>
        {date ? <><span className="st-sep"> · </span><time className="st-card-update-when" dateTime={sourceDate}>{date}</time></> : null}
        {note ? <><span className="st-sep"> · </span><span className="st-card-update-note">{note}</span></> : null}
      </div>
      {access ? (
        <StatusBadge tone={widens ? 'warning' : 'neutral'}>
          {widens ? <TriangleExclamationErrorWarning className="st-access-widening-icon" width={14} height={14} aria-hidden="true" /> : null}
          {access}
        </StatusBadge>
      ) : null}
    </div>
  )
}
