/**
 * M4 guided demo recorder.
 * Reads QA credentials from /tmp/m4-qa-accounts.json; never prints them.
 */
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const A = Object.fromEntries(JSON.parse(fs.readFileSync('/tmp/m4-qa-accounts.json', 'utf8')).accounts.map((a) => [a.key, a]))
const APP = 'http://localhost:5173/'
const OUT = path.resolve('../test-results/m4/demo')
fs.mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: OUT, size: { width: 1440, height: 900 } },
})
const page = await context.newPage()
const wait = (ms) => page.waitForTimeout(ms)

async function nav(name) {
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
  await wait(400)
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name, exact: true }).click()
  await wait(900)
}

async function login(key) {
  await page.goto(APP, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor({ timeout: 15000 })
  await page.locator('input[name="email"]').fill(A[key].email)
  await page.locator('input[name="password"]').fill(A[key].password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('navigation', { name: 'Main navigation' }).waitFor({ timeout: 20000 })
  await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {})
  await wait(1200)
}

async function logout() {
  await page.getByRole('button', { name: 'Log out', exact: true }).click()
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor({ timeout: 10000 })
  await wait(700)
}

async function scroll(y) {
  await page.evaluate((top) => window.scrollTo({ top, behavior: 'smooth' }), y)
  await wait(800)
}

// Student
await login('student')
await wait(1200)
await nav('My Mentorship')
await scroll(250)
await wait(700)
await nav('Chat')
await wait(1300)
await nav('Help')
await wait(900)
const launcher = page.getByLabel('Open AI assistant')
if (await launcher.count()) await launcher.click()
const box = page.getByLabel('Message to Career Assistant')
if (await box.count()) {
  await box.fill('How do I find a mentor?')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await wait(2500)
}
await logout()

// Mentor
await login('mentor')
await nav('Requests')
await wait(1200)
await nav('My Students')
await wait(1200)
await logout()

// Admin
await login('admin')
await nav('Dashboard')
await wait(1200)
await nav('Statistics')
await scroll(200)
await wait(1600)
await nav('Students')
await wait(1400)
await page.screenshot({ path: path.join(OUT, 'demo-final-admin-students.png'), fullPage: true })

await context.close()
await browser.close()

const videos = fs.readdirSync(OUT).filter((f) => f.endsWith('.webm')).map((f) => path.join(OUT, f))
if (!videos.length) throw new Error('No demo video recorded')
const latest = videos.map((f) => ({ f, t: fs.statSync(f).mtimeMs })).sort((a, b) => b.t - a.t)[0].f
const target = path.join(OUT, 'm4-demo.webm')
if (latest !== target) fs.copyFileSync(latest, target)
console.log('demo video:', target)
console.log('demo size bytes:', fs.statSync(target).size)
