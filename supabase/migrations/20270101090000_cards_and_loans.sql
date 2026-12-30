-- Credit cards with a limit, a statement and installments; loans and leases; reminders to pay both.
--
-- Run this after every older file. It only adds: what is already in the ledger stays as it is.

-- A loan is an account that is below zero by what is still owed.
alter table public.accounts drop constraint accounts_type_check;
alter table public.accounts
  add constraint accounts_type_check check (type in ('cash', 'bank', 'card', 'wallet', 'loan')),
  -- Cards. The statement is made on one day of the month, and is to be paid by the other.
  add column credit_limit_minor bigint
    check (credit_limit_minor between 1 and 9007199254740991),
  add column statement_day smallint check (statement_day between 1 and 31),
  -- What the bank's statement of that date really said, when it isn't what the app worked out.
  add column statement_date date,
  add column statement_minor bigint check (statement_minor between 0 and 9007199254740991),
  -- Loans.
  add column payment_minor bigint check (payment_minor between 1 and 9007199254740991),
  add column interest_rate_bps integer check (interest_rate_bps between 1 and 10000),
  add column next_due_date date,
  add column final_due_date date,
  -- Both.
  add column due_day smallint check (due_day between 1 and 31),
  add column reminder_days_before integer check (reminder_days_before between 0 and 60),
  add constraint accounts_card_details check (
    type = 'card'
    or (credit_limit_minor is null and statement_day is null and statement_date is null
      and statement_minor is null)),
  add constraint accounts_loan_details check (
    type = 'loan'
    or (payment_minor is null and interest_rate_bps is null and next_due_date is null
      and final_due_date is null)),
  add constraint accounts_credit_details check (
    type in ('card', 'loan') or (due_day is null and reminder_days_before is null)),
  add constraint accounts_statement_days check (
    type <> 'card' or (statement_day is null) = (due_day is null)),
  add constraint accounts_statement_correction check (
    (statement_date is null) = (statement_minor is null)),
  add constraint accounts_last_payment check (
    next_due_date is null or final_due_date is null or final_due_date >= next_due_date);

-- A purchase the bank lets someone pay month by month. The card already owes all of it; the plan says
-- which part of that is on which statement.
create table public.installment_plans (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  account_id text not null,
  -- The purchase. Empty for a plan that was already running when it was added.
  transaction_id text,
  name text not null check (btrim(name) <> ''),
  amount_minor bigint not null check (amount_minor between 1 and 9007199254740991),
  -- What all the payments add up to. Anything above the amount is interest.
  total_minor bigint not null check (total_minor between 1 and 9007199254740991),
  months integer not null check (months between 2 and 120),
  -- The first payment. The others are a month apart.
  first_date date not null,
  -- Paid off early: from this day on, everything that was left is due.
  ended_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  unique (user_id, transaction_id),
  check (total_minor >= amount_minor),
  foreign key (user_id, account_id) references public.accounts (user_id, id),
  foreign key (user_id, transaction_id) references public.transactions (user_id, id)
    on delete set null (transaction_id)
);

create index installment_plans_account on public.installment_plans (user_id, account_id);

alter table public.installment_plans enable row level security;
create policy "Own rows only" on public.installment_plans for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Second step" on public.installment_plans as restrictive for all to authenticated
  using ((select public.passed_second_step())) with check ((select public.passed_second_step()));
revoke all on public.installment_plans from anon, authenticated;
grant select, insert, update, delete on public.installment_plans to authenticated;

-- A plan together with the entries that go with it, such as its interest and fee, or neither.
-- p_before is the plan that is being changed or removed. p_plan is what it becomes, or null.
-- p_opening_change moves the card's opening balance, for a plan that was already running.
create function public.save_installment_plan(
  p_account_id text, p_before text, p_plan jsonb, p_opening_change bigint, p_add jsonb,
  p_remove jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if p_before is not null then
    delete from public.installment_plans
    where user_id = me and id = p_before and account_id = p_account_id;
    if not found then
      raise exception 'These installments were already changed on another device.';
    end if;
  end if;

  update public.accounts
  set opening_balance_minor = opening_balance_minor + coalesce(p_opening_change, 0), updated_at = now()
  where user_id = me and id = p_account_id and type = 'card';
  if not found then
    raise exception 'This card was already changed on another device.';
  end if;

  delete from public.transactions
  where user_id = me and id in (select jsonb_array_elements_text(coalesce(p_remove, '[]')));

  insert into public.transactions
    (id, type, amount_minor, account_id, category_id, date, note, source, created_at, updated_at)
  select id, type, amount_minor, account_id, category_id, date, note, source, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_add, '[]')) as r (
    id text, type text, amount_minor bigint, account_id text, category_id text, date date, note text,
    source text, created_at timestamptz, updated_at timestamptz);

  if jsonb_typeof(p_plan) = 'object' then
    insert into public.installment_plans
      (id, account_id, transaction_id, name, amount_minor, total_minor, months, first_date, ended_on,
       created_at, updated_at)
    select id, p_account_id, transaction_id, name, amount_minor, total_minor, months, first_date,
      ended_on, created_at, updated_at
    from jsonb_to_record(p_plan) as r (
      id text, transaction_id text, name text, amount_minor bigint, total_minor bigint,
      months integer, first_date date, ended_on date, created_at timestamptz,
      updated_at timestamptz);
  end if;
