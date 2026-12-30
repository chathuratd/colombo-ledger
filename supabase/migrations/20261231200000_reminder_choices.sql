-- Colombo Ledger, eighth update. Run it once, after 20261231150000_reminders.sql. It only adds:
-- nothing in any ledger is changed or removed. Without it, reminders keep working with the usual
-- choices: everything, in the morning.
--
-- * Remembers what each person wants to be reminded of, and whether in the morning or the evening.
-- * Lets each person see which reminders they already got, so the app can list the next ones.

/* ---------- Choices ---------- */

-- One row for each person who changed something. It counts for all of their devices.
create table public.reminder_choices (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  bills boolean not null default true,
  deposits boolean not null default true,
  -- Close to a budget's limit, and past it.
  budgets_near boolean not null default true,
  budgets_over boolean not null default true,
  send_at text not null default 'morning' check (send_at in ('morning', 'evening'))
);

alter table public.reminder_choices enable row level security;
create policy "Own row only" on public.reminder_choices for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.reminder_choices from anon, authenticated;
grant select, insert, update on public.reminder_choices to authenticated;

/* ---------- What was already sent ---------- */

-- Reading only. Just the daily check adds and removes these.
create policy "Read own rows" on public.reminders_sent for select to authenticated
  using ((select auth.uid()) = user_id);
grant select on public.reminders_sent to authenticated;

/* ---------- What the daily check reads ---------- */

-- The same as before, with the choices added. They are null for someone who never changed them.
create or replace function public.reminder_data()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', person.user_id,
    'choices', (
      select to_jsonb(c) from public.reminder_choices c where c.user_id = person.user_id),
    'devices', (
      select jsonb_agg(to_jsonb(d) order by d.seen_at desc)
      from public.reminder_devices d where d.user_id = person.user_id),
    'recurring_rules', (
      select coalesce(jsonb_agg(to_jsonb(r)), '[]')
      from public.recurring_rules r where r.user_id = person.user_id and r.active),
    'investments', (
      select coalesce(jsonb_agg(to_jsonb(i)), '[]')
      from public.investments i where i.user_id = person.user_id and i.kind = 'fixed_deposit'),
    'budgets', (
      select coalesce(jsonb_agg(to_jsonb(b)), '[]')
      from public.budgets b where b.user_id = person.user_id),
    'categories', (
      select coalesce(jsonb_agg(to_jsonb(c)), '[]')
      from public.categories c where c.user_id = person.user_id),
    'transactions', (
      select coalesce(jsonb_agg(to_jsonb(t)), '[]')
      from public.transactions t
      where t.user_id = person.user_id
        and (
          -- From yesterday's month on, because a new month starts later in some places.
          (t.type = 'expense' and t.date >= date_trunc('month', current_date - 1)::date)
          or t.investment_id in (
            select i.id from public.investments i
            where i.user_id = person.user_id and i.kind = 'fixed_deposit')
        ))
  )), '[]')
  from (select distinct user_id from public.reminder_devices) person;
$$;

revoke execute on function public.reminder_data() from public, anon, authenticated;
grant execute on function public.reminder_data() to service_role;
