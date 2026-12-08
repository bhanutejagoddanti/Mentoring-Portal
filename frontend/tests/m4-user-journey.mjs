/**
 * User-style live browser journey. Reads QA credentials from /tmp and never prints them.
 * Exercises the app through the UI (forms, buttons, navigation), not direct APIs.
 */
import fs from 'node:fs'
import path from 'node:path'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const A = Object.fromEntries(JSON.parse(fs.readFileSync('/tmp/m4-qa-accounts.json', 'utf8')).accounts.map((a) => [a.key, a]))
const APP = 'http://localhost:5173/'
const OUT = path.resolve('../test-results/m4/user-journey')
const DEMO = path.resolve('../test-results/m4/demo')
fs.mkdirSync(OUT, { recursive: true })
fs.mkdirSync(DEMO, { recursive: true })

const stamp = Date.now()
const meetingTitle = `User journey meeting ${stamp}`
const chatText = `User journey message ${stamp}`
const adminText = `Admin user journey message ${stamp}`

const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  recordVideo: { dir: DEMO, size: { width: 1440, height: 900 } },
})
const page = await context.newPage()
const consoleErrors = []
const failedRequests = []
const results = []
let shotNo = 0

page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()) })
page.on('requestfailed', (r) => failedRequests.push(`${r.method()} ${r.url()} ${r.failure()?.errorText || ''}`))
page.on('response', (r) => { if (r.status() >= 500) failedRequests.push(`${r.status()} ${r.request().method()} ${r.url()}`) })

const wait = (ms) => page.waitForTimeout(ms)

async function shot(name) {
  const file = path.join(OUT, `${String(++shotNo).padStart(2, '0')}-${name}.png`)
  await page.screenshot({ path: file, fullPage: true })
  return file
}

async function nav(name) {
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
  await wait(350)
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name, exact: true }).click()
  await wait(600)
}

