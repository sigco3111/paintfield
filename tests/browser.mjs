import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { preview } from 'vite'

const server = await preview({ preview: { port: 0, host: '127.0.0.1' } })
const errors = []
let browser
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true })
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await p.goto(server.resolvedUrls.local[0])
  await p.click('#matchInfo')
  await p.selectOption('#duration', '60')
  await p.click('#match .back')
  await p.click('[data-panel=controls]')
  await p.click('#controls .back')
  await p.click('[data-panel=settings]')
  await p.check('#stats')
  await p.uncheck('#helmet')
  await p.check('#helmet')
  await p.fill('#motion', '60')
  if (process.env.SHOT)
    await p.screenshot({ path: process.env.SHOT.replace('.png', '-menu.png') })
  await p.click('#settings .back')
  await p.click('#start')
  await p.waitForSelector('#game:visible', { timeout: 12000 })
  await p.waitForFunction(
    () => document.getElementById('reticle').hidden === false,
  )
  assert.ok(await p.evaluate(() => !!document.pointerLockElement))
  await p.mouse.click(720, 450)
  await p.waitForFunction(
    () => +document.querySelector('#balls').textContent < 100,
  )
  await p.keyboard.down('w')
  await p.waitForTimeout(540)
  await p.keyboard.up('w')
  await p.keyboard.press('r')
  await p.waitForFunction(
    () => document.querySelector('#reserve').textContent !== '/ 300',
  )
  assert.equal(await p.locator('#balls').innerText(), '100')
  // Dive: the key does not repeat and the match carries on without errors.
  await p.keyboard.down('w')
  await p.keyboard.press('x')
  await p.waitForTimeout(1300)
  if (process.env.SHOT) await p.screenshot({ path: process.env.SHOT })
  await p.keyboard.up('w')
  await p.keyboard.press('x')
  await p.waitForTimeout(700)
  console.log(await p.locator('#monitor').innerText())
  await p.keyboard.press('p')
  await p.click('#resume')
  await p.waitForFunction(() => document.pointerLockElement !== null)
  if (process.env.MATCH === '1') {
    await p.waitForSelector('#results:visible', { timeout: 240000 })
    console.log(await p.locator('#results').innerText())
    await p.click('#again')
    await p.waitForFunction(
      () => document.querySelector('#round').textContent === '라운드 1',
    )
  }
  await p.keyboard.press('p')
  await p.click('#pause .leave')
  assert.ok(await p.locator('#menu').isVisible())
  assert.deepEqual(errors, [])
  console.log('WebGPU · match and return to menu verified')
} finally {
  await browser?.close()
  await server.close()
}
