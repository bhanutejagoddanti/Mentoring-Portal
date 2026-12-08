import { createClient } from '@supabase/supabase-js'

const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5001/api'
let token = localStorage.getItem('mentoringToken') || ''

export function getToken() {
  return token || localStorage.getItem('mentoringToken') || ''
}

export function setToken(value) {
  token = value || ''
  if (token) localStorage.setItem('mentoringToken', token)
  else localStorage.removeItem('mentoringToken')
}

export async function apiRequest(path, options = {}) {
  const currentToken = getToken()
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData
  const headers = { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...(options.headers || {}) }
  if (currentToken) headers.Authorization = `Bearer ${currentToken}`
  const method = (options.method || 'GET').toUpperCase()
  const retryable = method === 'GET' || path === '/auth/login'
  for (let attempt = 0; ; attempt += 1) {
    let response
    try {
      response = await fetch(`${API_BASE}${path}`, { ...options, headers })
    } catch (error) {
      if (!retryable || attempt === 2 || options.signal?.aborted) throw error
    }
    if (response) {
      const payload = await response.json().catch(() => ({}))
      if (response.ok) return payload
      if (!retryable || attempt === 3 || ![429, 502, 503, 504].includes(response.status)) {
        const error = new Error(payload.error || `API request failed (${response.status})`)
        error.status = response.status
        throw error
      }
    }
    const retryAfter = Number(response?.headers.get('Retry-After')) || 0
    await new Promise((resolve) => setTimeout(resolve, Math.min(4000, Math.max(500 * 2 ** attempt, retryAfter * 1000))))
  }
}

export async function apiLogin(email, password) {
  const result = await apiRequest('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
  setToken(result.access_token)
  return result.user
}

export async function apiRegister(data) {
  return apiRequest('/auth/register', { method: 'POST', body: JSON.stringify(data) })
}

export async function apiMe() {
  return apiRequest('/auth/me')
}

export async function apiLogout() {
  try {
    await apiRequest('/auth/logout', { method: 'POST' })
  } catch (err) {
    console.warn('Logout API failed:', err)
  } finally {
    setToken('')
  }
}

export async function apiResetPassword(email) {
  return apiRequest('/auth/password-reset', { method: 'POST', body: JSON.stringify({ email }) })
}

// ------------------------- Messaging (Inbox / DMs) -------------------------

export async function apiInbox() {
  return apiRequest('/messaging/inbox')
}

export async function apiCreateConversation(participant_id) {
  return apiRequest('/messaging/conversations', { method: 'POST', body: JSON.stringify({ participant_id }) })
}

export async function apiGetConversation(conversation_id) {
  return apiRequest(`/messaging/conversations/${conversation_id}`)
}

export async function apiSendDm(conversation_id, content, reply_to_id, attachments) {
  return apiRequest(`/messaging/conversations/${conversation_id}/messages`, {
    method: 'POST',
    body: JSON.stringify({ content, reply_to_id, attachments }),
  })
}

export async function apiMarkRead(conversation_id, message_id) {
  return apiRequest(`/messaging/conversations/${conversation_id}/read`, {
    method: 'PUT',
    body: JSON.stringify({ message_id }),
  })
}

export async function apiReactDm(conversation_id, message_id, reaction) {
  return apiRequest(`/messaging/conversations/${conversation_id}/messages/${message_id}/reaction`, {
    method: 'POST',
    body: JSON.stringify({ reaction }),
  })
}

export async function apiSearchUsers(query, role) {
  const params = new URLSearchParams()
  if (query) params.set('q', query)
  if (role) params.set('role', role)
  const qs = params.toString()
  return apiRequest(`/messaging/users${qs ? `?${qs}` : ''}`)
}

export async function apiCommunityMessages(cid) {
  return apiRequest(`/communities/${cid}/messages`)
}

export async function apiSendCommunityMessage(cid, content, reply_to_id, attachments) {
  return apiRequest(`/communities/${cid}/messages`, {
    method: 'POST',
    body: JSON.stringify({ content, reply_to_id, attachments }),
  })
}

export async function apiReactCommunity(cid, message_id, reaction) {
  return apiRequest(`/communities/${cid}/messages/${message_id}/reaction`, {
    method: 'POST',
    body: JSON.stringify({ reaction }),
  })
}

export async function apiCommunityMembers(cid) {
  return apiRequest(`/communities/${cid}/members`)
}

// ------------------------- Notifications -------------------------

export async function apiNotifications() {
  return apiRequest('/notifications')
}

export async function apiMarkNotificationRead(id) {
  return apiRequest(`/notifications/${id}/read`, { method: 'POST' })
}

export async function apiMarkAllNotificationsRead() {
  return apiRequest('/notifications/read-all', { method: 'POST' })
}

export async function apiUnreadNotificationCount() {
  return apiRequest('/notifications/unread-count')
}

export function subscribeToNotifications(userId, onChange) {
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (!url || !key || !getToken()) return

  let client
  try {
    client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  } catch {
    return
  }
  client.realtime.setAuth(getToken()).catch(() => {})
  const notifications = { schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }
  const channel = client.channel(`notifications:${userId}`)
    .on('postgres_changes', { ...notifications, event: 'INSERT' }, ({ new: row }) => onChange(row))
    .on('postgres_changes', { ...notifications, event: 'UPDATE' }, () => onChange())
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        // Realtime RLS needs the user token pushed to the joined channel; the
        // constructor's initial setAuth can land before the join completes.
        client.realtime.setAuth(getToken()).catch(() => {})
        onChange()
      }
    })

  return () => { void client.removeChannel(channel) }
}

