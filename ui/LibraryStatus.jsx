import { libraryStatusLabel } from '../store-library-route.js'

export function LibraryStatus({ route, updateStage }) {
  return <span className="st-library-status" data-status={route.category}>{libraryStatusLabel(route, updateStage)}</span>
}

export function libraryStatusAria(name, route, updateStage) {
  const tab = route.category === 'needs' ? 'Needs you' : 'Updates'
  return `${name} — ${libraryStatusLabel(route, updateStage)}; open Library, ${tab}`
}
