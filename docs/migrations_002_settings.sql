-- Incremental Migration 002: User Profiles, Preferences, Audit Metadata, and Avatars Bucket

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
  question_depth text not null default 'deep', -- standard | deep | principal
  rubric_view text not null default 'detailed', -- detailed | compact
  code_evidence_detail text not null default 'snippet', -- snippet | full_chunk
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

drop policy if exists "Users can read own profile" on user_profiles;
create policy "Users can read own profile"
  on user_profiles for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can upsert own profile" on user_profiles;
create policy "Users can upsert own profile"
  on user_profiles for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can read own preferences" on user_preferences;
create policy "Users can read own preferences"
  on user_preferences for select to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Users can upsert own preferences" on user_preferences;
create policy "Users can upsert own preferences"
  on user_preferences for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can read own audit events" on user_audit_events;
create policy "Users can read own audit events"
  on user_audit_events for select to authenticated
  using (auth.uid() = user_id);

grant all on table public.user_profiles, public.user_preferences, public.user_audit_events to service_role;
grant select, insert, update on table public.user_profiles, public.user_preferences to authenticated;
grant select on table public.user_audit_events to authenticated;

-- Public bucket for profile avatars
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;
