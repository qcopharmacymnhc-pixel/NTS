create schema if not exists private;

do $$ begin create type public.ntsp_pillar as enum
('pharmaceutics','pharm_chemistry','pharmacology','pharmacognosy','pharmacy_practice','english','quantitative','analytical');
exception when duplicate_object then null; end $$;
do $$ begin create type public.ntsp_source_type as enum ('past_paper_pattern','nts_style_original','custom');
exception when duplicate_object then null; end $$;
do $$ begin create type public.ntsp_difficulty as enum ('easy','moderate','hard');
exception when duplicate_object then null; end $$;
do $$ begin create type public.ntsp_ledger_status as enum ('unseen','mastered','needs_review');
exception when duplicate_object then null; end $$;
do $$ begin create type public.ntsp_test_mode as enum ('daily_drill','full_mock','subject_focus','mistake_vault','bookmarked','due_review');
exception when duplicate_object then null; end $$;
do $$ begin create type public.ntsp_session_status as enum ('in_progress','completed','abandoned');
exception when duplicate_object then null; end $$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  target_post text not null default 'NTS Pharmacist / Pharm-D',
  daily_streak integer not null default 0 check (daily_streak >= 0),
  last_active_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.questions (
  id varchar(16) primary key,
  pillar public.ntsp_pillar not null,
  subtopic text not null,
  source_tag public.ntsp_source_type not null default 'nts_style_original',
  difficulty public.ntsp_difficulty not null default 'moderate',
  stem text not null,
  options jsonb not null check (jsonb_typeof(options)='array' and jsonb_array_length(options)=4),
  is_active boolean not null default true,
  content_hash text,
  created_at timestamptz not null default now()
);

create table if not exists private.question_solutions (
  question_id varchar(16) primary key references public.questions(id) on delete cascade,
  correct_index smallint not null check (correct_index between 0 and 3),
  explanation text not null default '',
  option_explanations jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.user_question_ledger (
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id varchar(16) not null references public.questions(id) on delete cascade,
  status public.ntsp_ledger_status not null default 'needs_review',
  attempts_count integer not null default 0 check (attempts_count >= 0),
  correct_count integer not null default 0 check (correct_count >= 0),
  is_bookmarked boolean not null default false,
  next_review_at timestamptz,
  last_attempted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key(user_id,question_id)
);

create table if not exists public.test_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  mode public.ntsp_test_mode not null,
  status public.ntsp_session_status not null default 'in_progress',
  total_questions integer not null check (total_questions > 0),
  correct_answers integer not null default 0 check (correct_answers >= 0),
  score_percent numeric,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  pillar_breakdown jsonb not null default '{}'::jsonb,
  blueprint_snapshot jsonb not null default '{}'::jsonb,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.test_responses (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.test_sessions(id) on delete cascade,
  question_id varchar(16) not null references public.questions(id),
  selected_index smallint check (selected_index between 0 and 3),
  is_correct boolean,
  time_spent_seconds integer not null default 0 check (time_spent_seconds >= 0),
  marked_for_review boolean not null default false,
  answered_at timestamptz,
  created_at timestamptz not null default now(),
  constraint test_responses_session_id_question_id_key unique(session_id,question_id)
);

create table if not exists public.revision_notes (
  id uuid primary key default gen_random_uuid(),
  pillar public.ntsp_pillar not null,
  subtopic text not null,
  title text not null,
  content_md text not null,
  tags text[] not null default '{}',
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists questions_pillar_active_idx on public.questions(pillar,is_active);
create index if not exists test_sessions_user_started_idx on public.test_sessions(user_id,started_at desc);
create index if not exists test_responses_session_idx on public.test_responses(session_id);
create index if not exists revision_notes_pillar_idx on public.revision_notes(pillar);

alter table public.profiles enable row level security;
alter table public.questions enable row level security;
alter table private.question_solutions enable row level security;
alter table public.user_question_ledger enable row level security;
alter table public.test_sessions enable row level security;
alter table public.test_responses enable row level security;
alter table public.revision_notes enable row level security;

drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles for insert to authenticated with check ((select auth.uid())=id);
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles for select to authenticated using ((select auth.uid())=id);
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles for update to authenticated using ((select auth.uid())=id) with check ((select auth.uid())=id);

drop policy if exists questions_read_active on public.questions;
create policy questions_read_active on public.questions for select to authenticated using (is_active=true);
drop policy if exists question_solutions_deny_client on private.question_solutions;
create policy question_solutions_deny_client on private.question_solutions for all to anon,authenticated using(false) with check(false);

drop policy if exists ledger_insert_own on public.user_question_ledger;
create policy ledger_insert_own on public.user_question_ledger for insert to authenticated with check ((select auth.uid())=user_id);
drop policy if exists ledger_select_own on public.user_question_ledger;
create policy ledger_select_own on public.user_question_ledger for select to authenticated using ((select auth.uid())=user_id);
drop policy if exists ledger_update_own on public.user_question_ledger;
create policy ledger_update_own on public.user_question_ledger for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);

drop policy if exists sessions_insert_own on public.test_sessions;
create policy sessions_insert_own on public.test_sessions for insert to authenticated with check ((select auth.uid())=user_id);
drop policy if exists sessions_select_own on public.test_sessions;
create policy sessions_select_own on public.test_sessions for select to authenticated using ((select auth.uid())=user_id);
drop policy if exists sessions_update_own on public.test_sessions;
create policy sessions_update_own on public.test_sessions for update to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);

drop policy if exists responses_insert_own_session on public.test_responses;
create policy responses_insert_own_session on public.test_responses for insert to authenticated with check (
  exists(select 1 from public.test_sessions s where s.id=session_id and s.user_id=(select auth.uid()))
);
drop policy if exists responses_select_own_session on public.test_responses;
create policy responses_select_own_session on public.test_responses for select to authenticated using (
  exists(select 1 from public.test_sessions s where s.id=session_id and s.user_id=(select auth.uid()))
);
drop policy if exists responses_update_own_session on public.test_responses;
create policy responses_update_own_session on public.test_responses for update to authenticated using (
  exists(select 1 from public.test_sessions s where s.id=session_id and s.user_id=(select auth.uid()))
) with check (
  exists(select 1 from public.test_sessions s where s.id=session_id and s.user_id=(select auth.uid()))
);

drop policy if exists notes_read_published on public.revision_notes;
create policy notes_read_published on public.revision_notes for select to authenticated using (is_published=true);

grant select on public.questions,public.revision_notes to authenticated;
grant select,insert,update on public.profiles,public.user_question_ledger,public.test_sessions,public.test_responses to authenticated;
