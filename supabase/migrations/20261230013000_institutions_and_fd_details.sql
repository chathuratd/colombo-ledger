-- Colombo Ledger, fourth update. Run it once, after 20261229090000_investments.sql.
-- It only adds to what is there: no entry, account, budget, bill, or investment is removed.
--
-- * Institutions: parent entities for grouping bank accounts, cards, and fixed deposits ('bank'),
--   and separately for unit trusts, shares, and other investments ('investment', e.g. CAL, NDB Wealth).
-- * Fixed deposit details on investments: interest rate (basis points), term, start/maturity dates,
--   simple vs. compound calculation, interest payout frequency, maturity reminder, renewal mode,
--   and optional payout account.

/* ---------- Institutions ---------- */

create table public.institutions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (btrim(name) <> ''),
  kind text not null check (kind in ('bank', 'investment')),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

alter table public.institutions enable row level security;
create policy "Own rows only" on public.institutions for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.institutions from anon, authenticated;
grant select, insert, update, delete on public.institutions to authenticated;

/* ---------- Accounts link to bank institutions ---------- */

alter table public.accounts
  add column institution_id text,
  add foreign key (user_id, institution_id) references public.institutions (user_id, id),
  add constraint accounts_institution_shape check (
    type in ('bank', 'card') or institution_id is null
  );

/* ---------- Investments link to institutions + FD tracking fields ---------- */

alter table public.investments
  add column institution_id text,
  add column interest_rate_bps integer check (interest_rate_bps between 0 and 100000),
  add column term_value integer check (term_value between 1 and 36500),
  add column term_unit text check (term_unit in ('days', 'months', 'years')),
  add column start_date date,
  add column maturity_date date,
  add column interest_method text check (interest_method in ('simple', 'compound')),
  add column interest_payout text check (interest_payout in ('at_maturity', 'monthly', 'quarterly', 'annually')),
  add column reminder_days_before integer check (reminder_days_before between 0 and 366),
  add column renewal_mode text check (renewal_mode in ('manual', 'auto_principal', 'auto_principal_interest')),
  add column maturity_account_id text,
  add foreign key (user_id, institution_id) references public.institutions (user_id, id),
  add foreign key (user_id, maturity_account_id) references public.accounts (user_id, id),
  add constraint investments_fd_shape check (
    case when kind = 'fixed_deposit' then
      (term_value is null) = (term_unit is null)
      and (start_date is null or maturity_date is null or maturity_date >= start_date)
    else
      interest_rate_bps is null
      and term_value is null
      and term_unit is null
      and start_date is null
      and maturity_date is null
      and interest_method is null
      and interest_payout is null
      and reminder_days_before is null
      and renewal_mode is null
      and maturity_account_id is null
    end
  );

/* ---------- Functions ---------- */

-- Same as before, plus institutions, accounts.institution_id, and FD fields on investments.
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

  insert into public.institutions (id, name, kind, note, created_at, updated_at)
  select id, name, kind, note, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'institutions', '[]')) as r (
    id text, name text, kind text, note text, created_at timestamptz, updated_at timestamptz);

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
     interest_method, interest_payout, reminder_days_before, renewal_mode, maturity_account_id,
     created_at, updated_at)
  select id, name, kind, coalesce(opening_units, 0), coalesce(opening_cost_minor, 0), unit_price,
    coalesce(gain_minor, 0), valued_on, note,
    institution_id, interest_rate_bps, term_value, term_unit, start_date, maturity_date,
    interest_method, interest_payout, reminder_days_before, renewal_mode, maturity_account_id,
    created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'investments', '[]')) as r (
    id text, name text, kind text, opening_units bigint, opening_cost_minor bigint,
    unit_price bigint, gain_minor bigint, valued_on date, note text,
    institution_id text, interest_rate_bps integer, term_value integer, term_unit text,
    start_date date, maturity_date date, interest_method text, interest_payout text,
    reminder_days_before integer, renewal_mode text, maturity_account_id text,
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
