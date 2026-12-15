-- Keep platform-owner identities out of all student-only profile and practice tables.
-- Authorization is derived only from trusted app_metadata, never user-editable metadata.
drop policy if exists profiles_insert_own on public.profiles;
create policy profiles_insert_own on public.profiles
for insert to authenticated
with check (
  (select auth.uid()) = id
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
);

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
for select to authenticated
using (
  (select auth.uid()) = id
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
for update to authenticated
using (
  (select auth.uid()) = id
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
)
with check (
  (select auth.uid()) = id
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
);

drop policy if exists sessions_insert_own on public.test_sessions;
create policy sessions_insert_own on public.test_sessions
for insert to authenticated
with check (
  (select auth.uid()) = user_id
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
);

drop policy if exists sessions_select_own on public.test_sessions;
create policy sessions_select_own on public.test_sessions
for select to authenticated
using (
  (select auth.uid()) = user_id
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
);

drop policy if exists sessions_update_own on public.test_sessions;
create policy sessions_update_own on public.test_sessions
for update to authenticated
using (
  (select auth.uid()) = user_id
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
)
with check (
  (select auth.uid()) = user_id
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
);

drop policy if exists responses_insert_own_session on public.test_responses;
create policy responses_insert_own_session on public.test_responses
for insert to authenticated
with check (
  coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
  and exists (
    select 1 from public.test_sessions s
    where s.id = test_responses.session_id
      and s.user_id = (select auth.uid())
  )
);

drop policy if exists responses_select_own_session on public.test_responses;
create policy responses_select_own_session on public.test_responses
for select to authenticated
using (
  coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
  and exists (
    select 1 from public.test_sessions s
    where s.id = test_responses.session_id
      and s.user_id = (select auth.uid())
  )
);

drop policy if exists responses_update_own_session on public.test_responses;
create policy responses_update_own_session on public.test_responses
for update to authenticated
using (
  coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
  and exists (
    select 1 from public.test_sessions s
    where s.id = test_responses.session_id
      and s.user_id = (select auth.uid())
  )
)
with check (
  coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
  and exists (
    select 1 from public.test_sessions s
    where s.id = test_responses.session_id
      and s.user_id = (select auth.uid())
  )
);

drop policy if exists ledger_insert_own on public.user_question_ledger;
create policy ledger_insert_own on public.user_question_ledger
for insert to authenticated
with check (
  (select auth.uid()) = user_id
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
);

drop policy if exists ledger_select_own on public.user_question_ledger;
create policy ledger_select_own on public.user_question_ledger
for select to authenticated
using (
  (select auth.uid()) = user_id
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
);

drop policy if exists ledger_update_own on public.user_question_ledger;
create policy ledger_update_own on public.user_question_ledger
for update to authenticated
using (
  (select auth.uid()) = user_id
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
)
with check (
  (select auth.uid()) = user_id
  and coalesce((select auth.jwt() -> 'app_metadata' ->> 'role'), '') <> 'admin'
);
