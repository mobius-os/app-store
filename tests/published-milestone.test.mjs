import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-published-milestone')

async function publishedModule() {
  const requireFromFrontend = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
  const { rolldown } = await import(pathToFileURL(requireFromFrontend.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const build = await rolldown({
    input: join(here, '..', 'ui', 'PublishedApps.jsx'), platform: 'node', tsconfig: false,
    external: ['react', 'react/jsx-runtime'], transform: { jsx: 'react-jsx' },
    resolve: { alias: { '@openai/apps-sdk-ui/components/Icon': join(here, 'sdk-icon-stub.mjs') } },
  })
  const output = join(buildDir, 'published.mjs')
  await build.write({ file: output, format: 'es' })
  await build.close()
  return import(pathToFileURL(output).href)
}

const live = (installs, ratingCount = 0, ratingAverage = null) => ({
  status: 'live', stats: { installs, rating_count: ratingCount, rating_average: ratingAverage },
})

test('a published app shows only real milestones since the creator last looked', async () => {
  const { publishedMilestone } = await publishedModule()
  assert.equal(publishedMilestone(undefined, live(4)), '', 'the first look only records the numbers')
  assert.equal(publishedMilestone({ installs: 4, ratings: 0 }, live(4)), '', 'nothing new, nothing shown')
  assert.equal(publishedMilestone({ installs: 2, ratings: 0 }, live(4)), '+2 since you last looked')
  assert.equal(publishedMilestone({ installs: 4, ratings: 0 }, live(5, 1, 5)), 'First rating · ★ 5', 'a first rating outranks installs')
  assert.equal(publishedMilestone({ installs: 4, ratings: 1 }, live(4, 2, 4.5)), '', 'later ratings are not a first')
  assert.equal(publishedMilestone({ installs: 6, ratings: 0 }, live(4)), '', 'a drop is never shown as a milestone')
  assert.equal(publishedMilestone({ installs: 2, ratings: 0 }, { status: 'review', stats: { installs: 4 } }), '', 'only live apps')
})
