import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import { focusReturnOf, focusTransition } from '../focus-return.js'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-tabbed-shelf')

async function modules() {
  const require = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
  const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const result = {}
  for (const [name, file] of [['sections', 'StoreSections.jsx'], ['catalog', 'CatalogList.jsx']]) {
    const build = await rolldown({ input: join(here, '..', 'ui', file), platform: 'node', tsconfig: false,
      external: ['react', 'react/jsx-runtime'],
      resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
      transform: { jsx: 'react-jsx' } })
    const output = join(buildDir, `${name}.mjs`)
    await build.write({ file: output, format: 'es' }); await build.close()
    result[name] = await import(pathToFileURL(output).href)
  }
  return result
}

async function withDom(run) {
  const dom = new JSDOM('<button id="outside">Search</button><div id="root"></div>', { pretendToBeVisual: true })
  const keys = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true })
  const React = (await import('react')).default
  const { act } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.window.document.getElementById('root'))
  try {
    await run({ React, act, root, doc: dom.window.document })
  } finally {
    await act(async () => root.unmount())
    Object.assign(globalThis, old)
    dom.window.close()
  }
}

const app = (id) => ({ id, name: id })
const picks = { id: 'picks', title: 'Our picks', items: ['a', 'b', 'c'].map(app) }
const rated = { id: 'top-rated', title: 'Top rated', items: ['x', 'y', 'z'].map(app) }
const renderRow = (React) => (item) => React.createElement('button', { key: item.id, type: 'button', 'data-focus-return': `card:${item.id}` }, item.name)

test('the selected shelf and its opener survive See all or an app page replacing the shelf', async () => {
  const { sections: { TabbedShelf } } = await modules()
  await withDom(async ({ React, act, root, doc }) => {
    // The Store owns the selection; `shown` stands for a view swap that unmounts the shelf.
    function Store({ shown }) {
      const [selected, setSelected] = React.useState(null)
      return shown ? React.createElement(TabbedShelf, { id: 'highlights', label: 'Store highlights', tabs: [picks, rated],
        selected, onSelect: setSelected, renderRow: renderRow(React), onSeeAll: () => {} }) : null
    }
    await act(async () => root.render(React.createElement(Store, { shown: true })))
    await act(async () => doc.getElementById('st-tabshelf-highlights-top-rated').click())
    const tab = () => doc.querySelector('[role="tab"][aria-selected="true"]')
    assert.equal(tab().textContent, 'Top rated')

    for (const opener of ['[data-focus-return="card:y"]', '.st-see']) {
      doc.querySelector(opener).focus()
      const returnTo = focusReturnOf(doc.activeElement)
      await act(async () => root.render(React.createElement(Store, { shown: false })))
      await act(async () => root.render(React.createElement(Store, { shown: true })))
      assert.equal(tab().textContent, 'Top rated', 'Back shows the shelf that was open')
      const focused = focusTransition(doc.getElementById('root'), { returnTo })
      assert.ok(focused === doc.querySelector(opener) && doc.activeElement === focused, 'Back returns to the exact opener')
    }
  })
})

test('a refresh that removes the focused tab keeps focus in the shelf, and leaves focus elsewhere alone', async () => {
  const { sections: { TabbedShelf } } = await modules()
  await withDom(async ({ React, act, root, doc }) => {
    const shelf = (tabs, seeAll = true) => React.createElement(TabbedShelf, { id: 'highlights', label: 'Store highlights', tabs,
      selected: 'picks', onSelect: () => {}, renderRow: renderRow(React), onSeeAll: seeAll ? () => {} : undefined })
    await act(async () => root.render(shelf([picks, rated])))
    doc.getElementById('st-tabshelf-highlights-picks').focus()
    await act(async () => root.render(shelf([picks])))
    assert.ok(!doc.querySelector('[role="tab"]'), 'one shelf is a plain heading')
    assert.ok(doc.activeElement === doc.querySelector('.st-see'), 'focus moves to the surviving See all')

    await act(async () => root.render(shelf([picks, rated])))
    doc.getElementById('outside').focus()
    await act(async () => root.render(shelf([picks])))
    assert.ok(doc.activeElement === doc.getElementById('outside'), 'focus outside the tabs stays put')

    // Without See all, the surviving heading takes focus.
    await act(async () => root.render(shelf([picks, rated], false)))
    doc.getElementById('st-tabshelf-highlights-top-rated').focus()
    await act(async () => root.render(shelf([rated], false)))
    assert.ok(doc.activeElement === doc.querySelector('h2'), 'focus moves to the surviving heading')
  })
})

