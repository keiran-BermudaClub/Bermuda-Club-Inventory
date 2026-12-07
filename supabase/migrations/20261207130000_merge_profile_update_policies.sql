-- Merge the two UPDATE rules on profiles into one.
--
-- Same behaviour as before (people can edit their own name, admins can edit
-- anyone; the profiles_guard_update trigger still stops non-admins changing
-- role or is_active). Postgres evaluates every permissive rule on each row,
-- so one combined rule is faster — this clears the Supabase advisor warning
-- "multiple permissive policies".

drop policy "profiles: edit own name" on public.profiles;
drop policy "profiles: admins update" on public.profiles;

create policy "profiles: edit own name or admin" on public.profiles
  for update to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()))
  with check (id = (select auth.uid()) or (select private.is_admin()));
