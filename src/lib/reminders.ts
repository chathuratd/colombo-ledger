import type {
  Account,
  Budget,
  Category,
  InstallmentPlan,
  Investment,
  RecurringRule,
  Transaction,
} from '../types.ts';
import { DEFAULT_CURRENCY } from '../types.ts';
import { computeCredit, creditDates } from './credit.ts';
import { shiftIsoDate, toLocalIsoDate } from './dates.ts';
import { depositsDue, maturityText } from './fixedDeposits.ts';
import { computePortfolio } from './investments.ts';
import { computeBudgetProgress, getDueRecurringRules } from './planning.ts';

/** What to remind someone of. The daily check on the server uses this, with the rules Home uses. */
export interface ReminderData {
  recurring: RecurringRule[];
  investments: Investment[];
  budgets: Budget[];
  categories: Category[];
  /** Cards and loans with a date to pay by. Others may be in it too. */
  accounts: Account[];
  installmentPlans: InstallmentPlan[];
  /** This month's spending, and every entry of the fixed deposits and those cards. */
  transactions: Transaction[];
}

export type ReminderKind = 'bills' | 'cards' | 'deposits' | 'budgetsNear' | 'budgetsOver';
export type SendAt = 'morning' | 'evening';

/** What someone wants to be reminded of, and when. The same on all of their devices. */
export type ReminderChoices = Record<ReminderKind, boolean> & { sendAt: SendAt };

export const USUAL_CHOICES: ReminderChoices = {
  bills: true,
  cards: true,
  deposits: true,
  budgetsNear: true,
  budgetsOver: true,
  sendAt: 'morning',
};

/** The hours of the two daily checks, in UTC. The hosts' own schedules have to match (see the README). */
export const SEND_HOUR_UTC: Record<SendAt, number> = { morning: 2, evening: 14 };

export interface ReminderChoicesRow {
  bills: boolean;
  /** Missing until the tenth SQL file has been run. */
  cards?: boolean;
  deposits: boolean;
  budgets_near: boolean;
  budgets_over: boolean;
  send_at: SendAt;
}

export const reminderChoicesRow = {
  /** Nothing is stored until someone changes a choice. */
  from: (row: ReminderChoicesRow | null | undefined): ReminderChoices =>
    row
      ? {
          bills: row.bills,
          cards: row.cards ?? true,
          deposits: row.deposits,
          budgetsNear: row.budgets_near,
          budgetsOver: row.budgets_over,
          sendAt: row.send_at,
        }
      : USUAL_CHOICES,
  to: (choices: ReminderChoices): ReminderChoicesRow => ({
    bills: choices.bills,
    cards: choices.cards,
    deposits: choices.deposits,
    budgets_near: choices.budgetsNear,
    budgets_over: choices.budgetsOver,
    send_at: choices.sendAt,
  }),
};

export interface Reminder {
  /** Stays the same for as long as there is nothing new to say, so it is only sent once. */
  key: string;
  kind: ReminderKind;
  /** The bill, card, deposit or budget it is about, for as long as that is waiting on the same date. */
  subject: string;
  name: string;
  /** What is happening, for a list. Followed by the due date, if it has one. */
  about: string;
  dueDate?: string;
  /** Said once a payment is late, so it isn't expected to be sent. */
  isLate: boolean;
  text: string;
  hint: string;
  /** The page to open. */
  url: string;
}

export interface ReminderNotification {
  title: string;
  body: string;
  url: string;
}

const HOME = '#/';
const MAX_LINES = 5;

function dueText(days: number): string {
  if (days === 0) return 'is due today';
  if (days === 1) return 'is due tomorrow';
  if (days > 1) return `is due in ${days} days`;
  return days === -1 ? 'was due yesterday' : `was due ${-days} days ago`;
}

