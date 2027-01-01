import { accountColorOf } from './accountColors';
import {
  ACCOUNT_TYPE_LABELS,
  CURRENCIES,
  FD_INTEREST_METHODS,
  FD_INTEREST_PAYOUTS,
  FD_RENEWAL_MODE_LABELS,
  FD_TERM_UNIT_LABELS,
  INVESTMENT_KIND_LABELS,
  TRANSACTION_TYPE_LABELS,
  type Account,
  type AppSettings,
  type Budget,
  type Category,
  type CategoryKind,
  type CurrencyCode,
  type InstallmentPlan,
  type Institution,
  type Investment,
  type InvestmentValue,
  type Person,
  type RecurringRule,
  type SavingsGoal,
  type Transaction,
  type TransactionType,
} from '../types';
import { isOwedType, isTradeType, tracksUnits } from '../types';
import { isCalendarDate } from './dates';
import { minorToInputString, parseMoneyToMinor } from './money';
import { parseScaled, scaledToInputString } from './units';

const CSV_HEADERS = [
  'date',
  'type',
  'amount',
  'currency',
  'account',
  'to_account',
  'category',
  'person',
  'note',
  'investment',
  'units',
] as const;

/** Neutralizes spreadsheet formula injection (=, +, -, @, tab, CR) on export. */
function escapeCsvCell(value: string): string {
  const trimmedLeading = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r]/.test(trimmedLeading)) {
    return `"${trimmedLeading.replace(/"/g, '""')}"`;
  }
  return trimmedLeading;
}

export function serializeTransactionsCsv(
  transactions: Transaction[],
  accounts: Account[],
  categories: Category[],
  people: Person[],
  investments: Investment[],
  currency: CurrencyCode,
): string {
  const investmentMap = new Map(investments.map((i) => [i.id, i.name]));
  const personMap = new Map(people.map((p) => [p.id, p.name]));
  const accountMap = new Map(accounts.map((a) => [a.id, a.name]));
  const categoryMap = new Map(categories.map((c) => [c.id, c.name]));

  const sorted = [...transactions].sort((a, b) => {
    const cmp = a.date.localeCompare(b.date);
    return cmp !== 0 ? cmp : a.createdAt.localeCompare(b.createdAt);
  });

  const lines: string[] = [CSV_HEADERS.join(',')];
  for (const tx of sorted) {
    const row = [
      tx.date,
      tx.type,
      minorToInputString(tx.amountMinor, currency),
      currency,
      accountMap.get(tx.accountId) ?? '',
      tx.toAccountId ? accountMap.get(tx.toAccountId) ?? '' : '',
      tx.categoryId ? categoryMap.get(tx.categoryId) ?? '' : '',
      tx.personId ? personMap.get(tx.personId) ?? '' : '',
      tx.note,
      tx.investmentId ? investmentMap.get(tx.investmentId) ?? '' : '',
      tx.unitsE4 ? scaledToInputString(tx.unitsE4) : '',
    ];
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

/** RFC 4180 CSV parser supporting quoted fields, embedded commas/quotes/newlines. */
export function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((cell) => cell.trim() !== '')) {
        rows.push(row);
      }
      row = [];
    } else {
      field += ch;
    }
  }

  row.push(field);
  if (row.some((cell) => cell.trim() !== '')) {
    rows.push(row);
  }
  return rows;
}

export interface CsvImportCandidate {
  rowNumber: number;
  date: string;
  type: TransactionType;
  amountMinor: number;
  accountId: string;
  toAccountId?: string;
  /** Missing when the file's category isn't in the ledger; see csvCategoryKey. */
  categoryId?: string;
  personId?: string;
  note: string;
  accountName: string;
  toAccountName?: string;
  /** As written in the file. */
  categoryName?: string;
  /** As written in the file. The person is added on import when there is no `personId`. */
  personName?: string;
  investmentId?: string;
  /** As written in the file. Added on import when there is no `investmentId`. */
  investmentName?: string;
  unitsE4?: number;
  /** The ledger already has an entry with the same day, type, amount, accounts and note. */
  isDuplicate: boolean;
}

