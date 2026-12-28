import assert from 'node:assert/strict'
import test, { mock } from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { JSDOM } from 'jsdom'
import React, { act } from 'react'
import { inLibrary } from './publish-step-host.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-listing-agent')

async function loadUi(file) {
  const require = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
  const { rolldown } = await import(pathToFileURL(require.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const build = await rolldown({ input: join(here, '..', 'ui', file), platform: 'node', tsconfig: false,
    external: ['react', 'react/jsx-runtime'],
    resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'runtime-icon-stub.mjs') } },
    transform: { jsx: 'react-jsx' } })
  const output = join(buildDir, file.replace(/\.jsx$/, '.mjs'))
  await build.write({ file: output, format: 'es' }); await build.close()
  return import(pathToFileURL(output).href)
}

async function withDom(run) {
  const dom = new JSDOM('<div id="root"></div>')
  const keys = ['window', 'document', 'HTMLElement', 'IS_REACT_ACT_ENVIRONMENT']
  const old = Object.fromEntries(keys.map(key => [key, globalThis[key]]))
  Object.assign(globalThis, { window: dom.window, document: dom.window.document,
    HTMLElement: dom.window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
  // Loaded after the document exists, so React listens for real typing.
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.window.document.getElementById('root'))
  try {
    await run(dom, root)
  } finally {
    await act(async () => root.unmount()); dom.window.close(); Object.assign(globalThis, old)
  }
}

const checklist = (done) => ['description', 'screenshots', 'license'].map((id) => ({
  id, label: id[0].toUpperCase() + id.slice(1), done: done.includes(id), message: done.includes(id) ? '' : `Add ${id}`,
}))

test('one agent works the listing: rows lock, its parts fill the form, the owner’s edits stay', async () => {
  const { PublisherTab } = await loadUi('PublisherTab.jsx')
  await withDom(async (dom, root) => {
    mock.timers.enable({ apis: ['setInterval'] })
    const doc = dom.window.document
    const app = { id: 7, name: 'Scorekeeper', slug: 'scorekeeper', source_dir: '/data/apps/scorekeeper' }
    const requests = []
    const opened = []
    let status = null
    let previewReads = 0
    let preview = { ready: false, accepted_commit: 'a'.repeat(40),
      draft: { tagline: 'Keep score.', description: '', screenshots: [] }, checklist: checklist([]) }
    const buttons = (label) => [...doc.querySelectorAll('button')].filter(b => b.textContent.trim() === label)
    async function click(label) {
      const [button] = buttons(label)
      assert.ok(button, label)
      await act(async () => button.click())
    }
    async function poll() {
      await act(async () => {
        mock.timers.tick(5000)
        for (let i = 0; i < 20; i += 1) await Promise.resolve()
      })
    }
    const tagline = () => doc.querySelector('.st-edit-field > input')
    const save = () => buttons('Save listing')[0]
    async function typeTagline(value) {
      await act(async () => {
        const input = tagline()
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, value)
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
      })
    }
    async function appUpdated(appId) {
      await act(async () => {
        dom.window.dispatchEvent(new dom.window.MessageEvent('message', { source: dom.window,
          data: { type: 'moebius:managed-app-event', event: { type: 'app_updated', appId: String(appId) } } }))
        for (let i = 0; i < 20; i += 1) await Promise.resolve()
      })
    }
    try {
      await act(async () => root.render(React.createElement(inLibrary(PublisherTab), {
        installed: [app], identity: { linked: true }, viewer: { github: { connected: true, login: 'owner' } },
        onRefreshPublicationStates() {},
        onListingAgent: async (...args) => { requests.push(args); status = { id: 'c1', running: true }; return { chatId: 'c1' } },
        onListingAgentStatus: async () => status,
        onOpenChat: (id) => opened.push(id),
        onPreviewLocal: async () => { previewReads += 1; return preview },
      })))
      await click('Publish an app')
      await click('Prepare listing')
      assert.equal(buttons('Ask an agent').length, 2, 'the license is the owner’s choice, never an agent’s')

      await click('Ask an agent')
      assert.equal(requests[0][2], 'description')
      assert.equal(buttons('Ask an agent').length, 1, 'the part being worked on cannot be asked for twice')
      assert.equal(buttons('Agent working…').length, 1)
      await click('Agent working…')
      assert.deepEqual(opened, ['c1'], 'its row opens the agent’s chat')
      assert.equal(buttons('Do the rest too').length, 1)

      // The owner keeps editing while the agent works, but saving waits for it:
      // a save now would race the agent's own writes to the same source.
      await typeTagline('My tagline')
      assert.equal(tagline().value, 'My tagline')
      assert.equal(save().disabled, true)
      assert.match(doc.body.textContent, /The agent is still working\. Save when it finishes/)

      // Polls while the agent works read only its status, not the whole listing.
      const readsBefore = previewReads
      await poll()
      await poll()
      assert.equal(previewReads, readsBefore)

      // The agent applies the description (and its own tagline idea).
      preview = { ...preview, accepted_commit: 'b'.repeat(40),
        draft: { tagline: 'Agent tagline', description: 'A tiny score keeper.', screenshots: [] },
        checklist: checklist(['description']) }
      const editorBefore = doc.querySelector('.st-listing-editor')
      await appUpdated(8)
      assert.equal(previewReads, readsBefore, 'another app’s update is not this listing')
      await appUpdated(7)
      assert.equal(previewReads, readsBefore + 1)
      assert.equal(doc.querySelector('.st-listing-editor textarea').value, 'A tiny score keeper.', 'filled in without copy and paste')
      assert.equal(tagline().value, 'My tagline', 'the owner’s edit is never overwritten')
      assert.equal(doc.querySelector('.st-listing-editor'), editorBefore, 'the form is not remounted under the owner')
      assert.match(doc.querySelector('.st-agent-conflicts').textContent, /The agent wrote a new tagline/)
      assert.match(doc.querySelector('.st-agent-conflicts').textContent, /Agent tagline/)
      assert.equal(buttons('Agent working…').length, 0, 'a finished part shows done, not working')

      await click('Use the agent’s')
      assert.equal(tagline().value, 'Agent tagline')
      assert.equal(doc.querySelector('.st-agent-conflicts'), null)

      // Another part goes to the same agent.
      await click('Ask an agent')
      assert.equal(requests.length, 2)
      assert.equal(requests[1][2], 'screenshots')
      assert.equal(buttons('Agent working…').length, 1)

      // It finishes: the turn's end re-reads the listing once, and two quiet
      // polls end the working state.
      preview = { ...preview, accepted_commit: 'c'.repeat(40),
        asset_root: '/assets/',
        draft: { ...preview.draft, screenshots: [{ src: 'static/store/a.png', alt: 'Scores', label: '' }] },
        checklist: checklist(['description', 'screenshots']) }
      status = { id: 'c1', running: false, awaitingOwner: false }
      const readsAtEnd = previewReads
      await poll()
      assert.equal(previewReads, readsAtEnd + 1, 'a finished turn picks up parts the app events missed')
      assert.equal(doc.querySelectorAll('.st-edit-shot').length, 1)
      assert.equal(doc.querySelector('.st-edit-shot img')?.getAttribute('src'), '/assets/static/store/a.png',
        'the agent’s screenshot arrives as its image, not an empty slot')
      assert.equal(buttons('View agent work').length, 1)
      await poll()
      assert.equal(previewReads, readsAtEnd + 1)
      assert.equal(buttons('View agent work').length, 0)
      assert.equal(buttons('Do it all with an agent').length, 0)
      assert.match(doc.body.textContent, /What’s left is up to you/, 'only the license is missing')
      assert.equal(buttons('Ask an agent').length, 0)
      await typeTagline('Final tagline')
      assert.equal(save().disabled, false, 'saving is open again once the agent is done')
    } finally {
      mock.timers.reset()
    }
  })
})

