import { missingAdditionsText } from '../compatibility.js'

// What an app would add to Möbius's own screens on a newer Möbius. The app
// works without it, so this informs and never blocks.
export function MissingAdditions({ titles, onUpdateMobius }) {
  if (!titles.length) return null
  return (
    <p className="st-missing" role="note">
      {missingAdditionsText(titles)}{' '}
      {onUpdateMobius ? <button type="button" className="st-lnk" onClick={onUpdateMobius}>Update Möbius</button> : null}
    </p>
  )
}
