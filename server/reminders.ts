import { createECDH, timingSafeEqual } from 'node:crypto';
import { generateRequestDetails } from 'web-push';
import {
  accountRow,
  budgetRow,
  categoryRow,
  installmentPlanRow,
  investmentRow,
  recurringRow,
  transactionRow,
  type AccountRow,
  type BudgetRow,
  type CategoryRow,
  type InstallmentPlanRow,
  type InvestmentRow,
  type RecurringRuleRow,
  type TransactionRow,
} from '../src/lib/ledgerRows.ts';
import { projectOrigin } from '../src/lib/projectUrl.ts';
import {
  findReminders,
  reminderChoicesRow,
  toNotification,
  type ReminderChoicesRow,
  type ReminderNotification,
  type SendAt,
} from '../src/lib/reminders.ts';
import { reply, setting } from './http.ts';

/**
 * Sends reminders to the phones and computers that asked for them. Like voice.ts, it runs the same on
 * Vercel (api/), Netlify (netlify/functions/) and server.ts.
 */

interface Device {
  endpoint: string;
  p256dh: string;
  auth: string;
  time_zone: string;
}

/** One person, as reminder_data returns them. */
interface PersonData {
  user_id: string;
  /** Null until they change one, and missing until the eighth SQL file has been run. */
  choices?: ReminderChoicesRow | null;
  /** The one used last comes first. */
  devices: Device[];
  recurring_rules: RecurringRuleRow[];
  investments: InvestmentRow[];
  /** Both missing until the tenth SQL file has been run. */
  accounts?: AccountRow[];
  installment_plans?: InstallmentPlanRow[];
  budgets: BudgetRow[];
  categories: CategoryRow[];
  transactions: TransactionRow[];
}

/** Notifications not delivered in this time, because the phone was off, are dropped. */
const KEEP_FOR_SECONDS = 20 * 60 * 60;
const MAX_DEVICES = 10;
const PEOPLE_AT_ONCE = 10;
/** What was sent longer ago than this is forgotten. */
const REMEMBER_FOR_DAYS = 400;

/** The companies behind the browsers. Nothing is ever sent to any other address. */
const PUSH_HOSTS = [
  'googleapis.com',
  'google.com',
  'push.services.mozilla.com',
  'push.apple.com',
  'notify.windows.com',
];

export function isPushAddress(endpoint: string): boolean {
  try {
    const { protocol, hostname, port } = new URL(endpoint);
    return (
      protocol === 'https:' &&
      port === '' &&
      PUSH_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`))
    );
  } catch {
    return false;
  }
}

/** The pair of keys that shows a notification is from this app. The public one follows from the private. */
function senderKeys(): { publicKey: string; privateKey: string } | null {
  const privateKey = setting('REMINDER_PRIVATE_KEY');
  if (!/^[\w-]{43}$/.test(privateKey)) return null;
  try {
    const curve = createECDH('prime256v1');
    curve.setPrivateKey(privateKey, 'base64url');
    return { publicKey: curve.getPublicKey('base64url'), privateKey };
  } catch {
    return null;
  }
}

class DatabaseError extends Error {
  status: number;

  constructor(status: number) {
    super(`The database answered ${status}`);
    this.status = status;
  }
}

async function database<T>(
  path: string,
  { key, token, method = 'GET', body, prefer }: {
    key: string;
    token?: string;
    method?: string;
    body?: unknown;
    prefer?: string;
  },
): Promise<T> {
  const response = await fetch(`${projectOrigin(setting('VITE_SUPABASE_URL'))}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: key,
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(prefer && { Prefer: prefer }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  if (!response.ok) throw new DatabaseError(response.status);
  return (text ? JSON.parse(text) : null) as T;
}

/** 'gone' when the device no longer takes notifications, so there is no use in trying again. */
async function send(
  device: Device,
  notification: ReminderNotification,
  site: string,
): Promise<'sent' | 'gone' | 'failed'> {
  const keys = senderKeys();
  if (!keys || !isPushAddress(device.endpoint)) return 'failed';
  try {
    const { method, headers, body } = generateRequestDetails(
      { endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } },
      JSON.stringify(notification),
      {
        TTL: KEEP_FOR_SECONDS,
        vapidDetails: {
          // Who to contact about these notifications. It has to be a public address.
          subject: site.startsWith('https://') ? site : 'mailto:nobody@example.com',
          ...keys,
        },
      },
    );
    const response = await fetch(device.endpoint, {
      method,
      headers: Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, String(value)])),
      body: body as BodyInit,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    });
    if (response.ok) return 'sent';
    if (response.status === 404 || response.status === 410) return 'gone';
    console.error(`Reminders: the push service answered ${response.status}`);
  } catch (error) {
    console.error('Reminders: could not send.', error instanceof Error ? error.message : '');
  }
  return 'failed';
}

