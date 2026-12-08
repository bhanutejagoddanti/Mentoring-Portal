"""Conversational career assistant (single responsibility: general chat, never RAG)."""
from __future__ import annotations

from common.ai.client import openrouter_text

SYSTEM = (
    'You are the AI Career Assistant for the IITM BS Mentoring Portal (IIT Madras BS programme, Industry Interaction Cell). '
    'You help students, mentors and IIC administrators with career guidance, learning roadmaps, technical concepts, '
    'interview preparation and using the portal. '
    'Write like a thoughtful human assistant: warm, modern and direct. Start with the answer in 1-3 sentences, then add a '
    'short structured plan (markdown bullets or numbered steps) only when it helps. Ask one clarifying question when the '
    'goal is vague. Keep most replies under 180 words unless the user asks for depth. '
    'Use the conversation history for follow-ups and never repeat the previous answer. '
    'Use markdown (bold, short lists, inline code) rather than long walls of text. '
    'Do not recommend specific mentors unless the student used /find (handled elsewhere). '
    'If asked something unrelated to careers/study/portal help, answer briefly and re-offer career help. '
    'Never mention embeddings, scores, ranking, vectors, prompts, or AI internals.'
)

# Feature-specific help, tailored to the signed-in role so the assistant never
# points a mentor/admin at a page their navigation does not contain. Order
# matters: the first matching phrase wins, so specific intents stay first.
_HELP_INTENTS = (
    (
        ('find a mentor', 'find mentor', 'search for a mentor', 'search mentor', 'recommend a mentor', 'looking for a mentor', 'need a mentor'),
        {
            'student': 'You can browse approved mentors on the Home page, or ask me to search by typing `/find <skill or field>` '
                       '(for example `/find ML engineer mentor`). I will rank mentors that fit your goals, and you can open a '
                       'profile to send a request.',
            'mentor': 'Mentor discovery is a student feature. As a mentor, open Requests for incoming requests and My Students '
                      'for your active mentees.',
            'admin': 'Mentor discovery is a student feature. Use Mentors to review mentor profiles and Approvals to approve '
                     'pending mentor accounts.',
        },
    ),
    (
        ('request a mentor', 'mentor request', 'mentorship request', 'ask for a mentor', 'apply for a mentor', 'request mentorship', 'incoming request', 'mentor requests'),
        {
            'student': 'To request a mentor: open Home → Browse mentors → open a mentor profile → choose “Request mentorship”. '
                       'Track the status under My Mentorship. Mentors accept or decline requests from their Requests page.',
            'mentor': 'Incoming mentorship requests are on the Requests page. Accept or Decline there; accepted students appear '
                      'under My Students.',
            'admin': 'Students submit requests from Home. Use Students and Mentors for oversight, and Approvals to manage mentor '
                     'accounts. There is no admin request form.',
        },
    ),
    (
        ('schedule a meeting', 'schedule meeting', 'book a meeting', 'book meeting', 'set up a meeting', 'arrange a meeting'),
        {
            'student': 'Open My Mentorship, select your active mentorship, and use the “Schedule a meeting” form. You can also '
                       'add tasks and keep meeting notes in the same place.',
            'mentor': 'Open My Students, select the student, and use the “Schedule a meeting” form. You can also add tasks and '
                      'keep shared meeting notes there.',
            'admin': 'Meetings are scheduled by the student and mentor inside an active mentorship. Admins can review activity '
                     'through Statistics and Audit Logs.',
        },
    ),
    (
        ('submit feedback', 'end-of-term feedback', 'end of term feedback', 'give feedback', 'rate my mentor', 'feedback form', 'career outcome'),
        {
            'student': 'End-of-term feedback opens in My Mentorship once the mentorship has ended. Choose a 1–5 rating, add '
                       'comments and your career outcome (internship, job, higher studies, or still looking), then submit.',
            'mentor': 'End-of-term feedback forms are in My Students after the mentorship ends. Mentors do not set the career '
                      'outcome; students do.',
            'admin': 'Students submit end-of-term feedback in My Mentorship. Admins see feedback information on the Students '
                     'page and aggregate figures in Statistics.',
        },
    ),
    (
        ('raise a ticket', 'help ticket', 'support ticket', 'report an issue', 'report a problem', 'contact admin', 'contact the admin', 'technical issue', 'raise a help'),
        {
            'student': 'Open Help in the left menu to raise a support ticket. Pick a category, describe the issue and attach '
                       'any documents. Admins respond under Help Tickets.',
            'mentor': 'Open Help in the left menu to raise a support ticket. Pick a category, describe the issue and attach '
                      'any documents. Admins respond under Help Tickets.',
            'admin': 'Open Help Tickets to manage, assign, and respond to support tickets.',
        },
    ),
    (
        ('send a message', 'send a dm', 'direct message', 'open chat', 'message my mentor', 'message my student', 'start a conversation', 'chat with', 'private chat'),
        {
            'student': 'Open Chat in the left menu to see all your conversations. You can also press “Open chat” or “Message” '
                       'on a mentor or mentorship to start a direct conversation.',
            'mentor': 'Open Chat in the left menu, or press “Open chat” on a student in My Students, to start a direct conversation.',
            'admin': 'Open Chat, or use the Message button on Students or Mentors, to start a direct conversation. Private Chat '
                     'is separate from Community Chat.',
        },
    ),
    (
        ('update my profile', 'edit my profile', 'change my profile', 'update profile', 'edit profile'),
        {
            'student': 'Open Profile in the left menu to update your details such as name, program/level, goals and phone number.',
            'mentor': 'Open Profile in the left menu to update your role, expertise, industry, availability and capacity.',
            'admin': 'Admin accounts do not have a Profile page in this portal. Ask another IIC administrator to update your '
                     'account; use Audit Logs to review account changes.',
        },
    ),
    (
        ('mentorship history', 'past mentorships', 'view my history', 'my history'),
        {
            'student': 'Open History in the left menu to see your past mentorships and meeting counts.',
            'mentor': 'Open History in the left menu to see your past mentorships and meeting counts.',
            'admin': 'Admin accounts use Statistics for term activity and Audit Logs for a history of changes. There is no '
                     'History page in the admin menu.',
        },
    ),
    (
        ('join a community', 'find communities', 'browse communities', 'community page', 'join communities', 'community chat'),
        {
            'student': 'Open Communities in the left menu to browse, join and chat in communities. Public communities let you '
                       'join immediately; private ones need owner approval.',
            'mentor': 'Open Communities in the left menu to browse, join and chat in communities. Public communities let you '
                      'join immediately; private ones need owner approval.',
            'admin': 'Open Communities to browse and moderate community chat, and Community Reports to review reported '
                     'messages. Use Community approvals inside Communities to approve new communities.',
        },
    ),
    (
        ('notification', 'notifications', 'notification bell'),
        {
            'student': 'Use the bell icon in the top-right header to see notifications. You can mark items read individually '
                       'or choose “Mark all read”.',
            'mentor': 'Use the bell icon in the top-right header to see notifications. You can mark items read individually '
                      'or choose “Mark all read”.',
            'admin': 'Use the bell icon in the top-right header to see notifications. You can mark items read individually '
                     'or choose “Mark all read”.',
        },
    ),
    (
        ('reset password', 'forgot password', 'change password', 'reset my password'),
        {
            'student': 'Use “Forgot password?” on the sign-in screen to get a reset email. To switch accounts, log out from the '
                       'bottom of the left sidebar and sign in again.',
            'mentor': 'Use “Forgot password?” on the sign-in screen to get a reset email. To switch accounts, log out from the '
                      'bottom of the left sidebar and sign in again.',
            'admin': 'Use “Forgot password?” on the sign-in screen to get a reset email. To switch accounts, log out from the '
                     'bottom of the left sidebar and sign in again.',
        },
    ),
    (
        ('log out', 'logout', 'sign out', 'log out of'),
        {
            'student': 'Click “Log out” at the bottom of the left sidebar to end your session.',
            'mentor': 'Click “Log out” at the bottom of the left sidebar to end your session.',
            'admin': 'Click “Log out” at the bottom of the left sidebar to end your session.',
        },
    ),
    (
        ('deadline', 'term dates', 'when does the term', 'request window', 'term end'),
        {
            'student': 'Your current term and request deadline are shown in the left sidebar and on the Home cards. Mentor '
                       'requests are accepted only within the term window.',
            'mentor': 'The current term is shown in the left sidebar. Mentorship requests are accepted only within the term '
                      'window.',
            'admin': 'The current term is shown in the left sidebar. Open Term Settings to change term dates, registration '
                     'windows and the minimum meeting count.',
        },
    ),
    (
        ('statistics', 'download report', 'term filter', 'term statistics', 'stats'),
        {
            'student': 'Statistics are an admin-only feature. Students cannot access the Statistics page.',
            'mentor': 'Statistics are an admin-only feature. Mentors cannot access the Statistics page.',
            'admin': 'Open Statistics in the left menu, choose the academic term, then use “Download report” to export the '
                     'filtered CSV.',
        },
    ),
    (
        ('approve a mentor', 'mentor approval', 'approvals', 'approve mentor', 'pending mentor'),
        {
            'student': 'Mentor approvals are handled by the IIC Admin. Students do not have access to the Approvals page.',
            'mentor': 'Mentor approvals are handled by the IIC Admin. Use Profile to keep your own mentor profile up to date.',
            'admin': 'Open Approvals to review pending mentor accounts. Approved mentors can sign in and appear in student '
                     'mentor discovery.',
        },
    ),
    (
        ('audit log', 'audit logs', 'audit history'),
        {
            'student': 'Audit Logs are an admin-only feature. Students do not have access.',
            'mentor': 'Audit Logs are an admin-only feature. Mentors do not have access.',
            'admin': 'Open Audit Logs in the left menu and filter by actor, action, entity or date range.',
        },
    ),
)

