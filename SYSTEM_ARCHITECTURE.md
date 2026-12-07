# IITM BS Mentoring Portal – System Architecture

## 1. High-Level Architecture

```mermaid
flowchart TD
    subgraph Client
        FE["React SPA (Vite + Tailwind)<br/>frontend/"]
    end

    subgraph Server
        FL["Flask API (backend/app.py)<br/>REST JSON"]
    end

    subgraph External
        SB["Supabase Platform<br/>Auth · Postgres · Storage · pgvector"]
        OR["OpenRouter AI<br/>Chat Completions + Embeddings"]
    end

    FE -- "HTTPS JSON / Bearer JWT<br/>VITE_API_BASE_URL (http://localhost:5001/api)" --> FL
    FL -- "service/anon keys" --> SB
    FL -- "LLM calls (optional)" --> OR
    FE -.->|"Not used currently"| SB
```

## 2. Component Overview

### 2.1 Frontend (`frontend/`)

- **Entry:** `src/main.jsx` → renders `src/App.jsx`.
- **Root component (`App.jsx`):** manages `user`, `data` (whole app state), `page`, auth forms,
  register/login, backend sync (`GET/PUT /api/state`), logout.
- **API client (`src/api.js`):** token storage (`mentoringToken` in localStorage), `apiRequest`
  (attach `Authorization: Bearer`, JSON body, error extraction), `apiLogin`, `apiRegister`, `apiMe`,
  `apiLogout`, `apiResetPassword`.
- **State shape (`src/data.js`):** `emptyState` (empty initial shape only), `navByRole`,
  `termLabel`. All records come from Supabase via `/api/state`; no local data or seed records.
- **UI primitives (`src/ui.jsx`):** `Panel`, `Title`, `Chip`, `DataTable`, `card`, `input`, `button`, `outline`.
- **Pages (`src/pages/`):**
  - `StudentPages.jsx`: `StudentHome`, `MentorDetails`, `StudentProfile`, `MyMentorship`, `HistoryPage`.
  - `StudentHelpPage.jsx`: requester-facing help center (ticket list, detail conversation, new-request modal).
  - `helpDomain.js`: shared help-desk statuses, priorities, labels, ticket references and date formatting.
  - `MentorPages.jsx`: `MentorRequests`, `MyStudents`, `MentorProfile`.
  - `CommunityPage.jsx`: communities, chat, events, resources, reports.
  - `RecommendationChat.jsx`: AI Mentor Finder.
  - `AdminPages.jsx`: dashboard, approvals, students, mentors, help tickets, statistics, term settings.

### 2.2 Backend (`backend/app.py`)

Single-file Flask application organised into sections:

