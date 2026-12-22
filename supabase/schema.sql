-- Lexic Postgres Schema (Supabase)
-- Run this once in Supabase Dashboard -> SQL Editor.

create table if not exists public.lexic_jobs (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  stage text not null default 'queued',
  source_file_name text not null,
  r2_video_key text,
  r2_ref_key text,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_lexic_jobs_user_updated
  on public.lexic_jobs (user_id, updated_at desc);

create table if not exists public.lexic_styles (
  id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_lexic_styles_user
  on public.lexic_styles (user_id, name asc);

-- Enable strict Row-Level Security (RLS)
alter table public.lexic_jobs enable row level security;
alter table public.lexic_styles enable row level security;

drop policy if exists "Users manage own jobs" on public.lexic_jobs;
create policy "Users manage own jobs"
  on public.lexic_jobs
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own styles" on public.lexic_styles;
create policy "Users manage own styles"
  on public.lexic_styles
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
