import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { mkdir, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { CSS } from '../theme.js'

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
let images
test.before(async () => { images = await storeImageModule() })
test.after(() => rm(buildDir, { recursive: true, force: true }))

test('header text over a cover stays readable, or the header keeps its own bar', () => {
  const { headerInkFor } = images
  assert.equal(headerInkFor(strip([28, 100, 80], [28, 100, 80])), 'light', 'white text on a dark green cover')
  assert.equal(headerInkFor(strip([230, 213, 194], [245, 233, 219])), 'dark', 'black text on a cream cover')
  assert.equal(headerInkFor(strip([0, 0, 0], [255, 255, 255])), 'solid', 'no one colour reads on black and white')
  assert.equal(headerInkFor(strip([28, 100, 80, 0])), 'solid', 'a see-through picture shows the page behind it')
  assert.equal(headerInkFor([]), 'solid')
  // Full black is 5.3:1 here, but the unselected tabs' softer black is not enough.
  assert.equal(headerInkFor(strip([128, 128, 128])), 'solid', 'the faintest header text must read too')
})

test('the softer tab colour that is checked is the one the header uses', () => {
  const { HEADER_INK } = images
  for (const [ink, { value, soft }] of Object.entries(HEADER_INK)) {
    const rule = CSS.split('\n').find(line => line.includes(`[data-over~="${ink}"] :is(.st-store-brand`))
    assert.ok(rule.includes(`--muted: rgb(${value} ${value} ${value} / ${String(soft).replace(/^0/, '')})`), ink)
  }
})

test('the header colour comes from the art behind it, not the top of the file', () => {
  const { coverStrip } = images
  const picture = { width: 1536, height: 1024 }
  // A phone crops the sides, so the strip starts at the top of the file.
  const phone = coverStrip(picture, { width: 390, height: 460 }, '57% 45%', 60)
  assert.ok(Math.abs(phone.y) < 1)
  assert.ok(phone.x > 0 && phone.width < picture.width)
  // A wide page crops the top, so what is behind the header is further down.
  const wide = coverStrip(picture, { width: 1920, height: 624 }, '57% 45%', 64)
  assert.ok(Math.abs(wide.x) < 1)
  assert.equal(Math.round(wide.width), 1536)
  assert.equal(Math.round(wide.y), 236)
  assert.equal(Math.round(wide.height), 51)
  // Top-aligned art keeps its top at every size.
  assert.ok(Math.abs(coverStrip(picture, { width: 1920, height: 624 }, '92% 0px', 64).y) < 1)
})
