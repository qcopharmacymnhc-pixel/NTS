alter table public.questions add column if not exists source_reference text;
alter table public.revision_notes add column if not exists source_reference text;
alter table public.user_question_ledger add column if not exists consecutive_correct integer not null default 0 check (consecutive_correct >= 0);

create or replace function private.set_review_schedule()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_correct_streak integer;
begin
  if tg_op = 'INSERT' then
    v_correct_streak := case when new.correct_count > 0 then 1 else 0 end;
  else
    v_correct_streak := case when new.correct_count > old.correct_count then old.consecutive_correct + 1 else 0 end;
  end if;
  new.consecutive_correct := v_correct_streak;
  if v_correct_streak >= 3 then
    new.status := 'mastered'::public.ntsp_ledger_status;
    new.next_review_at := now() + interval '30 days';
  elsif v_correct_streak = 2 then
    new.status := 'needs_review'::public.ntsp_ledger_status;
    new.next_review_at := now() + interval '7 days';
  elsif v_correct_streak = 1 then
    new.status := 'needs_review'::public.ntsp_ledger_status;
    new.next_review_at := now() + interval '3 days';
  else
    new.status := 'needs_review'::public.ntsp_ledger_status;
    new.next_review_at := now() + interval '3 days';
  end if;
  return new;
end;
$$;
drop trigger if exists user_question_ledger_review_schedule on public.user_question_ledger;
create trigger user_question_ledger_review_schedule before insert or update of correct_count, attempts_count
on public.user_question_ledger for each row execute function private.set_review_schedule();

create or replace function private.update_daily_streak()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_today date := (now() at time zone 'Asia/Karachi')::date;
begin
  if new.status = 'completed'::public.ntsp_session_status and old.status is distinct from new.status then
    update public.profiles p
    set daily_streak = case when p.last_active_date = v_today then p.daily_streak
      when p.last_active_date = v_today - 1 then p.daily_streak + 1 else 1 end,
      last_active_date = v_today, updated_at = now()
    where p.id = new.user_id;
  end if;
  return new;
end;
$$;
drop trigger if exists test_session_daily_streak on public.test_sessions;
create trigger test_session_daily_streak after update of status on public.test_sessions
for each row execute function private.update_daily_streak();

create or replace function private.user_wrong_answers_internal()
returns jsonb language plpgsql security definer set search_path = ''
as $$
declare v_user_id uuid := auth.uid(); v_result jsonb;
begin
  if v_user_id is null then raise exception 'Authentication required'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'question_id',q.id,'pillar',q.pillar::text,'subtopic',q.subtopic,'stem',q.stem,
    'options',q.options,'correct_index',s.correct_index,'explanation',s.explanation,
    'option_explanations',s.option_explanations,'attempts_count',l.attempts_count,
    'consecutive_correct',l.consecutive_correct,'next_review_at',l.next_review_at,
    'is_bookmarked',l.is_bookmarked
  ) order by l.next_review_at nulls first),'[]'::jsonb)
  into v_result from public.user_question_ledger l
  join public.questions q on q.id=l.question_id
  join private.question_solutions s on s.question_id=q.id
  where l.user_id=v_user_id and l.status='needs_review'::public.ntsp_ledger_status;
  return v_result;
end;
$$;
create or replace function public.get_my_wrong_answers()
returns jsonb language sql security invoker set search_path = ''
as $$ select private.user_wrong_answers_internal(); $$;
grant usage on schema private to authenticated;
grant execute on function private.user_wrong_answers_internal() to authenticated;
revoke all on function public.get_my_wrong_answers() from public,anon;
grant execute on function public.get_my_wrong_answers() to authenticated;

create index if not exists user_question_ledger_question_id_idx on public.user_question_ledger(question_id);
create index if not exists user_question_ledger_due_idx on public.user_question_ledger(user_id,next_review_at)
where status='needs_review'::public.ntsp_ledger_status;
create index if not exists test_sessions_user_completed_idx on public.test_sessions(user_id,completed_at desc)
where status='completed'::public.ntsp_session_status;
