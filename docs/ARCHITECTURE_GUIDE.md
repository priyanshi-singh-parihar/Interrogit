# Interrogit — Complete Project Guide (Plain English)

This document explains **everything** about Interrogit in simple, beginner-friendly language: what each part does, which tools we used, **why** we chose them, **what they affect**, how every process works step-by-step, and what every single file in this repository is responsible for.

---

## 1. Big Picture: How the Three Layers Work Together

Interrogit has three parts that communicate over the internet:

1. **Frontend (`frontend/`) — What the student sees and clicks**
   - Built with Next.js (React + TypeScript).
   - Handles pages, forms, charts, syntax-highlighted code snippets, and signing in via Supabase.
   - Never talks directly to Gemini or GitHub—it sends requests with your login token to the Backend.

2. **Backend (`backend/`) — The brain and security guard**
   - Built with Python FastAPI.
   - Verifies who you are on every request, fetches public GitHub files, creates AI embeddings, retrieves matching code chunks, asks Gemini to generate/evaluate questions, and saves results to Supabase.
   - Keeps secret keys (`GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GITHUB_TOKEN`) safe on the server so nobody in a browser can steal them.

3. **Database & Auth (`Supabase` + `docs/schema.sql`) — Memory and login**
   - **Supabase Auth**: Manages email/password and Google accounts and issues JWT login tokens.
   - **PostgreSQL + `pgvector`**: Stores your repos, code chunks, vector embeddings, interviews, questions, answers, profile, preferences, and audit logs.
   - **Supabase Storage (`avatars` bucket)**: Stores uploaded profile pictures.

---

## 2. What We Used, Why We Used It, and What It Affects