end;
$$;

revoke execute on function public.save_installment_plan(text, text, jsonb, bigint, jsonb, jsonb)
  from public, anon;
grant execute on function public.save_installment_plan(text, text, jsonb, bigint, jsonb, jsonb)
  to authenticated;

-- One payment on a loan: its entries, and the date of the next one. It only works from the date the
-- app was looking at, so the same payment can't be saved from two devices.
create function public.save_loan_payment(
  p_account_id text, p_from date, p_to date, p_add jsonb, p_remove jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  update public.accounts
  set next_due_date = p_to, updated_at = now()
  where user_id = me and id = p_account_id and type = 'loan'
    and next_due_date is not distinct from p_from;
  if not found then
    raise exception 'This loan was already updated or changed on another device.';
  end if;

  delete from public.transactions
  where user_id = me and id in (select jsonb_array_elements_text(coalesce(p_remove, '[]')));

  insert into public.transactions
    (id, type, amount_minor, account_id, to_account_id, category_id, date, note, source,
     created_at, updated_at)
  select id, type, amount_minor, account_id, to_account_id, category_id, date, note, source,
    created_at, updated_at
  from jsonb_to_recordset(coalesce(p_add, '[]')) as r (
    id text, type text, amount_minor bigint, account_id text, to_account_id text, category_id text,
    date date, note text, source text, created_at timestamptz, updated_at timestamptz);
end;
$$;

revoke execute on function public.save_loan_payment(text, date, date, jsonb, jsonb) from public, anon;
grant execute on function public.save_loan_payment(text, date, date, jsonb, jsonb) to authenticated;

-- Restoring a backup, now with cards, loans and installments.
create or replace function public.replace_ledger(p_data jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  delete from public.installment_plans where user_id = me;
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
    (id, name, type, color, opening_balance_minor, note, archived, institution_id,
     credit_limit_minor, statement_day, due_day, statement_date, statement_minor,
     payment_minor, interest_rate_bps, next_due_date, final_due_date, reminder_days_before,
     created_at, updated_at)
  select id, name, type, color, opening_balance_minor, note, coalesce(archived, false),
    institution_id, credit_limit_minor, statement_day, due_day, statement_date, statement_minor,
    payment_minor, interest_rate_bps, next_due_date, final_due_date, reminder_days_before,
    created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'accounts', '[]')) as r (
    id text, name text, type text, color text, opening_balance_minor bigint, note text,
    archived boolean, institution_id text, credit_limit_minor bigint, statement_day smallint,
    due_day smallint, statement_date date, statement_minor bigint, payment_minor bigint,
    interest_rate_bps integer, next_due_date date, final_due_date date,
    reminder_days_before integer, created_at timestamptz, updated_at timestamptz);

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

  insert into public.installment_plans
    (id, account_id, transaction_id, name, amount_minor, total_minor, months, first_date, ended_on,
     created_at, updated_at)
  select id, account_id, transaction_id, name, amount_minor, total_minor, months, first_date,
    ended_on, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'installment_plans', '[]')) as r (
    id text, account_id text, transaction_id text, name text, amount_minor bigint,
    total_minor bigint, months integer, first_date date, ended_on date,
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

-- Reminders about cards and loans have their own switch.
alter table public.reminder_choices add column cards boolean not null default true;

-- What the daily check reads, now with what cards and loans need.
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
    -- Only what has a date to be paid by.
    'accounts', (
      select coalesce(jsonb_agg(to_jsonb(a)), '[]')
      from public.accounts a
      where a.user_id = person.user_id and not a.archived
        and (a.statement_day is not null or a.next_due_date is not null)),
    'installment_plans', (
      select coalesce(jsonb_agg(to_jsonb(p)), '[]')
      from public.installment_plans p
      join public.accounts a on a.user_id = p.user_id and a.id = p.account_id
      where p.user_id = person.user_id and not a.archived and a.statement_day is not null),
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
          -- What is owed on a card comes from everything that ever happened on it.
          or exists (
            select 1 from public.accounts a
            where a.user_id = person.user_id and not a.archived and a.statement_day is not null
              and a.id in (t.account_id, t.to_account_id))
        ))
  )), '[]')
  from (select distinct user_id from public.reminder_devices) person;
$$;

revoke execute on function public.reminder_data() from public, anon, authenticated;
grant execute on function public.reminder_data() to service_role;