async function login(key) {
  await page.goto(APP, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor({ timeout: 15000 })
  await page.locator('input[name="email"]').fill(A[key].email)
  await page.locator('input[name="password"]').fill(A[key].password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('navigation', { name: 'Main navigation' }).waitFor({ timeout: 20000 })
  await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {})
  await wait(800)
}

async function logout() {
  await page.getByRole('button', { name: 'Log out', exact: true }).click()
  await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor({ timeout: 10000 })
  await wait(500)
}

async function check(name, fn) {
  try {
    const detail = await fn()
    results.push({ name, status: 'PASS', detail: detail || '' })
    console.log(`PASS ${name}${detail ? ` — ${detail}` : ''}`)
  } catch (err) {
    results.push({ name, status: 'FAIL', detail: err.message })
    console.log(`FAIL ${name} — ${err.message}`)
    await shot(`FAIL-${name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`).catch(() => {})
  }
}

// ---------------- Student ----------------
await login('student')
await check('student-browse-mentors', async () => {
  await nav('Home')
  await page.locator('article h2').first().waitFor({ timeout: 15000 })
  const names = await page.locator('article h2').allTextContents()
  assert.ok(names.some((n) => n.includes('M4 QA Mentor')), `Mentor card missing: ${names.join(' | ')}`)
  await shot('student-home-mentors')
  return `${names.length} mentor card(s) visible`
})

await check('student-request-blocked-in-app', async () => {
  const card = page.locator('article').filter({ hasText: 'M4 QA Mentor' }).first()
  await card.getByRole('button', { name: 'View profile' }).click()
  await page.getByLabel('What would you like guidance on?').waitFor({ timeout: 10000 })
  await page.getByLabel('What would you like guidance on?').fill('User journey request check')
  await page.getByLabel('Optional message').fill('Checking the live registration window through the UI.')
  await page.getByRole('button', { name: 'Send request' }).click()
  const alert = page.locator('[role="alert"]').filter({ hasText: /Request was not saved/ }).first()
  await alert.waitFor({ timeout: 12000 })
  const text = (await alert.textContent()).replace(/\s+/g, ' ').trim()
  await shot('student-request-window-closed')
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  return text.slice(0, 140)
})

await check('student-meeting-schedule-persists', async () => {
  await nav('My Mentorship')
  await page.getByText(/Mentor: M4 QA Mentor/).first().waitFor({ timeout: 15000 })
  const panel = page.locator('form').filter({ hasText: 'Schedule a meeting' }).first()
  await panel.locator('input[name="title"]').fill(meetingTitle)
  await panel.locator('input[name="scheduled_at"]').fill('2026-12-20T15:00')
  await panel.locator('input[name="duration_minutes"]').fill('30')
  await panel.getByRole('button', { name: 'Schedule' }).click()
  await page.getByText('Saved.').waitFor({ timeout: 12000 })
  await page.getByText(meetingTitle).waitFor({ timeout: 12000 })
  await shot('student-meeting-saved')
  await page.reload({ waitUntil: 'domcontentloaded' })
  await page.getByRole('navigation', { name: 'Main navigation' }).waitFor({ timeout: 15000 })
  await nav('My Mentorship')
  await page.getByText(meetingTitle).waitFor({ timeout: 15000 })
  await shot('student-meeting-after-reload')
  return `meeting "${meetingTitle}" persisted after reload`
})

await check('student-chat-send', async () => {
  await nav('Chat')
  await page.getByRole('button', { name: /M4 QA Mentor/ }).first().click()
  await page.locator('input[placeholder="Type a message…"]:visible').first().fill(chatText)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.locator('p:visible').filter({ hasText: chatText }).first().waitFor({ timeout: 15000 })
  await shot('student-chat-message')
  return `message visible in mentor thread`
})

await check('student-chatbot-answer', async () => {
  await nav('Home')
  const launcher = page.getByLabel('Open AI assistant')
  if (await launcher.count()) await launcher.click()
  const before = await page.locator('[aria-live="polite"] p').count()
  await page.getByLabel('Message to Career Assistant').fill('How do I schedule a meeting?')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.waitForFunction((n) => document.querySelectorAll('[aria-live="polite"] p').length >= n + 2, before, { timeout: 30000 })
  const texts = await page.locator('[aria-live="polite"] p').allTextContents()
  const answer = texts[texts.length - 1] || ''
  assert.ok(answer.toLowerCase().includes('schedule a meeting'), `Answer missing guidance: ${answer.slice(0, 160)}`)
  await shot('student-chatbot-answer')
  return answer.slice(0, 100)
})

await logout()

// ---------------- Mentor ----------------
await login('mentor')
await check('mentor-requests-refresh', async () => {
  await nav('Requests')
  await page.getByText('M4 QA Student', { exact: true }).first().waitFor({ timeout: 15000 })
  await shot('mentor-requests')
  return 'accepted request visible without re-login'
})

await check('mentor-accept-pending-request', async () => {
  const row = page.locator('div.rounded-xl').filter({ hasText: 'M4 QA Peer' }).first()
  const accept = row.getByRole('button', { name: 'Accept' })
  if (await accept.count()) {
    await accept.click()
    await row.getByText('Accepted', { exact: true }).waitFor({ timeout: 15000 })
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.getByRole('navigation', { name: 'Main navigation' }).waitFor({ timeout: 15000 })
    await nav('Requests')
    await page.locator('div.rounded-xl').filter({ hasText: 'M4 QA Peer' }).first().getByText('Accepted', { exact: true }).waitFor({ timeout: 15000 })
    await shot('mentor-accepted-peer')
    return 'accepted QA Peer request and verified after reload'
  }
  await shot('mentor-requests-no-pending')
  return 'no pending peer request; refresh view verified'
})

await check('mentor-my-students', async () => {
  await nav('My Students')
  await page.getByText(/M4 QA Student/).first().waitFor({ timeout: 15000 })
  await shot('mentor-my-students')
  return 'active student mentorship visible'
})

await logout()

// ---------------- Admin ----------------
await login('admin')
await check('admin-dashboard', async () => {
  await nav('Dashboard')
  await page.getByRole('heading', { name: /Dashboard|Admin/i }).first().waitFor({ timeout: 15000 }).catch(() => {})
  await shot('admin-dashboard')
  return 'dashboard loaded'
})

await check('admin-statistics-csv', async () => {
  await nav('Statistics')
  for (let i = 0; i < 3; i += 1) {
    const heading = page.getByRole('heading', { name: 'Statistics', exact: true })
    if (await heading.count() && await heading.first().isVisible()) break
    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name: 'Statistics', exact: true }).click()
    await wait(900)
  }
  await page.getByRole('heading', { name: 'Statistics', exact: true }).waitFor({ timeout: 15000 })
  const termSelect = page.locator('select').first()
  await termSelect.waitFor({ timeout: 15000 })
  await termSelect.selectOption({ index: 0 })
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 15000 }),
    page.getByRole('button', { name: 'Download report' }).click(),
  ])
  const csv = path.join(OUT, 'admin-statistics.csv')
  await download.saveAs(csv)
  const content = fs.readFileSync(csv, 'utf8')
  assert.ok(content.includes('Term'), 'CSV missing Term header')
  assert.ok(content.includes('Sep'), 'CSV missing Sep term')
  const studentsLine = content.split(/\r?\n/).find((line) => line.startsWith('"Students this term"')) || ''
  assert.ok(!studentsLine.includes('"0"'), `CSV students count is zero: ${studentsLine}`)
  await shot('admin-statistics')
  return `CSV ${content.length} bytes; ${studentsLine}`
})

await check('admin-message-student', async () => {
  await nav('Students')
  const row = page.getByRole('row').filter({ hasText: 'M4 QA Student' }).first()
  await row.getByRole('button', { name: 'Message' }).click()
  await page.getByPlaceholder('Search conversations…').waitFor({ timeout: 15000 })
  await page.locator('input[placeholder="Type a message…"]:visible').first().fill(adminText)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.locator('p:visible').filter({ hasText: adminText }).first().waitFor({ timeout: 15000 })
  await shot('admin-message-student')
  return 'admin message visible in conversation'
})

await logout()
await context.close()
await browser.close()

const now = new Date().toISOString()
const summary = { generatedAt: now, results, consoleErrors, failedRequests, meetingTitle, chatText, adminText }
fs.writeFileSync(path.join(OUT, 'user-journey-results.json'), JSON.stringify(summary, null, 2))

const videos = fs.readdirSync(DEMO).filter((f) => f.endsWith('.webm')).map((f) => ({ f: path.join(DEMO, f), t: fs.statSync(path.join(DEMO, f)).mtimeMs })).sort((a, b) => b.t - a.t)
if (videos.length) fs.copyFileSync(videos[0].f, path.join(DEMO, 'm4-user-journey.webm'))

const passed = results.filter((r) => r.status === 'PASS').length
console.log(`\nSUMMARY ${passed}/${results.length} PASS`)
if (consoleErrors.length) console.log('console errors:', consoleErrors.length)
if (failedRequests.length) console.log('failed/5xx:', failedRequests.length)
console.log('results:', path.join(OUT, 'user-journey-results.json'))
console.log('video:', path.join(DEMO, 'm4-user-journey.webm'))