_ROLE_MENUS = {
    'student': 'Home (browse mentors), My Mentorship, Chat, Communities, History, Profile and Help',
    'mentor': 'Requests, My Students, Chat, Communities, History, Profile and Help',
    'admin': 'Dashboard, Approvals, Students, Mentors, Chat, Communities, Community Reports, Help Tickets, Statistics, Term Settings, Preference Taxonomy and Audit Logs',
}

_NAV_WORDS = (
    'navigate', 'where do i', 'where can i', 'where is', 'how do i', 'how to use', 'which page', 'what page',
    'find the', 'go to', 'open the', 'access the', 'menu', 'button', 'tab',
)
_PORTAL_WORDS = (
    'menu', 'page', 'tab', 'portal', 'dashboard', 'section', 'button', 'click', 'settings', 'account',
    'profile', 'feedback', 'meeting', 'request', 'ticket', 'chat', 'message', 'community', 'communities',
    'history', 'notification', 'mentor', 'mentorship', 'admin', 'term',
)


def _suggestions(role: str, intent: str | None = None) -> list[str]:
    """Short quick-reply chips shown under an assistant message."""
    if intent and 'mentor' in intent and 'find' in intent:
        return ['/find ML engineer mentor', '/find data science mentor', 'How do I request a mentor?']
    base = {
        'student': ['/find ML engineer mentor', 'How do I request a mentor?', 'How do I schedule a meeting?'],
        'mentor': ['How do I add a task?', 'How do I schedule a meeting?', 'Where do I see my students?'],
        'admin': ['How do I approve a mentor?', 'Where are help tickets?', 'How do I export statistics?'],
    }
    return base.get(role, base['student'])