// --------------------- Normalized assignment APIs ---------------------

export function apiUpdateMyProfile(changes) {
  return apiRequest('/users/me/profile', { method: 'PATCH', body: JSON.stringify(changes) })
}

export function apiUserProfile(userId) {
  return apiRequest(`/users/${userId}/profile`)
}

export function apiMentorProfile() {
  return apiRequest('/mentors/me/profile')
}

export function apiUpdateMentorProfile(changes) {
  return apiRequest('/mentors/me/profile', { method: 'PATCH', body: JSON.stringify(changes) })
}

export function apiReplaceCareerGoals(goals) {
  return apiRequest('/users/me/career-goals', { method: 'PUT', body: JSON.stringify({ goals }) })
}

export function apiCareerGoals() {
  return apiRequest('/users/me/career-goals')
}

export function apiBrowseMentors(filters = {}) {
  const query = new URLSearchParams(Object.entries(filters).filter(([, value]) => value !== '' && value != null))
  return apiRequest(`/mentors${query.size ? `?${query}` : ''}`)
}

export function apiMentorRecommendations(query, filters = {}, limit = 5) {
  const params = new URLSearchParams({ q: query || '', limit: String(limit), ...filters })
  return apiRequest(`/mentors/recommendations?${params}`)
}

export function apiMyMentorships(params = {}) {
  const query = new URLSearchParams(params)
  return apiRequest(`/mentorships${query.size ? `?${query}` : ''}`)
}

export function apiMentorshipRequests() {
  return apiRequest('/mentorship-requests')
}

export function apiCreateMentorshipRequest({ mentor_id, goal, message, preferences = [] }) {
  return apiRequest('/mentorship-requests', { method: 'POST', body: JSON.stringify({ mentor_id, goal, message, preferences }) })
}

export function apiDecideMentorshipRequest(id, decision) {
  return apiRequest(`/mentorship-requests/${id}/${encodeURIComponent(decision)}`, { method: 'POST' })
}

export function apiMentorshipHistory() {
  return apiRequest('/mentorships/history')
}

export function apiCloseMentorship(id, reason = '') {
  return apiRequest(`/mentorships/${id}/close`, { method: 'POST', body: JSON.stringify({ reason }) })
}

export function apiCreateMentorshipTask(id, task) {
  return apiRequest(`/mentorships/${id}/tasks`, { method: 'POST', body: JSON.stringify(task) })
}

export function apiUpdateTask(id, changes) {
  return apiRequest(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(changes) })
}

export function apiMentorshipMeetings(id) {
  return apiRequest(`/mentorships/${id}/meetings`)
}

export function apiCreateMentorshipMeeting(id, meeting) {
  return apiRequest(`/mentorships/${id}/meetings`, { method: 'POST', body: JSON.stringify(meeting) })
}

export function apiUpdateMeeting(id, changes) {
  return apiRequest(`/meetings/${id}`, { method: 'PATCH', body: JSON.stringify(changes) })
}

export function apiSaveMeetingNotes(id, notes, outcome) {
  return apiRequest(`/meetings/${id}/notes`, { method: 'PUT', body: JSON.stringify({ notes, outcome }) })
}

export function apiMeetingTranscripts(id) {
  return apiRequest(`/meetings/${id}/transcripts`)
}

export function apiRemoveReportedMessage(communityId, reportId, note) {
  return apiRequest(`/communities/${communityId}/reports/${reportId}/message`, {
    method: 'DELETE', body: JSON.stringify({ resolution_note: note }),
  })
}

export function apiUploadMeetingTranscript(id, form) {
  return apiRequest(`/meetings/${id}/transcripts`, { method: 'POST', body: form })
}

export function apiDownloadMeetingTranscript(meetingId, transcriptId) {
  return apiRequest(`/meetings/${meetingId}/transcripts/${transcriptId}/download`)
}

export function apiSubmitMentorshipFeedback(id, feedback) {
  return apiRequest(`/mentorships/${id}/feedback`, { method: 'POST', body: JSON.stringify(feedback) })
}

export function apiCommunityReplies(cid, messageId) {
  return apiRequest(`/communities/${cid}/messages/${messageId}/replies`)
}