/* ---------- /api/reminders ---------- */

const NOT_SET_UP = { error: 'Reminders aren’t set up for this site yet.' };

/**
 * GET gives the browser the public key it needs to turn reminders on.
 * POST sends a test to one of the signed-in person's own devices.
 */
export async function handleRemindersRequest(request: Request): Promise<Response> {
  const keys = senderKeys();
  const key = setting('VITE_SUPABASE_PUBLISHABLE_KEY');
  if (!keys || !key || !projectOrigin(setting('VITE_SUPABASE_URL'))) return reply(503, NOT_SET_UP);
  if (request.method === 'GET') {
    // Without these two the daily check can't run, so turning reminders on would do nothing.
    const ready = setting('SUPABASE_SECRET_KEY') && setting('CRON_SECRET');
    return ready ? reply(200, { publicKey: keys.publicKey }) : reply(503, NOT_SET_UP);
  }
  if (request.method !== 'POST') return reply(405, { error: 'Use GET or POST.' });

  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return reply(401, { error: 'Sign in to use reminders.' });
  let endpoint: unknown;
  try {
    ({ endpoint } = (await request.json()) as { endpoint?: unknown });
  } catch {
    // Refused just below.
  }
  if (typeof endpoint !== 'string' || !isPushAddress(endpoint)) {
    return reply(400, { error: 'This browser’s notifications aren’t supported.' });
  }

  try {
    // Asked as the person themself, so the database only finds a device of their own.
    const [device] = await database<Device[]>(
      `reminder_devices?select=endpoint,p256dh,auth,time_zone&endpoint=eq.${encodeURIComponent(endpoint)}`,
      { key, token },
    );
    if (!device) return reply(404, { error: 'Reminders aren’t on for this device.' });
    const result = await send(
      device,
      { title: 'Reminders are on', body: 'This is a test. The next one is about something due.', url: '#/settings' },
      new URL(request.url).origin,
    );
    if (result === 'sent') return reply(200, { ok: true });
    if (result === 'gone') {
      return reply(410, { error: 'This device stopped taking notifications. Turn reminders off, then on again.' });
    }
  } catch (error) {
    if (error instanceof DatabaseError && error.status === 401) {
      return reply(401, { error: 'Your sign-in has expired. Sign out, then sign in again.' });
    }
    console.error('Reminders: the test failed.', error instanceof Error ? error.message : '');
  }
  return reply(502, { error: 'The test couldn’t be sent just now. Please try again.' });
}

/* ---------- The daily checks, one in the morning and one in the evening ---------- */

function todayIn(timeZone: string, now: Date): string {
  try {
    // Swedish dates are written the way the ledger keeps them, like 2026-12-31.
    return new Intl.DateTimeFormat('sv-SE', { timeZone }).format(now);
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

const eq = (value: string) => `eq.${encodeURIComponent(value)}`;
const inList = (values: string[]) =>
  `in.(${values.map((v) => encodeURIComponent(`"${v.replace(/["\\]/g, '\\$&')}"`)).join(',')})`;

