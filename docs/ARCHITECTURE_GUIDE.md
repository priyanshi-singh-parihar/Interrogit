# Interrogit Architecture & File Guide (Beginner-Friendly)

This guide explains how every part of **Interrogit** works and what each folder and file does.

---

## 1. Big Picture: How the App Works

Interrogit has **three main pieces**:
1. **Frontend (`frontend/`)** — The website you see in your browser (Next.js + Tailwind CSS).
2. **Backend (`backend/`)** — The Python API server (FastAPI) that talks to GitHub and Google Gemini.
3. **Database & Auth (`Supabase` + `docs/schema.sql`)** — Stores users, repositories, code chunks + vector embeddings, interviews, questions, and answers.

### Step-by-Step Flow
1. **Sign Up / Log In**:
   - The frontend talks directly to **Supabase Auth** (Email/Password or Google).
   - Supabase gives the browser a signed **JWT access token**.
   - Every time the frontend calls the backend (`frontend/lib/api.ts`), it attaches `Authorization: Bearer <token>`.
   - `backend/auth.py` verifies that token with Supabase so users can **only** see and modify their own repos and interviews.

2. **Connect & Index a Public GitHub Repo**:
   - On `/dashboard`, you paste a public GitHub URL and click **Analyze Repo**.
   - `backend/routers/repos.py` saves a row in `repos` (`status = 'pending'`) and immediately starts a background job (`_index_repo_background`) so the UI stays responsive.
   - `backend/services/github.py` fetches up to 40 source files from GitHub's REST API (skipping `node_modules`, `.git`, lock files, binaries, and huge files).
   - `backend/services/chunker.py` splits each file into ~60-line overlapping chunks (up to 300 chunks).
   - `backend/services/embeddings.py` sends those chunks to Gemini (`MODEL_EMBED`, 768 dimensions) and saves the chunks + vectors in Supabase's `code_chunks` table (`status = 'ready'`).

3. **Start a 5-Question Code-Grounded Interview**:
   - When you click **Start Interview**, `backend/routers/interviews.py` runs `retrieve_key_chunks_for_interview` (`services/retrieval.py`).
   - It embeds 5 engineering themes (`authentication`, `database queries`, `input validation`, `error handling`, `core business logic`) in one batch and searches `code_chunks` via the `match_code_chunks` vector RPC in Postgres.
   - `backend/services/llm.py` sends those real code snippets to Gemini (`MODEL_MAIN`) and generates 5 project-specific questions, storing them in `questions`.