test('publish consent names one revision: an agent’s new revision asks for it again', async () => {
  const { PublisherTab } = await loadUi('PublisherTab.jsx')
  await withDom(async (dom, root) => {
    const doc = dom.window.document
    const app = { id: 7, name: 'Scorekeeper', slug: 'scorekeeper', source_dir: '/data/apps/scorekeeper' }
    const commitA = 'a'.repeat(40)
    const commitB = 'b'.repeat(40)
    const published = []
    let status = null
    let preview = { ready: true, accepted_commit: commitA, name: 'Scorekeeper', icon_url: '',
      repository_name: 'scorekeeper', listing: { tagline: 'Keep score.', description: 'A score keeper.' },
      draft: { tagline: 'Keep score.', description: 'A score keeper.', screenshots: [] },
      checklist: checklist(['description', 'screenshots', 'license']) }
    const button = (label) => [...doc.querySelectorAll('button')].find(b => b.textContent.trim() === label)
    const consent = () => doc.querySelector('.st-publish-consent input')
    async function click(element) {
      assert.ok(element)
      await act(async () => element.click())
    }
    await act(async () => root.render(React.createElement(inLibrary(PublisherTab), {
      installed: [app], identity: { linked: true }, viewer: { github: { connected: true, login: 'owner' } },
      onRefreshPublicationStates() {},
      onListingAgent: async () => { status = { id: 'c1', running: true }; return { chatId: 'c1' } },
      onListingAgentStatus: async () => status,
      onPreviewLocal: async () => preview,
      onPublishLocal: async (...args) => { published.push(args); return false },
    })))
    await click(button('Publish an app'))
    await click(button('Prepare listing'))
    await click(button('Improve with an agent'))
    assert.ok(button('Agent working…View'), 'the agent works on the listing')

    // The owner reviews revision A and consents to it, up to the last step.
    await click(consent())
    assert.equal(consent().checked, true)
    assert.equal(button('Publish app').disabled, false, 'A can be published')

    // The agent applies a part: revision B is now the accepted one.
    preview = { ...preview, accepted_commit: commitB,
      listing: { ...preview.listing, tagline: 'Agent tagline' },
      draft: { ...preview.draft, tagline: 'Agent tagline' } }
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.MessageEvent('message', { source: dom.window,
        data: { type: 'moebius:managed-app-event', event: { type: 'app_updated', appId: '7' } } }))
      for (let i = 0; i < 20; i += 1) await Promise.resolve()
    })
    assert.match(doc.querySelector('.st-listing-page .st-dh').textContent, /Agent tagline/, 'revision B is shown')
    assert.equal(consent().checked, false, 'consent given for A does not carry over to B')
    assert.equal(button('Publish app').disabled, true, 'B cannot be published without fresh consent')
    assert.deepEqual(published, [])

    // Fresh consent publishes exactly the revision now shown.
    await click(consent())
    await click(button('Publish app'))
    assert.deepEqual(published, [[7, 'scorekeeper', commitB]])
  })
})

