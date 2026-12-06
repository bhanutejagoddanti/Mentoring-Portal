/**
 * Realtime notification QA: a student session must receive an admin-created
 * notification through Supabase Realtime (not the 20s polling fallback).
 * Never prints credentials.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { chromium, devices } from 'playwright'

const APP = process.env.QA_APP_URL || 'http://localhost:5175/'
const API = 'http://localhost:5001/api'
const credsFile = JSON.parse(fs.readFileSync('/tmp/m4-qa-accounts.json', 'utf8'))
const accounts = Object.fromEntries(credsFile.accounts.map((a) => [a.key, a]))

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

const browser = await chromium.launch({ channel: process.env.PORTAL_BROWSER_CHANNEL || 'chrome' })
let probeId = null
try {
  const studentCtx = await browser.newContext({ ...devices['Desktop Chrome'] })
  const adminCtx = await browser.newContext({ ...devices['Desktop Chrome'] })
  const student = await studentCtx.newPage()
  const admin = await adminCtx.newPage()
  const realtimeLogs = []
  student.on('console', (m) => { if (/realtime|supabase|websocket/i.test(m.text())) realtimeLogs.push(m.text().slice(0, 200)) })

  await login(student, 'student')
  await login(admin, 'admin')

  const badge = student.locator('button[title="Notifications"] span')
  const before = (await badge.count()) ? Number((await badge.first().textContent()) || 0) : 0

  const studentId = accounts.student.id
  const started = Date.now()
  const response = await admin.evaluate(async ({ api, studentId }) => {
    const token = localStorage.getItem('mentoringToken')
    const res = await fetch(`${api}/notifications`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ user_id: studentId, title: 'Realtime QA probe', message: 'Verifying realtime delivery', type: 'info' }),
    })
    return { status: res.status, body: await res.json().catch(() => ({})) }
  }, { api: API, studentId })
  assert.equal(response.status, 201, `admin notification failed: ${response.status}`)
  probeId = response.body?.notification?.id

  let after = before
  const deadline = started + 24000
  while (Date.now() < deadline) {
    after = (await badge.count()) ? Number((await badge.first().textContent()) || 0) : 0
    if (after > before) break
    await student.waitForTimeout(120)
  }
  const elapsedMs = Date.now() - started
  const realtime = elapsedMs < 8000
  console.log(JSON.stringify({
    unreadBefore: before,
    unreadAfter: after,
    elapsedMs,
    deliveredBy: realtime ? 'Realtime (under 8s)' : 'polling or late delivery',
    probeId,
    realtimeLogs,
  }, null, 2))
  if (!realtime) process.exitCode = 1
} finally {
  await browser.close()
}
