-- =====================================================================
-- While there's only one club, everyone who isn't an admin works there.
--
-- The People page always links new people to their club, but accounts made
-- anywhere else (for example "Add user" in Supabase's own dashboard) weren't
-- linked to any club, so the app had nothing to show them. Now:
--   * a new account is linked to the club automatically when there's one;
--   * anyone already in that situation is linked now.
-- With two or more clubs, an admin still chooses on the People page.
-- =====================================================================

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_is_first boolean;
begin
  perform pg_advisory_xact_lock(hashtext('bci_first_admin'));
  select not exists (select 1 from public.profiles) into v_is_first;

  insert into public.profiles (id, full_name, role)
  values (
    new.id,
    coalesce(
      nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''),
      split_part(coalesce(new.email, ''), '@', 1)
    ),
    case when v_is_first then 'admin'::public.app_role else 'staff'::public.app_role end
  );

  -- One club: they work there. (The first person is the admin, who sees every club anyway.)
  if not v_is_first and (select count(*) from public.sites where not is_archived) = 1 then
    insert into public.site_members (site_id, user_id)
    select s.id, new.id from public.sites s where not s.is_archived
    on conflict do nothing;
  end if;

  return new;
end;
$$;

-- People already without a club, while there's just one.
insert into public.site_members (site_id, user_id)
select s.id, p.id
from public.profiles p
cross join public.sites s
where p.role <> 'admin'
  and not s.is_archived
  and (select count(*) from public.sites where not is_archived) = 1
  and not exists (select 1 from public.site_members m where m.user_id = p.id)
on conflict do nothing;
