create or replace function private.admin_import_questions_internal(p_questions jsonb)
returns integer language plpgsql security definer set search_path = ''
as $$
declare v_item jsonb; v_id text; v_count integer := 0;
begin
  if auth.uid() is null or coalesce(auth.jwt() -> 'app_metadata' ->> 'role','') <> 'admin' then
    raise exception 'Administrator access required';
  end if;
  if jsonb_typeof(p_questions) <> 'array' then raise exception 'Expected an array of question objects'; end if;
  for v_item in select value from jsonb_array_elements(p_questions) loop
    if jsonb_array_length(coalesce(v_item -> 'options','[]'::jsonb)) <> 4 then
      raise exception 'Each question must contain exactly four options';
    end if;
    if coalesce((v_item ->> 'correct_index')::integer,-1) not between 0 and 3 then
      raise exception 'correct_index must be 0, 1, 2, or 3';
    end if;
    v_id := coalesce(nullif(v_item ->> 'id',''),gen_random_uuid()::text);
    insert into public.questions(id,pillar,subtopic,source_tag,difficulty,stem,options,source_reference,is_active)
    values(v_id,(v_item ->> 'pillar')::public.ntsp_pillar,coalesce(v_item ->> 'subtopic',''),
      coalesce(nullif(v_item ->> 'source_tag',''),'nts_style_original')::public.ntsp_source_type,
      coalesce(nullif(v_item ->> 'difficulty',''),'moderate')::public.ntsp_difficulty,
      v_item ->> 'stem',v_item -> 'options',nullif(v_item ->> 'source_reference',''),true)
    on conflict(id) do update set pillar=excluded.pillar,subtopic=excluded.subtopic,
      source_tag=excluded.source_tag,difficulty=excluded.difficulty,stem=excluded.stem,
      options=excluded.options,source_reference=excluded.source_reference,is_active=true;
    insert into private.question_solutions(question_id,correct_index,explanation,option_explanations,updated_at)
    values(v_id,(v_item ->> 'correct_index')::smallint,coalesce(v_item ->> 'explanation',''),
      coalesce(v_item -> 'option_explanations','{}'::jsonb),now())
    on conflict(question_id) do update set correct_index=excluded.correct_index,
      explanation=excluded.explanation,option_explanations=excluded.option_explanations,updated_at=now();
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$$;
create or replace function public.admin_import_questions(p_questions jsonb)
returns integer language sql security invoker set search_path = ''
as $$ select private.admin_import_questions_internal(p_questions); $$;
grant usage on schema private to authenticated;
grant execute on function private.admin_import_questions_internal(jsonb) to authenticated;
revoke all on function public.admin_import_questions(jsonb) from public,anon;
grant execute on function public.admin_import_questions(jsonb) to authenticated;