test('the Category and License rows lead to the owner’s pickers and never show agent work', async () => {
  const { ListingChecklist } = await loadUi('ListingEditor.jsx')
  await withDom(async (dom, root) => {
    const chosen = []
    const asked = []
    const onChoose = { category: () => chosen.push('category'), license: () => chosen.push('license') }
    await act(async () => root.render(React.createElement(ListingChecklist, {
      checklist: [...checklist([]), { id: 'category', label: 'Category', done: false }], agentBusy: false,
      agent: { parts: ['all'], awaitingOwner: false },
      onAgent: (id) => asked.push(id), onViewAgent() {}, onChoose,
    })))
    const rows = [...dom.window.document.querySelectorAll('li')]
    assert.equal(rows.filter((row) => /Agent working/.test(row.textContent)).length, 2, 'the agent works the other rows')
    for (const label of ['Category', 'License']) {
      const row = rows.find((entry) => entry.textContent.includes(label))
      assert.doesNotMatch(row.textContent, /Agent working|Ask an agent/)
      await act(async () => row.querySelector('button').click())
    }
    assert.deepEqual(chosen, ['category', 'license'])
    assert.deepEqual(asked, [])

    await act(async () => root.render(React.createElement(ListingChecklist, {
      checklist: checklist([]), agentBusy: false, agent: { parts: ['description'], awaitingOwner: true },
      onAgent: (id) => asked.push(id), onViewAgent() {}, onChoose,
    })))
    const ask = [...dom.window.document.querySelectorAll('button')].filter((b) => /Ask an agent|Do the rest too/.test(b.textContent))
    assert.equal(ask.length, 2)
    assert.ok(ask.every((b) => b.disabled), 'no new request while the agent waits on the owner’s answer')

    await act(async () => root.render(React.createElement(ListingChecklist, {
      checklist: checklist([]), agentBusy: false, onAgent() {}, onViewAgent() {},
    })))
    const plain = [...dom.window.document.querySelectorAll('li')].find((row) => row.textContent.includes('License'))
    assert.equal(plain.querySelector('button'), null, 'no picker on this Möbius: nothing to hand off either')
  })
})

test('an agent is offered the whole listing only while it could do some of it', async () => {
  const { ListingChecklist } = await loadUi('ListingEditor.jsx')
  await withDom(async (dom, root) => {
    const text = async (...open) => {
      await act(async () => root.render(React.createElement(ListingChecklist, {
        checklist: ['description', 'category', 'license', 'payments']
          .map((id) => ({ id, label: id, done: !open.includes(id), automatic: id === 'payments' })),
        agentBusy: false, onAgent() {}, onViewAgent() {},
      })))
      return dom.window.document.body.textContent
    }
    for (const open of [['category'], ['license'], ['category', 'license'], ['category', 'payments']]) {
      const left = await text(...open)
      assert.doesNotMatch(left, /agent/, `only the owner can settle ${open}`)
      assert.match(left, /What’s left is up to you/)
    }
    assert.match(await text('category', 'description'), /Do it all with an agent/)
  })
})

