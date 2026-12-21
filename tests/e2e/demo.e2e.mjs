// Free demo website generator: choices update the sandboxed preview, the link restores the same
// demo, the download is a complete HTML file, and the hand-off pre-fills the contact form.
// Needs no backend, so it also runs in CI.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { BASE, page, start, stop } from './harness.mjs'

before(start)
after(stop)

test('generator builds, shares, downloads and hands off a demo', async () => {
  const p = await page()
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(`${BASE}/demo/`)
  const preview = p.frameLocator('iframe[data-preview]')
  await preview.getByRole('heading', { level: 1 }).waitFor()

  await p.locator('label.kind', { has: p.locator('input[value=salon]') }).click()
  await p.getByText('Warm', { exact: true }).click()
  await p.fill('input[name=name]', 'Glow Studio')
  await p.fill('input[name=phone]', '98765 43210')
  await p.waitForTimeout(400)
  assert.match(await preview.locator('.logo').textContent(), /Glow Studio/)
  assert.match(await preview.locator('h1').textContent(), /Book in seconds/)
  assert.equal(await preview.locator('.wa').count(), 1, 'WhatsApp button appears once a phone is set')
  assert.match(p.url(), /kind=salon/)
  assert.match(p.url(), /name=Glow\+Studio/)

  // The iframe is sandboxed: no scripts can run in generated content.
  assert.equal(await p.locator('iframe[data-preview]').getAttribute('sandbox'), '')

  // Escaping: markup typed into the name is shown as text, not run.
  await p.fill('input[name=name]', '<img src=x onerror=alert(1)>')
  await p.waitForTimeout(400)
  assert.equal(await preview.locator('img').count(), 0)

  // Download is a full, self-contained page.
  await p.fill('input[name=name]', 'Glow Studio')
  await p.waitForTimeout(300)
  const [dl] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /Download HTML/ }).click()])
  assert.equal(dl.suggestedFilename(), 'glow-studio.html')
  const html = await (await dl.createReadStream()).toArray().then((chunks) => Buffer.concat(chunks).toString('utf8'))
  assert.match(html, /^<!doctype html>/)
  assert.match(html, /Glow Studio/)
  assert.doesNotMatch(html, /<script/i)

  // A shared link restores the same demo.
  const shared = p.url()
  const q = await page({ width: 390, height: 844 })
  await q.goto(shared)
  const pv2 = q.frameLocator('iframe[data-preview]')
  await pv2.locator('.logo').waitFor()
  assert.match(await pv2.locator('.logo').textContent(), /Glow Studio/)
  assert.equal(await q.locator('input[name=style][value=warm]').isChecked(), true)
  assert.equal(await q.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'no sideways scroll on a phone')

  // Hand-off pre-fills the contact form.
  await p.getByRole('link', { name: /Turn this into a real site/ }).click()
  await p.waitForURL(/\/contact\//)
  assert.match(await p.locator('textarea[name=message]').inputValue(), /Glow Studio/)
  assert.equal(await p.locator('input[name=budget]').first().isChecked(), true)
  assert.deepEqual(errors, [])
})

test('/pricing/ is gone from the site and the nav', async () => {
  const p = await page()
  await p.goto(`${BASE}/`)
  assert.equal(await p.locator('header a[href="/pricing/"]').count(), 0)
  assert.equal(await p.locator('a[href="/demo/"]').first().isVisible(), true)
})
