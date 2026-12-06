/**
 * Mobile responsive QA pass (390x844, touch). Uses the live Vite frontend +
 * Flask/Supabase backend and the isolated M4 QA accounts. Never prints credentials.
 *
 * Checks for every role page: horizontal overflow, empty content, console errors
 * and HTTP >= 400 responses. Results: test-results/m4/mobile-results.json
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { chromium, devices } from 'playwright'

const ROOT = process.cwd()
const REPO = path.resolve(ROOT, '..')
const OUT = path.join(REPO, 'test-results', 'm4')
fs.mkdirSync(OUT, { recursive: true })

const APP = process.env.QA_APP_URL || 'http://localhost:5173/'
const credsFile = JSON.parse(fs.readFileSync('/tmp/m4-qa-accounts.json', 'utf8'))
const accounts = Object.fromEntries(credsFile.accounts.map((a) => [a.key, a]))

const events = []
const results = []
const iPhone = devices['iPhone 13']

function now() { return new Date().toISOString() }
function sanitize(text) { return String(text || '').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, '<email>').slice(0, 500) }

function instrument(page, role) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') events.push({ role, type: 'console.error', text: sanitize(msg.text()) })
  })
  page.on('pageerror', (err) => events.push({ role, type: 'pageerror', text: sanitize(err.message) }))
  page.on('requestfailed', (req) => events.push({ role, type: 'requestfailed', text: sanitize(`${req.method()} ${req.url()} ${req.failure()?.errorText || ''}`) }))
  page.on('response', (res) => {
    if (res.status() >= 400) events.push({ role, type: 'http>=400', text: sanitize(`${res.status()} ${res.request().method()} ${res.url()}`) })
  })
  page.on('dialog', async (dialog) => {
    events.push({ role, type: 'native-dialog', text: sanitize(`${dialog.type()}: ${dialog.message()}`) })
    await dialog.dismiss()
  })
}

async function login(page, key) {
  const a = accounts[key]
  await page.goto(APP, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor({ timeout: 15000 })
  await page.locator('input[name="email"]').fill(a.email)
  await page.locator('input[name="password"]').fill(a.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('navigation', { name: 'Main navigation' }).waitFor({ timeout: 20000 })
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
}

async function checkPage(page, role, name) {
  const since = events.length
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
  await page.waitForTimeout(250)
  const metrics = await page.evaluate(() => {
    const main = document.querySelector('main')
    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      mainTextLength: (main?.innerText || '').trim().length,
      mainChildren: main?.children.length || 0,
    }
  })
  const ev = events.slice(since)
  const consoleErrors = ev.filter((e) => e.type === 'console.error' || e.type === 'pageerror').map((e) => e.text)
  const failed = ev.filter((e) => e.type === 'requestfailed' || e.type === 'http>=400').map((e) => e.text)
  const dialogs = ev.filter((e) => e.type === 'native-dialog').map((e) => e.text)
  const overflow = metrics.scrollWidth > metrics.innerWidth + 1
  const entry = { role, page: name, ...metrics, overflow, consoleErrors, failedRequests: failed, nativeDialogs: dialogs, status: overflow || metrics.mainChildren === 0 || consoleErrors.length || dialogs.length ? 'FAIL' : 'PASS' }
  results.push(entry)
  console.log(`${entry.status} ${role} / ${name} (overflow: ${overflow}, main children: ${metrics.mainChildren}, errors: ${consoleErrors.length}, failed: ${failed.length})`)
  return entry
}

const browser = await chromium.launch({ channel: process.env.PORTAL_BROWSER_CHANNEL || 'chrome' })
try {
  // Login page at mobile width.
  {
    const context = await browser.newContext({ ...iPhone })
    const page = await context.newPage()
    instrument(page, 'shared')
    await page.goto(APP, { waitUntil: 'domcontentloaded' })
    await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor({ timeout: 15000 })
    const m = await page.evaluate(() => ({ innerWidth: window.innerWidth, scrollWidth: document.documentElement.scrollWidth }))
    results.push({ role: 'shared', page: 'Login', ...m, overflow: m.scrollWidth > m.innerWidth + 1, consoleErrors: [], failedRequests: [], nativeDialogs: [], status: m.scrollWidth > m.innerWidth + 1 ? 'FAIL' : 'PASS' })
    console.log(`${results.at(-1).status} shared / Login`)
    await context.close()
  }

  for (const [key, role] of [['student', 'student'], ['mentor', 'mentor'], ['admin', 'admin']]) {
    const context = await browser.newContext({ ...iPhone })
    const page = await context.newPage()
    instrument(page, role)
    await login(page, key)
    const navigation = page.getByRole('navigation', { name: 'Main navigation' })
    const pages = (await navigation.getByRole('button').allTextContents()).map((t) => t.trim())
    assert.ok(pages.length >= 5, `${role} navigation should list role pages`)
    for (const name of pages) {
      await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
      await navigation.getByRole('button', { name, exact: true }).click()
      await page.locator('header').getByText(name, { exact: true }).waitFor()
      await checkPage(page, role, name)
    }
    await page.screenshot({ path: path.join(OUT, `mobile-${role}.png`), fullPage: true })
    await context.close()
  }
} finally {
  await browser.close()
}

fs.writeFileSync(path.join(OUT, 'mobile-results.json'), JSON.stringify({ generatedAt: now(), viewport: { width: iPhone.viewport.width, height: iPhone.viewport.height }, results }, null, 2))
const failed = results.filter((r) => r.status !== 'PASS')
console.log(`\nMobile QA: ${results.length - failed.length} PASS, ${failed.length} FAIL`)
if (failed.length) process.exitCode = 1
