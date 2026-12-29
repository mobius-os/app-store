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

// One look per role, so two headings never differ by a hair.
const ROLES = { display: ['1.05', '-.035em'], title: ['1.15', '-.03em'], heading: ['1.25', '-.02em'] }
test('names, titles and headings each have one weight, line height and spacing', () => {
  const css = CSS.replace(/\/\*[\s\S]*?\*\//g, '')
  const strays = []
  for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const role = body.match(/font(?:-size)?:[^;]*var\(--t-(display|title|heading)\)/)?.[1]
    if (!role || GLYPH.test(selector)) continue
    const [line, spacing] = ROLES[role]
    if (!body.includes(`font: 700 var(--t-${role})/${line} var(--font); letter-spacing: ${spacing}`)) strays.push(selector.trim())
  }
  assert.deepEqual(strays, [])
  assert.doesNotMatch(css, /text-transform: uppercase/)
})

// An unclosed comment runs to the end of the next one and takes every rule in
// between with it, without an error anywhere.
test('no comment swallows style rules', () => {
  const swallowed = [...CSS.matchAll(/\/\*[\s\S]*?\*\//g)].map(([comment]) => comment).filter(comment => /\{[^{}]*:[^{}]*;[^{}]*\}/.test(comment))
  assert.deepEqual(swallowed.map(comment => comment.slice(0, 80)), [])
})

// The Library's tabs once used the page-title size and text links the name
// size, so both towered over the text around them.
test('Library tabs are text size, and text links share the button size', () => {
  const css = CSS.replace(/\/\*[\s\S]*?\*\//g, '')
  const sizes = selector => new Set([...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selectors]) => selectors.split(',').some(one => one.trim() === selector))
    .flatMap(([, , body]) => [...body.matchAll(/font(?:-size)?:[^;]*var\(--t-(\w+)\)/g)].map(([, size]) => size)))
  assert.ok(sizes('.st-libtab').has('body'))
  assert.ok(!sizes('.st-libtab').has('title'))
  for (const link of ['.st-btn', '.st-back-btn', '.st-see', '.st-backlink', '.st-lib-go', '.st-lnk', '.st-root .st-mine-view', '.st-upload-btn']) {
    assert.deepEqual(sizes(link), new Set(['small']), link)
  }
})
