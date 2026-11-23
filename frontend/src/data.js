// Initial render shape only. All actual data is loaded from Supabase via the
// backend (/api/state) after login. No records are seeded in the browser.
export const emptyState = {
  mentors: [],
  requests: [],
  students: [],
  tasks: [],
  meetings: [],
  messages: [],
  profiles: {},
  history: [],
  tickets: [],
  blacklisted: [],
  communities: [],
  community_messages: [],
  users: [],
  term: {},
}

export const fields = ['IT', 'ML', 'Finance', 'Data & Product', 'Business', 'Design']
export const navByRole = {
  student: ['Home', 'Profile', 'Chat', 'My Mentorship', 'Communities', 'History', 'Help'],
  mentor: ['Requests', 'My Students', 'Chat', 'Profile', 'Communities', 'History', 'Help'],
  admin: ['Dashboard', 'Approvals', 'Students', 'Mentors', 'Chat', 'Communities', 'Community Reports', 'Help Tickets', 'Statistics', 'Term Settings', 'Preference Taxonomy', 'Audit Logs'],
}

export function termLabel(term) {
  if (!term?.start || !term?.end) return 'Current term'
  const start = new Date(`${term.start}T12:00:00`)
  const end = new Date(`${term.end}T12:00:00`)
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 'Current term'
  const month = (date) => date.toLocaleString('en', { month: 'short' })
  const startYear = start.getFullYear()
  const endYear = end.getFullYear()
  return `${month(start)}–${month(end)} ${startYear === endYear ? endYear : `${startYear}–${endYear}`}`
}