test('a refresh that adds or removes Top rated keeps focus on a surviving row, and moves it off a removed one', async () => {
  const { sections: { TabbedShelf } } = await modules()
  await withDom(async ({ React, act, root, doc }) => {
    const shelf = (tabs, selected = 'picks') => React.createElement(TabbedShelf, { id: 'highlights', label: 'Store highlights', tabs,
      selected, onSelect: () => {}, renderRow: renderRow(React), onSeeAll: () => {} })
    await act(async () => root.render(shelf([picks, rated])))
    const row = doc.querySelector('[data-focus-return="card:b"]')
    row.focus()
    await act(async () => root.render(shelf([picks])))
    assert.ok(doc.activeElement === row && row.isConnected, 'the same Our picks row keeps focus when Top rated goes')
    await act(async () => root.render(shelf([picks, rated])))
    assert.ok(doc.activeElement === row && row.isConnected, 'the same Our picks row keeps focus when Top rated comes back')

    await act(async () => root.render(shelf([picks, rated], 'top-rated')))
    doc.querySelector('[data-focus-return="card:y"]').focus()
    await act(async () => root.render(shelf([picks], 'top-rated')))
    assert.ok(doc.activeElement === doc.querySelector('.st-see'), 'focus on a removed Top rated row moves to See all')
  })
})

test('Back finds the opener when a refresh added or removed Top rated while the shelf was replaced', async () => {
  const { sections: { TabbedShelf } } = await modules()
  await withDom(async ({ React, act, root, doc }) => {
    const shelf = (tabs) => React.createElement(TabbedShelf, { id: 'highlights', label: 'Store highlights', tabs,
      selected: 'picks', onSelect: () => {}, renderRow: renderRow(React), onSeeAll: () => {} })
    for (const [before, after] of [[[picks, rated], [picks]], [[picks], [picks, rated]]]) {
      for (const opener of ['[data-focus-return="card:b"]', '.st-see']) {
        await act(async () => root.render(shelf(before)))
        doc.querySelector(opener).focus()
        const returnTo = focusReturnOf(doc.activeElement)
        await act(async () => root.render(null))
        await act(async () => root.render(shelf(after)))
        const focused = focusTransition(doc.getElementById('root'), { returnTo })
        assert.ok(focused && focused === doc.querySelector(opener) && doc.activeElement === focused,
          `Back returns to ${opener} after ${before.length} -> ${after.length} shelves`)
      }
    }
  })
})

