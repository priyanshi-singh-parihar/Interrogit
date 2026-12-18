# Interrogit

**Defend your real code in every interview.**  
Interrogit connects to any public GitHub repository, indexes your source code with `pgvector`, and runs an adaptive multi-turn technical interview where every answer is scored on a 4-part rubric with real code evidence.

## What It Does
- **Index Any Public GitHub Repo**: Fetches source files, chunks code, and stores 768-dim Gemini embeddings in Supabase `pgvector`.
- **Adaptive Code-Grounded Interview**: Generates project-specific questions across architecture, security, data handling, and edge cases, with targeted follow-ups when answers lack depth or evidence.
- **Evidence-Backed Scoring & Reports**: Scores each answer (`0–10`) on **Correctness**, **Depth**, **Code Evidence**, and **Clarity**, cites real file snippets, flags weak topics (`< 6.0`), and exports Markdown/PDF reports.
- **Progress & Settings**: Tracks score trends over time, weak topics, profile/avatar, and interview depth defaults.

## Tech Stack
- **Frontend**: Next.js (App Router), TypeScript, Tailwind CSS, Recharts, Supabase Auth
- **Backend**: Python FastAPI, `google-genai` SDK, GitHub REST API
- **Database**: Supabase PostgreSQL + `pgvector`

## Quick Start

1. **Supabase Setup**:
   - Create a Supabase project and run [`docs/schema.sql`](docs/schema.sql) in **SQL Editor**.
   - In **Authentication → Providers → Email**, disable **Confirm email** for instant demo signup.
2. **Environment Files**:
   - Copy `backend/.env.example` → `backend/.env` and fill `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, and optional `GITHUB_TOKEN`.
   - Confirm active model IDs in Google AI Studio for `MODEL_MAIN`, `MODEL_LITE`, and `MODEL_EMBED` (768-dim).
   - Copy `frontend/.env.example` → `frontend/.env.local` and fill `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `NEXT_PUBLIC_API_URL`.
3. **Run Locally**:
   ```powershell
   # Backend
   cd backend
   pip install -r requirements.txt
   uvicorn main:app --reload --port 8000

   # Frontend (new terminal)
   cd frontend
   npm install
   npm run dev
   ```
4. **Test**: Sign up at `http://localhost:3000/signup` → paste a public GitHub repo → wait for `ready` → complete an interview → check `/report/[id]` and `/progress`.

## Troubleshooting
- **`429` rate limits**: Add a `GITHUB_TOKEN` in `backend/.env`; Gemini retries `429` automatically with backoff.
- **`failed` repo**: Ensure the repo is public, non-empty, and has supported code files.
- **Embedding mismatch**: `docs/schema.sql` (`vector(768)`) and `backend/config.py` (`EMBED_DIM=768`) must match `MODEL_EMBED`.