4. **Answer, Rubric Scoring, Real Evidence & Adaptive Follow-Up**:
   - When you submit an answer on `/interview/[id]`, the backend embeds `question + answer` and fetches the top 4 matching code chunks from `code_chunks`.
   - `backend/services/evaluator.py` + `llm.py` scores your answer `0–10` on **Correctness**, **Depth**, **Code Evidence**, and **Clarity**, writes feedback, and picks a real file + code snippet from the retrieved chunks (falling back to the top chunk if the model ever cites something outside them).
   - If your answer is vague or contradicts the code (and this question isn't already a follow-up), the backend inserts **1 follow-up question** with the same `order_no` and `parent_question_id`.
   - After Question 5 (and its follow-up, if any), the interview is marked `completed` and `overall_score` is saved.

5. **Report & Progress Over Time**:
   - `/report/[id]` (`GET /interviews/{id}/report`) shows your overall score, 4 rubric bars, **weak topics** (any topic averaging below `6.0`), deterministic **next steps**, and expandable code evidence for every question.
   - `/progress` (`GET /progress`) plots your overall scores over time using Recharts and aggregates weak topics across all completed interviews.

---

## 2. Folder-by-Folder File Map

### Root (`interrogit/`)
- `README.md` — Setup commands, environment variables, test checklist, and troubleshooting.
- `.gitignore` — Ensures `.env`, `.env.local`, `.venv`, and `node_modules` are never pushed to GitHub.
- `docs/schema.sql` — PostgreSQL + `pgvector` schema (5 tables, indexes, RLS security policies, `match_code_chunks` RPC, and role grants).
- `docs/ARCHITECTURE_GUIDE.md` — This file!

### Backend (`backend/`)
- `main.py` — Creates the FastAPI app, configures CORS (`http://localhost:3000` + `FRONTEND_URL`), and mounts the routers + `/health`.
- `config.py` — Loads `.env` variables (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `GITHUB_TOKEN`, `MODEL_MAIN`, `MODEL_LITE`, `MODEL_EMBED`) and constants (`EMBED_DIM=768`, `MAX_FILES=40`, `MAX_CHUNKS=300`, `MAX_FILE_BYTES=100000`).
- `db.py` — Creates and caches the Supabase client using the service role key.
- `auth.py` — FastAPI dependency (`get_current_user_id`) that validates the `Bearer` JWT on every protected endpoint.
- `schemas.py` — Pydantic request/response models (validates incoming JSON and structures API responses).
- `requirements.txt` — Python dependencies (`fastapi`, `uvicorn`, `supabase`, `google-genai`, `httpx`, `python-dotenv`, `pydantic`).
- `.env.example` / `.env` — Template and local secrets file (never commit `.env`).
- `routers/repos.py` — `POST /repos`, `GET /repos`, `GET /repos/{id}`, plus the background repo indexing task.
- `routers/interviews.py` — `POST /interviews`, `POST /interviews/{id}/answer`, `GET /interviews/{id}`, `GET /interviews/{id}/report`.
- `routers/progress.py` — `GET /progress` (completed interview history + aggregated weak topics).
- `services/github.py` — Parses/validates GitHub URLs and fetches public repo files via GitHub REST API.
- `services/chunker.py` — Splits files into overlapping ~60-line code chunks.
- `services/embeddings.py` — Calls Gemini embeddings with `output_dimensionality=768` and 429 retry backoff.
- `services/retrieval.py` — Queries `match_code_chunks` in Supabase to find the most relevant chunks.
- `services/llm.py` — All Gemini `generate_content` calls, JSON fence stripping, and retry logic.
- `services/evaluator.py` — Clamps rubric scores to `0–10` and verifies that returned code evidence matches retrieved chunks.

### Frontend (`frontend/`)
- `lib/supabase.ts` — Initializes the browser Supabase client and provides `useRequireAuth()` to protect private pages.
- `lib/api.ts` — Single place for all backend API calls; automatically attaches the user's Supabase JWT.
- `app/layout.tsx` & `app/globals.css` — Loads DM Sans font and warm cream/charcoal styling.
- `app/page.tsx` — Entry route (`/`); handles OAuth callbacks and redirects to `/dashboard` or `/login`.
- `app/(auth)/login/page.tsx` & `app/(auth)/signup/page.tsx` — Email/password and Google authentication pages.
- `app/dashboard/page.tsx` — Hero section, GitHub repo paste card, live indexing polling (every 3s), repo list, and recent interview runs.
- `app/repos/[id]/page.tsx` — Single repository status, chunk count, failure message (if failed), and its interviews.
- `app/interview/[id]/page.tsx` — Two-column interview room (Q1–Q5 progress, question + answer box on left, real code evidence + scores on right).
- `app/report/[id]/page.tsx` — Overall score, rubric bars, weak topics, next steps, and expandable answer/evidence review.
- `app/progress/page.tsx` — Recharts line chart of score progress over time, past interviews table, and aggregated weak topics (`#weak`).
- `components/Sidebar.tsx` — Left navigation, `Cmd+K` search filter, category counts, and sign-out button.
- `components/TopBar.tsx` — Breadcrumb, compact search, and live `API Ready` / `API Offline` indicator.
- `components/EvidencePanel.tsx` — Right-hand panel in the interview room showing code snippet, 4 scores, and feedback.
- `components/ScoreBars.tsx` — 4 horizontal rubric score bars on the report page.
- `components/RubricModal.tsx` — Explains the 4 rubric criteria in plain English.
