create or replace function private.set_review_schedule()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare v_correct_streak integer;
begin
  if new.attempts_count = 0 then
    new.consecutive_correct := 0;
    new.status := 'unseen'::public.ntsp_ledger_status;
    new.next_review_at := null;
    return new;
  end if;
  if tg_op = 'INSERT' then
    v_correct_streak := case when new.correct_count > 0 then 1 else 0 end;
  else
    v_correct_streak := case when new.correct_count > old.correct_count then old.consecutive_correct + 1 else 0 end;
  end if;
  new.consecutive_correct := v_correct_streak;
  if v_correct_streak >= 4 then
    new.status := 'mastered'::public.ntsp_ledger_status;
    new.next_review_at := now() + interval '30 days';
  elsif v_correct_streak = 3 then
    new.status := 'needs_review'::public.ntsp_ledger_status;
    new.next_review_at := now() + interval '14 days';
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
