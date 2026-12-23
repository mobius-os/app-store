import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const buildDir = join(here, '.build-header-over-cover')

async function storeImageModule() {
  const requireFromFrontend = createRequire(join(process.env.MOBIUS_FRONTEND_NODE_MODULES, 'package.json'))
  const { rolldown } = await import(pathToFileURL(requireFromFrontend.resolve('rolldown')).href)
  await mkdir(buildDir, { recursive: true })
  const build = await rolldown({
    input: join(here, '..', 'ui', 'StoreImage.jsx'), platform: 'node', tsconfig: false,
    external: ['react', 'react/jsx-runtime'], transform: { jsx: 'react-jsx' },
  })
  const output = join(buildDir, 'image.mjs')
  await build.write({ file: output, format: 'es' })
  await build.close()
  return import(pathToFileURL(output).href)
}

const strip = (...colours) => colours.flatMap(([r, g, b, a = 255]) => [r, g, b, a])

test('header text over a cover stays readable, or the header keeps its own bar', async () => {
  try {
    const { headerInkFor } = await storeImageModule()
    assert.equal(headerInkFor(strip([28, 100, 80], [28, 100, 80])), 'light', 'white text on a dark green cover')
    assert.equal(headerInkFor(strip([230, 213, 194], [245, 233, 219])), 'dark', 'black text on a cream cover')
    assert.equal(headerInkFor(strip([0, 0, 0], [255, 255, 255])), 'solid', 'no one colour reads on black and white')
    assert.equal(headerInkFor(strip([28, 100, 80, 0])), 'solid', 'a see-through picture shows the page behind it')
    assert.equal(headerInkFor([]), 'solid')
  } finally { await rm(buildDir, { recursive: true, force: true }) }
})