test.after(() => rm(buildDir, { recursive: true, force: true }))

test('a payouts answer is asked again without losing edits, and never handed to an agent', async () => {
  const { PublisherTab } = await loadUi('PublisherTab.jsx')
  await withDom(async (dom, root) => {
    const doc = dom.window.document
    const app = { id: 7, name: 'Scorekeeper', slug: 'scorekeeper', source_dir: '/data/apps/scorekeeper' }
    const requests = []
    const payments = (message) => ({ id: 'payments', label: 'Payments', done: false, automatic: true, message })
    const draft = { tagline: 'Keep score.', description: 'Scores.', screenshots: [] }
    const at = (list) => ({ ready: list.every((item) => item.done), accepted_commit: 'a'.repeat(40), draft,
      listing: list.every((item) => item.done) ? draft : null, checklist: list })
    const all = ['description', 'screenshots', 'license']
    let preview = at([payments('Set up payouts first.'), ...checklist(['screenshots', 'license'])])
    const buttons = (label) => [...doc.querySelectorAll('button')].filter(b => b.textContent.trim() === label)
    async function click(label) {
      const [button] = buttons(label)
      assert.ok(button, label)
      await act(async () => button.click())
    }
    const tagline = () => doc.querySelector('.st-edit-field > input')
    await act(async () => root.render(React.createElement(inLibrary(PublisherTab), {
      installed: [app], identity: { linked: true }, viewer: { github: { connected: true, login: 'owner' } },
      onRefreshPublicationStates() {},
      onListingAgent: async (...args) => { requests.push(args); return null },
      onListingAgentStatus: async () => null,
      onPreviewLocal: async () => { if (preview instanceof Error) throw preview; return preview },
    })))
    await click('Publish an app')
    await click('Prepare listing')
    await click('Do it all with an agent')
    assert.match(requests[0][1], /Add description/)
    assert.doesNotMatch(requests[0][1], /payouts/i)

    // Only the payouts are left: nothing here is an agent's to do.
    preview = at([payments('Set up payouts first.'), ...checklist(all)])
    await click('Back')
    await click('Prepare listing')
    assert.equal(buttons('Do it all with an agent').length, 0)
    assert.match(doc.body.textContent, /What’s left is about your payouts/)

    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(tagline(), 'My words')
      tagline().dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
    const blocked = preview
    preview = new Error('offline')
    await click('Check again')
    assert.match(doc.body.textContent, /could not be checked just now/)
    assert.match(doc.body.textContent, /Set up payouts first/)

    // The same version, now with another answer: unknown, then yes.
    preview = at([payments('Möbius couldn’t check whether you can be paid.'), ...checklist(all)])
    assert.equal(preview.accepted_commit, blocked.accepted_commit)
    await click('Check again')
    assert.match(doc.body.textContent, /couldn’t check whether you can be paid/)
    assert.doesNotMatch(doc.body.textContent, /could not be checked just now|Ready to publish/)
    preview = at(checklist(all))
    await click('Check again')
    assert.equal(buttons('Check again').length, 0)
    assert.match(doc.body.textContent, /Ready to publish/)
    assert.equal(tagline().value, 'My words', 'unsaved edits stay open')
    assert.equal(buttons('Save listing')[0].disabled, false)
    await click('Back to publishing')
    assert.match(doc.body.textContent, /Publish app/)
  })
  await rm(buildDir, { recursive: true, force: true })
})

// Each preview read is held until the test answers it, in any order.
async function withHeldPreviews(run, { agentStatus = null, props = {} } = {}) {
  const { PublisherTab } = await loadUi('PublisherTab.jsx')
  await withDom(async (dom, root) => {
    const doc = dom.window.document
    const apps = [7, 8].map((id) => ({ id, name: `App ${id}`, slug: `app-${id}`, source_dir: `/data/apps/app-${id}` }))
    const reads = []
    const images = []
    const saves = []
    const settle = async (change) => act(async () => {
      change()
      for (let i = 0; i < 20; i += 1) await Promise.resolve()
    })
    const button = (label) => [...doc.querySelectorAll('button')].find(b => b.textContent.trim() === label)
    await act(async () => root.render(React.createElement(inLibrary(PublisherTab), {
      installed: apps, identity: { linked: true }, viewer: { github: { connected: true, login: 'owner' } },
      onRefreshPublicationStates() {},
      onListingAgentStatus: async () => agentStatus,
      onPreviewLocal: (id) => new Promise((resolve, reject) => reads.push({ id, resolve, reject })),
      onSaveListing: async (...args) => { saves.push(args) },
      onPrepareImage: () => new Promise((resolve, reject) => images.push({ resolve, reject })),
      ...props,
    })))
    const ui = {
      doc, reads, images, saves, settle, button,
      async click(label) {
        assert.ok(button(label), label)
        await settle(() => button(label).click())
      },
      prepare: (id) => settle(() => doc.querySelector(`[data-focus-return="publish:${id}"]`).click()),
      answer: (read, preview) => settle(() => read.resolve(preview)),
      tagline: () => doc.querySelector('.st-edit-field > input'),
      type: (value, field = ui.tagline()) => settle(() => {
        Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(field, value)
        field.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
      }),
      pick: (label) => settle(() => {
        const input = doc.querySelector(`input[aria-label="${label}"]`)
        Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'a.png' }] })
        input.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
      }),
      appUpdated: (id) => settle(() => dom.window.dispatchEvent(new dom.window.MessageEvent('message', { source: dom.window,
        data: { type: 'moebius:managed-app-event', event: { type: 'app_updated', appId: String(id) } } }))),
    }
    await ui.click('Publish an app')
    await run(ui)
  })
  await rm(buildDir, { recursive: true, force: true })
}