export interface CsvImportError {
  rowNumber: number;
  message: string;
}

export interface CsvImportPreview {
  valid: CsvImportCandidate[];
  errors: CsvImportError[];
}

/** A category named in the file that the ledger doesn't have. The name is empty for a blank cell. */
export interface CsvUnknownCategory {
  key: string;
  kind: CategoryKind;
  name: string;
  count: number;
}

const categoryKey = (kind: string, name: string) => `${kind}:${name.trim().toLowerCase()}`;

/** Answers for categories a CSV names but the ledger doesn't have: this, a category id, or ''. */
export const CREATE_CATEGORY = 'create';

/** The unknown category this row needs an answer for, or null when it needs none. */
export function csvCategoryKey(item: CsvImportCandidate): string | null {
  if ((item.type !== 'expense' && item.type !== 'income') || item.categoryId) return null;
  return categoryKey(item.type, item.categoryName ?? '');
}

export function listUnknownCategories(items: CsvImportCandidate[]): CsvUnknownCategory[] {
  const byKey = new Map<string, CsvUnknownCategory>();
  for (const item of items) {
    const key = csvCategoryKey(item);
    if (key === null) continue;
    const known = byKey.get(key);
    if (known) known.count += 1;
    else {
      const kind = item.type as CategoryKind;
      byKey.set(key, { key, kind, name: (item.categoryName ?? '').trim(), count: 1 });
    }
  }
  return [...byKey.values()].sort((a, b) => a.key.localeCompare(b.key));
}

/** What makes two entries the same one. The category is left out, because people change it later. */
function entryFingerprint(entry: {
  date: string;
  type: TransactionType;
  amountMinor: number;
  accountId: string;
  toAccountId?: string;
  personId?: string;
  investmentId?: string;
  unitsE4?: number;
  note: string;
}): string {
  return JSON.stringify([
    entry.date,
    entry.type,
    entry.amountMinor,
    entry.accountId,
    entry.toAccountId ?? '',
    entry.personId ?? '',
    entry.investmentId ?? '',
    entry.unitsE4 ?? '',
    entry.note.trim().toLowerCase(),
  ]);
}

