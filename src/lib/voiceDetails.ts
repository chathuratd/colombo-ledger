import {
  ACCOUNT_TYPE_LABELS,
  type AccountType,
  type FdTermUnit,
  type Account,
  type Institution,
  type Investment,
} from '../types';
import { isCalendarDate } from './dates';
import {
  addTerm,
  bpsToInputString,
  INTEREST_PLANS,
  interestPlanOf,
  MAX_TERM,
  parseRateToBps,
  termBetween,
  termStart,
  type Term,
} from './fixedDeposits';
import { MAX_MONTHS, MIN_MONTHS } from './credit';
import { matchInstitution } from './institutions';
import type { RawServerVoiceItem, VoiceDraftItem } from './voice';

/** What a voice note can say about a bank, a fixed deposit's terms, installments, or a new account. */
export interface VoiceDetails {
  /** The bank or company an investment or a new account is with. A new name is added on approval. */
  institutionName: string;
  /** For a new account. */
  accountName: string;
  accountType: AccountType;
  /** For a new fixed deposit, or the opening balance of one. Percentages as they are typed. */
  rateInput: string;
  taxInput: string;
  startDate: string;
  maturityDate: string;
  /** One of INTEREST_PLANS, or empty when nothing was said. */
  planId: string;
  /** For something bought on a card: how many months it is paid over. */
  monthsInput: string;
  /** The term as said, so the last day follows when the first one changes. */
  term?: Term;
}

export const NO_DETAILS: VoiceDetails = {
  institutionName: '',
  accountName: '',
  accountType: 'bank',
  rateInput: '',
  taxInput: '',
  startDate: '',
  maturityDate: '',
  planId: '',
  monthsInput: '',
};

export type DepositTerms = Pick<
  Investment,
  | 'interestRateBps'
  | 'interestTaxBps'
  | 'startDate'
  | 'maturityDate'
  | 'termValue'
  | 'termUnit'
  | 'interestMethod'
  | 'interestPayout'
>;

const text = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 80) : '');
const day = (value: unknown) => (isCalendarDate(value) ? value : '');
const percent = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? String(value) : '';

/** Whether the bank can be chosen: not for one that is already there, unless its opening balance is. */
export const asksForBank = (
  draft: Pick<VoiceDraftItem, 'type'>,
  existing: Investment | undefined,
): boolean => draft.type === 'opening' || (draft.type === 'buy' && !existing);

export const asksForTerms = (
  draft: Pick<VoiceDraftItem, 'type' | 'investmentKind'>,
  existing: Investment | undefined,
): boolean => draft.investmentKind === 'fixed_deposit' && asksForBank(draft, existing);

/** Terms are only said about a deposit, and a deposit can't be added to once it has started. */
export const saysTerms = (raw: RawServerVoiceItem): boolean =>
  Boolean(percent(raw.interestRate) || readTerm(raw) || day(raw.maturityDate));

function readTerm({ termValue, termUnit }: RawServerVoiceItem): Term | undefined {
  return typeof termValue === 'number' &&
    Number.isInteger(termValue) &&
    termValue > 0 &&
    termValue <= MAX_TERM &&
    (termUnit === 'days' || termUnit === 'months' || termUnit === 'years')
    ? { value: termValue, unit: termUnit as FdTermUnit }
    : undefined;
}

export function readInstitution(raw: RawServerVoiceItem, institutions: Institution[]): string {
  const spoken = text(raw.institutionName);
  return matchInstitution(institutions, spoken)?.name ?? spoken;
}

/** The deposit's terms. What wasn't said about one that is already there stays as it is. */
export function readTerms(
  raw: RawServerVoiceItem,
  type: 'buy' | 'opening',
  dateIso: string,
  existing: Investment | undefined,
): Omit<VoiceDetails, 'institutionName' | 'accountName' | 'accountType' | 'monthsInput'> {
  const known = (bps: number | undefined) => (bps === undefined ? '' : bpsToInputString(bps));
  const term = readTerm(raw);
  const saidEnd = day(raw.maturityDate);
  const startDate =
    day(raw.startDate) ||
    (type === 'buy' ? dateIso : (term && termStart(saidEnd, term)) || (existing?.startDate ?? ''));
  const planId = INTEREST_PLANS.find((p) => p.id === raw.interestPlan)?.id;
  return {
    rateInput: percent(raw.interestRate) || known(existing?.interestRateBps),
    taxInput: percent(raw.interestTax) || known(existing?.interestTaxBps),
    startDate,
    maturityDate: saidEnd || (term && addTerm(startDate, term)) || (existing?.maturityDate ?? ''),
    planId: planId ?? (existing ? interestPlanOf(existing).id : ''),
    term,
  };
}

