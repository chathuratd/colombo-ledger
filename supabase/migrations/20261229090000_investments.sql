-- Colombo Ledger, third update. Run it once, after 20261228220000_owed_archive_merge.sql.
-- It only adds to what is there: no entry, account, budget or bill is changed or removed.
--
-- * Investments: unit trusts, shares, fixed deposits and others, each with an opening balance for
--   what was already held.
-- * Two entry types, 'buy' and 'sell', that move money between an account and an investment without
--   counting as spending or income. Income can say which investment it came from.

create table public.investments (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (btrim(name) <> ''),
  kind text not null check (kind in ('unit_trust', 'stock', 'fixed_deposit', 'other')),
  -- Held before the first entry. Units are in ten-thousandths, so 1,250.5 units is 12505000.
  opening_units bigint not null default 0 check (opening_units between 0 and 9007199254740991),
  -- What the opening balance cost, in minor units.
  opening_cost_minor bigint not null default 0
    check (opening_cost_minor between 0 and 9007199254740991),
  -- Latest price of one unit, in ten-thousandths of the currency, so 25.3045 is 253045.
  unit_price bigint check (unit_price between 0 and 9007199254740991),
  -- For investments without units: how far the latest value is above or below the money put in.
  gain_minor bigint not null default 0
    check (gain_minor between -9007199254740991 and 9007199254740991),
  -- The day the price or value is from.
  valued_on date,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  constraint investments_shape check (
    case when kind in ('unit_trust', 'stock') then gain_minor = 0
      else opening_units = 0 and unit_price is null
    end
  )
);

alter table public.investments enable row level security;
create policy "Own rows only" on public.investments for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.investments from anon, authenticated;
grant select, insert, update, delete on public.investments to authenticated;

alter table public.transactions
  add column investment_id text,
  -- Units bought or sold, in ten-thousandths.
  add column units bigint check (units between 1 and 9007199254740991),
  add foreign key (user_id, investment_id) references public.investments (user_id, id),
  drop constraint transactions_type_check,
  add constraint transactions_type_check
    check (type in ('expense', 'income', 'transfer', 'gave', 'got', 'buy', 'sell')),
  drop constraint transactions_shape,
  add constraint transactions_shape check (
    case
      when type = 'transfer' then to_account_id is not null and to_account_id <> account_id
        and category_id is null and person_id is null and investment_id is null and units is null
      when type in ('gave', 'got') then person_id is not null
        and to_account_id is null and category_id is null and investment_id is null and units is null
      when type in ('buy', 'sell') then investment_id is not null
        and to_account_id is null and category_id is null and person_id is null
      when type = 'income' then to_account_id is null and person_id is null and units is null
      else to_account_id is null and person_id is null and investment_id is null and units is null
    end
  );

-- Same as before, plus investments.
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
  delete from public.investments where user_id = me;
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

  insert into public.investments
    (id, name, kind, opening_units, opening_cost_minor, unit_price, gain_minor, valued_on, note,
     created_at, updated_at)
  select id, name, kind, coalesce(opening_units, 0), coalesce(opening_cost_minor, 0), unit_price,
    coalesce(gain_minor, 0), valued_on, note, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'investments', '[]')) as r (
    id text, name text, kind text, opening_units bigint, opening_cost_minor bigint,
    unit_price bigint, gain_minor bigint, valued_on date, note text,
    created_at timestamptz, updated_at timestamptz);

  insert into public.categories (id, name, kind, is_default, created_at)
  select id, name, kind, is_default, created_at
  from jsonb_to_recordset(coalesce(p_data -> 'categories', '[]')) as r (
    id text, name text, kind text, is_default boolean, created_at timestamptz);

  insert into public.transactions
    (id, type, amount_minor, account_id, to_account_id, category_id, person_id, investment_id, units,
     date, note, source, created_at, updated_at)
  select id, type, amount_minor, account_id, to_account_id, category_id, person_id, investment_id,
    units, date, note, source, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'transactions', '[]')) as r (
    id text, type text, amount_minor bigint, account_id text, to_account_id text, category_id text,
    person_id text, investment_id text, units bigint, date date, note text, source text,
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
