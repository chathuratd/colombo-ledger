-- Colombo Ledger, fifth update. Run it once, after 20261230013000_institutions_and_fd_details.sql.
-- No entry, account, investment, budget or bill is removed. If the same bank or company is in both of
-- the old lists, the two are joined, and what they hold moves with them.
--
-- * Institutions: one shared list. A bank or company can hold accounts, cards, wallets, deposits, unit
--   trusts and shares, so an institution no longer has a kind.
-- * Fixed deposits: the tax taken off the interest, and the day interest was last dealt with.
-- * Confirming interest, a renewal or a closed deposit saves the deposit and its entries together.

/* ---------- One list of institutions ---------- */

-- Names in both lists are joined into the one that was added first.
update public.accounts a set institution_id = t.keep_id
from (
  select user_id, id,
    first_value(id) over (partition by user_id, lower(btrim(name)) order by created_at, id) as keep_id
  from public.institutions
) t
where a.user_id = t.user_id and a.institution_id = t.id and t.id <> t.keep_id;

update public.investments i set institution_id = t.keep_id
from (
  select user_id, id,
    first_value(id) over (partition by user_id, lower(btrim(name)) order by created_at, id) as keep_id
  from public.institutions
) t
where i.user_id = t.user_id and i.institution_id = t.id and t.id <> t.keep_id;

delete from public.institutions i
using (
  select user_id, id,
    first_value(id) over (partition by user_id, lower(btrim(name)) order by created_at, id) as keep_id
  from public.institutions
) t
where i.user_id = t.user_id and i.id = t.id and t.id <> t.keep_id;

-- Kept, with a default, so an older copy of the app still works until it is replaced.
alter table public.institutions alter column kind set default 'bank';
comment on column public.institutions.kind is 'No longer used: one list holds every institution.';

alter table public.accounts
  drop constraint accounts_institution_shape,
  add constraint accounts_institution_shape check (type <> 'cash' or institution_id is null);

/* ---------- Tax and settled interest ---------- */

alter table public.investments
  -- Taken off the interest before it is paid, in basis points, so 10% is 1000.
  add column interest_tax_bps integer check (interest_tax_bps between 0 and 10000),
  -- Interest up to this day was recorded, or marked as recorded. Empty until the first time.
  add column interest_paid_to date,
  add constraint investments_interest_shape check (
    kind = 'fixed_deposit' or (interest_tax_bps is null and interest_paid_to is null)
  );

/* ---------- Functions ---------- */

-- Moves a deposit on after interest, a renewal or closing, and adds or removes the entries that go
-- with it, all together. Also used to undo that. The two dates say what the deposit looked like
-- before, so it fails if another device got there first.
create function public.save_deposit_step(
  p_investment jsonb, p_maturity_date date, p_interest_paid_to date, p_add jsonb, p_remove jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  update public.investments i
  set gain_minor = r.gain_minor,
      valued_on = r.valued_on,
      interest_rate_bps = r.interest_rate_bps,
      term_value = r.term_value,
      term_unit = r.term_unit,
      start_date = r.start_date,
      maturity_date = r.maturity_date,
      interest_paid_to = r.interest_paid_to,
      updated_at = now()
  from jsonb_to_record(p_investment) as r (
    id text, gain_minor bigint, valued_on date, interest_rate_bps integer, term_value integer,
    term_unit text, start_date date, maturity_date date, interest_paid_to date)
  where i.user_id = me and i.id = r.id and i.kind = 'fixed_deposit'
    and i.maturity_date is not distinct from p_maturity_date
    and i.interest_paid_to is not distinct from p_interest_paid_to;
  if not found then
    raise exception 'This deposit was already updated or changed on another device.';
  end if;

  delete from public.transactions
  where user_id = me and id in (select jsonb_array_elements_text(coalesce(p_remove, '[]')));

  insert into public.transactions
    (id, type, amount_minor, account_id, category_id, investment_id, date, note, source,
     created_at, updated_at)
  select id, type, amount_minor, account_id, category_id, investment_id, date, note, source,
    created_at, updated_at
  from jsonb_to_recordset(coalesce(p_add, '[]')) as r (
    id text, type text, amount_minor bigint, account_id text, category_id text, investment_id text,
    date date, note text, source text, created_at timestamptz, updated_at timestamptz);
end;
$$;

revoke execute on function public.save_deposit_step(jsonb, date, date, jsonb, jsonb) from public, anon;
grant execute on function public.save_deposit_step(jsonb, date, date, jsonb, jsonb) to authenticated;

-- Same as before, without the institutions' kind and with the two new columns on investments.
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
