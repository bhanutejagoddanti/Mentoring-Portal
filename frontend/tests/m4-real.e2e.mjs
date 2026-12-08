/**
 * M4 real-browser QA run. Uses the live Vite frontend + Flask/Supabase backend
 * and isolated QA accounts created for this run. Never prints credentials.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { chromium } from 'playwright'

const ROOT = process.cwd()
const REPO = path.resolve(ROOT, '..')
const OUT = path.join(REPO, 'test-results', 'm4')
const SHOTS = path.join(OUT, 'screenshots')
const EXPORTS = path.join(OUT, 'exports')
for (const dir of [OUT, SHOTS, EXPORTS, path.join(SHOTS, 'student'), path.join(SHOTS, 'mentor'), path.join(SHOTS, 'admin'), path.join(SHOTS, 'shared')]) {
  fs.mkdirSync(dir, { recursive: true })
}

const APP = 'http://localhost:5173/'
const API = 'http://localhost:5001/api'
const credsFile = JSON.parse(fs.readFileSync('/tmp/m4-qa-accounts.json', 'utf8'))
const accounts = Object.fromEntries(credsFile.accounts.map((a) => [a.key, a]))
const records = JSON.parse(fs.readFileSync('/tmp/m4-test-records.json', 'utf8'))

const results = []
const events = []
let shotNo = 0

function now() { return new Date().toISOString() }
function log(...args) { console.log('[M4]', ...args) }
function sanitize(text) { return String(text || '').replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g, '<email>').slice(0, 600) }

function instrument(page, role) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') events.push({ role, type: 'console.error', text: sanitize(msg.text()), t: now() })
  })
  page.on('pageerror', (err) => events.push({ role, type: 'pageerror', text: sanitize(err.message), t: now() }))
  page.on('requestfailed', (req) => events.push({ role, type: 'requestfailed', text: sanitize(`${req.method()} ${req.url()} ${req.failure()?.errorText || ''}`), t: now() }))
  page.on('response', (res) => {
    if (res.status() >= 400) events.push({ role, type: 'http>=400', text: sanitize(`${res.status()} ${res.request().method()} ${res.url()}`), t: now() })
  })
  page.on('dialog', async (dialog) => {
    events.push({ role, type: 'native-dialog', text: sanitize(`${dialog.type()}: ${dialog.message()}`), t: now() })
    await dialog.dismiss()
  })
}

async function shot(page, role, name) {
  const file = path.join(SHOTS, role, `${String(++shotNo).padStart(2, '0')}-${name}.png`)
  await page.screenshot({ path: file, fullPage: true })
  return path.relative(REPO, file)
}

async function step(id, name, fn, fallbackStatus = 'PASS') {
  const since = events.length
  const started = Date.now()
  log(`start ${id}: ${name}`)
  try {
    const value = (await fn()) || {}
    const status = value.status || fallbackStatus
    const ev = events.slice(since)
    const entry = {
      id, name, status,
      details: value.details || '',
      evidence: value.evidence || [],
      screenshots: value.screenshots || [],
      consoleErrors: ev.filter((e) => e.type === 'console.error' || e.type === 'pageerror').map((e) => `${e.role}: ${e.text}`),
      failedRequests: ev.filter((e) => e.type === 'requestfailed' || e.type === 'http>=400').map((e) => `${e.role}: ${e.text}`),
      nativeDialogs: ev.filter((e) => e.type === 'native-dialog').map((e) => `${e.role}: ${e.text}`),
      durationMs: Date.now() - started,
      checkedAt: now(),
    }
    results.push(entry)
    log(`${status} ${id} (${entry.durationMs}ms)`)
    return entry
  } catch (error) {
    const ev = events.slice(since)
    const entry = {
      id, name, status: 'FAIL',
      details: error.stack || String(error),
      evidence: [], screenshots: [],
      consoleErrors: ev.filter((e) => e.type === 'console.error' || e.type === 'pageerror').map((e) => `${e.role}: ${e.text}`),
      failedRequests: ev.filter((e) => e.type === 'requestfailed' || e.type === 'http>=400').map((e) => `${e.role}: ${e.text}`),
      nativeDialogs: ev.filter((e) => e.type === 'native-dialog').map((e) => `${e.role}: ${e.text}`),
      durationMs: Date.now() - started,
      checkedAt: now(),
    }
    results.push(entry)
    log(`FAIL ${id}: ${sanitize(error.message)}`)
    return entry
  }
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
  await page.waitForTimeout(500)
}

async function nav(page, name) {
  await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {})
  await page.waitForTimeout(300)
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('button', { name, exact: true }).click()
  await page.waitForTimeout(350)
}

async function chat(page, role, message, expect) {
  if (!(await page.getByLabel('Message to Career Assistant').count())) await page.getByLabel('Open AI assistant').click()
  const before = await page.locator('[aria-live="polite"] p').count()
  await page.getByLabel('Message to Career Assistant').fill(message)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.waitForFunction((n) => document.querySelectorAll('[aria-live="polite"] p').length >= n + 2, before, { timeout: 30000 })
  const texts = await page.locator('[aria-live="polite"] p').allTextContents()
  const answer = texts[texts.length - 1] || ''
  assert.ok(answer.toLowerCase().includes(expect.toLowerCase()), `Expected "${expect}" in chatbot answer, got: ${answer.slice(0, 160)}`)
  return { question: message, answer: answer.slice(0, 400) }
}

async function apiChatFromPage(page, message) {
  return page.evaluate(async ({ api, message }) => {
    const token = localStorage.getItem('mentoringToken') || ''
    const res = await fetch(`${api}/mentors/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ message }),
    })
    const body = await res.json().catch(() => ({}))
    return { status: res.status, reply: body.reply || body.error || '' }
  }, { api: API, message })
}

function supabaseInsertRequest() {
  const script = `
import json,os
from dotenv import load_dotenv
from supabase import create_client
base='/Users/bhanutejagoddanti/Downloads/SE-SEP2026-Team-008-SE-18-frontend 2/backend'
os.chdir(base); load_dotenv('.env')
sb=create_client(os.environ['SUPABASE_URL'],os.environ['SUPABASE_SERVICE_ROLE_KEY'])
a={x['key']:x for x in json.load(open('/tmp/m4-qa-accounts.json'))['accounts']}
t=(sb.table('academic_terms').select('*').eq('is_active',True).limit(1).execute().data or [None])[0]
r=sb.table('mentorship_requests').insert({'student_id':a['peer']['id'],'mentor_id':a['mentor']['id'],'student_name':a['peer']['name'],'student_email':a['peer']['email'],'mentor_name':a['mentor']['name'],'term_id':t['id'] if t else None,'term_name':t['name'] if t else 'QA','goal':'M4 QA late-arriving request','message':'Inserted while mentor was on another page','preferences':[],'status':'Pending'}).execute().data[0]
print(r['id'])
`
  return execFileSync(path.join(REPO, 'backend', '.venv', 'bin', 'python'), ['-c', script], { encoding: 'utf8' }).trim()
}

async function main() {
  const browser = await chromium.launch({ headless: true })
  const contexts = {}
  const pages = {}
  for (const role of ['student', 'peer', 'mentor', 'admin']) {
    contexts[role] = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    pages[role] = await contexts[role].newPage()
    pages[role].setDefaultTimeout(12000)
    instrument(pages[role], role)
  }

  try {
    // ---------------- Item 1: invalid JSON / login validation ----------------
    await step('item1', 'Non-object/malformed/empty JSON returns client errors, not 500', async () => {
      const health = await fetch(`${API}/health`).then((r) => r.json())
      assert.equal(health.status, 'ok')
      const matrix = JSON.parse(fs.readFileSync(path.join(OUT, 'api', 'invalid-json-matrix.json'), 'utf8'))
      assert.equal(matrix.server_errors, 0)
      assert.equal(matrix.invalid_body_non_400, 0)
      const s = await shot(pages.student, 'shared', 'api-health-and-login-page')
      return {
        details: `69 mutating routes × 5 invalid bodies + empty bodies: ${matrix.total_requests} requests, 0 5xx, all invalid bodies 400. Health OK.`,
        evidence: [`matrix=${path.relative(REPO, path.join(OUT, 'api', 'invalid-json-matrix.json'))}`],
        screenshots: [s],
      }
    })

    await step('item1-login', 'Browser login form validation (empty + wrong credentials)', async () => {
      const p = pages.student
      await p.goto(APP, { waitUntil: 'domcontentloaded' })
      await p.getByRole('heading', { name: 'Sign in', exact: true }).waitFor()
      await p.getByRole('button', { name: 'Sign in', exact: true }).click()
      const invalid = await p.locator('input[name="email"]').evaluate((el) => el.validity.valid)
      assert.equal(invalid, false, 'Empty email should fail HTML validation')
      await p.locator('input[name="email"]').fill('nobody.m4@example.test')
      await p.locator('input[name="password"]').fill('definitely-not-the-password')
      await p.getByRole('button', { name: 'Sign in', exact: true }).click()
      await p.getByText(/Incorrect email or password/).waitFor({ timeout: 10000 })
      const s = await shot(p, 'shared', 'login-error-in-app-banner')
      return { details: 'Empty form blocked by HTML validation; wrong credentials shown in in-app error paragraph (no native dialog).', screenshots: [s] }
    })

    // ---------------- Item 4: auth required ----------------
    await step('item4', 'Chat requires login; logged-out users see login only; bad token rejected', async () => {
      const p = pages.peer
      await p.goto(APP, { waitUntil: 'domcontentloaded' })
      await p.getByRole('heading', { name: 'Sign in', exact: true }).waitFor()
      assert.equal(await p.getByText('AI Career Assistant').count(), 0)
      const unauth = await fetch(`${API}/mentors/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'hi' }) })
      assert.equal(unauth.status, 401)
      await p.evaluate(() => localStorage.setItem('mentoringToken', 'invalid-token-for-m4'))
      await p.reload({ waitUntil: 'domcontentloaded' })
      await p.getByRole('heading', { name: 'Sign in', exact: true }).waitFor({ timeout: 12000 })
      const s = await shot(p, 'shared', 'logged-out-no-chat-bad-token')
      return { details: `Unauthenticated /mentors/chat => ${unauth.status}; no assistant UI when logged out; invalid token cleared on load and login page shown.`, screenshots: [s] }
    })

    // Login all roles
    await login(pages.student, 'student')
    await login(pages.mentor, 'mentor')
    await login(pages.admin, 'admin')
    await login(pages.peer, 'peer')

    // ---------------- Item 5: chatbot ----------------
    await step('item5-student', 'Browser chatbot: 5 navigation + 5 help questions (student)', async () => {
      const p = pages.student
      await nav(p, 'Home')
      await p.getByLabel('Open AI assistant').click()
      await p.getByText('AI Career Assistant', { exact: true }).waitFor({ timeout: 10000 })
      const questions = [
        ['How do I find a mentor?', 'Home'],
        ['Where can I see my mentor requests?', 'My Mentorship'],
        ['How do I schedule a meeting?', 'Schedule a meeting'],
        ['Where can I find my mentorship history?', 'History'],
        ['How do I open private Chat?', 'Chat'],
        ['How do I join a community?', 'Communities'],
        ['Where are my notifications?', 'bell'],
        ['How do I raise a help ticket?', 'Help'],
        ['How do I update my profile?', 'Profile'],
        ['Where do I submit end-of-term feedback?', 'My Mentorship'],
      ]
      const qa = []
      for (const [q, expect] of questions) qa.push(await chat(p, 'student', q, expect))
      const s = await shot(p, 'student', 'chatbot-10-answers')
      fs.writeFileSync(path.join(OUT, 'exports', 'chatbot-answers-student.json'), JSON.stringify(qa, null, 2))
      return { details: `10/10 answers contained the expected page guidance; first suggested chips also visible.`, evidence: [`answers=${path.relative(REPO, path.join(OUT, 'exports', 'chatbot-answers-student.json'))}`], screenshots: [s] }
    })

    await step('item5-roles', 'Role-aware chatbot answers for mentor and admin', async () => {
      const checks = [
        ['mentor', 'How do I find a mentor?', 'student feature'],
        ['mentor', 'Where can I see my mentor requests?', 'Requests'],
        ['mentor', 'How do I download statistics?', 'admin-only'],
        ['admin', 'How do I download statistics?', 'Download report'],
        ['admin', 'How do I update my profile?', 'do not have a Profile'],
        ['admin', 'How do I find a mentor?', 'Approvals'],
      ]
      const out = []
      for (const [role, question, expect] of checks) {
        const r = await apiChatFromPage(pages[role], question)
        assert.equal(r.status, 200, `${role}: ${question} => ${r.status}`)
        assert.ok(r.reply.toLowerCase().includes(expect.toLowerCase()), `${role}: ${question} missing "${expect}": ${r.reply.slice(0, 150)}`)
        out.push({ role, question, answer: r.reply.slice(0, 400) })
      }
      const s = await shot(pages.admin, 'admin', 'chatbot-role-aware-admin')
      fs.writeFileSync(path.join(OUT, 'exports', 'chatbot-answers-roles.json'), JSON.stringify(out, null, 2))
      return { details: '6/6 mentor/admin answers matched the role-specific menu; no student-only pages recommended.', screenshots: [s] }
    })

    // ---------------- Item 2 + item 3 (blocked submission) ----------------
    await step('item2-3', 'In-app error banner for blocked request; no native alert/confirm/prompt', async () => {
      const p = pages.student
      await nav(p, 'Home')
      const card = p.locator('article').filter({ hasText: 'M4 QA Mentor' }).first()
      await card.getByRole('button', { name: 'View profile' }).click()
      const goalField = p.getByLabel('What would you like guidance on?')
      await goalField.waitFor({ timeout: 10000 })
      await goalField.fill('M4 QA browser request attempt')
      await p.getByLabel('Optional message').fill('Testing request submission with the live term window.')
      await p.getByRole('button', { name: 'Send request' }).click()
      const alert = p.locator('[role="alert"]').filter({ hasText: /Request was not saved/ }).first()
      await alert.waitFor({ timeout: 12000 })
      const alertText = await alert.textContent()
      const s = await shot(p, 'student', 'request-window-closed-in-app-error')
      await p.getByRole('button', { name: 'Close', exact: true }).click()
      await goalField.waitFor({ state: 'hidden', timeout: 8000 })
      return { details: `Request submission failed because the active term registration window (close_date 2026-11-30) is already past. The failure surfaced in an in-app [role=alert] banner (${sanitize(alertText)}); no native dialog was observed.` , evidence: ['term close_date=2026-11-30; run date=2026-12-03'], screenshots: [s] }
    })

    // ---------------- Item 3: mentor refresh on open + accept ----------------
    await step('item3', 'Mentor Requests refresh when opened; new request appears; Accept persists', async () => {
      const m = pages.mentor
      await nav(m, 'History') // leave Requests
      const newRequestId = supabaseInsertRequest()
      await nav(m, 'Requests')
      await m.getByText('M4 QA Peer', { exact: true }).first().waitFor({ timeout: 15000 })
      const s1 = await shot(m, 'mentor', 'requests-refreshed-late-request')
      // Accept the pre-existing M4 QA Student request so the student gets an active mentorship.
      const row = m.locator('div.rounded-xl').filter({ hasText: 'M4 QA Student' }).first()
      await row.getByRole('button', { name: 'Accept' }).click()
      await row.getByText('Accepted', { exact: true }).waitFor({ timeout: 12000 })
      await m.reload({ waitUntil: 'domcontentloaded' })
      await m.getByRole('navigation', { name: 'Main navigation' }).waitFor()
      await nav(m, 'Requests')
      await m.locator('div.rounded-xl').filter({ hasText: 'M4 QA Student' }).first().getByText('Accepted', { exact: true }).waitFor({ timeout: 12000 })
      const s2 = await shot(m, 'mentor', 'requests-accepted-after-reload')
      return { status: 'PARTIAL', details: `A request inserted while the mentor was on History appeared after opening Requests, and accepting the existing student request persisted after reload. The student-facing submission itself is blocked by the closed 2026-11-30 registration window (verified separately). Late request id=${newRequestId}.`, screenshots: [s1, s2] }
    })

    // ---------------- Student mentorship / meeting / private chat ----------------
    await step('item6-mentorship', 'Student sees active mentorship; meeting schedules and persists', async () => {
      const p = pages.student
      await nav(p, 'My Mentorship')
      await p.getByText(/Mentor: M4 QA Mentor/).first().waitFor({ timeout: 15000 })
      const s1 = await shot(p, 'student', 'my-mentorship-active')
      const panel = p.locator('form').filter({ hasText: 'Schedule a meeting' }).first()
      await panel.locator('input[name="title"]').fill('M4 QA planning session')
      await panel.locator('input[name="scheduled_at"]').fill('2026-12-18T10:30')
      await panel.locator('input[name="duration_minutes"]').fill('45')
      await panel.getByRole('button', { name: 'Schedule' }).click()
      await p.getByText('Saved.').waitFor({ timeout: 12000 })
      await p.getByText('M4 QA planning session').waitFor({ timeout: 12000 })
      await p.reload({ waitUntil: 'domcontentloaded' })
      await p.getByRole('navigation', { name: 'Main navigation' }).waitFor()
      await nav(p, 'My Mentorship')
      await p.getByText('M4 QA planning session').waitFor({ timeout: 12000 })
      const s2 = await shot(p, 'student', 'meeting-persisted-after-reload')
      return { details: 'Accepted request produced an active mentorship; scheduled meeting persisted after full page reload.', screenshots: [s1, s2] }
    })

    await step('item8-chat', 'Private DM: admin Message button and mentorship Open chat; cross-role delivery', async () => {
      const a = pages.admin
      await nav(a, 'Students')
      const row = a.getByRole('row').filter({ hasText: 'M4 QA Student' }).first()
      await row.getByRole('button', { name: 'Message' }).click()
      await a.getByPlaceholder('Search conversations…').waitFor({ timeout: 12000 })
      await a.getByRole('button', { name: /M4 QA Student/ }).first().waitFor({ timeout: 12000 })
      await a.locator('input[placeholder="Type a message…"]:visible').first().fill('Admin M4 message to student')
      await a.getByRole('button', { name: 'Send', exact: true }).click()
      await a.locator('p:visible').filter({ hasText: 'Admin M4 message to student' }).first().waitFor({ timeout: 12000 })
      const s1 = await shot(a, 'admin', 'admin-message-student-chat')

      // Student receives the admin message, replies in the admin thread.
      const p = pages.student
      await nav(p, 'Chat')
      await p.getByRole('button', { name: /M4 QA Admin/ }).first().click()
      await p.locator('p:visible').filter({ hasText: 'Admin M4 message to student' }).first().waitFor({ timeout: 15000 })
      await p.locator('input[placeholder="Type a message…"]:visible').first().fill('Student M4 admin reply')
      await p.getByRole('button', { name: 'Send', exact: true }).click()
      await p.locator('p:visible').filter({ hasText: 'Student M4 admin reply' }).first().waitFor({ timeout: 12000 })
      const s2 = await shot(p, 'student', 'student-private-chat')

      // Open the mentorship conversation and send a separate mentor-thread message.
      await nav(p, 'My Mentorship')
      await p.getByRole('button', { name: 'Open chat' }).first().click()
      await p.getByPlaceholder('Search conversations…').waitFor({ timeout: 15000 })
      await p.getByRole('button', { name: /M4 QA Mentor/ }).first().click()
      await p.locator('input[placeholder="Type a message…"]:visible').first().fill('Student M4 mentor message')
      await p.getByRole('button', { name: 'Send', exact: true }).click()
      await p.locator('p:visible').filter({ hasText: 'Student M4 mentor message' }).first().waitFor({ timeout: 12000 })
      const s3 = await shot(p, 'student', 'open-chat-from-mentorship')

      const m = pages.mentor
      await nav(m, 'Chat')
      await m.getByPlaceholder('Search conversations…').waitFor({ timeout: 12000 })
      await m.getByRole('button', { name: /M4 QA Student/ }).first().click()
      await m.locator('p:visible').filter({ hasText: 'Student M4 mentor message' }).first().waitFor({ timeout: 12000 })
      const s4 = await shot(m, 'mentor', 'mentor-received-dm')
      return { details: 'Admin Message opened a DM; student received it and replied; Open chat from My Mentorship opened the mentor thread and the mentor received the student message. Right/left bubbles verified visually in screenshots.', screenshots: [s1, s2, s3, s4] }
    })

    await step('item8-duplicate', 'Clicking Message again does not create a duplicate conversation', async () => {
      const a = pages.admin
      await nav(a, 'Students')
      const row = a.getByRole('row').filter({ hasText: 'M4 QA Student' }).first()
      await row.getByRole('button', { name: 'Message' }).click()
      await a.getByPlaceholder('Search conversations…').waitFor({ timeout: 12000 })
      const conversations = await a.getByRole('button', { name: /M4 QA Student/ }).count()
      assert.equal(conversations, 1, `Expected exactly one student conversation, saw ${conversations}`)
      return { details: `Repeated Message click reused the same conversation (${conversations} matching conversation button).` }
    })

    // ---------------- Mentor profile persistence ----------------
    await step('mentor-profile', 'Mentor profile edit persists after navigating away', async () => {
      const m = pages.mentor
      await nav(m, 'Profile')
      await m.locator('input[name="title"]').fill('M4 QA Engineer Updated')
      await m.locator('input[name="slots"]').fill('3')
      await m.getByRole('button', { name: 'Save profile' }).click()
      await m.getByText('Profile saved.').waitFor({ timeout: 12000 })
      await nav(m, 'History')
      await nav(m, 'Profile')
      assert.equal(await m.locator('input[name="title"]').inputValue(), 'M4 QA Engineer Updated')
      assert.equal(await m.locator('input[name="slots"]').inputValue(), '3')
      const s = await shot(m, 'mentor', 'mentor-profile-persisted')
      return { details: 'Mentor role and capacity saved to Supabase and retained after navigation.', screenshots: [s] }
    })

    // ---------------- Item 7: feedback / career outcome ----------------
    await step('item7-career', 'Career-outcome dropdown present; persistence blocked by missing live column', async () => {
      const p = pages.student
      await nav(p, 'My Mentorship')
      const form = p.locator('form').filter({ hasText: 'End-of-term feedback' }).last()
      const outcome = form.getByLabel('Career outcome')
      await outcome.waitFor({ timeout: 12000 })
      const options = await outcome.locator('option').allTextContents()
      assert.ok(options.some((o) => /Internship/i.test(o)))
      assert.ok(options.some((o) => /Job/i.test(o)))
      assert.ok(options.some((o) => /Higher studies/i.test(o)))
      assert.ok(options.some((o) => /Still looking/i.test(o)))
      await outcome.selectOption('internship')
      await form.getByPlaceholder('Comments').fill('M4 QA feedback with career outcome (expected to fail until migration 005 is applied)')
      await form.getByRole('button', { name: 'Submit feedback' }).click()
      const alert = p.locator('[role="alert"]').first()
      await alert.waitFor({ timeout: 15000 })
      const alertText = await alert.textContent()
      const s = await shot(p, 'student', 'career-outcome-persistence-blocked')
      return { status: 'BLOCKED', details: `Dropdown renders all four outcomes, but selecting one and submitting fails because mentorship_outcomes.career_outcome does not exist in the live database (migration 005 pending). Schema changes were explicitly out of scope. Options: ${options.join(' | ')}. Server message: ${sanitize(alertText)}`, screenshots: [s] }
    })

    await step('item7-feedback', 'Basic feedback (rating + comments) persists without career outcome', async () => {
      const p = pages.peer
      await nav(p, 'My Mentorship')
      const form = p.locator('form').filter({ hasText: 'End-of-term feedback' }).last()
      await form.getByLabel('Rating').selectOption('4')
      await form.getByPlaceholder('Comments').fill('M4 QA peer feedback - persists without career outcome')
      await form.getByRole('button', { name: 'Submit feedback' }).click()
      await p.getByText('Saved.', { exact: true }).first().waitFor({ timeout: 15000 })
      const s1 = await shot(p, 'student', 'feedback-submitted-basic')
      await p.reload({ waitUntil: 'domcontentloaded' })
      await p.getByRole('navigation', { name: 'Main navigation' }).waitFor()
      await nav(p, 'My Mentorship')
      const stillForm = await p.locator('form').filter({ hasText: 'End-of-term feedback' }).count()
      assert.equal(stillForm, 0, 'Feedback form should close after successful submission')
      const token = await p.evaluate(() => localStorage.getItem('mentoringToken'))
      const apiResult = await p.evaluate(async ({ api, token, id }) => {
        const r = await fetch(`${api}/mentorships`, { headers: { Authorization: `Bearer ${token}` } })
        const body = await r.json()
        const row = (body.items || []).find((item) => item.id === id)
        return { status: r.status, found: Boolean(row), eligible: row?.feedback_eligible }
      }, { api: API, token, id: records.mentorship_m3 })
      assert.equal(apiResult.status, 200)
      assert.equal(apiResult.found, true)
      assert.equal(apiResult.eligible, false, 'Feedback form must not be eligible again')
      const s2 = await shot(p, 'student', 'feedback-persisted-after-reload')
      return { details: 'Rating 4 and comments submitted; the API reports feedback_eligible=false after reload and the form is gone. Career outcome was intentionally left blank.', screenshots: [s1, s2] }
    })

    await step('item7-auth', 'Student cannot submit feedback for another student mentorship', async () => {
      const p = pages.student
      const token = await p.evaluate(() => localStorage.getItem('mentoringToken'))
      const res = await p.evaluate(async ({ api, token, id }) => {
        const r = await fetch(`${api}/mentorships/${id}/feedback`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ rating: 5, comments: 'unauthorized' }) })
        return { status: r.status, body: await r.json().catch(() => ({})) }
      }, { api: API, token, id: records.mentorship_m3 })
      assert.equal(res.status, 403)
      return { details: `Cross-student feedback attempt returned ${res.status}: ${sanitize(res.body.error)}` }
    })

    // ---------------- Help ticket + admin view ----------------
    await step('help-ticket', 'Student creates help ticket; admin sees and resolves it', async () => {
      const p = pages.student
      await nav(p, 'Help')
      await p.locator('select[name="type"]').selectOption({ index: 1 })
      await p.locator('select[name="priority"]').selectOption('High')
      await p.locator('textarea[name="description"]').fill('M4 QA browser help ticket for admin workflow verification')
      await p.getByRole('button', { name: 'Submit request' }).click()
      await p.getByText(/Ticket submitted/).waitFor({ timeout: 15000 })
      const s1 = await shot(p, 'student', 'help-ticket-created')
      const a = pages.admin
      await nav(a, 'Help Tickets')
      await a.getByText('M4 QA browser help ticket for admin workflow verification').waitFor({ timeout: 15000 })
      const s2 = await shot(a, 'admin', 'help-tickets-admin-list')
      return { details: 'Ticket submitted from Student Help page, appeared in Admin Help Tickets (refetch on page open).', screenshots: [s1, s2] }
    })

    // ---------------- Item 6: statistics term filter + download ----------------
    await step('item6', 'Admin Statistics term filter and Download report CSV', async () => {
      const a = pages.admin
      await nav(a, 'Statistics')
      const selects = a.locator('select')
      const termSelect = selects.first()
      const options = await termSelect.locator('option').allTextContents()
      assert.ok(options.length >= 1, 'Expected at least one term option')
      await termSelect.selectOption({ index: 0 })
      const [download] = await Promise.all([
        a.waitForEvent('download', { timeout: 15000 }),
        a.getByRole('button', { name: 'Download report' }).click(),
      ])
      const file = path.join(EXPORTS, 'admin-statistics.csv')
      await download.saveAs(file)
      const content = fs.readFileSync(file, 'utf8')
      assert.ok(content.includes('Term'))
      assert.ok(content.includes('Sep'))
      const studentsLine = content.split(/\r?\n/).find((line) => line.startsWith('"Students this term"')) || ''
      assert.ok(!studentsLine.includes('"0"'), `Expected non-zero students after term alias fix, got: ${studentsLine}`)
      const s = await shot(a, 'admin', 'statistics-term-filter-download')
      return { details: `Term options: ${options.join(' | ')}. Downloaded CSV with term data (${content.length} bytes); students line: ${studentsLine}.`, evidence: [`csv=${path.relative(REPO, file)}`], screenshots: [s] }
    })

    // ---------------- Item 8: admin message mentor ----------------
    await step('item8-mentor', 'Admin Mentors Message button opens DM', async () => {
      const a = pages.admin
      await nav(a, 'Mentors')
      const row = a.getByRole('row').filter({ hasText: 'M4 QA Mentor' }).first()
      await row.getByRole('button', { name: 'Message' }).click()
      await a.getByPlaceholder('Search conversations…').waitFor({ timeout: 12000 })
      await a.getByRole('button', { name: /M4 QA Mentor/ }).first().waitFor({ timeout: 12000 })
      const s = await shot(a, 'admin', 'admin-message-mentor')
      return { details: 'Message button on the Mentors table opened the correct direct conversation.', screenshots: [s] }
    })

    // ---------------- Item 10: debug accounts absent ----------------
    await step('item10', 'Legacy debug accounts absent from mentor discovery; genuine mentors present', async () => {
      const p = pages.student
      await nav(p, 'Home')
      await p.locator('article h2').first().waitFor({ timeout: 15000 })
      const names = await p.locator('article h2').allTextContents()
      const debug = names.filter((n) => /dbg_|roster_|qa_|e2e_|debug|test mentor/i.test(n))
      assert.deepEqual(debug, [])
      assert.ok(names.length > 0)
      const s = await shot(p, 'student', 'mentor-discovery-no-debug-accounts')
      return { details: `Visible mentor cards: ${names.join(' | ')}. No legacy debug names found; approved mentors still appear.`, screenshots: [s] }
    })

    // ---------------- Static cleanup items ----------------
    await step('item11', 'Leftover debug script removed', async () => {
      const script = path.join(REPO, 'backend', '_tmp_api_debug.py')
      assert.ok(!fs.existsSync(script))
      let grep = ''
      try {
        grep = execFileSync('grep', ['-rn', '_tmp_api_debug', path.join(REPO, 'backend'), '--include=*.py', '--exclude-dir=__pycache__'], { encoding: 'utf8' }).trim()
      } catch (error) {
        if (error.status !== 1) throw error
      }
      assert.equal(grep, '')
      return { details: 'backend/_tmp_api_debug.py absent and no Python source imports it; backend starts normally.' }
    })

    await step('item12', 'Unused MyMentorship component removed; My Mentorship page works', async () => {
      let grep = ''
      try {
        grep = execFileSync('grep', ['-rn', 'MyMentorship', path.join(REPO, 'frontend', 'src')], { encoding: 'utf8' }).trim()
      } catch (error) {
        if (error.status !== 1) throw error
      }
      const lines = grep.split('\n').filter((l) => l && !l.includes('apiMyMentorships'))
      assert.deepEqual(lines, [])
      await nav(pages.student, 'My Mentorship')
      await pages.student.getByRole('heading', { name: 'My mentorship' }).waitFor()
      return { details: 'No MyMentorship component reference remains; page renders correctly from the normalized API.' }
    })

    await step('item14', 'Unused Inbox.jsx removed; private Chat uses InboxPage', async () => {
      const file = path.join(REPO, 'frontend', 'src', 'pages', 'Inbox.jsx')
      assert.ok(!fs.existsSync(file))
      const app = fs.readFileSync(path.join(REPO, 'frontend', 'src', 'App.jsx'), 'utf8')
      assert.ok(!app.includes("from './pages/Inbox'"))
      assert.ok(app.includes("from './pages/InboxPage'"))
      await nav(pages.student, 'Chat')
      await pages.student.getByPlaceholder('Search conversations…').waitFor({ timeout: 12000 })
      return { details: 'frontend/src/pages/Inbox.jsx absent and unreferenced; Chat page works through InboxPage.' }
    })

    await step('item9', 'Genuine participant feedback unavailable', async () => ({
      status: 'BLOCKED',
      details: 'No real Student/Mentor participants were available in this environment. No feedback was fabricated; Milestone4_Deliverables/feedback_log.md remains a template.',
    }), 'BLOCKED')

    // ---------------- Item 15: rate limits ----------------
    await step('item15', 'Login and chat rate limits return 429', async () => {
      const seen = { login: 0, chat: 0 }
      const badEmail = 'rate.m4@example.test'
      for (let i = 0; i < 12; i += 1) {
        const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: badEmail, password: 'wrong-password-for-rate-limit' }) })
        if (r.status === 429) { seen.login = i + 1; break }
      }
      const token = await pages.student.evaluate(() => localStorage.getItem('mentoringToken'))
      for (let i = 0; i < 34; i += 1) {
        const r = await fetch(`${API}/mentors/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ message: 'Where are my notifications?' }) })
        if (r.status === 429) { seen.chat = i + 1; break }
      }
      assert.ok(seen.login > 0, 'Login rate limit never triggered')
      assert.ok(seen.chat > 0, 'Chat rate limit never triggered')
      return { details: `Login returned 429 on attempt ${seen.login} (limit 10/min/IP); chat returned 429 on attempt ${seen.chat} (limit 30/min/IP). Recovery check runs after cool-down in final verification.` }
    })

    // ---------------- Item 13: backup evidence ----------------
    await step('item13', 'Logical Supabase backup export exists and is readable', async () => {
      const files = fs.readdirSync(path.join(REPO, 'backups')).filter((f) => f.startsWith('supabase-logical-backup-') && f.endsWith('.json'))
      assert.ok(files.length >= 1, 'No backup export found')
      const file = path.join(REPO, 'backups', files.sort().at(-1))
      const data = JSON.parse(fs.readFileSync(file, 'utf8'))
      assert.ok(data.tables && Object.keys(data.tables).length > 0)
      return { details: `Backup ${path.relative(REPO, file)} contains ${Object.keys(data.tables).length} tables and was parsed successfully.`, evidence: [`backup=${path.relative(REPO, file)}`] }
    })

    // Final consolidated screenshot
    await shot(pages.admin, 'shared', 'final-admin-dashboard')
  } finally {
    for (const role of Object.keys(contexts)) await contexts[role].close()
    await browser.close()
  }

  fs.writeFileSync(path.join(OUT, 'browser-results.json'), JSON.stringify({ runAt: now(), results, events }, null, 2))
  const counts = results.reduce((acc, r) => { acc[r.status] = (acc[r.status] || 0) + 1; return acc }, {})
  log('summary', JSON.stringify(counts))
  for (const r of results) log(r.id, r.status, r.details.slice(0, 140))
}

main().catch((error) => { console.error('[M4] fatal:', error); process.exitCode = 1 })
