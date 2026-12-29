import { InfoCircle } from '@openai/apps-sdk-ui/components/Icon'
import { retiredNote } from '../domain.js'
import { Go } from './PrivateInvites.jsx'

export const RETIRED_LABEL = 'Retired'

// On the pages of an app you still have, once its maker stopped offering it.
// `onUninstall` only where the page has no Uninstall of its own in sight.
export function RetiredNotice({ item, onUninstall = null }) {
  const note = retiredNote(item)
  if (!note) return null
  return (
    <div className="st-lib-notice st-pv-removed" role="note">
      <InfoCircle width={18} height={18} aria-hidden="true" />
      <span className="st-lib-notice-copy">
        <strong>This app is retired.</strong>
        <span>{note} It stays on your Möbius until you uninstall it.</span>
      </span>
      {onUninstall ? <Go label="Uninstall" onClick={onUninstall} /> : null}
    </div>
  )
}
