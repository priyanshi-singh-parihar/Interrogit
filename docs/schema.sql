-- Enable pgvector extension
create extension if not exists vector;

-- 1. Repositories table
create table repos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  github_url text not null,
  name text not null,
  status text not null default 'pending', -- pending | indexing | ready | failed
  created_at timestamptz default now()
);

-- 2. Code chunks table
create table code_chunks (
  id uuid primary key default gen_random_uuid(),
  repo_id uuid not null references repos(id) on delete cascade,
  file_path text not null,
  start_line int,
  end_line int,
  content text not null,
  embedding vector(768)
);

-- 3. Interviews table
create table interviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id),
  repo_id uuid not null references repos(id),
  status text not null default 'in_progress', -- in_progress | completed
  overall_score numeric,
  created_at timestamptz default now()
);

-- 4. Questions table
create table questions (
  id uuid primary key default gen_random_uuid(),
  interview_id uuid not null references interviews(id) on delete cascade,
  order_no int not null,
  parent_question_id uuid references questions(id), -- set for follow-ups
  topic text,
  question_text text not null
);

-- 5. Answers table
create table answers (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references questions(id) on delete cascade,
  answer_text text not null,
  score_correctness numeric,
  score_depth numeric,
  score_code_evidence numeric,
  score_clarity numeric,
  feedback text,
  evidence_file text,
  evidence_snippet text,
  created_at timestamptz default now()
);

-- Indexes for code_chunks
create index code_chunks_repo_id_idx on code_chunks (repo_id);
create index code_chunks_embedding_idx on code_chunks using hnsw (embedding vector_cosine_ops);

-- Enable Row Level Security on all five tables
alter table repos enable row level security;
alter table code_chunks enable row level security;
alter table interviews enable row level security;
alter table questions enable row level security;
alter table answers enable row level security;

-- RLS Policies: authenticated users can only read their own rows
create policy "Users can read own repos"
  on repos for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can read own code_chunks"
  on code_chunks for select
  to authenticated
  using (
    exists (
      select 1 from repos
      where repos.id = code_chunks.repo_id
        and repos.user_id = auth.uid()
    )
  );

create policy "Users can read own interviews"
  on interviews for select
  to authenticated
  using (auth.uid() = user_id);

create policy "Users can read own questions"
  on questions for select
  to authenticated
  using (
    exists (
      select 1 from interviews
      where interviews.id = questions.interview_id
        and interviews.user_id = auth.uid()
    )
  );

create policy "Users can read own answers"
  on answers for select
  to authenticated
  using (
    exists (
      select 1 from questions
      join interviews on interviews.id = questions.interview_id
      where questions.id = answers.question_id
        and interviews.user_id = auth.uid()
    )
  );

-- Vector similarity search RPC
create or replace function match_code_chunks(
  query_embedding vector(768),
  match_repo_id uuid,
  match_count int default 5
)
returns table (
  id uuid,
  file_path text,
  start_line int,
  end_line int,
  content text,
  similarity float
)
language sql stable
set search_path = public
as $$
  select
    code_chunks.id,
    code_chunks.file_path,
    code_chunks.start_line,
    code_chunks.end_line,
    code_chunks.content,
    1 - (code_chunks.embedding <=> query_embedding) as similarity
  from code_chunks
  where code_chunks.repo_id = match_repo_id
    and code_chunks.embedding is not null
  order by similarity desc
  limit match_count;
$$;

-- Grants for service_role (backend) and authenticated (RLS-protected reads)
grant usage on schema public to anon, authenticated, service_role;
grant all on table public.repos, public.code_chunks, public.interviews, public.questions, public.answers to service_role;
grant select on table public.repos, public.code_chunks, public.interviews, public.questions, public.answers to authenticated;
grant execute on function public.match_code_chunks(vector(768), uuid, int) to authenticated, service_role;

-- User settings, preferences, and audit metadata
create table if not exists user_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  handle text,
  bio text,
  role_headline text,
  org_tag text,
  timezone text not null default 'UTC',
  avatar_url text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists user_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  question_depth text not null default 'deep',
  rubric_view text not null default 'detailed',
  code_evidence_detail text not null default 'snippet',
  target_question_count int not null default 8,
  adaptive_cap int not null default 12,
  auto_follow_up boolean not null default true,
  notify_report_ready boolean not null default true,
  notify_weekly_digest boolean not null default false,
  notify_weak_topic_alerts boolean not null default true,
  last_exported_at timestamptz,
  last_cache_cleared_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists user_audit_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  metadata jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

create index if not exists user_audit_events_user_id_idx
  on user_audit_events (user_id, created_at desc);

alter table user_profiles enable row level security;
alter table user_preferences enable row level security;
alter table user_audit_events enable row level security;

create policy "Users can read own profile"
  on user_profiles for select to authenticated
  using (auth.uid() = user_id);

create policy "Users can upsert own profile"
  on user_profiles for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can read own preferences"
  on user_preferences for select to authenticated
  using (auth.uid() = user_id);

create policy "Users can upsert own preferences"
  on user_preferences for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "Users can read own audit events"
  on user_audit_events for select to authenticated
  using (auth.uid() = user_id);

grant all on table public.user_profiles, public.user_preferences, public.user_audit_events to service_role;
grant select, insert, update on table public.user_profiles, public.user_preferences to authenticated;
grant select on table public.user_audit_events to authenticated;