1. Environment & config validation (`SUPABASE_URL`, anon/service keys, `SECRET_KEY`, `FRONTEND_ORIGIN`,
   `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `PORT`, `FLASK_DEBUG`).
2. State helpers (`empty_state`, `get_state`, `save_state`, `get_profile`). `get_state` reads only
   from Supabase; it never writes placeholder data into the database.
3. Auth helpers (`bearer_token`, `current_user`, `login_required`, `roles`).
4. OpenRouter + vector helpers (`openrouter_chat`, `openrouter_embedding`, `cosine_similarity`,
   `profile_text`, `tokenize`, `analyze_and_index_mentor`).
5. API endpoints grouped by module (auth, mentors, mentorship, communities, help, admin, terms, state).
6. Error handlers (404/405/500) and app runner.

### 2.3 External systems

- **Supabase Auth:** email/password sign-in; admin user creation (`auth.admin.create_user`).
- **Supabase Postgres:** tables defined in `supabase_setup.sql`; accessed via PostgREST client
  (`sb.table(...)...execute()`).
- **Supabase Storage:** bucket `mentoring-files` (private, 20 MB, PDF/PNG/JPG/DOCX etc.).
- **OpenRouter:** chat completions + `text-embedding-3-small` embeddings (optional; falls back to
  keyword search when unconfigured).

### 2.4 Help-desk domain (single-admin model)

The support workflow is modelled as a conventional ticket system rather than a free-form
approval form:

- **Requester → ticket:** a student/mentor submits a categorised request (type, priority,
  description, optional evidence/confidential fields). The backend stores it in
  `help_requests` with a human-readable reference (`TKT-XXXXXXXX`).
- **Routing:** at creation the ticket is auto-assigned to the single active IIC administrator
  (`user_profiles` where `role='admin' AND active AND approved`). There is no manual
  assignment control in the UI; migration `009_single_admin_help_desk.sql` deactivates
  surplus admin accounts.
- **Lifecycle:** `Open → In Progress → Waiting on Requester → Resolved → Closed`
  (with reopen from `Resolved`/`Closed`). Transitions are validated in
  `common/help_api.py`; the frontend only offers valid actions. Because the legacy
  constraint allowed four values, `Waiting on Requester` is stored as
  `In Progress` + `decision = 'More Information Requested'` and derived on read;
  responses expose `status` (display) and `storage_status` (raw).
- **Conversation:** `help_request_messages` holds public replies and internal notes.
  Admin public replies move active tickets to `Waiting on Requester`; requester replies
  re-open waiting/resolved/closed tickets.
- **Audit trail:** the `apply_admin_help_update` RPC writes every status change to
  `intervention_logs` and `audit_logs` atomically, so the UI no longer needs a manual
  "record intervention" form. The admin detail view shows the ticket header, conversation,
  details sidebar, status actions and the generated activity trail.
- **Requester help center:** students and mentors use `StudentHelpPage.jsx`, a dedicated
  requester surface separate from the admin help desk. It follows a list/detail read model:
  `GET /api/help-requests` provides the summary queue, while
  `GET /api/help-requests/<id>` loads the selected ticket's public conversation and
  attachments. Internal notes are filtered out by the backend. The page shows active /
  waiting / resolved counts, status filters, a lifecycle progress indicator, a conversation
  composer, and a modal new-request form. Shared status names, tones and reference/date
  formatting live in `helpDomain.js`, so requester and administrator views cannot drift.

---

## 3. Runtime Flow

```mermaid
sequenceDiagram
    participant U as User (Browser)
    participant F as React SPA
    participant B as Flask API
    participant S as Supabase

    U->>F: Sign in / register
    F->>B: POST /api/auth/login (email/password)
    B->>S: Verify credentials (GoTrue)
    S-->>B: JWT + user
    B-->>F: access_token / user
    F->>B: GET /api/state (Bearer)
    B->>S: Read app_state
    S-->>B: payload
    B-->>F: state
    F->>B: PATCH /api/state (data changes)
    B->>S: Upsert app_state
    F->>B: POST /api/mentors/search (AI finder)
    B->>S/OR: embeddings / LLM
    B-->>F: ranked mentors
```

---

## 4. Frontend–Backend Interaction

- Base URL: `VITE_API_BASE_URL` (default `http://localhost:5001/api`).
- All requests: `fetch(API_BASE + path, { method, headers, body })` with JSON content type and
  Bearer token when present.
- Auth state (Supabase JWT) is persisted in `localStorage` key `mentoringToken` so sessions survive
  a page reload.
- All app data comes from Supabase through `/api/state`. Nothing is stored in browser local storage.

---

## 5. Deployment Topology (Development)

```mermaid
flowchart LR
    subgraph Local
        V["Vite Dev Server :5173<br/>frontend"]
        F["Flask Server :5001<br/>backend"]
    end
    subgraph Cloud
        S["Supabase :443<br/>Auth / Postgres / Storage / pgvector"]
        O["OpenRouter :443<br/>LLM"]
    end
    V -->|"/api -> :5001"| F
    F --> S
    F --> O
```

---

## 6. Architectural Observations

- **Pattern:** API-led backend + client-side derived views over a single JSONB state document
  (prototype-grade).
- **CORS:** restricted to `FRONTEND_ORIGIN` (default `http://localhost:5173`).
- **Error handling:** JSON error bodies with HTTP status codes; 404/405/500 handlers registered.

---

*End of SYSTEM_ARCHITECTURE.md*
