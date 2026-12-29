-- Colombo Ledger: six tables, each private to the signed-in user.
--
-- * Money is bigint minor units (LKR 1,250.50 = 125050). Amounts stay within 2^53 - 1, the largest
--   whole number JavaScript reads back exactly.
-- * Ids are text made by the app, so backups keep their ids. Keys are (user_id, id), so two users can
--   both own "cat-food", and a row can only point at rows of the same user.

create table public.accounts (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (btrim(name) <> ''),
  type text not null check (type in ('cash', 'bank', 'card', 'wallet')),
  -- A palette name, not a hex value, so the app can use a different shade in dark mode.
  color text not null
    check (color in ('blue', 'teal', 'olive', 'ochre', 'clay', 'rose', 'plum', 'violet')),
  opening_balance_minor bigint not null
    check (opening_balance_minor between -9007199254740991 and 9007199254740991),
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.categories (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (btrim(name) <> ''),
  kind text not null check (kind in ('expense', 'income')),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, id)
);

create table public.transactions (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  type text not null check (type in ('expense', 'income', 'transfer')),
  amount_minor bigint not null check (amount_minor between 1 and 9007199254740991),
  account_id text not null,
  to_account_id text,
  category_id text,
  date date not null,
  note text not null default '',
  source text not null default 'manual' check (source in ('manual', 'voice', 'import')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, account_id) references public.accounts (user_id, id),
  foreign key (user_id, to_account_id) references public.accounts (user_id, id),
  foreign key (user_id, category_id) references public.categories (user_id, id),
  constraint transactions_transfer_shape check (
    case when type = 'transfer'
      then to_account_id is not null and to_account_id <> account_id and category_id is null
      else to_account_id is null
    end
  )
);

create table public.budgets (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  category_id text not null,
  month text not null check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  limit_minor bigint not null check (limit_minor between 1 and 9007199254740991),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  constraint budgets_one_per_category_month unique (user_id, category_id, month),
  -- A budget means nothing without its category, so it goes with it.
  foreign key (user_id, category_id) references public.categories (user_id, id) on delete cascade
);

create table public.recurring_rules (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  title text not null check (btrim(title) <> ''),
  type text not null check (type in ('expense', 'income', 'transfer')),
  amount_minor bigint not null check (amount_minor between 1 and 9007199254740991),
  account_id text not null,
  to_account_id text,
  category_id text,
  frequency text not null check (frequency in ('weekly', 'monthly', 'yearly')),
  next_due_date date not null,
  reminder_days_before integer not null default 3 check (reminder_days_before between 0 and 366),
  active boolean not null default true,
  last_posted_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, account_id) references public.accounts (user_id, id),
  foreign key (user_id, to_account_id) references public.accounts (user_id, id),
  foreign key (user_id, category_id) references public.categories (user_id, id),
  constraint recurring_rules_transfer_shape check (
    case when type = 'transfer'
      then to_account_id is not null and to_account_id <> account_id and category_id is null
      else to_account_id is null
    end
  )
);

create table public.goals (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  name text not null check (btrim(name) <> ''),
  target_minor bigint not null check (target_minor between 1 and 9007199254740991),
  saved_minor bigint not null default 0 check (saved_minor between 0 and 9007199254740991),
  target_date date,
  account_id text,
  note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  foreign key (user_id, account_id) references public.accounts (user_id, id)
);

-- Row-level security: every read and write is limited to the signed-in user's own rows.

alter table public.accounts enable row level security;
alter table public.categories enable row level security;
alter table public.transactions enable row level security;
alter table public.budgets enable row level security;
alter table public.recurring_rules enable row level security;
alter table public.goals enable row level security;

create policy "Own rows only" on public.accounts for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own rows only" on public.categories for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own rows only" on public.transactions for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own rows only" on public.budgets for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own rows only" on public.recurring_rules for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own rows only" on public.goals for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- Nothing for visitors who are not signed in. Newer Supabase projects also need these explicit
-- grants before the API can see a table at all.

revoke all on public.accounts, public.categories, public.transactions, public.budgets,
  public.recurring_rules, public.goals from anon, authenticated;
grant select, insert, update, delete on public.accounts, public.categories, public.transactions,
  public.budgets, public.recurring_rules, public.goals to authenticated;

-- Changes that touch several rows and must all happen or not at all. They run as the caller
-- (security invoker), so row-level security applies inside them too.

