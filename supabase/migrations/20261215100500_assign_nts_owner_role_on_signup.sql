-- Grant the platform-owner role only to the explicitly designated owner email.
-- This runs server-side when Supabase Auth creates a user; clients cannot self-assign app_metadata.
create or replace function public.assign_nts_platform_owner_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if lower(coalesce(new.email, '')) = 'hafizusama708@gmail.com' then
    update auth.users
    set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb)
      || jsonb_build_object('role', 'admin')
    where id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.assign_nts_platform_owner_role() from public, anon, authenticated;

drop trigger if exists on_auth_user_created_assign_nts_owner on auth.users;
create trigger on_auth_user_created_assign_nts_owner
after insert on auth.users
for each row execute function public.assign_nts_platform_owner_role();
