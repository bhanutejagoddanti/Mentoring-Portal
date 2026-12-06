import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { chromium } from 'playwright'
import { createServer } from 'vite'

let browser
let server
let url

const users = Object.fromEntries(['student', 'mentor', 'admin'].map((role) => [
  role, { id: role + '-id', role, name: 'Test User', email: role + '@example.test', approved: true, active: true },
]))
const meeting = { id: 'meeting-1', title: 'Planning session', scheduled_at: '2027-01-10T10:00:00Z', status: 'Scheduled' }

before(async () => {
  process.env.VITE_API_BASE_URL = 'http://127.0.0.1:1/api'
  process.env.VITE_SUPABASE_URL = ''
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY = ''
  server = await createServer({ server: { host: '127.0.0.1', port: 0 }, mode: 'test' })
  await server.listen()
  url = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch({ channel: process.env.PORTAL_BROWSER_CHANNEL || undefined })
})

after(async () => {
  await browser?.close()
  await server?.close()
})

async function openPortal(role) {
  const page = await browser.newPage({ viewport: { width: 375, height: 812 }, isMobile: true, deviceScaleFactor: 1 })
  page.setDefaultTimeout(8000)
  const user = users[role]
  const errors = []
  const calls = []
  let savedMeeting = { ...meeting }
  let profile = { title: 'Developer', field: 'Computing', mode: 'Online', hours: '3-5 hours', slots: 3, available: true, active_mentees: 1 }
  let ticket = { id: 'ticket-1', user_name: 'Test Student', ticket_type: 'General', status: 'Open', description: 'Need help with the portal' }
  let notifications = 0
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/api/**', (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.slice(4)
    const method = request.method()
    const key = method + ' ' + path
    const response = (json, status = 200) => route.fulfill({ status, json, headers: { 'Access-Control-Allow-Origin': '*' } })
    if (method === 'OPTIONS') return route.fulfill({ status: 204, headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    } })
    calls.push(key)
    switch (key) {
      case 'POST /auth/password-reset': return response({ message: 'If an account exists, a password reset link has been sent.' })
      case 'POST /auth/login': return response({ user, access_token: 'mock-token' })
      case 'GET /auth/me': return response({ user })
      case 'GET /state': return response({})
      case 'GET /terms/current': return response({ term: { name: 'Test term' } })
      case 'GET /admin/users': return response({ items: Object.values(users) })
      case 'PATCH /admin/users/student-id/status': return response({ user: { ...users.student, active: false } })
      case 'GET /notifications':
        notifications += 1
        if (notifications === 1) return response({ error: 'Temporary outage' }, 503)
        return response({ items: [{ id: 'notice-1', title: 'Test notification', read: false, message: 'Recovered' }] })
      case 'GET /notifications/unread-count': return response({ count: 1 })
      case 'GET /mentors/me/profile': return response({ profile })
      case 'PATCH /mentors/me/profile':
        profile = { ...profile, ...request.postDataJSON() }
        return response({ profile })
      case 'GET /mentorships':
        return response({ items: [{ id: 'relationship-1', student: users.student, mentor: users.mentor, status: 'Active', meetings: [savedMeeting], tasks: [] }] })
      case 'PUT /meetings/meeting-1/notes':
        savedMeeting = { ...savedMeeting, ...request.postDataJSON() }
        return response({ meeting: savedMeeting })
      case 'GET /meetings/meeting-1/transcripts': return response({ items: [] })
      case 'POST /meetings/meeting-1/transcripts':
        assert.ok(request.postDataBuffer().includes(Buffer.from('filename="notes.txt"')))
        return response({ transcript: { id: 'file-1', file_name: 'notes.txt' } }, 201)
      case 'GET /communities': return response({ items: [{ id: 'group-1', name: 'General', joined: true }] })
      case 'GET /communities/group-1/messages':
        return response({ items: [
          { id: 'msg-1', sender_id: user.id, sender_name: user.name, content: 'My message' },
          { id: 'msg-2', sender_id: 'other-id', sender_name: user.name, content: 'Other message' },
        ] })
      case 'GET /admin/help-requests': return response({ items: [ticket] })
      case 'GET /help-requests/ticket-1': return response({ ...ticket, messages: [], interventions: [] })
      case 'PATCH /admin/help-requests/ticket-1/status':
        ticket = { ...ticket, status: request.postDataJSON().status }
        return response({ ticket })
      case 'PATCH /admin/help-requests/ticket-1/assignment':
        ticket = { ...ticket, assigned_admin: request.postDataJSON().assigned_admin_id, assigned_admin_name: user.name }
        return response({ ticket })
      default: return response({ items: [] })
    }
  })
  await page.goto(url)
  await page.locator('input[name="email"]').fill(user.email)
  await page.locator('input[name="password"]').fill('test-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await page.getByRole('navigation', { name: 'Main navigation' }).waitFor()
  return { page, errors, calls }
}

function navigate(page, name) {
  return page.getByRole('navigation').getByRole('button', { name, exact: true }).click()
}

for (const role of Object.keys(users)) {
  test(`${role} can navigate every role page at mobile width`, async () => {
    const { page, errors } = await openPortal(role)
    try {
      const navigation = page.getByRole('navigation').getByRole('button')
      const pages = await navigation.allTextContents()
      assert.ok(pages.length >= 5)
      for (const name of pages) {
        await navigate(page, name.trim())
        await page.locator('header').getByText(name.trim(), { exact: true }).waitFor()
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
        assert.ok(overflow <= 1, `${role} / ${name} overflows by ${overflow}px`)
      }
      await navigate(page, 'Communities')
      const own = await page.locator('[data-own-message="true"]').boundingBox()
      const other = await page.locator('[data-own-message="false"]').boundingBox()
      assert.ok(own && other && own.x > other.x, 'Own messages should appear on the right, even for identical sender names')
      assert.deepEqual(errors, [])
    } finally {
      await page.close()
    }
  })
}

test('student notifications recover and meeting notes and transcript are saved', async () => {
  const { page, calls } = await openPortal('student')
  try {
    await page.getByRole('button', { name: 'Notifications' }).click()
    await page.getByText('Test notification', { exact: true }).waitFor()
    assert.equal(calls.filter((call) => call === 'GET /notifications').length, 2)
    await navigate(page, 'My Mentorship')
    await page.getByLabel('Shared notes').fill('Review these topics.')
    await page.getByLabel('Meeting outcome').fill('Plan agreed.')
    await page.getByRole('button', { name: 'Save notes and outcome' }).click()
    await page.getByText('Saved.', { exact: true }).waitFor()
    await page.getByText('Transcripts', { exact: true }).click()
    await page.getByLabel('Transcript (TXT or PDF)').setInputFiles({
      name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Meeting transcript'),
    })
    await page.getByRole('button', { name: 'Upload transcript' }).click()
    await page.getByRole('button', { name: 'notes.txt', exact: true }).waitFor()
    await page.reload()
    await navigate(page, 'My Mentorship')
    assert.equal(await page.getByLabel('Meeting outcome').inputValue(), 'Plan agreed.')
  } finally {
    await page.close()
  }
})

test('mentor profile and capacity persist after reopening the page', async () => {
  const { page } = await openPortal('mentor')
  try {
    await navigate(page, 'Profile')
    await page.getByLabel('Max students').fill('4')
    await page.getByLabel('Accept new mentorship requests').uncheck()
    await page.getByRole('button', { name: 'Save profile' }).click()
    await page.getByText('Profile saved.', { exact: true }).waitFor()
    await navigate(page, 'History')
    await navigate(page, 'Profile')
    assert.equal(await page.getByLabel('Max students').inputValue(), '4')
    assert.equal(await page.getByLabel('Accept new mentorship requests').isChecked(), false)
  } finally {
    await page.close()
  }
})

test('admin requests ticket information and assigns the ticket', async () => {
  const { page, calls } = await openPortal('admin')
  try {
    await navigate(page, 'Help Tickets')
    await page.getByRole('button', { name: 'Open', exact: true }).click()
    await page.getByRole('button', { name: 'Request more info', exact: true }).click()
    await page.getByPlaceholder('Resolution or reviewer notes').fill('Please provide the date.')
    await page.getByRole('button', { name: 'Save status', exact: true }).click()
    await page.getByText('Ticket status changed to In Progress', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Assign admin', exact: true }).click()
    await page.getByLabel('Assign to administrator').selectOption(users.admin.id)
    await page.getByRole('button', { name: 'Save assignment', exact: true }).click()
    await page.getByText('Ticket assigned', { exact: true }).waitFor()
    assert.ok(calls.includes('PATCH /admin/help-requests/ticket-1/status'))
    assert.ok(calls.includes('PATCH /admin/help-requests/ticket-1/assignment'))
  } finally {
    await page.close()
  }
})

test('admin blacklist requires in-app confirmation and forgot password submits reset', async () => {
  const { page, calls } = await openPortal('admin')
  try {
    await navigate(page, 'Students')
    await page.getByRole('button', { name: 'Blacklist', exact: true }).first().click()
    await page.getByRole('dialog').waitFor()
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    assert.ok(!calls.includes('PATCH /admin/users/student-id/status'))

    await page.getByRole('button', { name: 'Blacklist', exact: true }).first().click()
    await page.getByRole('button', { name: 'Confirm blacklist', exact: true }).click()
    await page.getByRole('button', { name: 'Activate', exact: true }).first().waitFor()
    assert.ok(calls.includes('PATCH /admin/users/student-id/status'))

    await page.getByRole('button', { name: 'Log out', exact: true }).click()
    await page.getByRole('button', { name: 'Forgot password?', exact: true }).click()
    await page.locator('input[name="email"]').fill('student@example.test')
    await page.getByRole('button', { name: 'Send reset link', exact: true }).click()
    await page.getByRole('status').waitFor()
    assert.ok(calls.includes('POST /auth/password-reset'))
  } finally {
    await page.close()
  }
})