function stripFormulaPrefix(value: string): string {
  return value.startsWith("'") && /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

export function parseTransactionsCsv(
  csvText: string,
  accounts: Account[],
  categories: Category[],
  people: Person[],
  investments: Investment[],
  transactions: Transaction[],
  currency: CurrencyCode,
): CsvImportPreview {
  const rows = parseCsvRows(csvText);
  if (rows.length === 0) {
    return { valid: [], errors: [{ rowNumber: 0, message: 'The CSV file is empty.' }] };
  }

  const headerRow = rows[0].map((h) => h.trim().toLowerCase());
  const colIdx = (aliases: string[]): number =>
    headerRow.findIndex((h) => aliases.includes(h));

  const dateCol = colIdx(['date']);
  const typeCol = colIdx(['type', 'kind']);
  const amountCol = colIdx(['amount', 'value']);
  const accountCol = colIdx(['account', 'from_account', 'from account']);
  const toAccountCol = colIdx(['to_account', 'to account', 'destination']);
  const categoryCol = colIdx(['category']);
  const personCol = colIdx(['person']);
  const noteCol = colIdx(['note', 'description', 'memo']);
  const investmentCol = colIdx(['investment']);
  const unitsCol = colIdx(['units']);

  if (dateCol < 0 || amountCol < 0) {
    return {
      valid: [],
      errors: [
        {
          rowNumber: 1,
          message: 'Missing required CSV columns. Include at least "date" and "amount".',
        },
      ],
    };
  }

  const accountByName = new Map(accounts.map((a) => [a.name.trim().toLowerCase(), a]));
  const categoryByKey = new Map(categories.map((c) => [categoryKey(c.kind, c.name), c]));
  const personByName = new Map(people.map((p) => [p.name.trim().toLowerCase(), p]));
  const investmentByName = new Map(investments.map((i) => [i.name.trim().toLowerCase(), i]));
  // One the ledger doesn't have yet has units when any of its rows does.
  const namesWithUnits = new Set(
    rows.slice(1).flatMap((raw) => {
      const name = stripFormulaPrefix((raw[investmentCol] ?? '').trim()).toLowerCase();
      return name && (raw[unitsCol] ?? '').trim() ? [name] : [];
    }),
  );

  // Each entry in the ledger can answer for one row, so two equal rows with one match is one new.
  const unmatched = new Map<string, number>();
  for (const tx of transactions) {
    const key = entryFingerprint(tx);
    unmatched.set(key, (unmatched.get(key) ?? 0) + 1);
  }

  const valid: CsvImportCandidate[] = [];
  const errors: CsvImportError[] = [];

  for (let i = 1; i < rows.length; i += 1) {
    const raw = rows[i];
    const rowNumber = i + 1;
    const cell = (idx: number) => (idx >= 0 ? stripFormulaPrefix((raw[idx] ?? '').trim()) : '');

    const rawDate = cell(dateCol);
    if (!isCalendarDate(rawDate)) {
      errors.push({ rowNumber, message: `Invalid date “${rawDate || '(blank)'}”. Use YYYY-MM-DD.` });
      continue;
    }

    const rawType = (cell(typeCol) || 'expense').toLowerCase();
    if (!Object.hasOwn(TRANSACTION_TYPE_LABELS, rawType)) {
      errors.push({
        rowNumber,
        message: `Unknown type “${rawType}”. Use ${Object.keys(TRANSACTION_TYPE_LABELS).join(', ')}.`,
      });
      continue;
    }
    const type = rawType as TransactionType;

    const rawAmount = cell(amountCol);
    if (!rawAmount) {
      errors.push({ rowNumber, message: 'Amount is missing.' });
      continue;
    }
    const parsedAmount = parseMoneyToMinor(rawAmount, currency, {
      allowNegative: false,
      allowZero: false,
    });
    if (!parsedAmount.ok) {
      errors.push({ rowNumber, message: `Invalid amount “${rawAmount}”: ${parsedAmount.error}` });
      continue;
    }

    const accountNameInput = cell(accountCol);
    const matchedAccount = accountNameInput
      ? accountByName.get(accountNameInput.toLowerCase())
      : accounts.find((a) => a.type !== 'loan');
    if (!matchedAccount) {
      errors.push({
        rowNumber,
        message: accountNameInput
          ? `Unknown account “${accountNameInput}”. Create it first.`
          : 'No accounts exist yet. Create an account before importing.',
      });
      continue;
    }

    let toAccount: Account | undefined;
    if (type === 'transfer') {
      const toNameInput = cell(toAccountCol);
      toAccount = toNameInput ? accountByName.get(toNameInput.toLowerCase()) : undefined;
      if (!toAccount) {
        errors.push({
          rowNumber,
          message: `Transfer requires a matching destination account (“${toNameInput || '(blank)'}”).`,
        });
        continue;
      }
      if (toAccount.id === matchedAccount.id) {
        errors.push({ rowNumber, message: 'Transfer accounts must differ.' });
        continue;
      }
    }

    const personName = isOwedType(type) ? cell(personCol) : '';
    if (isOwedType(type) && !personName) {
      errors.push({ rowNumber, message: `“${type}” needs a name in the person column.` });
      continue;
    }
    const personId = personByName.get(personName.toLowerCase())?.id;

    const isTrade = isTradeType(type);
    const investmentName = isTrade || type === 'income' ? cell(investmentCol) : '';
    if (isTrade && !investmentName) {
      errors.push({ rowNumber, message: `“${type}” needs a name in the investment column.` });
      continue;
    }
    const investment = investmentByName.get(investmentName.toLowerCase());
    let unitsE4: number | undefined;
    if (
      isTrade &&
      (investment ? tracksUnits(investment.kind) : namesWithUnits.has(investmentName.toLowerCase()))
    ) {
      const units = parseScaled(cell(unitsCol), 'the number of units');
      if (!units.ok) {
        errors.push({ rowNumber, message: `${investmentName}: ${units.error}` });
        continue;
      }
      unitsE4 = units.scaled;
    }

    const hasCategory = type === 'expense' || type === 'income';
    const categoryName = hasCategory ? cell(categoryCol) : '';

    const entry = {
      date: rawDate,
      type,
      amountMinor: parsedAmount.minor,
      accountId: matchedAccount.id,
      toAccountId: toAccount?.id,
      categoryId: categoryByKey.get(categoryKey(type, categoryName))?.id,
      personId,
      investmentId: investment?.id,
      unitsE4,
      note: cell(noteCol),
    };
    const fingerprint = entryFingerprint(entry);
    const matches = unmatched.get(fingerprint) ?? 0;
    // A person or investment that isn't in the ledger yet can't have an entry in it.
    const isNewName = (personName && !personId) || (investmentName && !investment);
    const isDuplicate = matches > 0 && !isNewName;
    if (isDuplicate) unmatched.set(fingerprint, matches - 1);

    valid.push({
      ...entry,
      rowNumber,
      accountName: matchedAccount.name,
      toAccountName: toAccount?.name,
      categoryName: hasCategory ? categoryName : undefined,
      personName: personName || undefined,
      investmentName: investmentName || undefined,
      isDuplicate,
    });
  }

  return { valid, errors };
}

export interface FullLedgerBackup {
  app: 'colombo-ledger';
  version: 8;
  exportedAt: string;
  data: {
    institutions: Institution[];
    accounts: Account[];
    categories: Category[];
    transactions: Transaction[];
    budgets: Budget[];
    recurring: RecurringRule[];
    goals: SavingsGoal[];
    people: Person[];
    investments: Investment[];
    investmentValues: InvestmentValue[];
    installmentPlans: InstallmentPlan[];
    settings: AppSettings;
  };
}

export function serializeBackupJson(data: FullLedgerBackup['data']): string {
  const payload: FullLedgerBackup = {
    app: 'colombo-ledger',
    version: 8,
    exportedAt: new Date().toISOString(),
    data,
  };
  return JSON.stringify(payload, null, 2);
}

export type BackupParseResult =
  | { ok: true; backup: FullLedgerBackup }
  | { ok: false; error: string };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && Number.isFinite(value);
}

