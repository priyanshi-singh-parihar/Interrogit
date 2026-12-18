# Interrogit

**Defend your real code in every interview.**  
Interrogit connects to any public GitHub repository, indexes your source code with `pgvector`, and runs an adaptive multi-turn technical interview where every answer is scored on a 4-part rubric with real code evidence.

## What It Does
- **Index Any Public GitHub Repo**: Fetches source files, splits them into overlapping code chunks, and stores 768-dimensional Gemini embeddings in Supabase `pgvector`.
- **Adaptive Multi-Turn Interview**: Generates project-specific questions across architecture, security, data flow, and edge cases—then adapts follow-ups and next questions based on your answers and weak criteria.
- **Evidence-Backed Scoring & Reports**: Evaluates every answer (`0–10`) on **Correctness**, **Depth**, **Code Evidence**, and **Clarity**, highlights real file snippets, flags weak topics (`< 6.0`), and exports Markdown/PDF reports.
- **Progress & Account Workspace**: Tracks score trends and cumulative rubric averages over time, with profile/avatar management, defence defaults, usage counters, and JSON data export in `/settings`.

## Tech Stack
- **Frontend**: Next.js (App Router), TypeScript, Tailwind CSS, Recharts, Supabase Auth
- **Backend**: Python FastAPI, `google-genai` SDK, GitHub REST API
- **Database**: Supabase PostgreSQL + `pgvector`

## Full Project Reference
Read [`docs/ARCHITECTURE_GUIDE.md`](docs/ARCHITECTURE_GUIDE.md) for a plain-English breakdown of every technology choice, step-by-step process, database table, API endpoint, environment variable, and file in this repository.
