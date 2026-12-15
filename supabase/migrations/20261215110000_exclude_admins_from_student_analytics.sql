create or replace function public.admin_get_performance_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare v_result jsonb;
begin
  if auth.uid() is null
     or coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then
    raise exception 'Administrator access required';
  end if;

  with student_rows as (
    select u.id, u.email, u.created_at, u.last_sign_in_at,
      coalesce(p.full_name, u.raw_user_meta_data ->> 'full_name', 'Student') as full_name,
      coalesce(p.daily_streak, 0) as daily_streak, p.last_active_date,
      count(s.id) filter (where s.status = 'completed')::integer as completed_tests,
      coalesce(round(avg(s.score_percent) filter (where s.status = 'completed'), 1), 0) as average_score,
      coalesce(max(s.score_percent) filter (where s.status = 'completed'), 0) as best_score,
      coalesce(sum(s.total_questions) filter (where s.status = 'completed'), 0)::integer as questions_attempted,
      coalesce(sum(s.correct_answers) filter (where s.status = 'completed'), 0)::integer as correct_answers,
      max(s.completed_at) as last_test_at,
      coalesce((
        select jsonb_object_agg(pillar_name, jsonb_build_object('attempted', attempted, 'correct', correct,
          'accuracy', case when attempted = 0 then 0 else round(correct::numeric * 100 / attempted, 1) end))
        from (
          select e.key as pillar_name,
            sum(coalesce((e.value ->> 'total')::integer, 0))::integer as attempted,
            sum(coalesce((e.value ->> 'correct')::integer, 0))::integer as correct
          from public.test_sessions ps
          cross join lateral jsonb_each(coalesce(ps.pillar_breakdown, '{}'::jsonb)) e
          where ps.user_id = u.id and ps.status = 'completed'
          group by e.key
        ) pillar_totals
      ), '{}'::jsonb) as subject_performance,
      coalesce((
        select jsonb_agg(jsonb_build_object('id', recent.id, 'mode', recent.mode::text,
          'total_questions', recent.total_questions, 'correct_answers', recent.correct_answers,
          'score_percent', recent.score_percent, 'duration_seconds', recent.duration_seconds,
          'completed_at', recent.completed_at, 'pillar_breakdown', recent.pillar_breakdown)
          order by recent.completed_at desc)
        from (
          select * from public.test_sessions rs
          where rs.user_id = u.id and rs.status = 'completed'
          order by rs.completed_at desc limit 10
        ) recent
      ), '[]'::jsonb) as recent_tests
    from auth.users u
    left join public.profiles p on p.id = u.id
    left join public.test_sessions s on s.user_id = u.id
    where coalesce(u.raw_app_meta_data ->> 'role', '') <> 'admin'
    group by u.id, u.email, u.created_at, u.last_sign_in_at,
      u.raw_user_meta_data, p.full_name, p.daily_streak, p.last_active_date
  )
  select jsonb_build_object(
    'totals', jsonb_build_object(
      'registered_students', (select count(*) from auth.users where coalesce(raw_app_meta_data ->> 'role', '') <> 'admin'),
      'active_last_7_days', (select count(*) from auth.users where coalesce(raw_app_meta_data ->> 'role', '') <> 'admin' and last_sign_in_at >= now() - interval '7 days'),
      'completed_tests', (select count(*) from public.test_sessions ts join auth.users au on au.id=ts.user_id where ts.status='completed' and coalesce(au.raw_app_meta_data ->> 'role','') <> 'admin'),
      'average_score', coalesce((select round(avg(ts.score_percent),1) from public.test_sessions ts join auth.users au on au.id=ts.user_id where ts.status='completed' and coalesce(au.raw_app_meta_data ->> 'role','') <> 'admin'),0),
      'questions_attempted', coalesce((select sum(ts.total_questions) from public.test_sessions ts join auth.users au on au.id=ts.user_id where ts.status='completed' and coalesce(au.raw_app_meta_data ->> 'role','') <> 'admin'),0)
    ),
    'students', coalesce((select jsonb_agg(to_jsonb(sr) order by sr.last_test_at desc nulls last, sr.created_at desc) from student_rows sr), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

revoke all on function public.admin_get_performance_dashboard() from public, anon;
grant execute on function public.admin_get_performance_dashboard() to authenticated;
