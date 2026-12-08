import { useCallback, useEffect, useRef, useState } from 'react'

// One owner-made list (Saved, Library collections) in the Store's own storage.
// The owner may edit it from two devices, and a device's cached copy can be
// stale or missing, so a write never sends back a whole local copy. Each edit
// is a function applied to a fresh server read, and the write is checked
// against that read's version: a concurrent change makes it read and apply
// again instead of overwriting. A read that fails stops the edit; it is never
// taken as an empty list.

const MAX_CONFLICT_RETRIES = 3

export class StoredListUnavailable extends Error {
  constructor(message = 'Saved lists cannot be changed right now.') {
    super(message)
    this.name = 'StoredListUnavailable'
  }
}

export function createStoredList({ storage, path, clean, onChange = () => {} }) {
  let value = []
  // The last list storage confirmed, to fall back to when an edit fails.
  let confirmed = []
  let status = 'loading'
  let disposed = false
  let unsubscribe = null
  let chain = Promise.resolve()
  const emit = () => { if (!disposed) onChange({ value, status }) }
  const versioned = typeof storage.getWithVersion === 'function' && typeof storage.durableWrite === 'function'

  async function readFresh() {
    if (!versioned) return { value: clean(await storage.get(path)), version: null }
    const loaded = await storage.getWithVersion(path, 'json')
    // Offline the runtime can only offer its cached copy, which is no base for
    // a version-checked write.
    if (loaded?.offline) throw new StoredListUnavailable()
    return { value: clean(loaded?.value), version: loaded?.version || null }
  }

  const loaded = (async () => {
    try {
      const fresh = await readFresh()
      value = fresh.value
      confirmed = fresh.value
      status = 'ready'
    } catch {
      status = 'error'
    }
    emit()
    if (disposed || typeof storage.subscribe !== 'function') return
    // Later changes from this device or a background refresh. A null is a
    // read that found nothing usable, never a cleared list.
    unsubscribe = storage.subscribe(path, (next) => {
      if (disposed || !Array.isArray(next)) return
      value = clean(next)
      confirmed = value
      status = 'ready'
      emit()
    })
  })()

  function update(edit) {
    // Show the edit at once; storage decides the final list.
    value = clean(edit(value))
    emit()
    const run = async () => {
      await loaded
      for (let attempt = 0; ; attempt += 1) {
        const fresh = await readFresh()
        const next = clean(edit(fresh.value))
        try {
          if (versioned) {
            await storage.durableWrite(path, next, {
              kind: 'json',
              ...(fresh.version ? { ifMatch: fresh.version } : { ifNoneMatch: true }),
            })
          } else {
            await storage.set(path, next)
          }
        } catch (error) {
          if (error?.code === 'conflict' && attempt < MAX_CONFLICT_RETRIES) continue
          throw error
        }
        value = next
        confirmed = next
        status = 'ready'
        emit()
        return next
      }
    }
    const result = chain.then(run, run).catch((error) => {
      value = confirmed
      emit()
      throw error
    })
    chain = result.catch(() => {})
    return result
  }

  return {
    loaded,
    update,
    current: () => ({ value, status }),
    dispose() {
      disposed = true
      try { unsubscribe?.() } catch {}
      unsubscribe = null
    },
  }
}

// `clean` must be a stable function: it turns any stored value into the list.
export function useStoredList(path, clean, onError) {
  const [state, setState] = useState({ value: [], status: 'loading' })
  const listRef = useRef(null)
  useEffect(() => {
    const storage = window.mobius?.storage
    if (!storage?.get) {
      setState({ value: [], status: 'ready' })
      return undefined
    }
    const list = createStoredList({ storage, path, clean, onChange: setState })
    listRef.current = list
    return () => {
      list.dispose()
      if (listRef.current === list) listRef.current = null
    }
  }, [path, clean])
  const update = useCallback((edit) => {
    const list = listRef.current
    if (!list) {
      setState(current => ({ ...current, value: clean(edit(current.value)) }))
      return Promise.resolve(null)
    }
    return list.update(edit).catch((error) => {
      onError?.(error)
      return null
    })
  }, [clean, onError])
  return { value: state.value, status: state.status, update }
}