test('a version sent before a payouts refusal can be looked for on GitHub, and opens again once found', async () => {
  const lookups = []
  let refreshed = 0
  await withHeldPreviews(async (ui) => {
    const name = () => ui.doc.querySelector('.st-find-sent input')
    const status = () => ui.doc.querySelector('.st-find-sent [role="status"]').textContent
    await ui.prepare(7)
    // Something else is missing too, so this version was never sent.
    const unfinished = listingAt('a', true)
    unfinished.checklist[1].done = false
    await ui.answer(ui.reads[0], unfinished)
    assert.equal(name(), null)
    await ui.click('Back')

    await ui.prepare(7)
    await ui.answer(ui.reads[1], listingAt('a', true))
    await ui.type('chosen-by-hand', name())
    await ui.click('Look on GitHub')
    await ui.click('Looking…')
    assert.deepEqual(lookups.map((lookup) => lookup.args), [[7, 'chosen-by-hand']], 'one search at a time')
    await ui.settle(() => lookups[0].resolve({ found: false }))
    assert.equal(status(), 'This version isn’t in owner/chosen-by-hand.')
    assert.equal(ui.reads.length, 2, 'nothing changed, so nothing is read again')

    await ui.click('Look on GitHub')
    await ui.settle(() => lookups[1].reject(new Error('GitHub is busy.')))
    assert.equal(status(), 'GitHub is busy.')

    // Found, though the listing cannot be read again yet.
    await ui.click('Look on GitHub')
    const before = refreshed
    await ui.settle(() => lookups[2].resolve({ found: true }))
    await ui.settle(() => ui.reads[2].reject(new Error('offline')))
    assert.match(status(), /Choose Check again/)
    assert.equal(refreshed, before + 1, 'Your apps shows it as public')
    await ui.click('Check again')
    await ui.answer(ui.reads[3], listingAt('a', false))
    assert.match(ui.doc.body.textContent, /Publish app/)
    await ui.settle(() => ui.doc.querySelector('.st-review-row[aria-expanded]').click())
    assert.equal(ui.doc.querySelector('.st-publisher-repository-name input').value, 'chosen-by-hand',
      'publishing goes on under the name it was found with')

    // An answer for a review that was left changes nothing in the next one.
    await ui.click('Back')
    await ui.prepare(7)
    await ui.answer(ui.reads[4], listingAt('a', true))
    await ui.click('Look on GitHub')
    await ui.click('Back')
    await ui.prepare(8)
    await ui.answer(ui.reads[5], listingAt('b', true))
    await ui.settle(() => lookups[3].resolve({ found: false }))
    assert.equal(status(), '')
  }, { props: {
    onFindPublished: (...args) => new Promise((resolve, reject) => lookups.push({ args, resolve, reject })),
    onRefreshPublicationStates() { refreshed += 1 },
  } })
})

const listingAt = (commit, blocked, fields = {}) => {
  const draft = { tagline: 'Keep score.', description: 'Scores.', screenshots: [], ...fields }
  return { ready: !blocked, accepted_commit: commit.repeat(40), draft, listing: blocked ? null : draft,
    checklist: [...(blocked ? [{ id: 'payments', label: 'Payments', done: false, automatic: true, message: 'Set up payouts first.' }] : []),
      ...checklist(['description', 'screenshots', 'license'])] }
}