test('a chosen shelf that disappears hands the choice to the one on show, so its return moves nobody', async () => {
  const { sections: { TabbedShelf } } = await modules()
  await withDom(async ({ React, act, root, doc }) => {
    // The Store keeps the choice while `tabs` (null for a view swap) come and go.
    function Store({ tabs }) {
      const [selected, setSelected] = React.useState(null)
      return tabs ? React.createElement(TabbedShelf, { id: 'highlights', label: 'Store highlights', tabs,
        selected, onSelect: setSelected, renderRow: renderRow(React), onSeeAll: () => {} }) : null
    }
    const show = tabs => act(async () => root.render(React.createElement(Store, { tabs })))
    const chooseRatedThenLoseIt = async () => {
      await show([picks, rated])
      await act(async () => doc.getElementById('st-tabshelf-highlights-top-rated').click())
      await show([picks])
    }
    const tab = () => doc.querySelector('[role="tab"][aria-selected="true"]')?.textContent

    for (const opener of ['[data-focus-return="card:b"]', '.st-see']) {
      await chooseRatedThenLoseIt()
      doc.querySelector(opener).focus()
      const returnTo = focusReturnOf(doc.activeElement)
      await show(null)
      await show([picks, rated])
      assert.equal(tab(), 'Our picks', 'Back shows the shelf that was in use')
      const focused = focusTransition(doc.getElementById('root'), { returnTo })
      assert.ok(focused && focused === doc.querySelector(opener) && doc.activeElement === focused, `Back returns to ${opener}`)
    }

    await chooseRatedThenLoseIt()
    const row = doc.querySelector('[data-focus-return="card:b"]')
    row.focus()
    await show([picks, rated])
    assert.ok(doc.activeElement === row && row.isConnected, 'the focused row stays when Top rated comes back')

    await act(async () => doc.getElementById('st-tabshelf-highlights-top-rated').click())
    await show(null)
    await show([picks, rated])
    assert.equal(tab(), 'Top rated', 'a choice that never left the page is kept')
  })
})

test('both tabs control a panel in the page; only the selected panel is shown and has rows', async () => {
  const { sections: { TabbedShelf } } = await modules()
  await withDom(async ({ React, act, root, doc }) => {
    const shelf = (tabs, selected) => React.createElement(TabbedShelf, { id: 'highlights', label: 'Store highlights', tabs,
      selected, onSelect: () => {}, renderRow: renderRow(React), onSeeAll: () => {} })
    for (const selected of ['picks', 'top-rated']) {
      await act(async () => root.render(shelf([picks, rated], selected)))
      for (const tab of doc.querySelectorAll('[role="tab"]')) {
        const panel = doc.getElementById(tab.getAttribute('aria-controls'))
        assert.ok(panel, `${tab.textContent} controls an element in the page`)
        assert.equal(panel.getAttribute('role'), 'tabpanel')
        assert.equal(panel.getAttribute('aria-labelledby'), tab.id)
        const active = tab.getAttribute('aria-selected') === 'true'
        assert.equal(panel.hidden, !active)
        assert.equal(panel.querySelectorAll('[data-focus-return]').length, active ? 3 : 0)
      }
    }
    await act(async () => root.render(shelf([rated], 'picks')))
    assert.ok(!doc.querySelector('[role="tabpanel"], [role="tab"], [role="tablist"]'), 'one shelf has no tab roles')
    assert.equal(doc.querySelector('section').getAttribute('aria-labelledby'), doc.querySelector('h2').id)
    assert.equal(doc.querySelector('h2').textContent, 'Top rated')
  })
})

test('Discover shows the Store-kept shelf tab and reports a new choice to the Store', async () => {
  const { catalog: { CatalogList } } = await modules()
  await withDom(async ({ React, act, root, doc }) => {
    const listing = (id, community = {}) => ({ id, repository: `maker/${id}`, category: 'create', publisher: { login: 'maker' }, community,
      manifest: { id, name: id, version: '1.0.0', description: `${id} description`, store: { tagline: `${id} tagline` } } })
    const ratedListing = (id) => listing(id, { rating_count: 5, rating_average: 4.8 })
    const items = [ratedListing('r1'), ratedListing('r2'), ratedListing('r3'), listing('p1'), listing('p2'), listing('p3'), listing('p4')]
    const chosen = []
    await act(async () => root.render(React.createElement(CatalogList, { view: 'discover', items, allItems: items, token: 'test',
      highlightTab: 'top-rated', onHighlightTab: id => chosen.push(id), onPick: () => {}, onOpenCollection: () => {} })))
    const selected = doc.querySelector('[role="tab"][aria-selected="true"]')
    assert.equal(selected?.textContent, 'Top rated')
    await act(async () => doc.querySelector('[role="tab"][aria-selected="false"]').click())
    assert.deepEqual(chosen, ['picks'])
  })
})

test.after(async () => rm(buildDir, { recursive: true, force: true }))