/** "Sampath fixed deposit", with a number when that name is taken. */
export function nameDeposit(spoken: string, bank: string, isTaken: (name: string) => boolean): string {
  const name = spoken || (bank ? `${bank} fixed deposit` : 'Fixed deposit');
  let number = 2;
  let free = name;
  while (isTaken(free)) free = `${name} ${number++}`;
  return free;
}

export function readAccount(raw: RawServerVoiceItem, bank: string): Pick<VoiceDetails, 'accountName' | 'accountType'> {
  return {
    accountName: text(raw.newAccountName) || bank,
    accountType:
      typeof raw.newAccountType === 'string' &&
      raw.newAccountType !== 'loan' &&
      Object.hasOwn(ACCOUNT_TYPE_LABELS, raw.newAccountType)
        ? (raw.newAccountType as AccountType)
        : 'bank',
  };
}

/** Only what is bought on a card can be paid in installments. */
export const asksForMonths = (
  draft: Pick<VoiceDraftItem, 'type'>,
  account: Pick<Account, 'type'> | undefined,
): boolean => draft.type === 'expense' && account?.type === 'card';

export const readMonths = ({ installmentMonths: months }: RawServerVoiceItem): string =>
  typeof months === 'number' && Number.isInteger(months) && months >= MIN_MONTHS && months <= MAX_MONTHS
    ? String(months)
    : '';

/** Blank when it is paid at once. */
export function checkMonths(input: string): { months?: number; error?: string } {
  const typed = input.trim();
  if (!typed) return {};
  const months = /^\d{1,3}$/.test(typed) ? Number(typed) : 0;
  return months >= MIN_MONTHS && months <= MAX_MONTHS
    ? { months }
    : { error: `Enter ${MIN_MONTHS} to ${MAX_MONTHS} months, or leave it blank.` };
}

/** Keeps a deposit's days in step while the draft is edited. */
export function followDays(previous: VoiceDraftItem, next: VoiceDraftItem): VoiceDraftItem {
  if (next.investmentKind !== 'fixed_deposit' || (next.type !== 'buy' && next.type !== 'opening')) return next;
  let { startDate, maturityDate, term } = next;
  // One opened now starts on the day it is paid for.
  if (next.type === 'buy' && startDate === previous.startDate && (!startDate || startDate === previous.date)) {
    startDate = next.date;
  }
  if (maturityDate !== previous.maturityDate) term = termBetween(startDate, maturityDate);
  else if (startDate !== previous.startDate && term) maturityDate = addTerm(startDate, term) || maturityDate;
  return { ...next, startDate, maturityDate, term };
}

export interface TermsCheck {
  terms: DepositTerms;
  errors: Partial<Record<'rate' | 'tax' | 'start' | 'maturity', string>>;
}

/** Everything is optional, so only what is there gets checked. */
export function checkTerms(draft: VoiceDetails): TermsCheck {
  const errors: TermsCheck['errors'] = {};
  const { startDate, maturityDate } = draft;
  const rate = draft.rateInput.trim() ? parseRateToBps(draft.rateInput) : null;
  const tax = draft.taxInput.trim() ? parseRateToBps(draft.taxInput, 100) : null;
  if (rate && !rate.ok) errors.rate = rate.error;
  if (tax && !tax.ok) errors.tax = tax.error;
  if (startDate && !isCalendarDate(startDate)) errors.start = 'Choose a valid date.';
  if (maturityDate && !isCalendarDate(maturityDate)) errors.maturity = 'Choose a valid date.';
  else if (startDate && maturityDate && maturityDate <= startDate) {
    errors.maturity = 'Choose a day after it started.';
  }
  const plan = INTEREST_PLANS.find((p) => p.id === draft.planId);
  const term = termBetween(startDate, maturityDate);
  return {
    errors,
    terms: {
      interestRateBps: rate?.ok ? rate.bps : undefined,
      interestTaxBps: tax?.ok ? tax.bps : undefined,
      startDate: startDate || undefined,
      maturityDate: maturityDate || undefined,
      termValue: term?.value,
      termUnit: term?.unit,
      interestMethod: plan?.method,
      interestPayout: plan?.payout,
    },
  };
}