test('a payouts check belongs to the review that asked, not to the next one', async () => {
  await withHeldPreviews(async (ui) => {
    await ui.prepare(7)
    await ui.answer(ui.reads[0], listingAt('a', true))
    await ui.click('Check again')
    await ui.click('Back')

    // The same app again: the late answer neither opens it early nor replaces it.
    await ui.prepare(7)
    await ui.answer(ui.reads[1], listingAt('a', true))
    assert.ok(!ui.tagline(), 'still preparing')
    await ui.answer(ui.reads[2], listingAt('a', false))
    assert.match(ui.doc.body.textContent, /Ready to publish/)
    await ui.click('Back')

    // Another app: only its own check settles its button.
    await ui.prepare(7)
    await ui.answer(ui.reads[3], listingAt('a', true))
    await ui.click('Check again')
    await ui.click('Back')
    await ui.prepare(8)
    await ui.answer(ui.reads[5], listingAt('b', true))
    await ui.click('Check again')
    await ui.answer(ui.reads[4], listingAt('a', false))
    assert.equal(ui.button('Checking…')?.getAttribute('aria-disabled'), 'true')
    assert.match(ui.doc.body.textContent, /Not ready yet/)
    await ui.settle(() => ui.reads[6].reject(new Error('offline')))
    assert.match(ui.doc.body.textContent, /could not be checked just now/)
  })
})

test('an older reading of a listing never replaces a newer one', async () => {
  await withHeldPreviews(async (ui) => {
    await ui.prepare(7)
    await ui.answer(ui.reads[0], listingAt('a', true))
    await ui.appUpdated(7)
    await ui.click('Check again')
    await ui.answer(ui.reads[2], listingAt('b', false, { tagline: 'Newer.' }))
    assert.match(ui.doc.body.textContent, /Ready to publish/)
    await ui.answer(ui.reads[1], listingAt('a', true))
    assert.match(ui.doc.body.textContent, /Ready to publish/)
    assert.match(ui.doc.body.textContent, /Newer\./)

    // Opening the listing is a read like any other: an agent's newer one wins.
    await ui.click('Back')
    await ui.prepare(7)
    await ui.appUpdated(7)
    await ui.answer(ui.reads[4], listingAt('c', true))
    await ui.type('My words')
    await ui.answer(ui.reads[3], listingAt('b', true))
    assert.equal(ui.tagline().value, 'My words')
  }, { agentStatus: { id: 'c1', running: true } })
})

test('payouts clearing never drops an image that is still being prepared', async () => {
  for (const [label, arrived] of [
    ['Add a banner image', '.st-edit-hero img'],
    ['Change app icon', '.st-edit-icon img'],
    ['Add a screenshot', '.st-edit-shot img'],
  ]) {
    await withHeldPreviews(async (ui) => {
      await ui.prepare(7)
      await ui.answer(ui.reads[0], listingAt('a', true))
      await ui.click('Check again')
      await ui.pick(label)
      await ui.answer(ui.reads[1], listingAt('a', false))
      assert.match(ui.doc.body.textContent, /Ready to publish/)
      assert.equal(ui.button('Back to publishing').disabled, true, `${label}: still being prepared`)
      await ui.settle(() => ui.images[0].resolve({ url: 'blob:picked' }))
      assert.equal(ui.doc.querySelector(arrived)?.getAttribute('src'), 'blob:picked', label)
      assert.equal(ui.button('Save listing').disabled, false)
      assert.equal(ui.button('Back to publishing').disabled, false)
    })
  }
  await withHeldPreviews(async (ui) => {
    await ui.prepare(7)
    await ui.answer(ui.reads[0], listingAt('a', true))
    await ui.click('Check again')
    await ui.pick('Add a screenshot')
    // A newer version brings a screenshot of its own: both are kept.
    await ui.answer(ui.reads[1], listingAt('b', false, { screenshots: [{ src: 'static/store/a.png', alt: 'Scores', label: '' }] }))
    await ui.settle(() => ui.images[0].resolve({ url: 'blob:picked' }))
    assert.equal(ui.doc.querySelectorAll('.st-edit-shot').length, 2)
    await ui.pick('Add a screenshot')
    await ui.settle(() => ui.images[1].reject(new Error('Too large.')))
    assert.match(ui.doc.body.textContent, /Too large\./)
  })
})

test('an image and a payouts answer that land together are both kept', async () => {
  for (const [label, arrived] of [
    ['Add a banner image', '.st-edit-hero img'],
    ['Change app icon', '.st-edit-icon img'],
    ['Add a screenshot', '.st-edit-shot img'],
  ]) {
    for (const imageFirst of [true, false]) {
      await withHeldPreviews(async (ui) => {
        await ui.prepare(7)
        await ui.answer(ui.reads[0], listingAt('a', true))
        await ui.click('Check again')
        await ui.pick(label)
        await ui.settle(() => {
          const land = [() => ui.images[0].resolve({ url: 'blob:picked', data: 'x' }), () => ui.reads[1].resolve(listingAt('a', false))]
          for (const settle of imageFirst ? land : land.reverse()) settle()
        })
        assert.equal(ui.doc.querySelector(arrived)?.getAttribute('src'), 'blob:picked', label)
        assert.equal(ui.button('Save listing').disabled, false, label)
      })
    }
  }
})

