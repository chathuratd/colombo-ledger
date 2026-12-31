# Colombo Ledger

A personal money tracker for phones and computers: accounts, budgets, bills, money owed, goals,
investments, reports, reminders and voice entry. Data is kept in your own [Supabase](https://supabase.com) project.

## Run locally

**You need:** Node.js 22.18 or newer, and a Supabase project.

1. Install dependencies:

   ```
   npm install
   ```

2. Copy `.env.example` to `.env.local` and fill it in. Git ignores `.env.local`.

   | Name | What it is | Secret? |
   | --- | --- | --- |
   | `VITE_SUPABASE_URL` | Your project's URL, `https://<project-ref>.supabase.co` | No |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | Your project's publishable key | No |
   | `GEMINI_API_KEY` | Needed for voice entry only | **Yes** |
   | `SUPABASE_SECRET_KEY`, `REMINDER_PRIVATE_KEY`, `CRON_SECRET` | Needed for [reminders](#reminders) only | **Yes** |
   | `GEMINI_TRANSCRIBE_MODEL`, `GEMINI_TEXT_MODEL` | Optional, to use other Gemini models | No |
   | `SUPABASE_DB_PASSWORD` | Optional, for the Supabase CLI only. The app never reads it | **Yes** |

   Anything that starts with `VITE_` ends up in the browser, so never give a secret a name like that,
   and never put the `service_role` or secret key in one of those.

3. Create the tables. See [Database](#database).

4. Start the app, then open http://localhost:3000:

   ```
   npm run dev
   ```

Restart the app after changing `.env.local`. `npm run build` copies the two `VITE_` values into the
build, so set them before building.

## Put it online

The project is set up for both Vercel ([`vercel.json`](vercel.json)) and Netlify
([`netlify.toml`](netlify.toml)). Both read the build settings from those files, so leave the build
settings on their site as they are.

1. Run the SQL files first. See [Database](#database).
2. Create the project: import it from GitHub, GitLab or Bitbucket on the host's site, or run
   `npx vercel link` or `npx netlify-cli init` in this folder.
3. Add `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` and `GEMINI_API_KEY` to the project's
   environment variables. Mark only `GEMINI_API_KEY` as secret: the other two are meant to be in the
   browser, and Netlify stops a build that contains a value marked secret. Don't add
   `SUPABASE_DB_PASSWORD`.
4. Deploy from the host's site, or with `npx vercel --prod` or `npx netlify-cli deploy --build --prod`.
   The two `VITE_` values are built into the site, so every change to them needs a new deploy.
5. In Supabase, under Authentication, URL Configuration, set the Site URL to the site's address and add
   that address to the redirect URLs, along with `http://localhost:3000` if you still run it locally.
6. To get notifications for what is due, set up [reminders](#reminders). Everything else works without them.

Anyone who can open the site can try to sign up, and everyone signed in uses your Gemini key. If the
ledger is only for you, create your account and then turn off new sign-ups in Supabase under
Authentication.

| File | What it's for |
| --- | --- |
| `server/voice.ts` | Voice entry. The same code runs everywhere |
| `api/voice/parse.ts` | Runs it on Vercel |
| `netlify/functions/voice-parse.ts` | Runs it on Netlify |
| `server/reminders.ts` | Reminders. The same code runs everywhere |
| `api/reminders/` | Runs them on Vercel. `vercel.json` sets the times of the two daily checks |
| `netlify/functions/reminders*.ts` | Runs them on Netlify, and sets the times there |
| `server.ts` | Runs the whole app on your computer, or on a host that keeps a Node server running (`npm run build`, then `npm start` with `NODE_ENV=production`) |

## Database

The schema lives in SQL files in [`supabase/migrations`](supabase/migrations). Every table has row-level
security, so each user sees only their own rows. Amounts are `bigint` minor units (LKR 1,250.50 is
`125050`).

Create the tables in **one** of these ways:

- **In the browser:** open the SQL Editor in your Supabase project, then paste in and run each migration
  file once, oldest first:
  1. `20261228170000_create_ledger.sql` creates the tables.
  2. `20261228220000_owed_archive_merge.sql` adds money owed, archived accounts and merging categories.
  3. `20261229090000_investments.sql` adds investments, such as unit trusts, shares and fixed deposits.
  4. `20261230013000_institutions_and_fd_details.sql` adds banks and companies, and the terms of a fixed
     deposit.
  5. `20261230160000_deposit_interest_and_shared_institutions.sql` adds tax on interest and confirming it,
     and keeps every bank and company in one list.
  6. `20261231090000_worth_over_time_and_following_goals.sql` keeps the prices you enter over time, and lets
     a goal follow an account or an investment.
  7. `20261231150000_reminders.sql` remembers which devices want reminders. The app works without it, except
     for reminders.
  8. `20261231200000_reminder_choices.sql` remembers what each person wants reminders about, and when.
     Without it, everyone who turned them on gets everything in the morning.
  9. `20261231230000_two_step_sign_in.sql` lets people protect their ledger with two-step sign-in. It needs
     all the files above. Without it, Settings doesn't offer two-step sign-in.
  10. `20270101090000_cards_and_loans.sql` adds card limits, statements, installments and loans. It needs all
      the files above.
- **With the Supabase CLI**, which reads `SUPABASE_DB_PASSWORD` from your terminal's environment:

  ```
  supabase init
  supabase login
  supabase link --project-ref <project-ref>
  supabase db push --remote
  ```

The CLI doesn't know about SQL you ran in the SQL Editor, and would try to run it again.

If the app says your database needs an update, run the files you haven't run yet. Running them doesn't
remove anything from your ledger.

To change the schema later, add a new file with a later timestamp. Don't edit one that has already run.

## Investments

An investment is either counted in units (unit trusts, shares) or by its value (fixed deposits and the
rest). Units and unit prices are kept with four decimals, as whole numbers in `bigint` columns.

- **Opening balance:** what you held before you started here. It doesn't touch your accounts.
- **Buying and selling:** moves money between an account and an investment, and isn't counted as
  spending or income. Dividends and interest are income.
- **Prices:** you enter them yourself. Nothing is looked up online.
- **Average price:** everything paid for the units you still hold, divided by those units. Each purchase
  changes it, and selling doesn't.
- **Gain:** what it's worth now, less the average cost of what you still hold.
- **Total worth:** Reports adds your net balance and investments together at the end of each month, and takes off
  loans and later installments. It uses the latest price known by then: the ones you entered, and the ones you
  paid. Months before the first known price use that one.

## Fixed deposits

A deposit can have a yearly rate, a tax rate, a start and a maturity date, and a way its interest is paid:
at maturity, or added or paid out every month, quarter or year.

- **Interest is an estimate until you confirm it.** It's worked out on a 365-day year, after tax, and isn't
  in any total before that. When interest is due or a deposit matures, Home asks for the bank's figure.
- **Nothing renews by itself.** Renewing starts a new term from the day the last one ended, and either keeps
  the interest in the deposit or pays it into an account. Closing pays everything into an account.
- Each confirmation is saved in one step by `save_deposit_step`, which refuses if the deposit has already
  moved on, so the same interest can't be recorded twice.

## Goals

A goal's saved amount is either typed in, or follows an account or an investment and then always matches
what is in it. Nothing else can be kept in an account that a goal follows, so money isn't counted twice.

## Low balances

Spending, moving or investing more than an account has shows a warning, also in voice entry. It never stops
you from saving, because an entry may be older than the money that came in. A card gets one when it would go
over its limit, if you entered it.

## Cards and installments

Cards are listed and counted apart from accounts, because they hold what you owe, not money you have. Behind
the scenes a card is still an account, so entries can be made on it.

A card can have a limit, the day its statement is made and the day it is due. All of it is optional.

- **Due now** is what was on the last statement, less what has been paid since. If the bank asks for another
  amount, correct it on the card. The correction counts until the next statement.
- **Installments:** the purchase counts as spending in full on the day it was made. The plan only decides how
  much of it each statement asks for. All of it takes up the limit until it is paid. A fee, or interest above
  the price, is its own entry on the card.
- **Net balance** takes off what is owed on cards now. An installment is taken off once it is on a statement,
  or once its day has come on a card without a statement day. The ones after that are shown apart, and total
  worth takes them off with the loans.
- **Safe to spend** takes off what is due now, and not newer purchases or later installments. A card without
  its two days has no due date, so everything owed on it now counts, and its installments up to month's end.
- Interest on an unpaid balance isn't worked out, because every bank does it differently. Enter it yourself.

## Loans and leases

A loan is an account that holds what you still owe, so it lowers your total worth. Paying one moves money
from an account to the loan. The part that was interest is spending, and is worked out from the yearly rate
until you enter the bank's figure. Nothing else can be bought from a loan.

## Banks and companies

One list holds every bank, broker and fund company. Each has a page with its accounts, cards, deposits and
investments, and what they add up to. Open it from Home, or from the side menu on a computer. A bank can be
deleted once nothing uses it.

## Reminders

A phone or computer can show a notification, also while the app is closed, when a bill, a card or loan
payment or a fixed deposit is due, or a budget is nearly used or has been passed. Each device is turned on under Settings, on the device
itself. What to be reminded of, and whether in the morning or the evening, is chosen there too and counts
for all of a person's devices. Settings also lists what is coming up.

To set them up on the host:

1. Run `20261231150000_reminders.sql` and `20261231200000_reminder_choices.sql`. See [Database](#database).
2. Run `npm run reminder-keys` once. It prints `REMINDER_PRIVATE_KEY` and `CRON_SECRET`.
3. In Supabase, under Project Settings, API Keys, make a secret key for this alone. That is
   `SUPABASE_SECRET_KEY`. It can read every ledger in the project, so treat it like a password.
4. Add all three to the host's environment variables, marked as secret, and deploy again.

How they work:

- **Twice a day**, at 2:00 and 14:00 UTC (7:30 in the morning and evening in Sri Lanka), the host starts a
  check for the people who chose that time, so each person hears once a day at most. Vercel's free plan may
  start it up to an hour later. To change a time, edit `SEND_HOUR_UTC` in `src/lib/reminders.ts`, then
  `vercel.json` and `netlify/functions/`. A test checks that they match.
- **Bills** are mentioned from the reminder day set on the bill, again on the day itself, and once when late.
  **Deposits** are mentioned before they mature and when there is interest to confirm. **Budgets** are
  mentioned once a month when 80% is used, and once when passed. Everything new on one day comes as one notification.
- **Amounts are never in them**, because a phone shows notifications while it is locked. Names are.
- They go through the browser maker's own service, such as Google's for Chrome, sealed so that only the
  device can read them. The app never sends to any other address.
- Signing out turns them off on that device. iPhones and iPads need the app on the home screen first.
- New keys from `npm run reminder-keys` stop the reminders on every device until each turns them on again.

`npm run dev` can turn reminders on and send a test once the same settings are in `.env.local`, but nothing
starts the daily checks there.

## On a phone

- Install it from the browser's menu (**Install app**, or **Add to Home Screen** on an iPhone). On Android,
  holding its icon then offers **Add expense** and **Voice entry**. They open `/#/add` and `/#/voice`, set in
  `public/manifest.webmanifest`. An app that is already installed picks up changes there after a day or so.
- Without a connection it shows a page of its own (`public/offline.html`). Nothing from the ledger is kept
  on the device.
- **Appearance** is chosen on each device. **Automatic** follows the device's own setting.
- What History is filtered by is in its address, so it survives a reload and can be bookmarked.

## Email sign-in

People sign up with an email address and a password. In Supabase, under Authentication:

- **URL Configuration:** set the Site URL to where the app runs, such as `http://localhost:3000`, and add
  every other address you use to the redirect URLs. Confirmation and password-reset links go there.
- **Emails:** Supabase's built-in email is for testing. It only writes to members of your project's team,
  and only a couple of times an hour. Set up custom SMTP before anyone else signs up.

## Security

- **Row-level security** on every table lets each person reach only their own rows. Nobody can read anything
  without signing in.
- **Two-step sign-in** is turned on in Settings, under Security. After the password it asks for a code from
  an authenticator app. The database checks it too, so a password alone opens nothing.
- **Signing out other devices** is in the same place, for a lost phone. A device that has the app open can
  keep it open until its sign-in runs out, within an hour.
- **New passwords** need 12 characters. Supabase has its own minimum under Authentication, Sign In /
  Providers, Email, so set that to 12 as well.
- **The browser** only runs this site's own code, and only connects to this site, its Supabase project and
  Google Fonts. The list is in [`vite.config.ts`](vite.config.ts).
- **`npm run dev`** only answers this computer. To open it from your phone on the same Wi-Fi, set `HOST` to
  `0.0.0.0`, and only on a network you trust.

**If someone loses their authenticator app,** run this in the Supabase SQL Editor with their email address.
Their password alone then works again, until they turn two-step sign-in back on:

```sql
delete from auth.mfa_factors
where user_id = (select id from auth.users where email = 'name@example.com');
```

Whoever can sign in to the Supabase project can read everything in it, so protect that account at least as
well as the app: its own two-step sign-in matters most.

## Voice entry

Voice entry needs `GEMINI_API_KEY`, and only works for people who are signed in. The server checks the
sign-in with Supabase before it sends anything to Gemini. A recording stops by itself after three
minutes, because web hosts limit the size of uploads.

It also takes investments: what you already hold, what you bought or sold, dividends and interest, and
today's price or value. The app does the sums itself, so Gemini never works out an amount.

A fixed deposit can be said in one sentence, with its bank, rate, tax and term, and so can a new account
with its bank. Banks that aren't in the list yet are marked as new, and added when you approve.

## Checks

```
npm run lint
npx tsx --test src/lib/*.test.ts
```
