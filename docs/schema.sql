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
