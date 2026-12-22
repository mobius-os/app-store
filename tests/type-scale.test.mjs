import assert from 'node:assert/strict'
import test from 'node:test'
import { CSS } from '../theme.js'

// Icon glyphs and the letters standing in for icons are drawn to their tile.
const GLYPH = /cat-icon|icon-letter|btn-icon|update-review-close|brand-fallback|pv-icon|pv-avatar|creator-avatar|host-warn-icon|::before/

test('every Store text size comes from the shared scale, in three weights', () => {
  const css = CSS.replace(/\/\*[\s\S]*?\*\//g, '')
  const strays = []
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (GLYPH.test(selector)) continue
    for (const [declaration] of body.matchAll(/font(?:-size)?:[^;]*?(?:[\d.]+(?:px|rem|em|vw)|clamp\()/g)) strays.push(`${selector.trim()} { ${declaration} }`)
    for (const [declaration, weight] of body.matchAll(/font(?:-weight)?:\s*(\d{3})\b/g)) {
      if (!['400', '600', '700'].includes(weight)) strays.push(`${selector.trim()} { ${declaration} }`)
    }
  }
  assert.deepEqual(strays, [])
})
