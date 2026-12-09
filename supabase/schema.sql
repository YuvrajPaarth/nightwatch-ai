create table if not exists public.incident_analyses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  raw_alert text not null,
  analysis jsonb not null
);

alter table public.incident_analyses enable row level security;

create policy "Users can read their own incident analyses"
on public.incident_analyses for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can save their own incident analyses"
on public.incident_analyses for insert
to authenticated
with check ((select auth.uid()) = user_id);
