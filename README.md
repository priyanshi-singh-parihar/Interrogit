# Interrogit

AI project-defence and mock-interview platform grounded in your real public GitHub repository code.

## Project Structure

```text
interrogit/
  backend/        # Python FastAPI API (GitHub indexing, Gemini Q&A, Supabase pgvector)
  frontend/       # Next.js App Router, TypeScript, Tailwind CSS, Recharts
  docs/schema.sql # PostgreSQL + pgvector tables, RLS policies, and match_code_chunks RPC
```

---

## 1. Set Up Supabase

1. Create a new project in [Supabase](https://supabase.com/dashboard).
2. Open **SQL Editor** in the Supabase sidebar, paste the entire contents of [`docs/schema.sql`](docs/schema.sql), and click **Run**.
3. **Disable Email Confirmation for the demo** (important — otherwise signup requires clicking an email link before signing in):
   - Go to **Authentication** → **Providers** → **Email** (or **Sign In / Providers**).
   - Turn **OFF** **Confirm email** and click **Save**.
4. Get your API keys from **Project Settings** → **API**:
   - **Project URL** → `SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_URL`
   - **`anon` `public` key** → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - **`service_role` `secret` key** → `SUPABASE_SERVICE_ROLE_KEY` (keep secret, backend only!)

---

## 2. Configure Environment Variables

Both `.env` files already exist with placeholders (never commit real keys).

### Backend (`backend/.env`)
```env
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
GEMINI_API_KEY=
GITHUB_TOKEN=
MODEL_MAIN=gemini-2.5-flash
MODEL_LITE=gemini-2.5-flash-lite
MODEL_EMBED=gemini-embedding-001
FRONTEND_URL=http://localhost:3000
```

- **`GEMINI_API_KEY`**: Get one from [Google AI Studio](https://aistudio.google.com/apikey).
- **`GITHUB_TOKEN`** *(optional, recommended)*: A GitHub Personal Access Token raises the GitHub REST API rate limit from 60 to 5,000 requests/hour.
- **Model Env Vars (`MODEL_MAIN`, `MODEL_LITE`, `MODEL_EMBED`)**:
  - `MODEL_MAIN`: Primary Gemini model used to generate project-specific questions and evaluate answers.
  - `MODEL_LITE`: Lightweight Gemini model option configured in `backend/config.py`.
  - `MODEL_EMBED`: Gemini embedding model used for indexing chunks and querying (`768` dimensions).
  - **Important**: Confirm the current active model names in **Google AI Studio** and update `MODEL_MAIN`, `MODEL_LITE`, or `MODEL_EMBED` in `backend/.env` if a model version changes.

### Frontend (`frontend/.env.local`)
```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_API_URL=http://localhost:8000
```

---

## 3. Run the Backend

From the `backend/` folder (using the created `.venv` or your Python environment):

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
uvicorn main:app --reload --port 8000
```

If you need to install dependencies from scratch:
```powershell
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
```

Verify the API is running by visiting `http://localhost:8000/health`.

---

## 4. Run the Frontend

Open a second terminal from the `frontend/` folder:

```powershell
cd frontend
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 5. End-to-End Test Checklist

1. **Sign up & Sign in**: Open `/signup`, create an account, and confirm you land on `/dashboard` with the top-right pill showing **API Ready**.
2. **Index a small public repo**: Paste a small public GitHub URL (e.g. a Python, JS/TS, or FastAPI project under 40 files) into **Paste a GitHub Repo** and click **Analyze Repo**. Wait for the status pill to go `pending` → `indexing` → `ready`.
3. **Run an interview**: Click **Start Interview** on the ready repo. Answer all 5 questions (and any adaptive follow-up question). After each submission, confirm real code evidence (`file_path`, snippet, 4 rubric scores, and feedback) appears on the right.
4. **Check the report & progress**: Click **View report** after Q5 finishes. Verify the overall score, rubric bars, weak topics (topics below `6.0`), next steps, and expandable snippets. Then open **Progress** (`/progress`) to see the score chart and aggregated weak topics.

---

## 6. Troubleshooting

- **`429` Rate Limit Errors (Gemini or GitHub)**:
  - The backend automatically retries Gemini `429` errors with exponential backoff and pauses between embedding batches. If you still hit Gemini free-tier limits, wait ~60 seconds and retry, or reduce repo size.
  - If GitHub returns a rate-limit error, add a free `GITHUB_TOKEN` in `backend/.env` and restart `uvicorn`.
- **Repo Status Ends in `"failed"`**:
  - Make sure the repository is **public** (private repos are not supported), non-empty, and contains supported files (`.py`, `.js`, `.ts`, `.tsx`, `.java`, `.cpp`, `.sql`, `.html`, `.css`, or `README`).
  - Check the backend terminal logs for the exact exception (invalid `GEMINI_API_KEY`, unavailable `MODEL_EMBED` name, or GitHub `404`/`403`).
- **Embedding-Dimension Mismatch**:
  - `docs/schema.sql` defines `embedding vector(768)` and `match_code_chunks(query_embedding vector(768), ...)`, and `backend/config.py` sets `EMBED_DIM = 768`.
  - If you change `MODEL_EMBED`, ensure it supports `output_dimensionality=768` (or update `EMBED_DIM` and `vector(...)` in `docs/schema.sql` to match). Always use the exact same `MODEL_EMBED` for both indexing and querying.
