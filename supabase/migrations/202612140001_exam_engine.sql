-- NTS Pharmacist Prep: secure grading and admin-only bulk import.
-- Apply this migration to the connected Supabase project before enabling test submission.

create unique index if not exists test_responses_session_question_uidx
  on public.test_responses (session_id, question_id);

-- Least-privilege client writes: students can save their selections and elapsed
-- time, but cannot write grades, session scores, or completion status directly.
revoke update on public.test_sessions from authenticated;
grant update (duration_seconds) on public.test_sessions to authenticated;

revoke insert, update on public.test_responses from authenticated;
grant insert (session_id, question_id, selected_index, time_spent_seconds, marked_for_review, answered_at)
  on public.test_responses to authenticated;
grant update (selected_index, time_spent_seconds, marked_for_review, answered_at)
  on public.test_responses to authenticated;

-- Explicit deny policy documents that private solutions are never directly
-- available to browser roles. The grading RPC runs as its owner and validates auth.uid().
drop policy if exists question_solutions_deny_client on private.question_solutions;
create policy question_solutions_deny_client on private.question_solutions
  for all to anon, authenticated using (false) with check (false);

create or replace function public.grade_test_session(p_session_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_session public.test_sessions%rowtype;
  v_correct integer := 0;
  v_response_count integer := 0;
  v_breakdown jsonb := '{}'::jsonb;
  v_answers jsonb := '[]'::jsonb;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select * into v_session
  from public.test_sessions
  where id = p_session_id and user_id = v_user_id
  for update;

  if not found then
    raise exception 'Test session not found';
  end if;
  if v_session.status <> 'in_progress' then
    raise exception 'This test session has already been submitted';
  end if;

  select count(*) into v_response_count
  from public.test_responses r where r.session_id = p_session_id;

  if v_response_count <> v_session.total_questions then
    raise exception 'The response set is incomplete; save all questions before submitting';
  end if;

  if exists (
    select 1
    from public.test_responses r
    left join private.question_solutions s on s.question_id = r.question_id
    where r.session_id = p_session_id and s.question_id is null
  ) then
    raise exception 'One or more questions are missing approved answer keys; contact the question-bank administrator';
  end if;

  update public.test_responses r
  set is_correct = (r.selected_index = s.correct_index)
  from private.question_solutions s
  where r.session_id = p_session_id
    and r.question_id = s.question_id;

  select count(*) filter (where r.is_correct)
    into v_correct
  from public.test_responses r
  where r.session_id = p_session_id;

  insert into public.user_question_ledger
    (user_id, question_id, status, attempts_count, correct_count, next_review_at, last_attempted_at)
  select
    v_user_id,
    r.question_id,
    case when r.is_correct then 'mastered'::public.ntsp_ledger_status else 'needs_review'::public.ntsp_ledger_status end,
    1,
    case when r.is_correct then 1 else 0 end,
    case when r.is_correct then null else now() + interval '3 days' end,
    now()
  from public.test_responses r
  where r.session_id = p_session_id
  on conflict (user_id, question_id) do update set
    status = excluded.status,
    attempts_count = public.user_question_ledger.attempts_count + 1,
    correct_count = public.user_question_ledger.correct_count + excluded.correct_count,
    next_review_at = case
      when excluded.status = 'mastered'::public.ntsp_ledger_status then null
      when public.user_question_ledger.attempts_count + 1 = 2 then now() + interval '7 days'
      else now() + interval '14 days'
    end,
    last_attempted_at = now(),
    updated_at = now();

  update public.test_sessions
  set status = 'completed',
      correct_answers = v_correct,
      score_percent = case when v_session.total_questions > 0
        then round((v_correct::numeric / v_session.total_questions::numeric) * 100, 2)
        else 0 end,
      completed_at = now()
  where id = p_session_id and user_id = v_user_id
  returning * into v_session;

  select coalesce(jsonb_object_agg(pillar, jsonb_build_object(
    'total', total_count, 'correct', correct_count,
    'percent', case when total_count = 0 then 0 else round(correct_count::numeric / total_count * 100, 2) end
  )), '{}'::jsonb)
  into v_breakdown
  from (
    select q.pillar::text as pillar, count(*) as total_count,
      count(*) filter (where r.is_correct) as correct_count
    from public.test_responses r
    join public.questions q on q.id = r.question_id
    where r.session_id = p_session_id
    group by q.pillar
  ) section_scores;

  select coalesce(jsonb_agg(jsonb_build_object(
    'question_id', q.id, 'pillar', q.pillar::text, 'stem', q.stem,
    'options', q.options, 'selected_index', r.selected_index,
    'correct_index', s.correct_index, 'is_correct', r.is_correct,
    'explanation', s.explanation, 'option_explanations', s.option_explanations,
    'time_spent_seconds', r.time_spent_seconds, 'marked_for_review', r.marked_for_review
  ) order by q.pillar, q.id), '[]'::jsonb)
  into v_answers
  from public.test_responses r
  join public.questions q on q.id = r.question_id
  join private.question_solutions s on s.question_id = q.id
  where r.session_id = p_session_id;

  return jsonb_build_object(
    'session', to_jsonb(v_session),
    'breakdown', v_breakdown,
    'answers', v_answers
  );
end;
$$;

revoke all on function public.grade_test_session(uuid) from public, anon;
grant execute on function public.grade_test_session(uuid) to authenticated;

create or replace function public.admin_import_questions(p_questions jsonb)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item jsonb;
  v_id text;
  v_count integer := 0;
begin
  if auth.uid() is null or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then
    raise exception 'Administrator access required';
  end if;
  if jsonb_typeof(p_questions) <> 'array' then
    raise exception 'Expected an array of question objects';
  end if;

  for v_item in select value from jsonb_array_elements(p_questions)
  loop
    if jsonb_array_length(coalesce(v_item -> 'options', '[]'::jsonb)) <> 4 then
      raise exception 'Each question must contain exactly four options';
    end if;
    if coalesce((v_item ->> 'correct_index')::integer, -1) not between 0 and 3 then
      raise exception 'correct_index must be 0, 1, 2, or 3';
    end if;

    v_id := coalesce(nullif(v_item ->> 'id', ''), gen_random_uuid()::text);
    insert into public.questions
      (id, pillar, subtopic, source_tag, difficulty, stem, options, is_active)
    values (
      v_id,
      (v_item ->> 'pillar')::public.ntsp_pillar,
      coalesce(v_item ->> 'subtopic', ''),
      coalesce(nullif(v_item ->> 'source_tag', ''), 'nts_style_original')::public.ntsp_source_type,
      coalesce(nullif(v_item ->> 'difficulty', ''), 'moderate')::public.ntsp_difficulty,
      v_item ->> 'stem',
      v_item -> 'options',
      true
    )
    on conflict (id) do update set
      pillar = excluded.pillar, subtopic = excluded.subtopic,
      source_tag = excluded.source_tag, difficulty = excluded.difficulty,
      stem = excluded.stem, options = excluded.options, is_active = true;

    insert into private.question_solutions
      (question_id, correct_index, explanation, option_explanations, updated_at)
    values (
      v_id, (v_item ->> 'correct_index')::smallint,
      coalesce(v_item ->> 'explanation', ''),
      coalesce(v_item -> 'option_explanations', '{}'::jsonb),
      now()
    )
    on conflict (question_id) do update set
      correct_index = excluded.correct_index,
      explanation = excluded.explanation,
      option_explanations = excluded.option_explanations,
      updated_at = now();
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;

revoke all on function public.admin_import_questions(jsonb) from public, anon;
grant execute on function public.admin_import_questions(jsonb) to authenticated;
