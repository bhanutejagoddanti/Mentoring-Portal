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
const mentorFields = ['Software Engineer', 'ML Engineer', 'AI Engineer', 'Tester', 'Full Stack']
const mentorDirectory = Array.from({ length: 30 }, (_, index) => ({
  id: `mentor-${index}`,
  role: 'mentor',
  name: `Mentor ${index}`,
  email: `mentor-${index}@example.test`,
  approved: true,
  active: true,
  field: mentorFields[index % mentorFields.length],
  title: 'Approved mentor',
  slots: 5,
  available: true,
  approval_status: 'approved',
  mentor_profile: {
    id: `mentor-profile-${index}`,
    user_id: `mentor-${index}`,
    field: mentorFields[index % mentorFields.length],
    title: 'Approved mentor',
    slots: 5,
    available: true,
    approval_status: 'approved',
  },
}))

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
  let messages = []
  let notifications = 0
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('**/api/**', async (route) => {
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
      case 'GET /admin/users': return response({ items: [...Object.values(users), ...mentorDirectory] })
      case 'PATCH /admin/users/student-id/status': return response({ user: { ...users.student, active: false } })
      case 'GET /notifications':
        notifications += 1
        if (notifications === 1) return response({ error: 'Temporary outage' }, 503)
        return response({ items: [{ id: 'notice-1', title: 'Test notification', read: false, message: 'Recovered' }] })
      case 'GET /notifications/unread-count': return response({ count: 1 })
      case 'GET /mentors': return response({
        items: Array.from({ length: 30 }, (_, index) => ({
          id: `mentor-${index}`,
          name: `Mentor ${index}`,
          title: 'Approved mentor',
          field: 'Software Engineer',
          industry: 'Technology',
          mode: 'Online',
          slots: 5,
        })),
        total: 30,
      })
      case 'GET /mentors/me/profile': return response({ profile })
      case 'PATCH /mentors/me/profile':
        profile = { ...profile, ...request.postDataJSON() }
        return response({ profile })
      case 'GET /mentorships':
        return response({ items: [{ id: 'relationship-1', student: users.student, mentor: users.mentor, status: 'Active', meetings: [savedMeeting], tasks: [] }] })
      case 'POST /mentorship-requests': {
        await new Promise((resolve) => setTimeout(resolve, 250))
        const body = request.postDataJSON()
        return response({
          request: {
            id: 'request-2',
            student_id: user.id,
            student: user.name,
            mentor_id: body.mentor_id,
            status: 'Pending',
            goal: body.goal,
            message: body.message,
          },
        }, 201)
      }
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
      case 'GET /help-requests': return response({ items: [ticket] })
      case 'POST /help-requests': {
        const body = request.postDataJSON()
        ticket = {
          id: 'ticket-2',
          user_name: user.name,
          ticket_type: body.type,
          status: 'Open',
          description: body.description,
          priority: body.priority,
          reference: 'TKT-TICKET2',
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        }
        return response({ ticket }, 201)
      }
      case 'GET /admin/help-requests': return response({ items: [ticket] })
      case 'GET /help-requests/ticket-1': return response({ ...ticket, reference: 'TKT-TICKET1', messages, interventions: [], attachments: [] })
      case 'GET /help-requests/ticket-2': return response({ ...ticket, reference: 'TKT-TICKET2', messages: [], interventions: [], attachments: [] })
      case 'POST /help-requests/ticket-1/messages': {
        const body = request.postDataJSON()
        messages = [...messages, { id: `message-${messages.length + 1}`, sender_name: user.name, sender_role: user.role, message: body.message, is_internal: body.is_internal, created_at: new Date().toISOString() }]
        return response({ message: messages[messages.length - 1] })
      }
      case 'DELETE /help-requests/ticket-1/messages/message-1':
        messages = messages.filter((item) => item.id !== 'message-1')
        return response({ status: 'deleted', id: 'message-1' })
      case 'PATCH /admin/help-requests/ticket-1/status':
        ticket = { ...ticket, status: request.postDataJSON().status }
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

test('student dashboard shows all available mentors and canonical fields', async () => {
  const { page, errors } = await openPortal('student')
  try {
    const card = page.locator('section').filter({ hasText: 'Available mentors' })
    await card.getByText('30', { exact: true }).waitFor()
    await page.getByText('Mentor 29', { exact: true }).waitFor()
    for (const field of ['Software Engineer', 'ML Engineer', 'AI Engineer', 'Tester', 'Full Stack']) {
      await page.getByRole('button', { name: field, exact: true }).waitFor()
    }
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
})

test('student can request a mentor from the card with sending feedback', async () => {
  const { page, calls, errors } = await openPortal('student')
  try {
    await page.setViewportSize({ width: 1280, height: 900 })
    const card = page.locator('article').filter({ hasText: 'Mentor 0' }).first()
    await card.getByRole('button', { name: 'Request', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Request Mentor 0' })
    await dialog.getByLabel('What would you like guidance on?').fill('I need help with backend interviews')
    await dialog.getByRole('button', { name: 'Send request' }).click()
    await dialog.getByText('Sending request…').waitFor()
    await dialog.getByText('Request sent', { exact: true }).waitFor()
    assert.ok(calls.includes('POST /mentorship-requests'))
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
})

test('admin mentor list only shows the five canonical fields', async () => {
  const { page, errors } = await openPortal('admin')
  try {
    await navigate(page, 'Mentors')
    const options = await page.getByRole('combobox').first().locator('option').allTextContents()
    assert.deepEqual(options, ['All fields', ...mentorFields])
    await page.getByText('Mentor 29', { exact: true }).waitFor()
    await navigate(page, 'Dashboard')
    const card = page.locator('main').getByText('Mentors', { exact: true }).locator('..')
    await card.getByText('30', { exact: true }).waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
})

test('student help center creates a new request', async () => {
  const { page, calls, errors } = await openPortal('student')
  try {
    await page.setViewportSize({ width: 1280, height: 900 })
    await navigate(page, 'Help')
    await page.getByRole('button', { name: 'New request', exact: true }).click()
    await page.getByLabel('Detailed explanation').fill('Need help with registration')
    await page.getByRole('button', { name: 'Submit request', exact: true }).click()
    await page.getByText('Ticket submitted. IIC will reply here.', { exact: true }).waitFor()
    await page.getByText('TKT-TICKET2', { exact: false }).first().waitFor()
    assert.ok(calls.includes('POST /help-requests'))
    assert.ok(calls.includes('GET /help-requests/ticket-2'))
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
})

test('student help center opens a request and replies to IIC', async () => {
  const { page, calls, errors } = await openPortal('student')
  try {
    await page.setViewportSize({ width: 1280, height: 900 })
    await navigate(page, 'Help')
    await page.getByText('Help center', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Open ticket TKT-TICKET1' }).click()
    await page.getByLabel('Reply to IIC').waitFor()
    await page.getByLabel('Reply to IIC').fill('More details from student')
    await page.getByRole('button', { name: 'Send reply', exact: true }).click()
    await page.getByText('Reply sent to IIC.', { exact: true }).waitFor()
    await page.getByText('More details from student', { exact: true }).waitFor()
    assert.ok(calls.includes('GET /help-requests/ticket-1'))
    assert.ok(calls.includes('POST /help-requests/ticket-1/messages'))
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
})

test('admin dashboard open ticket count matches the help desk', async () => {
  const { page, errors } = await openPortal('admin')
  try {
    await navigate(page, 'Dashboard')
    const dashboardCard = page.getByText('Open tickets', { exact: true }).locator('..')
    await dashboardCard.getByText('1', { exact: true }).waitFor()
    await navigate(page, 'Help Tickets')
    const helpDeskCard = page.getByText('Open tickets', { exact: true }).locator('..')
    await helpDeskCard.getByText('1', { exact: true }).waitFor()
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
})

test('admin triages a ticket through the help desk lifecycle', async () => {
  const { page, calls } = await openPortal('admin')
  try {
    await navigate(page, 'Help Tickets')
    await page.getByRole('button', { name: /View ticket TKT-TICKET1/ }).click()
    await page.getByLabel('Reply to requester').fill('Hello from admin')
    await page.getByRole('button', { name: 'Send reply', exact: true }).click()
    await page.getByText('Reply sent to the requester.', { exact: true }).first().waitFor()
    await page.getByText('Hello from admin', { exact: true }).waitFor()
    assert.ok(calls.includes('POST /help-requests/ticket-1/messages'))
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await page.getByText('Message deleted.', { exact: true }).waitFor()
    await page.getByText('Hello from admin', { exact: true }).waitFor({ state: 'detached' })
    assert.ok(calls.includes('DELETE /help-requests/ticket-1/messages/message-1'))
    await page.getByRole('button', { name: 'Ask for information', exact: true }).click()
    await page.getByPlaceholder('Add a note for the activity trail').fill('Please provide the date.')
    await page.getByRole('button', { name: 'Save status', exact: true }).click()
    await page.getByText('Ticket status changed to Waiting on Requester', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Resolve', exact: true }).click()
    await page.getByPlaceholder('Add a note for the activity trail').fill('Issue confirmed and resolved.')
    await page.getByRole('button', { name: 'Save status', exact: true }).click()
    await page.getByText('Ticket status changed to Resolved', { exact: true }).waitFor()
    assert.ok(calls.includes('PATCH /admin/help-requests/ticket-1/status'))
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