-- Swaps the user's whole ledger for the given rows. Used by restore, sample data and "delete everything".
create function public.replace_ledger(p_data jsonb)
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
  delete from public.accounts where user_id = me;

  insert into public.accounts
    (id, name, type, color, opening_balance_minor, note, created_at, updated_at)
  select id, name, type, color, opening_balance_minor, note, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'accounts', '[]')) as r (
    id text, name text, type text, color text, opening_balance_minor bigint, note text,
    created_at timestamptz, updated_at timestamptz);

  insert into public.categories (id, name, kind, is_default, created_at)
  select id, name, kind, is_default, created_at
  from jsonb_to_recordset(coalesce(p_data -> 'categories', '[]')) as r (
    id text, name text, kind text, is_default boolean, created_at timestamptz);

  insert into public.transactions
    (id, type, amount_minor, account_id, to_account_id, category_id, date, note, source,
     created_at, updated_at)
  select id, type, amount_minor, account_id, to_account_id, category_id, date, note, source,
    created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'transactions', '[]')) as r (
    id text, type text, amount_minor bigint, account_id text, to_account_id text, category_id text,
    date date, note text, source text, created_at timestamptz, updated_at timestamptz);

  insert into public.budgets (id, category_id, month, limit_minor, created_at, updated_at)
  select id, category_id, month, limit_minor, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'budgets', '[]')) as r (
    id text, category_id text, month text, limit_minor bigint,
    created_at timestamptz, updated_at timestamptz);

  insert into public.recurring_rules
    (id, title, type, amount_minor, account_id, to_account_id, category_id, frequency,
     next_due_date, reminder_days_before, active, last_posted_date, created_at, updated_at)
  select id, title, type, amount_minor, account_id, to_account_id, category_id, frequency,
    next_due_date, reminder_days_before, active, last_posted_date, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'recurring_rules', '[]')) as r (
    id text, title text, type text, amount_minor bigint, account_id text, to_account_id text,
    category_id text, frequency text, next_due_date date, reminder_days_before integer,
    active boolean, last_posted_date date, created_at timestamptz, updated_at timestamptz);

  insert into public.goals
    (id, name, target_minor, saved_minor, target_date, account_id, note, created_at, updated_at)
  select id, name, target_minor, saved_minor, target_date, account_id, note, created_at, updated_at
  from jsonb_to_recordset(coalesce(p_data -> 'goals', '[]')) as r (
    id text, name text, target_minor bigint, saved_minor bigint, target_date date, account_id text,
    note text, created_at timestamptz, updated_at timestamptz);
end;
$$;

-- Adds the entry for a bill and moves the bill to its next date. The due-date check stops the same
-- bill from being recorded twice from two devices.
create function public.record_recurring(
  p_rule_id text, p_due_date date, p_next_due_date date, p_transaction jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.recurring_rules
  set next_due_date = p_next_due_date,
      last_posted_date = (p_transaction ->> 'date')::date,
      updated_at = now()
  where user_id = auth.uid() and id = p_rule_id and next_due_date = p_due_date;
  if not found then
    raise exception 'This bill was already recorded or changed on another device.';
  end if;

  insert into public.transactions
    (id, type, amount_minor, account_id, to_account_id, category_id, date, note, source,
     created_at, updated_at)
  select id, type, amount_minor, account_id, to_account_id, category_id, date, note, source,
    created_at, updated_at
  from jsonb_to_record(p_transaction) as r (
    id text, type text, amount_minor bigint, account_id text, to_account_id text, category_id text,
    date date, note text, source text, created_at timestamptz, updated_at timestamptz);
end;
$$;

-- Undo for record_recurring.
create function public.undo_record_recurring(
  p_rule_id text, p_transaction_id text, p_due_date date, p_last_posted_date date)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  delete from public.transactions where user_id = auth.uid() and id = p_transaction_id;
  update public.recurring_rules
  set next_due_date = p_due_date, last_posted_date = p_last_posted_date, updated_at = now()
  where user_id = auth.uid() and id = p_rule_id;
end;
$$;

revoke execute on function public.replace_ledger(jsonb) from public, anon;
revoke execute on function public.record_recurring(text, date, date, jsonb) from public, anon;
revoke execute on function public.undo_record_recurring(text, text, date, date) from public, anon;
grant execute on function public.replace_ledger(jsonb) to authenticated;
grant execute on function public.record_recurring(text, date, date, jsonb) to authenticated;
grant execute on function public.undo_record_recurring(text, text, date, date) to authenticated;