test('an image chosen as the payouts answer lands is kept, and so is its error', async () => {
  for (const outcome of ['image', 'error']) {
    await withHeldPreviews(async (ui) => {
      await ui.prepare(7)
      await ui.answer(ui.reads[0], listingAt('a', true))
      await ui.click('Check again')
      // One turn: the file is chosen and the answer lands before any render.
      await ui.settle(() => {
        const input = ui.doc.querySelector('input[aria-label="Add a banner image"]')
        Object.defineProperty(input, 'files', { configurable: true, value: [{ name: 'a.png' }] })
        input.dispatchEvent(new ui.doc.defaultView.Event('change', { bubbles: true }))
        ui.reads[1].resolve(listingAt('a', false))
      })
      await ui.settle(() => (outcome === 'image'
        ? ui.images[0].resolve({ url: 'blob:picked', data: 'x' })
        : ui.images[0].reject(new Error('Too large.'))))
      if (outcome === 'image') assert.equal(ui.doc.querySelector('.st-edit-hero img')?.getAttribute('src'), 'blob:picked')
      else assert.match(ui.doc.body.textContent, /Too large\./)
    })
  }
})

test('a category chosen but not saved survives a payouts answer', async () => {
  const choose = (ui, title) => ui.settle(() => (
    [...ui.doc.querySelectorAll('.st-cat-chip')].find((chip) => chip.textContent === title).click()))
  const chosen = (ui) => ui.doc.querySelector('.st-cat-chip.is-active')?.textContent
  const other = listingAt('a', true, { category: 'productivity' })
  other.checklist[0].message = 'Payouts are paused.'
  for (const answer of [listingAt('a', false, { category: 'productivity' }), other]) {
    await withHeldPreviews(async (ui) => {
      await ui.prepare(7)
      await ui.answer(ui.reads[0], listingAt('a', true, { category: 'productivity' }))
      await choose(ui, 'Everyday')
      await ui.click('Check again')
      await ui.answer(ui.reads[1], answer)
      assert.equal(chosen(ui), 'Everyday')
      assert.equal(ui.button('Save listing').disabled, false)
    })
  }
  // An agent's category reaches the form, or is offered beside the owner's own.
  await withHeldPreviews(async (ui) => {
    await ui.prepare(7)
    await ui.answer(ui.reads[0], listingAt('a', true, { category: 'productivity' }))
    await ui.click('Check again')
    await ui.answer(ui.reads[1], listingAt('b', true, { category: 'everyday' }))
    assert.equal(chosen(ui), 'Everyday')
    await choose(ui, 'Create')
    await ui.click('Check again')
    await ui.answer(ui.reads[2], listingAt('c', true, { category: 'explore' }))
    assert.equal(chosen(ui), 'Create')
    assert.match(ui.doc.querySelector('.st-agent-conflicts').textContent, /new category.*Learn & explore/)
  })
})

test('a screenshot that finds every slot taken waits for the owner to choose', async () => {
  const shots = (count) => ({ screenshots: Array.from({ length: count }, (_, index) => (
    { src: `static/store/${index}.png`, alt: `Shot ${index}`, label: '' })) })
  const fill = async (ui) => {
    await ui.prepare(7)
    await ui.answer(ui.reads[0], listingAt('a', true, shots(4)))
    await ui.click('Check again')
    await ui.pick('Add a screenshot')
    await ui.answer(ui.reads[1], listingAt('b', true, shots(5)))
    await ui.settle(() => ui.images[0].resolve({ url: 'blob:picked', data: 'x' }))
    assert.equal(ui.doc.querySelectorAll('.st-edit-shot').length, 5)
    assert.equal(ui.doc.querySelector('.st-edit-held img').getAttribute('src'), 'blob:picked')
  }
  await withHeldPreviews(async (ui) => {
    await fill(ui)
    await ui.type('My words')
    assert.equal(ui.button('Save listing').disabled, true, 'saving would lose the new one')
    await ui.settle(() => ui.doc.querySelector('[aria-label="Remove screenshot 2"]').click())
    assert.equal(ui.doc.querySelector('.st-edit-held'), null)
    const images = [...ui.doc.querySelectorAll('.st-edit-shot img')].map((image) => image.getAttribute('src'))
    assert.equal(images.length, 5)
    assert.equal(images.at(-1), 'blob:picked')
    await ui.click('Save listing')
    await ui.answer(ui.reads[2], listingAt('b', true, shots(5)))
    assert.equal(ui.saves[0][1].screenshots.length, 5)
  })
  await withHeldPreviews(async (ui) => {
    await fill(ui)
    await ui.click('Don’t add it')
    assert.equal(ui.doc.querySelector('.st-edit-held'), null)
    assert.equal(ui.doc.querySelectorAll('.st-edit-shot').length, 5)
  })
})