/** A detail that may be missing, or a whole number the database accepts. */
function isWithin(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): boolean {
  return value === undefined || (isInteger(value) && value >= min && value <= max);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

export function parseAndValidateBackupJson(jsonText: string): BackupParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }

  if (!isRecord(raw) || raw.app !== 'colombo-ledger' || !isRecord(raw.data)) {
    return { ok: false, error: 'This does not look like a Colombo Ledger backup file.' };
  }

  const data = raw.data;
  const accounts = data.accounts;
  const categories = data.categories;
  const transactions = data.transactions;
  const budgets = Array.isArray(data.budgets) ? data.budgets : [];
  const recurring = Array.isArray(data.recurring) ? data.recurring : [];
  const goals = Array.isArray(data.goals) ? data.goals : [];
  // Version 2 backups are from before money owed.
  const people = Array.isArray(data.people) ? data.people : [];
  // Version 3 backups are from before investments.
  const investments = Array.isArray(data.investments) ? data.investments : [];
  // Version 4 backups are from before institutions.
  const institutions = Array.isArray(data.institutions) ? data.institutions : [];
  // Version 6 backups are from before prices were kept over time.
  const investmentValues = Array.isArray(data.investmentValues) ? data.investmentValues : [];
  const installmentPlans = Array.isArray(data.installmentPlans) ? data.installmentPlans : [];
  const settings = data.settings;

  if (!Array.isArray(accounts) || !Array.isArray(categories) || !Array.isArray(transactions)) {
    return { ok: false, error: 'Backup is missing accounts, categories, or transactions arrays.' };
  }

  for (const acc of accounts) {
    if (
      !isRecord(acc) ||
      !isString(acc.id) ||
      !isString(acc.name) ||
      !Object.hasOwn(ACCOUNT_TYPE_LABELS, String(acc.type)) ||
      !isInteger(acc.openingBalanceMinor) ||
      !isWithin(acc.creditLimitMinor, 1) ||
      !isWithin(acc.statementDay, 1, 31) ||
      !isWithin(acc.dueDay, 1, 31) ||
      !isWithin(acc.statementMinor, 0) ||
      !isWithin(acc.paymentMinor, 1) ||
      !isWithin(acc.interestRateBps, 1, 10_000) ||
      !isWithin(acc.reminderDaysBefore, 0, 60)
    ) {
      return { ok: false, error: 'Backup contains an invalid account record.' };
    }
  }

  for (const cat of categories) {
    if (
      !isRecord(cat) ||
      !isString(cat.id) ||
      !isString(cat.name) ||
      !['expense', 'income'].includes(String(cat.kind))
    ) {
      return { ok: false, error: 'Backup contains an invalid category record.' };
    }
  }

  for (const tx of transactions) {
    if (
      !isRecord(tx) ||
      !isString(tx.id) ||
      !Object.hasOwn(TRANSACTION_TYPE_LABELS, String(tx.type)) ||
      !isInteger(tx.amountMinor) ||
      tx.amountMinor <= 0 ||
      !isString(tx.accountId) ||
      !isString(tx.date) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(tx.date) ||
      !(tx.unitsE4 === undefined || (isInteger(tx.unitsE4) && tx.unitsE4 > 0))
    ) {
      return { ok: false, error: 'Backup contains an invalid transaction record.' };
    }
  }

  for (const b of budgets) {
    if (
      !isRecord(b) ||
      !isString(b.id) ||
      !isString(b.categoryId) ||
      !isString(b.month) ||
      !isInteger(b.limitMinor) ||
      b.limitMinor < 0
    ) {
      return { ok: false, error: 'Backup contains an invalid budget record.' };
    }
  }

  for (const p of people) {
    if (
      !isRecord(p) ||
      !isString(p.id) ||
      !isString(p.name) ||
      !p.name.trim() ||
      !isInteger(p.openingBalanceMinor)
    ) {
      return { ok: false, error: 'Backup contains an invalid person record.' };
    }
  }

  for (const inst of institutions) {
    if (
      !isRecord(inst) ||
      !isString(inst.id) ||
      !isString(inst.name) ||
      !inst.name.trim()
    ) {
      return { ok: false, error: 'Backup contains an invalid institution record.' };
    }
  }

  for (const i of investments) {
    if (
      !isRecord(i) ||
      !isString(i.id) ||
      !isString(i.name) ||
      !i.name.trim() ||
      !Object.hasOwn(INVESTMENT_KIND_LABELS, String(i.kind)) ||
      !isInteger(i.openingUnitsE4) ||
      i.openingUnitsE4 < 0 ||
      !isInteger(i.openingCostMinor) ||
      i.openingCostMinor < 0 ||
      !(i.unitPriceE4 === undefined || (isInteger(i.unitPriceE4) && i.unitPriceE4 >= 0)) ||
      !isInteger(i.gainMinor) ||
      !(
        i.interestRateBps === undefined ||
        (isInteger(i.interestRateBps) && i.interestRateBps >= 0 && i.interestRateBps <= 100000)
      ) ||
      !(
        i.termValue === undefined ||
        (isInteger(i.termValue) && i.termValue >= 1 && i.termValue <= 36500)
      ) ||
      !(i.termUnit === undefined || Object.hasOwn(FD_TERM_UNIT_LABELS, String(i.termUnit))) ||
      !(
        i.interestMethod === undefined ||
        (FD_INTEREST_METHODS as unknown[]).includes(i.interestMethod)
      ) ||
      !(
        i.interestPayout === undefined ||
        (FD_INTEREST_PAYOUTS as unknown[]).includes(i.interestPayout)
      ) ||
      !(
        i.interestTaxBps === undefined ||
        (isInteger(i.interestTaxBps) && i.interestTaxBps >= 0 && i.interestTaxBps <= 10000)
      ) ||
      !(
        i.renewalMode === undefined ||
        Object.hasOwn(FD_RENEWAL_MODE_LABELS, String(i.renewalMode))
      ) ||
      !(
        i.reminderDaysBefore === undefined ||
        (isInteger(i.reminderDaysBefore) &&
          i.reminderDaysBefore >= 0 &&
          i.reminderDaysBefore <= 366)
      )
    ) {
      return { ok: false, error: 'Backup contains an invalid investment.' };
    }
  }

  for (const v of investmentValues) {
    if (
      !isRecord(v) ||
      !isString(v.id) ||
      !isString(v.investmentId) ||
      !isString(v.date) ||
      !(v.unitPriceE4 === undefined || (isInteger(v.unitPriceE4) && v.unitPriceE4 >= 0)) ||
      !isInteger(v.gainMinor)
    ) {
      return { ok: false, error: 'Backup contains an invalid investment price.' };
    }
  }

  for (const p of installmentPlans) {
    if (
      !isRecord(p) ||
      !isString(p.id) ||
      !isString(p.accountId) ||
      !isString(p.name) ||
      !p.name.trim() ||
      !isString(p.firstDate) ||
      !isInteger(p.amountMinor) ||
      p.amountMinor < 1 ||
      !isInteger(p.totalMinor) ||
      p.totalMinor < p.amountMinor ||
      !isInteger(p.months) ||
      p.months < 2 ||
      p.months > 120
    ) {
      return { ok: false, error: 'Backup contains invalid installments.' };
    }
  }

  for (const r of recurring) {
    if (
      !isRecord(r) ||
      !isString(r.id) ||
      !isString(r.title) ||
      !['expense', 'income', 'transfer'].includes(String(r.type)) ||
      !['weekly', 'monthly', 'yearly'].includes(String(r.frequency)) ||
      !isInteger(r.amountMinor) ||
      r.amountMinor <= 0 ||
      !isString(r.nextDueDate)
    ) {
      return { ok: false, error: 'Backup contains an invalid recurring rule.' };
    }
  }

  for (const g of goals) {
    if (
      !isRecord(g) ||
      !isString(g.id) ||
      !isString(g.name) ||
      !isInteger(g.targetMinor) ||
      g.targetMinor <= 0 ||
      !isInteger(g.savedMinor) ||
      g.savedMinor < 0
    ) {
      return { ok: false, error: 'Backup contains an invalid savings goal.' };
    }
  }

  if (!isRecord(settings) || !isString(settings.currency) || !(settings.currency in CURRENCIES)) {
    return { ok: false, error: 'Backup contains invalid currency settings.' };
  }

  const theme = settings.theme === 'dark' || settings.theme === 'light' ? settings.theme : 'auto';

  return {
    ok: true,
    backup: {
      app: 'colombo-ledger',
      version: 8,
      exportedAt: isString(raw.exportedAt) ? raw.exportedAt : new Date().toISOString(),
      data: {
        // Version 5 backups say which of two lists each one was in. There is one list now.
        institutions: (institutions as Institution[]).map(({ id, name, note, createdAt, updatedAt }) => ({
          id,
          name,
          ...(note && { note }),
          createdAt,
          updatedAt,
        })),
        // Backups from before account colours get one that fits the account type.
        accounts: (accounts as Account[]).map((acc) => ({
          ...acc,
          color: accountColorOf(acc),
          archived: Boolean(acc.archived),
        })),
        categories: categories as Category[],
        transactions: transactions as Transaction[],
        budgets: budgets as Budget[],
        recurring: recurring as RecurringRule[],
        goals: goals as SavingsGoal[],
        people: people as Person[],
        investments: investments as Investment[],
        investmentValues: investmentValues as InvestmentValue[],
        installmentPlans: installmentPlans as InstallmentPlan[],
        settings: {
          id: 'app',
          currency: settings.currency as CurrencyCode,
          theme,
          seeded: Boolean(settings.seeded),
        },
      },
    },
  };
}