export function apiCreateCommunityEvent(cid, event) {
  return apiRequest(`/communities/${cid}/events`, { method: 'POST', body: JSON.stringify(event) })
}

export function apiUploadCommunityResource(cid, { file, ...metadata }) {
  const form = new FormData()
  form.append('file', file)
  Object.entries(metadata).forEach(([key, value]) => form.append(key, value ?? ''))
  return apiRequest(`/communities/${cid}/resources`, { method: 'POST', body: form })
}

export function apiModerateCommunityReport(cid, reportId, status, resolution_note = '') {
  return apiRequest(`/communities/${cid}/reports/${reportId}`, { method: 'PATCH', body: JSON.stringify({ status, resolution_note }) })
}

export function apiUploadHelpDocument(id, file) {
  const form = new FormData()
  form.append('file', file)
  return apiRequest(`/help-requests/${id}/documents`, { method: 'POST', body: form })
}

export function apiSetHelpRequestStatus(id, changes) {
  return apiRequest(`/admin/help-requests/${id}/status`, { method: 'PATCH', body: JSON.stringify(changes) })
}

export function apiUpdateAcademicTerm(id, changes) {
  return apiRequest(`/admin/academic-terms/${id}`, { method: 'PATCH', body: JSON.stringify(changes) })
}

export function apiAuditLogs(params = {}) {
  const query = new URLSearchParams(params)
  return apiRequest(`/admin/audit-logs${query.size ? `?${query}` : ''}`)
}

export function apiSetUserActive(id, active, reason = '') {
  return apiRequest(`/admin/users/${id}/status`, { method: 'PATCH', body: JSON.stringify({ active, reason }) })
}

export function apiAdminUsers(params = {}) {
  const query = new URLSearchParams(params)
  return apiRequest(`/admin/users${query.size ? `?${query}` : ''}`)
}

export function apiAdminUserProfile(userId) {
  return apiRequest(`/admin/users/${userId}/profile`)
}

export function apiAdminReviewMentor(mentorId, payload) {
  return apiRequest(`/admin/mentors/${mentorId}/review`, { method: 'POST', body: JSON.stringify(payload) })
}

export function apiMentorIndexStatus() {
  return apiRequest('/mentors/index-status')
}

export function apiReindexAllMentors(latestOnly = false) {
  return apiRequest('/mentors/index-all', { method: 'POST', body: JSON.stringify({ latest_only: latestOnly }) })
}

export function apiReindexMentor(mentorUserId) {
  return apiRequest(`/mentors/${mentorUserId}/index`, { method: 'POST' })
}

// ------------------- Mentorship workspaces / quick chats -------------------

export function apiAvailableSlots(mentorId, date, durationMinutes = 30) {
  const query = new URLSearchParams({ date, duration_minutes: String(durationMinutes) })
  return apiRequest(`/mentors/${mentorId}/available-slots?${query}`)
}

export function apiMentorSettings() {
  return apiRequest('/mentors/me/settings')
}

export function apiUpdateMentorSettings(changes) {
  return apiRequest('/mentors/me/settings', { method: 'PATCH', body: JSON.stringify(changes) })
}

export function apiProposeMeeting(payload) {
  return apiRequest('/meetings/propose', { method: 'POST', body: JSON.stringify(payload) })
}

export function apiRespondMeeting(id, payload) {
  return apiRequest(`/meetings/${id}/respond`, { method: 'POST', body: JSON.stringify(payload) })
}

export function apiProposeSession(payload) {
  return apiRequest('/sessions/propose', { method: 'POST', body: JSON.stringify(payload) })
}

export function apiRespondSession(id, payload) {
  return apiRequest(`/sessions/${id}/respond`, { method: 'POST', body: JSON.stringify(payload) })
}

export function apiConversationSessions(conversationId) {
  return apiRequest(`/sessions?conversation_id=${encodeURIComponent(conversationId)}`)
}

export function apiMentorStudents() {
  return apiRequest('/mentor/students')
}

export function apiMentorBulkAction(payload) {
  return apiRequest('/mentor/bulk-action', { method: 'POST', body: JSON.stringify(payload) })
}

export function apiMentorshipNotes(mentorshipId) {
  return apiRequest(`/mentorships/${mentorshipId}/notes`)
}

export function apiAddMentorshipNote(mentorshipId, payload) {
  return apiRequest(`/mentorships/${mentorshipId}/notes`, { method: 'POST', body: JSON.stringify(payload) })
}

export function apiSubmitTask(taskId, form) {
  return apiRequest(`/tasks/${taskId}/submit`, { method: 'POST', body: form })
}

export function apiTaskSubmissions(taskId) {
  return apiRequest(`/tasks/${taskId}/submissions`)
}

export function apiDownloadTaskSubmission(submissionId) {
  return apiRequest(`/task-submissions/${submissionId}/download`)
}
