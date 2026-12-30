-- Two-step sign-in: after the password, a code from an authenticator app.
--
-- Each person turns it on for themself in Settings. From then on, the database only opens their rows to a
-- sign-in that entered a code, so a stolen password alone shows nothing, whichever way it is used.
-- People who haven't turned it on notice no difference.
--
-- A table added later needs the same second policy. Run this after every older file.

-- Supabase keeps the authenticator apps in auth.mfa_factors, which people can't read themselves. This
-- function looks there for them, and only ever answers about whoever is asking.
create function public.passed_second_step()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    or not exists (
      select 1 from auth.mfa_factors f
      where f.user_id = (select auth.uid()) and f.status = 'verified'
    );
$$;

revoke execute on function public.passed_second_step() from public, anon;
grant execute on function public.passed_second_step() to authenticated;

-- If the function couldn't see the authenticator apps, it would let everyone through. Stop here instead.
do $$
begin
  perform 1 from auth.mfa_factors limit 1;
  if (select relrowsecurity from pg_catalog.pg_class where oid = 'auth.mfa_factors'::regclass)
    and not (select rolsuper or rolbypassrls from pg_catalog.pg_roles where rolname = current_user)
  then
    raise exception 'Run this in the Supabase SQL Editor, as the postgres role.';
  end if;
end
$$;

-- "As restrictive" adds this to the "Own rows only" rule of each table. Both have to be true.
do $$
declare
  t text;
begin
  foreach t in array array[
    'accounts', 'budgets', 'categories', 'goals', 'institutions', 'investment_values', 'investments',
    'people', 'recurring_rules', 'reminder_choices', 'reminder_devices', 'reminders_sent', 'transactions'
  ] loop
    execute format(
      'create policy "Second step" on public.%I as restrictive for all to authenticated
         using ((select public.passed_second_step())) with check ((select public.passed_second_step()))',
      t
    );
  end loop;
end
$$;