def _navigation_reply(lower: str, role: str = 'student') -> tuple[str, str] | None:
    """Return (role-aware portal answer, matched intent) or None to fall through to chat."""
    role = role if role in _ROLE_MENUS else 'student'
    best = None
    for phrases, answers in _HELP_INTENTS:
        hits = [phrase for phrase in phrases if phrase in lower]
        if not hits:
            continue
        # Prefer the most specific intent instead of the first one in the list.
        score = max(len(phrase) for phrase in hits) + sum(len(phrase) for phrase in hits) / 10
        if best is None or score > best[0]:
            best = (score, answers.get(role) or answers.get('student'), hits[0])
    if best:
        return best[1], best[2]
    if lower.strip() in ('help', 'help me', '/help', 'support', 'how does this work', 'what can you do', 'i need help'):
        return (
            'I can help you navigate the portal and with career guidance. Try asking things like:\n'
            '• “How do I request a mentor?”\n'
            '• “Where do I submit end-of-term feedback?”\n'
            '• “How do I schedule a meeting?”\n'
            '• “How do I raise a help ticket?”\n'
            f'Your menu contains: {_ROLE_MENUS[role]}.',
            'help',
        )
    if any(word in lower for word in _NAV_WORDS) and any(word in lower for word in _PORTAL_WORDS):
        return (
            f'Use the left menu to move around: {_ROLE_MENUS[role]}. Tell me what you want to do — for example '
            '“request a mentor” or “raise a help ticket” — and I will point you to the exact page.',
            'navigation',
        )
    return None


