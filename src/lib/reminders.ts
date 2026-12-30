import type { Budget, Category, Investment, RecurringRule, Transaction } from '../types.ts';
import { DEFAULT_CURRENCY } from '../types.ts';
import { depositsDue, maturityText } from './fixedDeposits.ts';
import { computePortfolio } from './investments.ts';
import { computeBudgetProgress, getDueRecurringRules } from './planning.ts';

/** What to remind someone of. The daily check on the server uses this, with the rules Home uses. */
export interface ReminderData {
  recurring: RecurringRule[];
  investments: Investment[];
  budgets: Budget[];
  categories: Category[];
  /** This month's spending, and every entry of the fixed deposits. */
  transactions: Transaction[];
}

export interface Reminder {
  /** Stays the same for as long as there is nothing new to say, so it is only sent once. */
  key: string;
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
export function findReminders(data: ReminderData, todayIso: string): Reminder[] {
  const bills = getDueRecurringRules(data.recurring, todayIso).map(({ rule, info }): Reminder => ({
    key: `bill:${rule.id}:${rule.nextDueDate}:${info.status}`,
    text: `${rule.title} ${dueText(info.daysUntil)}`,
    hint: 'Record it once it’s done.',
    url: '#/plan/bills',
  }));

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
    .filter((row) => row.status === 'over')
    .map((row): Reminder => ({
      key: `budget:${row.budget.categoryId}:${monthKey}`,
      text: `You’re over your ${row.categoryName} budget`,
      hint: 'See this month’s spending under Plan.',
      url: '#/plan/budgets',
    }));

  return [...bills, ...deposits, ...budgets];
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