/** A phone shows these while it is locked, so they never include an amount. */
export function findReminders(
  data: ReminderData,
  todayIso: string,
  choices: ReminderChoices = USUAL_CHOICES,
): Reminder[] {
  const bills = getDueRecurringRules(data.recurring, todayIso).map(({ rule, info }): Reminder => ({
    key: `bill:${rule.id}:${rule.nextDueDate}:${info.status}`,
    kind: 'bills',
    subject: `bill:${rule.id}:${rule.nextDueDate}`,
    name: rule.title,
    about: 'due',
    dueDate: rule.nextDueDate,
    isLate: info.status === 'overdue',
    text: `${rule.title} ${dueText(info.daysUntil)}`,
    hint: 'Record it once it’s done.',
    url: '#/plan/bills',
  }));

  const cards = creditDates(
    computeCredit(data.accounts, data.transactions, data.installmentPlans, todayIso),
  )
    .filter((due) => due.remindFrom <= todayIso)
    .map(({ account, dueDate, daysUntilDue }): Reminder => {
      const subject = `card:${account.id}:${dueDate}`;
      const status = daysUntilDue < 0 ? 'overdue' : daysUntilDue === 0 ? 'due_today' : 'upcoming';
      return {
        key: `${subject}:${status}`,
        kind: 'cards',
        subject,
        name: account.name,
        about: 'due',
        dueDate,
        isLate: daysUntilDue < 0,
        text: `${account.name} payment ${dueText(daysUntilDue)}`,
        hint: 'Choose Pay on Home once it’s done.',
        url: HOME,
      };
    });

  const holdings = computePortfolio(
    data.investments,
    data.transactions,
    DEFAULT_CURRENCY,
    todayIso,
  ).open;
  const deposits = depositsDue(holdings, todayIso).map(({ holding, info, step }): Reminder => {
    const { id, name } = holding.investment;
    const matures = maturityText(info);
    return {
      key: `deposit:${id}:${step.kind}:${step.date}:${step.isDue ? 'due' : 'soon'}`,
      kind: 'deposits',
      subject: `deposit:${id}:${step.kind}:${step.date}`,
      name,
      about: step.kind === 'interest' ? 'interest due' : 'matures',
      dueDate: step.date,
      isLate: false,
      text:
        step.kind === 'interest'
          ? `${name} has interest to confirm`
          : `${name} ${matures.charAt(0).toLowerCase()}${matures.slice(1)}`,
      hint: step.isDue ? 'Confirm the bank’s figure on Home.' : 'Decide whether to renew or close it.',
      url: HOME,
    };
  });

  const monthKey = todayIso.slice(0, 7);
  const budgets = computeBudgetProgress(data.budgets, data.transactions, data.categories, monthKey)
    .filter((row) => row.status !== 'ok')
    .map((row): Reminder => {
      const isOver = row.status === 'over';
      const subject = `budget:${row.budget.categoryId}:${monthKey}`;
      return {
        key: isOver ? subject : `${subject}:near`,
        kind: isOver ? 'budgetsOver' : 'budgetsNear',
        subject,
        name: `${row.categoryName} budget`,
        about: isOver ? 'over its limit' : 'close to its limit',
        isLate: false,
        text: `You’re ${isOver ? 'over' : 'close to'} your ${row.categoryName} budget`,
        hint: 'See this month’s spending under Plan.',
        url: '#/plan/budgets',
      };
    });

  return [...bills, ...cards, ...deposits, ...budgets].filter((reminder) => choices[reminder.kind]);
}

/* ---------- Coming up ---------- */

export const LOOK_AHEAD_DAYS = 30;
const HOUR = 3_600_000;

/** The start of the next daily check. The host may begin it up to an hour later. */
export function nextCheck(sendAt: SendAt, now: Date = new Date()): Date {
  const check = new Date(now);
  check.setUTCHours(SEND_HOUR_UTC[sendAt], 0, 0, 0);
  if (now.getTime() >= check.getTime() + HOUR) check.setUTCDate(check.getUTCDate() + 1);
  return check;
}

export interface ComingReminder {
  /** The day it will be sent. */
  date: string;
  reminder: Reminder;
}

/**
 * What the daily checks of the next weeks will send if nothing changes in the ledger, once for each
 * bill, card, deposit and budget. It goes through the days with the same rules as the check itself.
 */
export function comingReminders(
  data: ReminderData,
  choices: ReminderChoices,
  alreadySent: ReadonlySet<string>,
  now: Date = new Date(),
): ComingReminder[] {
  const todayIso = toLocalIsoDate(now);
  const deposits = new Set(data.investments.filter((i) => i.kind === 'fixed_deposit').map((i) => i.id));
  const monthStart = `${todayIso.slice(0, 7)}-01`;
  const accounts = data.accounts.filter((a) => !a.archived && (a.statementDay || a.nextDueDate));
  const cards = new Set(accounts.filter((a) => a.statementDay).map((a) => a.id));
  // Only what the check reads, so a long history isn't gone through for every day.
  const needed: ReminderData = {
    ...data,
    accounts,
    investments: data.investments.filter((i) => deposits.has(i.id)),
    transactions: data.transactions.filter(
      (tx) =>
        (tx.type === 'expense' && tx.date >= monthStart) ||
        cards.has(tx.accountId) ||
        cards.has(tx.toAccountId ?? '') ||
        (tx.investmentId !== undefined && deposits.has(tx.investmentId)),
    ),
  };
  const lateNow = new Set(
    findReminders(needed, todayIso, choices).filter((r) => r.isLate).map((r) => r.key),
  );
  const firstDay = toLocalIsoDate(nextCheck(choices.sendAt, now));
  const listed = new Set<string>();
  const coming: ComingReminder[] = [];
  for (let day = 0; day < LOOK_AHEAD_DAYS; day += 1) {
    const date = shiftIsoDate(firstDay, day);
    for (const reminder of findReminders(needed, date, choices)) {
      if (alreadySent.has(reminder.key) || listed.has(reminder.subject)) continue;
      // Nobody plans to pay late.
      if (reminder.isLate && !lateNow.has(reminder.key)) continue;
      listed.add(reminder.subject);
      coming.push({ date, reminder });
    }
  }
  return coming;
}

/** One notification, however many reminders there are. */
export function toNotification(reminders: Reminder[]): ReminderNotification {
  const [first] = reminders;
  if (reminders.length === 1) return { title: first.text, body: first.hint, url: first.url };
  const shown = reminders.length > MAX_LINES ? reminders.slice(0, MAX_LINES - 1) : reminders;
  const lines = shown.map((r) => r.text);
  if (shown.length < reminders.length) lines.push(`and ${reminders.length - shown.length} more`);
  return {
    title: `${reminders.length} reminders`,
    body: lines.join('\n'),
    url: reminders.every((r) => r.url === first.url) ? first.url : HOME,
  };
}