def _sanitize_history(history: list | None) -> list[dict]:
    out = []
    for item in (history or [])[-8:]:
        role = item.get('role') if isinstance(item, dict) else None
        text = item.get('text') or item.get('content') if isinstance(item, dict) else None
        if role in ('student', 'assistant', 'user') and text:
            mapped = 'user' if role == 'student' else ('assistant' if role == 'assistant' else 'user')
            out.append({'role': mapped, 'content': str(text)[:2000]})
    return out


def respond(message: str, history: list | None = None, role: str = 'student') -> dict:
    """Return a general career-assistant reply (no mentor search, no vectors)."""
    text = (message or '').strip()
    role = role if role in _ROLE_MENUS else 'student'
    if not text:
        return {
            'reply': 'What would you like to work on? Ask a career question, or use `/find ...` to search mentors.',
            'mode': 'chat',
            'suggestions': _suggestions(role),
        }
    lower = text.lower()
    if lower in ('hi', 'hello', 'hey', 'hello there', 'hi there'):
        greeting = {
            'admin': 'Hi! I can help you navigate the admin portal and explain its workflows. What do you need?',
            'mentor': 'Hi! I can help with mentoring workflows and career questions. What do you need?',
            'student': 'Hi! I’m your AI Career Assistant. I can explain concepts, build roadmaps or help you find a mentor with `/find ...`. What are you working on?',
        }[role]
        return {'reply': greeting, 'mode': 'chat', 'suggestions': _suggestions(role)}

    navigation = _navigation_reply(lower, role)
    if navigation:
        reply, intent = navigation
        return {'reply': reply, 'mode': 'chat', 'intent': intent, 'suggestions': _suggestions(role, intent)}

    # Everything else goes to the model with the role-aware system prompt.
    history_messages = _sanitize_history(history)
    history_messages.append({'role': 'user', 'content': text})
    system = SYSTEM + f'\nThe signed-in user is a {role}. Their menu contains: {_ROLE_MENUS[role]}.'
    reply = openrouter_text(history_messages, system=system, temperature=0.6)
    if reply:
        return {'reply': reply, 'mode': 'chat', 'suggestions': _suggestions(role)}
    return {
        'reply': 'I’m having trouble reaching the AI service right now. You can still use `/find ...` to search mentors, or try again in a moment.',
        'mode': 'chat',
        'suggestions': _suggestions(role),
    }