| Technology / Choice | Why We Used It | What It Affects |
|---|---|---|
| **Next.js (App Router) + TypeScript** | Gives fast page routing (`/dashboard`, `/interview/[id]`, `/report/[id]`, `/progress`, `/settings`), built-in production optimization (`next build` + `next start`), and compile-time type safety (`tsc --noEmit`). | Controls UI speed, route structure, and catching broken API types before deploying. |
| **Tailwind CSS + DM Sans** | Lets us build the warm editorial JellyKit look (cream `#FAF9F6`, charcoal `#1F1F1D`, pastel badges) cleanly without large CSS libraries. | Controls all visual layout, colors, print styles, and responsiveness. |
| **Recharts** | Lightweight React chart library for plotting score history over time. | Powers the line chart on `/progress`. |
| **FastAPI + Uvicorn (Python)** | Fast, clean Python API framework with automatic JSON validation via Pydantic (`schemas.py`) and built-in `BackgroundTasks` for indexing repos without blocking the UI. | Controls API response speed, request validation (`400`/`401`/`404`/`502`), and background repo indexing. |
| **Supabase Auth (JWT + Google OAuth)** | Gives instant Email/Password and Google sign-in without writing custom password hashing or token servers. | Controls login/signup flow, `Authorization: Bearer <jwt>` headers, and user isolation. |
| **PostgreSQL + `pgvector` (`HNSW` index)** | Lets us store normal relational tables (repos, interviews, answers) **and** 768-number AI meaning vectors (`vector(768)`) in one database using cosine similarity search (`match_code_chunks`). | Controls how accurately the AI finds the exact code chunk relevant to a student's answer. |
| **Row Level Security (RLS)** | Database-level protection so authenticated queries can only read rows matching `auth.uid()`. (The backend also filters every query by `user_id`.) | Protects user privacy so Student A can never view Student B's repos or reports. |
| **Google `google-genai` SDK** | Official Python SDK for both Gemini text generation (JSON mode) and Gemini embeddings (`output_dimensionality=768`). | Controls question quality, grading strictness, latency, and embedding dimensions. |
| **`gemini-3.5-flash-lite` (`MODEL_MAIN`/`MODEL_LITE`)** | Benchmarked at ~4s for 5 deep questions with zero timeouts, unlike heavier Flash variants that timed out (`504`) on standard tiers. | Controls interview start speed, answer evaluation speed, and grading quality. |
| **`gemini-embedding-2` (`MODEL_EMBED`, 768-dim)** | Converts code and queries into 768-number vectors so semantic search works (`"authentication"` finds `auth.py` even if the word `"authentication"` isn't in the function name). | Controls search accuracy; changing this requires re-indexing repos if dimensions change. |
| **GitHub REST API (`trees` + `blobs`)** | Fetches public repo code directly over HTTPS without needing `git clone` or disk storage on the server. | Controls which files are indexed (capped at 40 files / 300 chunks / 100 KB per file). |

---

## 3. Every Process Explained Step-by-Step

### Process A: Sign Up, Login & Token Security
1. You open `/login` or `/signup` and either enter Email/Password or click **Continue with Google**.
2. Supabase Auth authenticates you and returns a signed **JWT access token** stored in your browser.
3. On Google OAuth, Google redirects back to `/` (`app/page.tsx`), which keeps the `?code=...` parameter intact so Supabase can finish exchanging it for a session, then sends you to `/dashboard`.
4. Protected pages use `useRequireAuth()` (`frontend/lib/supabase.ts`): if no session exists, they redirect you to `/login`.
5. Every backend request via `frontend/lib/api.ts` attaches `Authorization: Bearer <token>`. `backend/auth.py` checks that token with Supabase and extracts your verified `user_id` (never trusting a user ID sent in a form or URL).

### Process B: Connecting & Indexing a Public GitHub Repository
1. On `/dashboard`, you paste a public GitHub URL (e.g. `https://github.com/owner/repo`) and click **Analyze Repo**.
2. `POST /repos` (`routers/repos.py`) validates and normalizes the URL. If you already added that URL, it returns the existing row. Otherwise it creates a `repos` row with `status = 'pending'` and queues `_index_repo_background`.
3. The dashboard polls `GET /repos` every **3 seconds** while any repo is `pending` or `indexing`.
4. Inside `_index_repo_background`:
   - Sets `status = 'indexing'`.
   - `services/github.py` calls GitHub's `repos/{owner}/{repo}` and `git/trees/{branch}?recursive=1` APIs.
   - Filters out junk (`node_modules`, `.git`, `dist`, `build`, lock files, images, binaries, minified files, files > 100 KB) and keeps source code (`.py`, `.js`, `.ts`, `.tsx`, `.java`, `.cpp`, `.sql`, `.html`, `.css`, `README`), prioritizing real source files ahead of tests, capped at **40 files**.
   - `services/chunker.py` splits each file into **~60-line chunks with 8 lines of overlap** (recording `file_path`, `start_line`, `end_line`), capped at **300 chunks**.
   - `services/embeddings.py` embeds the chunks in batches of 20 using `gemini-embedding-2` (768-dim) with automatic backoff if `429` rate limits occur.
   - Saves all chunks + vectors into `code_chunks` in batches of 50 and updates `status = 'ready'` (or `'failed'` if anything crashes, so it never stays stuck in `'indexing'`).
5. You can also **Re-index** (pull latest GitHub commits) or **Delete** a repo from `/dashboard` or `/repos/[id]`.

### Process C: Starting an Adaptive Multi-Turn Interview
1. You click **Start Interview** on a `ready` repo (or choose custom Depth & Target Questions on `/repos/[id]`).
2. `POST /interviews` loads your **Defence Defaults** from `user_preferences` (default: `deep`, `target_question_count = 8`, `adaptive_cap = 12`, `auto_follow_up = true`).
3. `services/retrieval.py` embeds 5 core themes (`authentication`, `database queries`, `input validation`, `error handling`, `core business logic`) in **one batched Gemini call** and searches `code_chunks` in parallel via `match_code_chunks`, capping chunks per file so multiple modules are represented.
4. `services/llm.py` (`generate_opening_question`) generates **Question 1** immediately (fast start) grounded in exact files and symbols from your code, saves the `interviews` and `questions` row, and redirects you to `/interview/[id]`.

### Process D: Answer Evaluation, Code Evidence & Adaptive Loop
1. You type your answer (1–4000 characters) and click **Submit Answer**.
2. `POST /interviews/{id}/answer`:
   - Embeds `question + answer` and calls `match_code_chunks` to retrieve the **top 4 most relevant code chunks**.
   - `services/llm.py` (`evaluate_answer_with_llm`, `temperature=0.1`) grades your answer strictly using a calibrated `0–10` rubric across 4 criteria:
     - **Correctness**: Does your explanation match the actual code?
     - **Depth**: Did you explain *why*, edge cases, failure modes, and trade-offs? (Partial/half answers are capped at `<= 5`.)
     - **Code Evidence**: Did you reference real functions, routes, files, or queries?
     - **Clarity**: Was it structured and easy to follow?
   - `services/evaluator.py` clamps all scores to `0–10` and verifies that `evidence.file` and `evidence.snippet` come directly from the retrieved chunks (falling back to the top chunk with `fallback_used=True` if the model ever drifts).
   - Stores the row in `answers`.
3. **Agent Next-Turn Decision**:
   - **Follow-up**: If `auto_follow_up` is on, the current question is not already a follow-up, no follow-up exists for it yet, total questions < `adaptive_cap`, AND (the evaluator wrote a `follow_up` OR `code_evidence < 5.5` OR `depth < 5.5`), it inserts **1 targeted follow-up** (`parent_question_id = current.id`, same `order_no`).
   - **Finish**: If main questions reached `target_question_count` (or total reached `adaptive_cap`), it averages all criteria across all answers, saves `overall_score`, and marks the interview `completed`.
   - **Next Adaptive Question**: Otherwise, it inspects topics/files already covered and your weakest rubric dimensions, pulls chunks from **uncovered files**, and calls `generate_adaptive_next_question` to create the next targeted question (`order_no + 1`).
4. On the right side of `/interview/[id]`, `EvidencePanel.tsx` displays syntax-highlighted, line-numbered code with **Full chunk / Snippet** toggle, **Line jump**, **Expand / Collapse**, **Copy**, similarity match badge, 4 score pills, and feedback.
5. Once at least 1 answer is submitted, you can also click **Finish & View Report** at any time (`POST /interviews/{id}/finish`).

### Process E: Final Report, Weak Topics & Progress Over Time
1. `GET /interviews/{id}/report` calculates `overall_score`, `rubric_averages`, **weak topics** (any topic averaging `< 6.0 / 10`), deterministic **next steps** (no extra AI call needed), and resolves every answer's evidence against `code_chunks`.
2. On `/report/[id]`, you can expand every Q&A + code snippet, click **Download Markdown** (`.md`), or **Print / PDF**.
3. On `/progress` (`GET /progress`), Recharts plots your overall scores over time, `ScoreBars` displays your cumulative rubric averages, and `#weak` aggregates weak topics across all completed sessions.

### Process F: Account & Settings (`/settings`)
1. `GET /api/me` returns your account metadata, sign-in providers, profile, defence preferences, live DB usage stats (repos, interviews, pgvector embeddings & KB), active sessions, and recent audit events.
2. Includes **5 tabs** (`Profile`, `Auth & Sessions`, `Defence Defaults`, `Usage & Billing`, `Notifications & Danger Zone`), an **unsaved-changes guard**, avatar upload to Supabase Storage, JSON data export (`GET /api/me/export`), local cache clearing, session revocation, and typed `"DELETE"` permanent account deletion (`DELETE /api/me`).

---

## 4. Complete File-by-File Map (What Every File Does)

### Root & Docs
- `.gitignore` — Blocks `.env`, `.env.local`, `.venv`, `node_modules`, `.next`, and build artifacts from ever being pushed to GitHub.
- `README.md` — Short GitHub front-page summary of Interrogit.
- `docs/schema.sql` — Full database setup SQL (all 8 tables, pgvector extension, `HNSW` index, RLS policies, `match_code_chunks` RPC, and role grants).
- `docs/migrations_002_settings.sql` — Incremental SQL migration adding `user_profiles`, `user_preferences`, `user_audit_events`, and the `avatars` Storage bucket.
- `docs/ARCHITECTURE_GUIDE.md` — This complete reference file.

### Backend (`backend/`)
- `main.py` — Starts FastAPI, sets CORS (`http://localhost:3000` + `FRONTEND_URL`), mounts all 4 routers, and exposes `GET /health`. *(Affects cross-origin access in deployment.)*
- `config.py` — Loads environment variables and indexing limits (`EMBED_DIM=768`, `MAX_FILES=40`, `MAX_CHUNKS=300`, `MAX_FILE_BYTES=100000`). *(Affects which Gemini models are used and how much of a repo gets indexed.)*
- `db.py` — Creates the cached Supabase client with `SUPABASE_SERVICE_ROLE_KEY`. *(Affects all database and auth-admin calls.)*
- `auth.py` — Extracts and verifies `Authorization: Bearer <jwt>` via `supabase.auth.get_user(token)` and provides `get_current_user_id` & `get_current_auth_context`. *(Affects API security; returning `401` on invalid/missing tokens.)*
- `schemas.py` — Pydantic models defining the exact JSON shapes accepted and returned by every endpoint.
- `requirements.txt` — Exact Python package list installed in `backend/.venv` and used by Render during deployment.
- `.env.example` / `.env` — Environment variable template and local secrets file.
- `routers/repos.py` — Handles `POST /repos`, `GET /repos`, `GET /repos/{id}`, `GET /repos/{id}/files`, `POST /repos/{id}/reindex`, `DELETE /repos/{id}`, and the background indexing pipeline.
- `routers/interviews.py` — Handles `POST /interviews`, `POST /interviews/{id}/answer`, `POST /interviews/{id}/finish`, `GET /interviews/{id}`, `GET /interviews/{id}/report`, adaptive turn decisions, and evidence resolution.
- `routers/progress.py` — Handles `GET /progress`, returning completed interview scores, rubric averages, and aggregated weak topics.
- `routers/me.py` — Handles `/api/me/*` (profile, preferences, avatar upload, session revoke, cache clear, JSON export, account deletion, and live usage counters).
- `services/github.py` — Validates GitHub URLs, filters repository files, and fetches contents via GitHub's REST API.
- `services/chunker.py` — Splits source files into ~60-line overlapping chunks.
- `services/embeddings.py` — Calls Gemini embeddings (`output_dimensionality=768`, 30s timeout, `429` exponential backoff).
- `services/retrieval.py` — Runs batched seed embeddings + parallel `match_code_chunks` RPC queries with file diversity caps.
- `services/llm.py` — Holds all Gemini `generate_content` prompts (opening question, adaptive next question, strict calibrated evaluator), JSON fence stripping, `30s` timeout, `429` retry, and automatic `MODEL_LITE` fallback on `504` timeouts.
- `services/evaluator.py` — Clamps scores to `0–10` and matches/verifies evidence snippets against retrieved chunks.

### Frontend (`frontend/`)
- `package.json`, `tsconfig.json`, `tailwind.config.ts`, `postcss.config.mjs`, `next.config.ts` — Next.js, TypeScript, and Tailwind configuration.
- `.env.example` / `.env.local` — Public Supabase URL, anon/publishable key, and `NEXT_PUBLIC_API_URL` (`http://localhost:8000` locally, Render URL in production).
- `lib/supabase.ts` — Initializes the browser Supabase client and provides `useRequireAuth()` to protect private pages.
- `lib/api.ts` — Centralizes every HTTP call to FastAPI, attaches the Supabase JWT, checks `/health`, and translates network/`401`/`502` errors into readable messages.
- `app/layout.tsx` & `app/globals.css` — Root HTML layout, `DM_Sans` font, and cream/charcoal base styles.
- `app/page.tsx` — Entry `/` route; handles Google OAuth `?code=`/`#access_token=` callbacks and routes to `/dashboard` or `/login`.
- `app/(auth)/login/page.tsx` & `app/(auth)/signup/page.tsx` — Email/password and Google OAuth login/signup cards with helpful credential error messages.
- `app/dashboard/page.tsx` — Main workspace: hero, GitHub URL paste card, readiness summary (`Avg score`, top `Focus` topic), quick actions, repo list (with poll-while-indexing, Re-index, Delete, Start Interview), and recent interviews (`Continue` or `View Report`).
- `app/repos/[id]/page.tsx` — Repository detail page with custom Depth & Target Questions launcher, **Indexed Files** explorer, Re-index/Delete controls, failure reason, and repo interview history.
- `app/interview/[id]/page.tsx` — Live adaptive interview room: dynamic `Q1..QN` progress pills, **Finish & View Report**, question + answer editor, right-hand `EvidencePanel`, and **Answered Turns** session history.
- `app/report/[id]/page.tsx` — Final interview report: overall score, 4 `ScoreBars`, weak topics, next steps, **Download Markdown**, **Print / PDF**, and expandable Q&A + syntax-highlighted code evidence.
- `app/progress/page.tsx` — Recharts overall score trend chart, cumulative `ScoreBars`, completed interviews table, and `#weak` aggregated weak topics.
- `app/settings/page.tsx` & `app/account/page.tsx` — 5-tab Account & Settings workspace (`Profile`, `Auth & Sessions`, `Defence Defaults`, `Usage & Billing`, `Notifications & Danger Zone`) with unsaved-changes protection.
- `components/Sidebar.tsx` — Fixed left navigation with `Cmd+K` search filter, category badges + live counts, Account & Settings link, and Sign Out button.
- `components/TopBar.tsx` — Sticky top breadcrumb, compact search, and live `API Ready` / `API Offline` status pill (calls `/health`).
- `components/EvidencePanel.tsx` — Memoized syntax-highlighted, line-numbered `CodeEvidenceBlock` (Copy, Expand/Collapse, Full chunk toggle, Line jump, similarity badge, fallback handling) plus score pills and feedback.
- `components/ScoreBars.tsx` — Four horizontal `0–10` rubric score bars.
- `components/RubricModal.tsx` — Plain-English explanation of the 4 scoring criteria and weak-topic threshold (`< 6.0`).

---

## 5. Database Tables at a Glance

| Table | Purpose | Key Columns |
|---|---|---|
| `repos` | Connected GitHub repositories | `id`, `user_id`, `github_url`, `name`, `status` (`pending`/`indexing`/`ready`/`failed`), `created_at` |
| `code_chunks` | Split source files + 768-dim vectors | `id`, `repo_id`, `file_path`, `start_line`, `end_line`, `content`, `embedding` |
| `interviews` | Mock interview sessions | `id`, `user_id`, `repo_id`, `status` (`in_progress`/`completed`), `overall_score`, `created_at` |
| `questions` | Generated main & follow-up questions | `id`, `interview_id`, `order_no`, `parent_question_id` (set for follow-ups), `topic`, `question_text` |
| `answers` | Student responses, scores, feedback & evidence | `id`, `question_id`, `answer_text`, `score_correctness`, `score_depth`, `score_code_evidence`, `score_clarity`, `feedback`, `evidence_file`, `evidence_snippet` |
| `user_profiles` | Editable user profile | `user_id`, `handle`, `bio`, `role_headline`, `org_tag`, `timezone`, `avatar_url` |
| `user_preferences` | Defence defaults & notification settings | `user_id`, `question_depth`, `rubric_view`, `code_evidence_detail`, `target_question_count`, `adaptive_cap`, `auto_follow_up`, notification flags |
| `user_audit_events` | Audit trail for settings actions | `id`, `user_id`, `action`, `metadata`, `created_at` |

---

## 6. Environment Variables Summary

### Backend (`backend/.env`)
- `SUPABASE_URL` — Your Supabase Project URL (`https://...supabase.co`).
- `SUPABASE_SERVICE_ROLE_KEY` — Admin key used by FastAPI to verify JWTs and write rows (never expose in frontend).
- `GEMINI_API_KEY` — Google AI Studio API key for embeddings and interview AI calls.
- `GITHUB_TOKEN` *(optional)* — Raises GitHub API rate limit from 60 to 5,000 requests/hour.
- `MODEL_MAIN` — Main Gemini model (`gemini-3.5-flash-lite`) for question generation and answer evaluation.
- `MODEL_LITE` — Fallback/light Gemini model (`gemini-3.5-flash-lite`) used automatically if `MODEL_MAIN` times out.
- `MODEL_EMBED` — Gemini embedding model (`gemini-embedding-2`) forced to 768 dimensions.
- `FRONTEND_URL` — Allowed production frontend origin for CORS (in addition to `http://localhost:3000`).

### Frontend (`frontend/.env.local`)
- `NEXT_PUBLIC_SUPABASE_URL` — Your Supabase Project URL.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Public/publishable Supabase key used by browser auth.
- `NEXT_PUBLIC_API_URL` — URL of the FastAPI backend (`http://localhost:8000` locally, your Render URL in production).
