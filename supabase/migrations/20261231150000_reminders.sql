-- Colombo Ledger, seventh update. Run it once, after
-- 20261231090000_worth_over_time_and_following_goals.sql. It only adds: nothing in any ledger is
-- changed or removed, and the app works without it, except for reminders.
--
-- * Remembers which phones and computers asked for reminders, and what each person was already
--   reminded of, so nobody hears about the same thing twice.

/* ---------- Devices ---------- */

create table public.reminder_devices (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  -- Where the browser's maker takes notifications for this device, and the keys that seal them so
  -- only the device can read them.
  endpoint text not null check (endpoint like 'https://%' and length(endpoint) <= 2000),
  p256dh text not null check (length(p256dh) between 1 and 200),
  auth text not null check (length(auth) between 1 and 200),
  -- Decides when a new day starts, such as Asia/Colombo.
  time_zone text not null default 'UTC' check (length(time_zone) between 1 and 64),
  created_at timestamptz not null default now(),
  seen_at timestamptz not null default now(),
  primary key (user_id, endpoint)
);

alter table public.reminder_devices enable row level security;
create policy "Own rows only" on public.reminder_devices for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.reminder_devices from anon, authenticated;
grant select, insert, update, delete on public.reminder_devices to authenticated;
-- The daily check removes devices that no longer take notifications.
grant select, delete on public.reminder_devices to service_role;

/* ---------- What was already sent ---------- */

-- Only the daily check uses this, so there is no policy and nobody signed in can reach it.
create table public.reminders_sent (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.reminders_sent enable row level security;
revoke all on public.reminders_sent from anon, authenticated;
grant select, insert, delete on public.reminders_sent to service_role;

/* ---------- What the daily check reads ---------- */

-- Only for people who turned reminders on, and only what a reminder can be about: bills, fixed
-- deposits, and this month's spending against budgets.
create function public.reminder_data()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'user_id', person.user_id,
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
