import { Check } from '@openai/apps-sdk-ui/components/Icon'

// The one installed marker: a small check seal on the app icon's corner.
// The purple check marks a ready update at every width.
export function InstalledSeal({ update = false }) {
  return (
    <span className="st-installed-dot" role="img" aria-label="Installed">
      <span className={`st-installed-dot-inner${update ? ' is-update' : ''}`}>
        <Check width={10} height={10} aria-hidden="true" />
      </span>
    </span>
  )
}
