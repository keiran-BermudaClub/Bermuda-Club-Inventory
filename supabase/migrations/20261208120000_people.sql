-- Phase 2A: people and staff sign-in.
--
-- Accounts themselves are created, reset, switched off and removed by the
-- "people" Edge Function (it holds the server key, which must never be in
-- the app). This migration adds what the database needs for that:
--
--   * profiles.must_change_password: set when an admin gives someone a
--     temporary password. The app then asks them to choose their own.
--     It clears itself when the person's password actually changes, so
--     nobody can skip the step by editing their profile.
--   * Two more safety rules on profiles: only admins change that flag, and
--     nobody can switch off their own account.
--   * public.list_people(): the People page list for admins, with each
--     person's email, last sign-in and clubs. Emails live in Supabase's
--     private auth tables, so staff never see colleagues' addresses.

alter table public.profiles
  add column must_change_password boolean not null default false;

comment on column public.profiles.must_change_password is
  'True while the person still has a temporary password from an admin.';

-- ---------------------------------------------------------------------
-- Safety rules on profile changes (replaces the 1A version)
-- ---------------------------------------------------------------------
-- auth.uid() is empty when the Edge Function or Supabase's own sign-in
-- service makes the change; those are trusted. The last-admin rule
-- applies to everyone, including them.
create or replace function private.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (new.role is distinct from old.role or new.is_active is distinct from old.is_active)
     and auth.uid() is not null
     and not private.is_admin() then
    raise exception 'Only an admin can change roles or deactivate people.'
      using errcode = '42501';
  end if;

  if new.must_change_password is distinct from old.must_change_password
     and auth.uid() is not null
     and not private.is_admin() then
    raise exception 'Only an admin can change that.'
      using errcode = '42501';
  end if;

  if old.is_active and not new.is_active and old.id = auth.uid() then
    raise exception 'You can''t switch off your own account.';
  end if;

  if old.role = 'admin' and old.is_active
     and (new.role <> 'admin' or not new.is_active)
     and not exists (
       select 1 from public.profiles
       where role = 'admin' and is_active and id <> old.id
     ) then
    raise exception 'This is the only admin. Make someone else an admin first.';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------
-- A new password clears the "choose your own password" step
-- ---------------------------------------------------------------------
create function private.handle_password_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
  set must_change_password = false
  where id = new.id and must_change_password;
  return new;
end;
$$;

create trigger on_auth_user_password_changed
  after update of encrypted_password on auth.users
  for each row
  when (old.encrypted_password is distinct from new.encrypted_password)
  execute function private.handle_password_change();

revoke all on function private.handle_password_change() from public, anon;

-- ---------------------------------------------------------------------
-- The People page list (admins only)
-- ---------------------------------------------------------------------
create function public.list_people()
returns table (
  id uuid,
  full_name text,
  email text,
  role public.app_role,
  is_active boolean,
  must_change_password boolean,
  created_at timestamptz,
  last_sign_in_at timestamptz,
  site_ids uuid[],
  has_history boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not private.is_admin() then
    raise exception 'Only an admin can see the list of people.'
      using errcode = '42501';
  end if;

  return query
  select
    p.id,
    p.full_name,
    u.email::text,
    p.role,
    p.is_active,
    p.must_change_password,
    p.created_at,
    u.last_sign_in_at,
    coalesce(
      (select array_agg(m.site_id order by m.site_id)
       from public.site_members m
       where m.user_id = p.id),
      '{}'::uuid[]
    ),
    exists (
      select 1 from public.inventory_transactions t
      where t.created_by = p.id
    )
  from public.profiles p
  join auth.users u on u.id = p.id
  order by p.is_active desc, lower(p.full_name), p.id;
end;
$$;

revoke all on function public.list_people() from public, anon;
grant execute on function public.list_people() to authenticated;