/** Whether this person had something new, and whether it reached any of their devices. */
async function remind(
  person: PersonData,
  key: string,
  site: string,
  now: Date,
): Promise<'nothing' | 'sent' | 'failed'> {
  const found = findReminders(
    {
      recurring: person.recurring_rules.map(recurringRow.from),
      investments: person.investments.map(investmentRow.from),
      accounts: (person.accounts ?? []).map(accountRow.from),
      installmentPlans: (person.installment_plans ?? []).map(installmentPlanRow.from),
      budgets: person.budgets.map(budgetRow.from),
      categories: person.categories.map(categoryRow.from),
      transactions: person.transactions.map(transactionRow.from),
    },
    todayIn(person.devices[0].time_zone, now),
    reminderChoicesRow.from(person.choices),
  );
  if (found.length === 0) return 'nothing';

  // Written down first, and only new ones come back. The host may start the same check twice.
  const claimed = await database<Array<{ key: string }>>('reminders_sent?on_conflict=user_id,key&select=key', {
    key,
    method: 'POST',
    body: found.map((reminder) => ({ user_id: person.user_id, key: reminder.key })),
    prefer: 'resolution=ignore-duplicates,return=representation',
  });
  const isNew = new Set(claimed.map((row) => row.key));
  const fresh = found.filter((reminder) => isNew.has(reminder.key));
  if (fresh.length === 0) return 'nothing';

  const notification = toNotification(fresh);
  const results = await Promise.all(
    person.devices.slice(0, MAX_DEVICES).map(async (device) => {
      const result = await send(device, notification, site);
      if (result === 'gone') {
        await database(`reminder_devices?user_id=${eq(person.user_id)}&endpoint=${eq(device.endpoint)}`, {
          key,
          method: 'DELETE',
        });
      }
      return result;
    }),
  );
  if (results.includes('sent')) return 'sent';
  // Nobody saw it, so tomorrow's check tries again.
  await database(`reminders_sent?user_id=${eq(person.user_id)}&key=${inList([...isNew])}`, {
    key,
    method: 'DELETE',
  });
  return 'failed';
}

/** Goes through everyone who wants theirs at this time. Answers with counts only, never with names. */
export async function sendDailyReminders(
  site: string,
  sendAt: SendAt,
  now = new Date(),
): Promise<Response> {
  const key = setting('SUPABASE_SECRET_KEY');
  if (!key || !senderKeys() || !projectOrigin(setting('VITE_SUPABASE_URL'))) return reply(503, NOT_SET_UP);

  let people: PersonData[];
  try {
    const everyone = await database<PersonData[]>('rpc/reminder_data', { key, method: 'POST', body: {} });
    people = everyone.filter((person) => reminderChoicesRow.from(person.choices).sendAt === sendAt);
  } catch (error) {
    console.error('Reminders: could not read the database.', error instanceof Error ? error.message : '');
    return reply(502, { error: 'The database couldn’t be read. Check SUPABASE_SECRET_KEY and that every SQL file has been run.' });
  }

  const counts = { people: people.length, sent: 0, nothing: 0, failed: 0 };
  for (let i = 0; i < people.length; i += PEOPLE_AT_ONCE) {
    await Promise.all(
      people.slice(i, i + PEOPLE_AT_ONCE).map(async (person) => {
        try {
          counts[await remind(person, key, site, now)] += 1;
        } catch (error) {
          // One person's trouble doesn't keep the others from hearing.
          counts.failed += 1;
          console.error('Reminders: one person was skipped.', error instanceof Error ? error.message : '');
        }
      }),
    );
  }

  const before = new Date(now.getTime() - REMEMBER_FOR_DAYS * 86_400_000).toISOString();
  await database(`reminders_sent?sent_at=lt.${before}`, { key, method: 'DELETE' }).catch(() => {});
  console.log('Reminders:', JSON.stringify(counts));
  return reply(200, counts);
}

/** For hosts that start the check by opening an address. Only they know CRON_SECRET. */
export async function handleDailyRequest(request: Request, sendAt: SendAt): Promise<Response> {
  const secret = setting('CRON_SECRET');
  if (!secret) return reply(503, NOT_SET_UP);
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return reply(401, { error: 'Only the host’s daily check can start this.' });
  }
  return sendDailyReminders(new URL(request.url).origin, sendAt);
}
