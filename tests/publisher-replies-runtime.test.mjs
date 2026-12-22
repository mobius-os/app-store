import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-publisher-replies')
test('reviews and ratings remain visible while all publisher reply UI is removed', async () => {
  const require = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
  const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const modules = {}
  for (const name of ['PublishedApps', 'CommunityFeedback']) {
    const build = await rolldown({ input: join(here, '..', 'ui', `${name}.jsx`), platform: 'node', tsconfig: false,
      external: ['react', 'react/jsx-runtime'],
      resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
      transform: { jsx: 'react-jsx' } })
    const output = join(buildDir, `${name}.mjs`)
    await build.write({ file: output, format: 'es' }); await build.close()
    modules[name] = await import(pathToFileURL(output).href)
  }
  const dom = new JSDOM('<div id="root"></div>')
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  let root = createRoot(dom.window.document.getElementById('root'))
  const review = { id: `rvw_${'a'.repeat(32)}`, stars: 4, author_handle: 'reader', review_text: 'Useful app',
    reply: { text: 'Legacy reply remains stored but hidden' } }
  const props = { app: { id: 42, name: 'Test app' }, state: { status: 'live', community_app_id: 'app_12345678',
    stats: { rating_average: 4, rating_count: 1, review_count: 1 } },
    onLoadReviews: async () => ({ items: [review] }) }
  const text = () => dom.window.document.body.textContent
  try {
    await act(async () => root.render(React.createElement(modules.PublishedApps.PublishedAppPage, props)))
    assert.match(text(), /Useful app/)
    assert.match(text(), /1 rating/)
    assert.equal(dom.window.document.querySelector('textarea'), null)
    assert.equal([...dom.window.document.querySelectorAll('button')].some(b => /reply/i.test(b.textContent)), false)
    assert.doesNotMatch(text(), /Legacy reply|Your reply/)
    await act(async () => root.render(React.createElement(modules.CommunityFeedback.CommunityFeedback, {
      canRate: true,
      feedback: { id: 'app_12345678', revision_id: 'rev_12345678', rating_average: 4, rating_count: 1,
        reviews_loaded: true, reviews: [review] },
    })))
    assert.match(text(), /Useful app/)
    assert.match(text(), /1 rating/)
    const doc = dom.window.document
    const button = name => [...doc.querySelectorAll('button')].find(b => (b.getAttribute('aria-label') || b.textContent) === name)
    assert.equal(doc.querySelector('textarea'), null, 'only the stars show until one is picked')
    await act(async () => button('4 stars').click())
    assert.ok(doc.querySelector('textarea'), 'picking a star opens the review composer')
    assert.equal(button('Post review').disabled, false)
    await act(async () => button('Cancel').click())
    assert.equal(doc.querySelector('textarea'), null)
    assert.equal(button('4 stars').getAttribute('aria-pressed'), 'false', 'Cancel puts the stars back')

    const sent = []
    const saved = { id: 'app_12345678', revision_id: 'rev_12345678', rating_average: 4, rating_count: 1,
      reviews_loaded: true, reviews: [review], user_review: { stars: 4, review_text: 'Handy' } }
    await act(async () => root.render(React.createElement(modules.CommunityFeedback.CommunityFeedback, {
      key: 'mine', canRate: true, feedback: saved, onSubmitFeedback: async (...args) => { sent.push(args); return true } })))
    assert.equal(doc.querySelector('textarea'), null)
    await act(async () => button('Edit your review').click())
    assert.equal(doc.querySelector('textarea').value, 'Handy')
    await act(async () => button('Update review').click())
    assert.deepEqual(sent, [[4, 'Handy']])
    assert.equal(doc.querySelector('textarea'), null, 'a saved review folds back to the stars')

    // Changing the stars and back is still an edit, and keyboard focus is never lost along the way.
    let finish
    let storeHasFocus = true
    doc.hasFocus = () => storeHasFocus
    let busy = false
    const edit = () => root.render(React.createElement(modules.CommunityFeedback.CommunityFeedback, {
      key: 'edit', canRate: true, feedback: saved, busy, onSubmitFeedback: () => new Promise(resolve => { finish = resolve }) }))
    const settle = ok => act(async () => { finish(ok); await null; busy = false; edit() })
    const save = () => act(async () => { button('Update review').click(); busy = true; edit() })
    await act(async () => edit())
    button('5 stars').focus()
    await act(async () => button('5 stars').click())
    assert.equal(doc.activeElement, button('5 stars'), 'picking a star keeps focus on it')
    await act(async () => button('4 stars').click())
    assert.ok(doc.querySelector('textarea'), 'the editor stays until Save or Cancel')
    await act(async () => button('Cancel').click())
    assert.equal(doc.activeElement, button('Edit your review'))
    await act(async () => button('Edit your review').click())
    assert.equal(doc.activeElement, doc.querySelector('textarea'))
    button('Update review').focus()
    await save()
    await settle(false)
    assert.equal(doc.activeElement, button('Update review'), 'a failed save leaves the editor ready to retry')
    // Focus that went to the Möbius shell leaves this page's body active, and stays in the shell.
    for (const ok of [false, true]) {
      storeHasFocus = true
      if (!doc.querySelector('textarea')) await act(async () => button('Edit your review').click())
      doc.activeElement.blur()
      await save()
      storeHasFocus = false
      await settle(ok)
      assert.ok(doc.activeElement === doc.body, `a ${ok ? 'finished' : 'failed'} save does not pull focus back into the Store`)
    }
    storeHasFocus = true
    await act(async () => button('Edit your review').click())
    await save()
    await settle(true)
    assert.equal(doc.activeElement, button('Edit your review'))
    assert.equal(dom.window.document.querySelector('[aria-label="Publisher reply"]'), null)
    assert.doesNotMatch(text(), /Legacy reply|Publisher reply/)
  } finally {
    await act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, old)
    await rm(buildDir, { recursive: true, force: true })
  }
})
