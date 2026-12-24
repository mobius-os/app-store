// The Store's one rule for keyboard focus when a view replaces another: an app
// page, a collection, a category or creator page, a publishing step.
//
// A control that opens a view is marked `data-focus-return="<kind>:<id>"`.
// Opening records it with focusReturnOf(document.activeElement); entering
// focuses the new view's destination, and Back returns to the recorded opener:
//   focusTransition(root, { destination })            entering a view
//   focusTransition(root, { destination, returnTo })  coming back to one
// Run it once per transition, after the view and its saved scroll position
// have committed. Applying it again on a data refresh pulls focus away from
// wherever the person has moved since.

const OPENERS = '[data-focus-return]'

// Views remount their lists, so the opener's DOM node is gone by the time Back
// returns. It is found again by key, scoped to its shelf, so a listing shown
// on two shelves returns to the copy that was used. A shelf whose label can
// change while it is away (tabs that become a heading) names a stable
// `data-focus-scope` instead.
const openerScope = node => {
  const shelf = node.closest('[data-focus-scope], section[aria-labelledby], section[aria-label]')
  return shelf?.dataset.focusScope ?? shelf?.getAttribute('aria-labelledby') ?? shelf?.getAttribute('aria-label') ?? null
}

// A row menu puts focus back on its More button before running an item (see
// RowMenu), so an item's page records More as its opener.
export function focusReturnOf(node) {
  if (!node?.matches?.(OPENERS)) return null
  return { key: node.dataset.focusReturn, scope: openerScope(node) }
}

// Collapsed category controls stay mounted; a remounted opener must actually
// be available rather than trapping keyboard focus in hidden content.
function focusVisible(node) {
  if (node.closest('[hidden], [inert]')) return false
  const view = node.ownerDocument.defaultView
  for (let current = node; current; current = current.parentElement) {
    const style = view.getComputedStyle(current)
    if (style.display === 'none' || style.visibility === 'hidden') return false
  }
  return true
}

export function findFocusReturn(root, opener) {
  if (!root || !opener) return null
  return [...root.querySelectorAll(OPENERS)].find(node =>
    node.dataset.focusReturn === opener.key && openerScope(node) === opener.scope && !node.disabled && focusVisible(node)
  ) ?? null
}

// The view's main heading: the first visible h1 of the scrolling page.
export function viewHeading(root) {
  const page = root.querySelector('.st-scroll') ?? root
  return page.querySelector('.st-lib-app h2, .st-lib-colhead h2')
    ?? page.querySelector('h1:not(.st-sr-only)') ?? page.querySelector('h1')
}

// `destination` is an element or a function of `root` that finds one; it is
// where entering lands, and where Back lands when the opener is gone.
// `returnTo` is the opener recorded on the way in. Returns what it focused.
export function focusTransition(root, { destination = null, returnTo } = {}) {
  if (!root) return null
  // A control that outlived the swap keeps focus: the person chose it (another
  // Library tab, say), and only a removed control leaves focus with nowhere to go.
  const current = root.ownerDocument.activeElement
  if (current && current !== root.ownerDocument.body && current.isConnected && focusVisible(current)) return null
  const opener = findFocusReturn(root, returnTo)
  if (opener) {
    opener.focus()
    return opener
  }
  const target = typeof destination === 'function' ? destination(root) : destination
  if (!target) return null
  if (target.tabIndex < 0 && !target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  // An entered view starts at its top; a Back keeps its restored position.
  target.focus({ preventScroll: true })
  return target
}

// The Store's one rule for the accent focus ring: it answers the keyboard.
//
// The browser also draws it when code moves focus (Back returning to a card, a
// dialog closing) and when a key is pressed after a click, so the ring turns
// up on things the person only clicked. A focus that follows a pointer is
// marked `data-quiet-focus` and draws none until a navigation key is used;
// theme.js owns the matching rule. Focus itself and tab order never change.
const FIELDS = 'textarea, select, input:not([type=checkbox], [type=radio], [type=file]), [role=textbox]'
const NAVIGATION = new Set(['Tab', 'Enter', ' ', 'Home', 'End', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])

export function installFocusRings(doc = document) {
  // Möbius applies this rule to every app itself; two copies would disagree.
  if (doc.querySelector('script[data-mobius-focus-rings]')) return () => {}
  const view = doc.defaultView
  // 'pointer', 'keyboard', or null when the last input was outside this page.
  let input = null
  const onPointer = () => { input = 'pointer' }
  // Coming in with Tab from the Möbius shell is seen only as a focus.
  const onLeave = () => { input = null }
  const onKey = event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing || !NAVIGATION.has(event.key)) return
    input = 'keyboard'
    event.target.removeAttribute?.('data-quiet-focus')
  }
  const onFocus = ({ target }) => {
    if (!target.matches || target.isContentEditable || target.matches(FIELDS)) return
    target.toggleAttribute('data-quiet-focus', input === 'pointer' || !target.matches(':focus-visible'))
  }
  const onBlur = ({ target }) => target.removeAttribute?.('data-quiet-focus')
  const listeners = [['pointerdown', onPointer], ['keydown', onKey], ['focusin', onFocus], ['focusout', onBlur]]
  for (const [type, listener] of listeners) doc.addEventListener(type, listener, true)
  view.addEventListener('blur', onLeave)
  return () => {
    for (const [type, listener] of listeners) doc.removeEventListener(type, listener, true)
    view.removeEventListener('blur', onLeave)
  }
}
