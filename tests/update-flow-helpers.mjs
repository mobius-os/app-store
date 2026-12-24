import assert from 'node:assert/strict'
import { act } from 'react'

// Library's Updates page as the owner uses it. UpdateFlow is Update all: answer,
// confirm, watch. Shared by the runtime tests that go through an update.
export const flowOf = doc => doc.querySelector('.st-flow')
export const flowText = doc => flowOf(doc)?.textContent || ''
export const flowStep = doc => flowOf(doc)?.dataset.step ?? null
export const flowButtons = doc => [...(flowOf(doc)?.querySelectorAll('.st-flow-actions button, .st-flow-problem button') || [])].map(labelOf)
export const mainButton = doc => flowOf(doc)?.querySelector('.st-flow-actions .st-flow-main') || null

// A button that is still filling keeps its own label underneath.
export const labelOf = button => (button?.querySelector('.st-fillp-hold') || button)?.textContent

export async function press(doc, label, settle) {
  const button = [...(flowOf(doc)?.querySelectorAll('button') || [])].find(node => labelOf(node) === label || node.getAttribute('aria-label') === label)
  assert.ok(button, `the update page offers "${label}"; it shows: ${flowText(doc)}`)
  await act(async () => { button.click(); await settle?.() })
}

// One app updates where its button is, on the Updates page, in the Apps list
// or on its own page.
export const spotOf = (doc, id) => doc.querySelector(`.st-up-row[data-library-item="${id}"], .st-lib-row[data-lib-app="${id}"]`)
export const spotText = (doc, id) => spotOf(doc, id)?.textContent || ''
export function updateButton(doc, id) {
  assert.ok(spotOf(doc, id), `${id} is listed`)
  return spotOf(doc, id).querySelector('.st-up-pill')
}
export async function updateOne(doc, id, settle) {
  const button = updateButton(doc, id)
  assert.ok(button, `${id} can be updated; it shows: ${spotText(doc, id)}`)
  await act(async () => { button.click(); await settle?.() })
}
export async function pressSpot(doc, id, label, settle) {
  const button = [...(spotOf(doc, id)?.querySelectorAll('button') || [])].find(node => labelOf(node) === label || node.getAttribute('aria-label') === label)
  assert.ok(button, `${id} offers "${label}"; it shows: ${spotText(doc, id)}`)
  await act(async () => { button.click(); await settle?.() })
}

// Library's places. Needs you opens from the line above your apps.
export async function openLibrary(doc, place) {
  if (doc.querySelector('#st-tab-library').getAttribute('aria-selected') !== 'true' || doc.querySelector('[role="tablist"][aria-label="Library"]') == null) {
    await act(async () => doc.querySelector('#st-tab-library').click())
  }
  await act(async () => doc.querySelector(`[data-library-tab="${place === 'needs' ? 'home' : place}"]`)?.click())
  if (place === 'needs') await act(async () => doc.querySelector('.st-lib-needsline')?.click())
}

// 'ready', 'update' or 'needs' for an app in the Apps list.
export const appStatus = (doc, id) => {
  const row = doc.querySelector(`[data-lib-app="${id}"]`)
  return row ? row.querySelector('.st-lib-row-sub').dataset.status || 'ready' : null
}
