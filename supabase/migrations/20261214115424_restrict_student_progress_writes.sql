revoke update on public.user_question_ledger from authenticated;
grant update (is_bookmarked) on public.user_question_ledger to authenticated;
revoke update on public.profiles from authenticated;
grant update (email,full_name) on public.profiles to authenticated;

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
  where l.user_id=v_user_id and l.status='needs_review'::public.ntsp_ledger_status
    and l.attempts_count > l.correct_count;
  return v_result;
end;
$$;
