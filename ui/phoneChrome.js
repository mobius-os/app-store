import { useCallback, useEffect, useRef, useState } from 'react'

// Phones get the Store's own compact layout: a bottom tab bar (with Search as
// its own tab) and a title row on each page instead of the desktop header.
export const PHONE_QUERY = '(max-width: 680px)'

const TABLET_MENU_QUERY = '(max-width: 768px)'

function useWidth(query) {
  const match = () => typeof window !== 'undefined' && !!window.matchMedia?.(query)?.matches
  const [matches, setMatches] = useState(match)
  useEffect(() => {
    const media = window.matchMedia?.(query)
    if (!media) return undefined
    const sync = () => setMatches(media.matches)
    sync()
    media.addEventListener?.('change', sync)
    return () => media.removeEventListener?.('change', sync)
  }, [query])
  return matches
}

export const usePhoneLayout = () => useWidth(PHONE_QUERY)
export const useCompactMenuLayout = () => useWidth(TABLET_MENU_QUERY)

// The compact layout follows the Store's own frame width, so a narrow desktop
// pane gets it too. Hiding Möbius's bars is different: Möbius answers by giving
// the Store the whole window, which on a desktop would cover the owner's other
// panes and then widen the Store out of its compact layout, so it would hand the
// window back and ask again in a loop. Only a phone-sized screen asks.
export function isPhoneScreen(screenValue = typeof window !== 'undefined' ? window.screen : null) {
  const width = Number(screenValue?.width)
  const height = Number(screenValue?.height)
  if (!(width > 0) || !(height > 0)) return false
  return Math.min(width, height) <= 680
}

// On a phone the Store asks Möbius to step its own bars aside, so the owner is
// not looking at two stacked toolbars. The request is made each time the Store
// comes on screen, in case Möbius dropped it when the owner left. Tapping the
// Möbius button brings the bars back and the Store leaves them be until the
// owner's next visit. Wider screens always keep the Möbius bars.
export function useMobiusBars(phone, compactMenuLayout = phone) {
  const menuSupported = window.mobius?.runtimeFeatures?.immersiveMenu === true
  const requestCompact = menuSupported ? compactMenuLayout : phone && isPhoneScreen()
  const [bars, setBars] = useState({ hidden: false, mode: null })
  const keptRef = useRef(false)
  useEffect(() => {
    const mobius = window.mobius
    const immersive = mobius?.immersive
    if (!immersive?.set) return undefined
    const stopBars = immersive.subscribe?.((hidden, mode) => setBars({ hidden, mode })) || (() => {})
    if (!requestCompact) {
      if (immersive.hidden) immersive.set(false)
      return stopBars
    }
    const request = () => {
      if (!keptRef.current && !immersive.hidden) immersive.set(true, menuSupported ? { mode: 'menu' } : undefined)
    }
    const stopVisibility = typeof mobius.onVisibilityChange === 'function'
      ? mobius.onVisibilityChange((visible) => {
          if (visible) request()
          else keptRef.current = false
        })
      : (request(), () => {})
    // Möbius keeps this request while the Store is hidden, so ask as soon as it
    // loads in the background: the header is then in place on the first look.
    if (menuSupported && mobius.visible === false) request()
    return () => { stopVisibility(); stopBars() }
  }, [requestCompact, menuSupported])
  const showMobius = useCallback(() => {
    keptRef.current = true
    window.mobius?.immersive?.set(false)
  }, [])
  return { barsHidden: bars.hidden, menuVisible: bars.hidden && bars.mode === 'menu', showMobius }
}
