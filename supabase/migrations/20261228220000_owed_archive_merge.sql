-- Colombo Ledger, second update. Run it once, after 20261228170000_create_ledger.sql.
-- It only adds to what is there: no entry, account, budget or bill is changed or removed.
--
-- * Money owed: a people table, and two entry types, 'gave' and 'got', that move money between an
--   account and a person without counting as spending or income.
-- * Accounts can be archived.
-- * Bills remember their day of the month, so one due on the 31st returns to it after February.
-- * Budgets carry over, so a limit of 0 now means "no budget from this month on".
-- * Categories can be merged.

/* ---------- Money owed ---------- */

create table public.people (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (btrim(name) <> ''),
  -- What was already owed before the first entry. Above zero: they owe you. Below zero: you owe them.
  opening_balance_minor bigint not null default 0
    check (opening_balance_minor between -9007199254740991 and 9007199254740991),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.people enable row level security;
create policy "Own rows only" on public.people for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.people from anon, authenticated;
grant select, insert, update, delete on public.people to authenticated;

alter table public.transactions
  add column person_id text,
  add foreign key (user_id, person_id) references public.people (user_id, id),
  drop constraint transactions_type_check,
  add constraint transactions_type_check
    check (type in ('expense', 'income', 'transfer', 'gave', 'got')),
  drop constraint transactions_transfer_shape,
  add constraint transactions_shape check (
    case
      when type = 'transfer' then to_account_id is not null and to_account_id <> account_id
        and category_id is null and person_id is null
      when type in ('gave', 'got') then person_id is not null
        and to_account_id is null and category_id is null
      else to_account_id is null and person_id is null
    end
  );

/* ---------- Archived accounts ---------- */

alter table public.accounts add column archived boolean not null default false;

/* ---------- Bills keep their day ---------- */

alter table public.recurring_rules
  add column due_day smallint check (due_day between 1 and 31);
update public.recurring_rules
set due_day = extract(day from next_due_date)
where frequency in ('monthly', 'yearly');

/* ---------- Budgets carry over ---------- */

alter table public.budgets
  drop constraint budgets_limit_minor_check,
  add constraint budgets_limit_minor_check check (limit_minor between 0 and 9007199254740991);

/* ---------- Functions ---------- */

-- Same as before, plus people, archived accounts and the bills' day.
create or replace function public.replace_ledger(p_data jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  delete from public.transactions where user_id = me;
  delete from public.recurring_rules where user_id = me;
  delete from public.goals where user_id = me;
  delete from public.budgets where user_id = me;
  delete from public.categories where user_id = me;
  delete from public.people where user_id = me;
  delete from public.accounts where user_id = me;

  insert into public.accounts
    (id, name, type, color, opening_balance_minor, note, archived, created_at, updated_at)
  select id, name, type, color, opening_balance_minor, note, coalesce(archived, false),
    created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'accounts', '[]')) as r (
    id text, name text, type text, color text, opening_balance_minor bigint, note text,
    archived boolean, created_at timestamptz, updated_at timestamptz);

  insert into public.people (id, name, opening_balance_minor, note, created_at, updated_at)
  select id, name, opening_balance_minor, note, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'people', '[]')) as r (
    id text, name text, opening_balance_minor bigint, note text,
    created_at timestamptz, updated_at timestamptz);

  insert into public.categories (id, name, kind, is_default, created_at)
  select id, name, kind, is_default, created_at
  from jsonb_to_recordset(coalesce(p_data -> 'categories', '[]')) as r (
    id text, name text, kind text, is_default boolean, created_at timestamptz);

  insert into public.transactions
    (id, type, amount_minor, account_id, to_account_id, category_id, person_id, date, note, source,
     created_at, updated_at)
  select id, type, amount_minor, account_id, to_account_id, category_id, person_id, date, note,
    source, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'transactions', '[]')) as r (
    id text, type text, amount_minor bigint, account_id text, to_account_id text, category_id text,
    person_id text, date date, note text, source text,
    created_at timestamptz, updated_at timestamptz);

  insert into public.budgets (id, category_id, month, limit_minor, created_at, updated_at)
  select id, category_id, month, limit_minor, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'budgets', '[]')) as r (
    id text, category_id text, month text, limit_minor bigint,
    created_at timestamptz, updated_at timestamptz);

  insert into public.recurring_rules
    (id, title, type, amount_minor, account_id, to_account_id, category_id, frequency,
     next_due_date, due_day, reminder_days_before, active, last_posted_date, created_at, updated_at)
  select id, title, type, amount_minor, account_id, to_account_id, category_id, frequency,
    next_due_date, due_day, reminder_days_before, active, last_posted_date, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'recurring_rules', '[]')) as r (
    id text, title text, type text, amount_minor bigint, account_id text, to_account_id text,
    category_id text, frequency text, next_due_date date, due_day smallint,
    reminder_days_before integer, active boolean, last_posted_date date,
    created_at timestamptz, updated_at timestamptz);

  insert into public.goals
    (id, name, target_minor, saved_minor, target_date, account_id, note, created_at, updated_at)
  select id, name, target_minor, saved_minor, target_date, account_id, note, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'goals', '[]')) as r (
    id text, name text, target_minor bigint, saved_minor bigint, target_date date, account_id text,
    note text, created_at timestamptz, updated_at timestamptz);
end;
$$;

-- Moves everything from one category into another of the same kind, then deletes the empty one.
-- Where both had a budget, the two limits are added together, month by month.
create function public.merge_categories(p_from_id text, p_into_id text)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  -- Locks both, so neither can be deleted or renamed halfway through.
  perform 1 from public.categories
  where user_id = me and id in (p_from_id, p_into_id) order by id for update;

  if p_from_id = p_into_id or not exists (
    select 1
    from public.categories a
    join public.categories b on b.user_id = me and b.id = p_into_id and b.kind = a.kind
    where a.user_id = me and a.id = p_from_id
  ) then
    raise exception 'These categories can’t be merged. One of them was changed on another device.';
  end if;

  update public.transactions set category_id = p_into_id, updated_at = now()
  where user_id = me and category_id = p_from_id;
  update public.recurring_rules set category_id = p_into_id, updated_at = now()
  where user_id = me and category_id = p_from_id;

  if exists (select 1 from public.budgets where user_id = me and category_id = p_from_id) then
    insert into public.budgets (id, category_id, month, limit_minor)
    select 'bud-' || gen_random_uuid(), p_into_id, m.month, least(sum(coalesce((
        -- The limit in force that month: the latest one set in it or before it.
        select b.limit_minor from public.budgets b
        where b.user_id = me and b.category_id = c.id and b.month <= m.month
        order by b.month desc limit 1
      ), 0)), 9007199254740991)
    from (
      select distinct month from public.budgets
      where user_id = me and category_id in (p_from_id, p_into_id)
    ) m
    cross join (values (p_from_id), (p_into_id)) as c (id)
    group by m.month
    on conflict (user_id, category_id, month)
      do update set limit_minor = excluded.limit_minor, updated_at = now();
  end if;

  delete from public.categories where user_id = me and id = p_from_id;
end;
$$;

revoke execute on function public.merge_categories(text, text) from public, anon;
grant execute on function public.merge_categories(text, text) to authenticated;
