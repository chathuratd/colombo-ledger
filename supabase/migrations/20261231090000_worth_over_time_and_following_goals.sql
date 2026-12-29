-- Colombo Ledger, sixth update. Run it once, after
-- 20261230160000_deposit_interest_and_shared_institutions.sql. It only adds: no entry, account,
-- investment, goal, budget or bill is changed or removed.
--
-- * Every price or value you enter for an investment is kept from now on, so Reports can show what
--   everything was worth at the end of each month. Until now only the latest one was kept.
-- * A savings goal can follow an account or an investment, and then always matches what is in it.

/* ---------- Prices and values over time ---------- */

create table public.investment_values (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  investment_id text not null,
  -- The day the price or value is from.
  date date not null,
  -- For unit trusts and shares, in ten-thousandths, the same as on investments.
  unit_price bigint check (unit_price between 0 and 9007199254740991),
  -- For the others: how far the value was above or below the money put in.
  gain_minor bigint not null default 0
    check (gain_minor between -9007199254740991 and 9007199254740991),
  primary key (user_id, id),
  unique (user_id, investment_id, date),
  foreign key (user_id, investment_id) references public.investments (user_id, id) on delete cascade
);

alter table public.investment_values enable row level security;
create policy "Own rows only" on public.investment_values for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.investment_values from anon, authenticated;
grant select, insert, update, delete on public.investment_values to authenticated;

-- Writes down the price or value whenever an investment is saved, however that happens. One a day is
-- kept, the last. Going back to an earlier one, which is what Undo does, drops the later ones.
create function public.keep_investment_value()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and new.valued_on is distinct from old.valued_on then
    delete from public.investment_values
    where user_id = new.user_id and investment_id = new.id
      and (new.valued_on is null or date > new.valued_on);
  end if;
  if new.valued_on is not null
    and (new.unit_price is not null or new.kind not in ('unit_trust', 'stock'))
  then
    insert into public.investment_values (user_id, id, investment_id, date, unit_price, gain_minor)
    values (new.user_id, new.id || ':' || to_char(new.valued_on, 'YYYY-MM-DD'), new.id, new.valued_on,
      new.unit_price, new.gain_minor)
    on conflict (user_id, investment_id, date)
      do update set unit_price = excluded.unit_price, gain_minor = excluded.gain_minor;
  end if;
  return null;
end;
$$;

revoke execute on function public.keep_investment_value() from public, anon, authenticated;

create trigger keep_investment_value
  after insert or update of unit_price, gain_minor, valued_on on public.investments
  for each row execute function public.keep_investment_value();

-- What is known today is the first one of each.
insert into public.investment_values (user_id, id, investment_id, date, unit_price, gain_minor)
select user_id, id || ':' || to_char(valued_on, 'YYYY-MM-DD'), id, valued_on, unit_price, gain_minor
from public.investments
where valued_on is not null and (unit_price is not null or kind not in ('unit_trust', 'stock'));

/* ---------- Goals that follow what is in an account or investment ---------- */

alter table public.goals
  add column investment_id text,
  -- The goal counts everything in its account or investment, instead of a typed amount.
  add column follows_balance boolean not null default false,
  add foreign key (user_id, investment_id) references public.investments (user_id, id),
  add constraint goals_place_shape check (
    not (account_id is not null and investment_id is not null)
    and (investment_id is null or follows_balance)
    and (not follows_balance or account_id is not null or investment_id is not null)
  );

/* ---------- Restoring a backup ---------- */

-- Same as before, plus the prices and values over time and what a goal follows.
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
  delete from public.institutions where user_id = me;

  insert into public.institutions (id, name, note, created_at, updated_at)
  select id, name, note, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'institutions', '[]')) as r (
    id text, name text, note text, created_at timestamptz, updated_at timestamptz);

  insert into public.accounts
    (id, name, type, color, opening_balance_minor, note, archived, institution_id, created_at, updated_at)
  select id, name, type, color, opening_balance_minor, note, coalesce(archived, false),
    institution_id, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'accounts', '[]')) as r (
    id text, name text, type text, color text, opening_balance_minor bigint, note text,
    archived boolean, institution_id text, created_at timestamptz, updated_at timestamptz);

  insert into public.people (id, name, opening_balance_minor, note, created_at, updated_at)
  select id, name, opening_balance_minor, note, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'people', '[]')) as r (
    id text, name text, opening_balance_minor bigint, note text,
    created_at timestamptz, updated_at timestamptz);

  insert into public.investments
    (id, name, kind, opening_units, opening_cost_minor, unit_price, gain_minor, valued_on, note,
     institution_id, interest_rate_bps, term_value, term_unit, start_date, maturity_date,
     interest_method, interest_payout, interest_tax_bps, interest_paid_to, reminder_days_before,
     renewal_mode, maturity_account_id, created_at, updated_at)
  select id, name, kind, coalesce(opening_units, 0), coalesce(opening_cost_minor, 0), unit_price,
    coalesce(gain_minor, 0), valued_on, note,
    institution_id, interest_rate_bps, term_value, term_unit, start_date, maturity_date,
    interest_method, interest_payout, interest_tax_bps, interest_paid_to, reminder_days_before,
    renewal_mode, maturity_account_id, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'investments', '[]')) as r (
    id text, name text, kind text, opening_units bigint, opening_cost_minor bigint,
    unit_price bigint, gain_minor bigint, valued_on date, note text,
    institution_id text, interest_rate_bps integer, term_value integer, term_unit text,
    start_date date, maturity_date date, interest_method text, interest_payout text,
    interest_tax_bps integer, interest_paid_to date, reminder_days_before integer,
    renewal_mode text, maturity_account_id text,
    created_at timestamptz, updated_at timestamptz);

  -- Adding the investments above has already written down their latest prices.
  insert into public.investment_values (id, investment_id, date, unit_price, gain_minor)
  select id, investment_id, date, unit_price, coalesce(gain_minor, 0)
  from jsonb_to_recordset(coalesce(p_data -> 'investment_values', '[]')) as r (
    id text, investment_id text, date date, unit_price bigint, gain_minor bigint)
  on conflict do nothing;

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
    (id, name, target_minor, saved_minor, target_date, account_id, investment_id, follows_balance,
     note, created_at, updated_at)
  select id, name, target_minor, saved_minor, target_date, account_id, investment_id,
    coalesce(follows_balance, false), note, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'goals', '[]')) as r (
    id text, name text, target_minor bigint, saved_minor bigint, target_date date, account_id text,
    investment_id text, follows_balance boolean, note text, created_at timestamptz,
    updated_at timestamptz);
end;
$$;