test('a listing whose payouts could not be checked can still be published, and says so', async () => {
  // Möbius holds the listing back only on a real no; while it is unknown the
  // listing is ready and still carries the item.
  const unknown = { ...listingAt('a', true), ready: true }
  unknown.listing = unknown.draft
  unknown.checklist[0].message = 'Möbius couldn’t check whether you can be paid.'
  const stage = (ui) => ui.doc.querySelector('.st-listing-review-top span').textContent
  await withHeldPreviews(async (ui) => {
    await ui.prepare(7)
    await ui.answer(ui.reads[0], unknown)
    assert.equal(stage(ui), 'Payouts not checked')
    // jsdom calls the page unfocused once a focused button is removed; browsers don't.
    ui.doc.hasFocus = () => true
    await ui.settle(() => ui.doc.querySelector('.st-review-row[aria-expanded]').click())
    assert.ok(ui.doc.querySelector('.st-publisher-repository-name input'), 'the repository can be named')
    assert.ok(ui.button('Publish app'))
    // A failed check keeps the button, its focus and the way to publish.
    ui.button('Check again').focus()
    await ui.click('Check again')
    assert.equal(ui.doc.activeElement.textContent, 'Checking…')
    await ui.click('Checking…')
    assert.equal(ui.reads.length, 2, 'one check at a time')
    await ui.settle(() => ui.reads[1].reject(new Error('offline')))
    assert.match(ui.doc.querySelector('[role="alert"]').textContent, /could not be checked just now/)
    assert.equal(ui.doc.activeElement.textContent, 'Check again')
    // A real no holds the listing back; not knowing again puts it on offer.
    await ui.click('Check again')
    await ui.answer(ui.reads[2], listingAt('a', true))
    assert.equal(stage(ui), 'Not ready yet')
    assert.equal(ui.button('Publish app'), undefined)
    assert.ok(ui.doc.querySelector('.st-listing-review').contains(ui.doc.activeElement), 'focus stays in the review')
    await ui.click('Check again')
    await ui.answer(ui.reads[3], unknown)
    assert.equal(stage(ui), 'Payouts not checked')
    await ui.click('Check again')
    await ui.answer(ui.reads[4], listingAt('a', false))
    assert.equal(stage(ui), 'Ready to publish')
    assert.equal(ui.button('Check again'), undefined)
  })
})

test('Check again keeps keyboard focus while it waits and after it fails', async () => {
  await withHeldPreviews(async (ui) => {
    await ui.prepare(7)
    await ui.answer(ui.reads[0], listingAt('a', true))
    const check = ui.button('Check again')
    check.focus()
    await ui.click('Check again')
    assert.equal(check.disabled, false, 'a disabled button would drop focus to the page')
    await ui.click('Checking…')
    assert.equal(ui.reads.length, 2, 'waiting, it asks nothing more')
    await ui.settle(() => ui.reads[1].reject(new Error('offline')))
    assert.ok(ui.doc.activeElement === check)
    await ui.click('Check again')
    assert.equal(ui.reads.length, 3)
  })
})

test('a banner that can’t be used is still to do; a left-out one is not', async () => {
  const { ListingChecklist } = await loadUi('ListingEditor.jsx')
  await withDom(async (dom, root) => {
    const doc = dom.window.document
    const show = (done) => act(async () => root.render(React.createElement(ListingChecklist, {
      checklist: [...listingAt('a', true).checklist,
        { id: 'hero', label: 'Banner image', optional: true, done, message: done ? '' : 'The banner image is missing.' }],
      agentBusy: false, onAgent() {}, onViewAgent() {},
    })))
    await show(false)
    assert.match(doc.body.textContent, /2 of 5 still needed/)
    assert.match(doc.body.textContent, /Do it all with an agent/)
    assert.doesNotMatch(doc.body.textContent, /What’s left is about your payouts/)
    await show(true)
    assert.match(doc.body.textContent, /1 of 4 still needed/)
    assert.doesNotMatch(doc.body.textContent, /Do it all with an agent/)
    assert.match(doc.body.textContent, /What’s left is about your payouts/)
  })
  await rm(buildDir, { recursive: true, force: true })
})
