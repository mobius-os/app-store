// Möbius's own confirmation of a Store change. A Möbius that advertises `store_confirm` (in the `capabilities` of
// GET /api/community/github-status) refuses every publish, listing and private-share change the Store's token makes
// unless the owner first tapped the shell's sheet for exactly that change. The shell draws that sheet outside this
// frame, in words Möbius writes from the identifiers sent here; the Store then sends its normal request, which
// spends the tap. Where the sheet is offered it replaces the Store's own confirmation for that action. An older
// Möbius has no sheet: nothing here runs, and the Store asks as it always has.
export const STORE_CONFIRM_CAPABILITY = 'store_confirm'

// owner_grant_required after the owner confirmed here: the change moved on, or the tap was already spent.
export const CONFIRMATION_LAPSED = 'This changed after you confirmed it, so nothing was sent. Try again.'

// Advertised by this Möbius, and the request function present on this page. A tab whose shell is older than its
// server makes the request fail fast with Möbius's own sentence until it reloads; that is shown like a refusal.
export const storeConfirmOffered = github => github?.storeConfirm === true
  && typeof globalThis.window?.mobius?.ownerGrant?.request === 'function'

// The owner closed the sheet (or the Store was not showing): nothing was sent, and nothing needs saying.
export class ConfirmCancelled extends Error {
  constructor() {
    super('Nothing was sent.')
    this.cancelled = true
  }
}

// Ask the owner to confirm one change: `body` is its operation and the route's own identifiers, exactly as the
// request names them. Resolves once confirmed; throws ConfirmCancelled, or Möbius's own sentence when it cannot be.
export async function confirmInMobius(body) {
  let confirmed
  try {
    confirmed = await window.mobius.ownerGrant.request('store', {}, body)
  } catch (error) {
    throw Object.assign(new Error(error?.message || 'Möbius did not confirm this. Nothing was sent.'), { code: error?.code || null })
  }
  if (!confirmed) throw new ConfirmCancelled()
}
