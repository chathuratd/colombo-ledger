import {
  INVESTMENT_KIND_LABELS,
  isOwedType,
  isTradeType,
  TRANSACTION_TYPE_LABELS,
  tracksUnits,
  type Account,
  type Category,
  type CurrencyCode,
  type Institution,
  type Investment,
  type InvestmentKind,
  type Person,
  type Transaction,
  type TransactionType,
} from '../types';
import { isCalendarDate, toLocalIsoDate } from './dates';
import { describeOpening, priceDateProblem } from './investmentText';
import { findInvestmentByName, type Holding } from './investments';
import { accountDirection } from './ledger';
import { lowBalanceText, type BalanceFor } from './lowBalance';
import { minorToInputString, parseMoneyToMinor } from './money';
import {
  fillTrade,
  formatUnitPrice,
  formatUnits,
  lastTyped,
  parseScaled,
  priceOfUnit,
  scaledFromNumber,
  scaledToInputString,
  type TradeField,
} from './units';
import {
  asksForTerms,
  asksForMonths,
  checkMonths,
  checkTerms,
  followDays,
  nameDeposit,
  NO_DETAILS,
  readAccount,
  readMonths,
  readInstitution,
  readTerms,
  saysTerms,
  type DepositTerms,
  type VoiceDetails,
} from './voiceDetails';

/** Two things that can be said about an investment without any money moving. */
export type VoiceInvestmentUpdate = 'opening' | 'price';
export type VoiceDraftType = TransactionType | VoiceInvestmentUpdate | 'account';

export const VOICE_TYPE_LABELS: Record<VoiceDraftType, string> = {
  ...TRANSACTION_TYPE_LABELS,
  buy: 'Buy investment',
  sell: 'Sell investment',
  opening: 'Opening balance',
  price: 'New price or value',
  account: 'New account',
};

export const isInvestmentUpdate = (type: VoiceDraftType): type is VoiceInvestmentUpdate =>
  type === 'opening' || type === 'price';

/** Whether it becomes an entry in the ledger, taken from or added to an account. */
export const isEntryDraft = (type: VoiceDraftType): type is TransactionType =>
  !isInvestmentUpdate(type) && type !== 'account';

/** Everything that needs an investment. Income may have one too. */
export const isInvestmentDraft = (type: VoiceDraftType) =>
  isInvestmentUpdate(type) || isTradeType(type);

/** Whether the draft is about units with a price, and not only money. */
export const draftHasUnits = (draft: Pick<VoiceDraftItem, 'type' | 'investmentKind'>) =>
  isInvestmentDraft(draft.type) && tracksUnits(draft.investmentKind);

export type VoiceUncertainField =
  | 'amount'
  | 'account'
  | 'toAccount'
  | 'category'
  | 'person'
  | 'investment'
  | 'units'
  | 'bank'
  | 'terms'
  | 'date'
  | 'type';

export interface VoiceDraftItem extends VoiceDetails {
  id: string;
  type: VoiceDraftType;
  /** Empty string when missing — NEVER invent an amount. */
  amountInput: string;
  accountId: string;
  toAccountId: string;
  categoryId: string;
  /** For money owed. A name that isn't known yet becomes a new person on approval. */
  personName: string;
  /** A name that isn't known yet becomes a new investment on approval, of this kind. */
  investmentName: string;
  investmentKind: InvestmentKind;
  unitsInput: string;
  priceInput: string;
  /** Which of amount, units and price to work out from the other two; see fillTrade. */
  tradeOrder: TradeField[];
  date: string;
  note: string;
  sourcePhrase: string;
  uncertainFields: VoiceUncertainField[];
  question: string | null;
  status: 'pending' | 'approved' | 'removed';
}

export interface DuplicateMatch {
  id: string;
  label: string;
  date: string;
  amountMinor: number;
  source: 'ledger' | 'batch';
}

export interface RawServerVoiceItem {
  type?: unknown;
  amountMinor?: unknown;
  accountId?: unknown;
  toAccountId?: unknown;
  categoryId?: unknown;
  personName?: unknown;
  investmentName?: unknown;
  investmentKind?: unknown;
  units?: unknown;
  unitPrice?: unknown;
  institutionName?: unknown;
  interestRate?: unknown;
  interestTax?: unknown;
  interestPlan?: unknown;
  installmentMonths?: unknown;
  termValue?: unknown;
  termUnit?: unknown;
  startDate?: unknown;
  maturityDate?: unknown;
  newAccountName?: unknown;
  newAccountType?: unknown;
  date?: unknown;
  note?: unknown;
  sourcePhrase?: unknown;
  uncertainFields?: unknown;
  question?: unknown;
}

const VALID_UNCERTAIN: Set<VoiceUncertainField> = new Set([
  'amount',
  'account',
  'toAccount',
  'category',
  'person',
  'investment',
  'units',
  'bank',
  'terms',
  'date',
  'type',
]);

function makeDraftId(index: number): string {
  return `vd-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 6)}`;
}

/**
 * Normalizes untrusted JSON returned from /api/voice/parse into safe VoiceDraftItem records.
 * Strictly preserves missing amounts as empty strings and flags uncertain fields.
 */
export function normalizeVoiceItems(
  rawItems: RawServerVoiceItem[],
  accounts: Account[],
  categories: Category[],
  people: Person[],
  currency: CurrencyCode,
  todayIso: string,
  holdings: Holding[] = [],
  institutions: Institution[] = [],
): VoiceDraftItem[] {
  const allIds = new Set(accounts.map((a) => a.id));
  /** A loan can only be one side of a transfer. */
  const spending = accounts.filter((a) => a.type !== 'loan');
  const spendingIds = new Set(spending.map((a) => a.id));
  const categoryMap = new Map(categories.map((c) => [c.id, c]));
  /** Deposits this note adds, so two of them get different names. */
  const newDeposits: string[] = [];

  return rawItems.map((raw, index) => {
    const type: VoiceDraftType =
      typeof raw.type === 'string' && Object.hasOwn(VOICE_TYPE_LABELS, raw.type)
        ? (raw.type as VoiceDraftType)
        : 'expense';
    const investing = isInvestmentDraft(type);
    const isAccount = type === 'account';

    const uncertainSet = new Set<VoiceUncertainField>();
    if (Array.isArray(raw.uncertainFields)) {
      for (const f of raw.uncertainFields) {
        if (typeof f === 'string' && VALID_UNCERTAIN.has(f as VoiceUncertainField)) {
          uncertainSet.add(f as VoiceUncertainField);
        }
      }
    }

    let amountInput = '';
    if (
      typeof raw.amountMinor === 'number' &&
      Number.isInteger(raw.amountMinor) &&
      raw.amountMinor > 0
    ) {
      amountInput = minorToInputString(raw.amountMinor, currency);
    } else if (!isAccount) {
      uncertainSet.add('amount');
    }

    const date = isCalendarDate(raw.date) ? raw.date : todayIso;
    if (date !== raw.date && !isAccount) uncertainSet.add('date');

    const institutionName =
      isAccount || type === 'buy' || type === 'opening' ? readInstitution(raw, institutions) : '';
    if (!institutionName) uncertainSet.delete('bank');

    const spokenInvestment =
      investing || type === 'income' ? String(raw.investmentName ?? '').trim().slice(0, 80) : '';
    const named = holdings.find((h) => sameName(h.investment.name, spokenInvestment));
    const saidKind =
      typeof raw.investmentKind === 'string' && Object.hasOwn(INVESTMENT_KIND_LABELS, raw.investmentKind)
        ? (raw.investmentKind as InvestmentKind)
        : saysTerms(raw)
          ? 'fixed_deposit'
          : 'unit_trust';
    // Money put in with a rate or a term is a deposit of its own, also when one has that name already.
    const isNewDeposit =
      (named?.investment.kind ?? saidKind) === 'fixed_deposit' &&
      ((type === 'buy' && (!named || saysTerms(raw))) || (type === 'opening' && !named));
    const holding = isNewDeposit ? undefined : named;
    // Interest from something that isn't in the ledger is still ordinary income.
    let investmentName = holding?.investment.name ?? (investing ? spokenInvestment : '');
    const investmentKind: InvestmentKind =
      holding?.investment.kind ?? (isNewDeposit ? 'fixed_deposit' : saidKind);
    if (isNewDeposit) {
      investmentName = nameDeposit(spokenInvestment, institutionName, (name) =>
        [...holdings.map((h) => h.investment.name), ...newDeposits].some((taken) => sameName(taken, name)),
      );
      newDeposits.push(investmentName);
    }
    const hasUnits = investing && tracksUnits(investmentKind);
    let unitsInput = '';
    let priceInput = '';
    let tradeOrder: TradeField[] = ['amount', 'units', 'price'];
    let estimate = '';
    if (investing) {
      uncertainSet.delete('category');
      if (!investmentName) uncertainSet.add('investment');
      else uncertainSet.delete('investment');
    }
    if (!hasUnits) {
      uncertainSet.delete('units');
    } else {
      const units = scaledFromNumber(raw.units);
      let price = scaledFromNumber(raw.unitPrice);
      if (type === 'price') {
        // "It's worth 110,000 now" says the price too, when the units are known.
        if (price === null && amountInput && holding && holding.unitsE4 > 0) {
          price = priceOfUnit(raw.amountMinor as number, holding.unitsE4, currency);
        }
        amountInput = '';
        uncertainSet.delete('units');
      } else if (units === null && price === null && amountInput && isTradeType(type) && holding?.priceE4) {
        price = holding.priceE4;
        estimate = `The units are worked out from the latest price, ${formatUnitPrice(price, currency)}. Check them against your statement.`;
      }
      if (units !== null && type !== 'price') unitsInput = scaledToInputString(units);
      if (price !== null) priceInput = scaledToInputString(price);
      if (type !== 'price') {
        const given = { amount: amountInput, units: unitsInput, price: priceInput };
        const blank = (['amount', 'units', 'price'] as TradeField[]).find((field) => !given[field]);
        if (blank) tradeOrder = [...tradeOrder.filter((field) => field !== blank), blank];
        ({ amountInput, unitsInput, priceInput } = fillTrade(
          { amountInput, unitsInput, priceInput },
          tradeOrder,
          currency,
        ));
        if (!unitsInput || estimate) uncertainSet.add('units');
        else uncertainSet.delete('units');
      }
      if (amountInput || type === 'price') uncertainSet.delete('amount');
    }

    const accountIds = type === 'transfer' ? allIds : spendingIds;
    let accountId = typeof raw.accountId === 'string' && accountIds.has(raw.accountId) ? raw.accountId : '';
    if (!isEntryDraft(type)) {
      uncertainSet.delete('account');
    } else if (!accountId && spending.length > 0) {
      uncertainSet.add('account');
      accountId = (spending.find((a) => a.id !== raw.toAccountId) ?? spending[0]).id;
    } else if (!accountId) {
      uncertainSet.add('account');
    }

    let toAccountId = '';
    if (type === 'transfer') {
      if (
        typeof raw.toAccountId === 'string' &&
        accountIds.has(raw.toAccountId) &&
        raw.toAccountId !== accountId
      ) {
        toAccountId = raw.toAccountId;
      } else {
        uncertainSet.add('toAccount');
        toAccountId = spending.find((a) => a.id !== accountId)?.id ?? '';
      }
    }

    let categoryId = '';
    if (type === 'expense' || type === 'income') {
      const expectedKind = type === 'income' ? 'income' : 'expense';
      const candidate = typeof raw.categoryId === 'string' ? categoryMap.get(raw.categoryId) : undefined;
      if (candidate && candidate.kind === expectedKind) {
        categoryId = candidate.id;
      } else {
        uncertainSet.add('category');
        categoryId = categories.find((c) => c.kind === expectedKind)?.id ?? '';
      }
    }

    let personName = '';
    if (isOwedType(type)) {
      const spoken = typeof raw.personName === 'string' ? raw.personName.trim().slice(0, 80) : '';
      personName = findPersonByName(people, spoken)?.name ?? spoken;
      if (!personName) uncertainSet.add('person');
      uncertainSet.delete('category');
    }

    const details: VoiceDetails = {
      ...NO_DETAILS,
      institutionName: institutionName || nameOfBank(institutions, holding?.investment),
      ...(isAccount && readAccount(raw, institutionName)),
      ...((type === 'buy' || type === 'opening') &&
        asksForTerms({ type, investmentKind }, holding?.investment) &&
        readTerms(raw, type, date, holding?.investment)),
      ...(type === 'expense' && { monthsInput: readMonths(raw) }),
    };
    if (!details.rateInput && !details.maturityDate) uncertainSet.delete('terms');

    const note = typeof raw.note === 'string' ? raw.note.trim() : '';
    const sourcePhrase = typeof raw.sourcePhrase === 'string' ? raw.sourcePhrase.trim() : '';
    const question =
      estimate ||
      (details.term && !details.startDate
        ? 'When did it start? Add the day, so the app can tell you when it matures.'
        : '') ||
      (typeof raw.question === 'string' && raw.question.trim()
        ? raw.question.trim()
        : uncertainSet.has('amount')
          ? 'Enter the exact amount before approving.'
          : null);

    return {
      id: makeDraftId(index),
      type,
      amountInput,
      accountId,
      toAccountId,
      categoryId,
      personName,
      investmentName,
      investmentKind,
      unitsInput,
      priceInput,
      tradeOrder,
      ...details,
      date,
      note,
      sourcePhrase,
      uncertainFields: Array.from(uncertainSet),
      question,
      status: 'pending',
    };
  });
}

const nameOfBank = (institutions: Institution[], investment: Investment | undefined) =>
  institutions.find((i) => i.id === investment?.institutionId)?.name ?? '';

export function findPersonByName(people: Person[], name: string): Person | undefined {
  const wanted = name.trim().toLowerCase();
  return people.find((p) => p.name.toLowerCase() === wanted);
}

function dayDistance(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  if (!ay || !am || !ad || !by || !bm || !bd) return 999;
  const da = Date.UTC(ay, am - 1, ad);
  const db = Date.UTC(by, bm - 1, bd);
  return Math.abs(Math.round((da - db) / 86_400_000));
}

const DUPLICATE_STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'from',
  'paid',
  'back',
  'with',
  'got',
  'had',
  'was',
  'bill',
  'eka',
  'ekata',
  'eken',
  'mata',
  'giya',
  'gewwa',
  'dunna',
  'අද',
  'ඊයේ',
  'මම',
  'මට',
  'එක',
  'එකට',
  'ගියා',
  'ගෙව්වා',
  'දුන්නා',
]);

function extractSearchTokens(text: string): string[] {
  return text
    .normalize('NFC')
    .toLowerCase()
    .split(/[\s,.;:!?()[\]{}"'“”‘’/\\|·—–-]+/u)
    .map((t) => t.trim())
    .filter((t) => {
      if (!t || DUPLICATE_STOP_WORDS.has(t)) return false;
      const isAscii = /^[a-z0-9]+$/.test(t);
      return isAscii ? t.length >= 3 : t.length >= 2;
    });
}

function tokenOverlap(a: string, b: string): boolean {
  const tokensA = new Set(extractSearchTokens(a));
  const tokensB = extractSearchTokens(b);
  if (tokensA.size === 0 || tokensB.length === 0) return false;
  return tokensB.some((t) => tokensA.has(t));
}

/**
 * Finds potential duplicates for a draft item inside the existing ledger and within the same review batch.
 */
export function findDuplicateMatches(
  draft: VoiceDraftItem,
  currency: CurrencyCode,
  existingTransactions: Transaction[],
  batchItems: VoiceDraftItem[],
  people: Person[],
  investments: Investment[] = [],
): DuplicateMatch[] {
  if (!isEntryDraft(draft.type)) return [];
  const parsed = parseMoneyToMinor(draft.amountInput, currency, {
    allowNegative: false,
    allowZero: false,
  });
  if (!parsed.ok) return [];

  const matches: DuplicateMatch[] = [];
  const isOwed = isOwedType(draft.type);
  const isTrade = isTradeType(draft.type);
  const personId = isOwed ? findPersonByName(people, draft.personName)?.id : undefined;
  const investmentId = isTrade ? findInvestmentByName(investments, draft.investmentName)?.id : undefined;

  for (const tx of existingTransactions) {
    if (tx.type !== draft.type || tx.amountMinor !== parsed.minor) continue;
    if (dayDistance(tx.date, draft.date) > 1) continue;

    const sameAccount = tx.accountId === draft.accountId;
    const sameCategory =
      draft.type === 'transfer'
        ? tx.toAccountId === draft.toAccountId
        : isOwed
          ? Boolean(personId && tx.personId === personId)
          : isTrade
            ? Boolean(investmentId && tx.investmentId === investmentId)
            : Boolean(draft.categoryId && tx.categoryId === draft.categoryId);
    const similarNote = tokenOverlap(tx.note, draft.note);

    if (similarNote || (sameAccount && sameCategory)) {
      matches.push({
        id: tx.id,
        label: tx.note || TRANSACTION_TYPE_LABELS[tx.type],
        date: tx.date,
        amountMinor: tx.amountMinor,
        source: 'ledger',
      });
    }
  }

  for (const other of batchItems) {
    if (other.id === draft.id || other.status === 'removed') continue;
    if (other.type !== draft.type) continue;
    const otherParsed = parseMoneyToMinor(other.amountInput, currency, {
      allowNegative: false,
      allowZero: false,
    });
    if (!otherParsed.ok || otherParsed.minor !== parsed.minor) continue;
    if (dayDistance(other.date, draft.date) > 1) continue;

    const similarNote = tokenOverlap(other.note, draft.note);
    const sameCat =
      draft.type === 'transfer'
        ? other.toAccountId === draft.toAccountId
        : isOwed
          ? other.personName.trim().toLowerCase() === draft.personName.trim().toLowerCase()
          : isTrade
            ? sameName(other.investmentName, draft.investmentName)
            : Boolean(draft.categoryId && other.categoryId === draft.categoryId);

    if (similarNote || sameCat) {
      matches.push({
        id: other.id,
        label: other.note || 'Another draft item',
        date: other.date,
        amountMinor: otherParsed.minor,
        source: 'batch',
      });
    }
  }

  return matches.slice(0, 2);
}

export interface DraftApprovalCheck {
  ready: boolean;
  amountMinor?: number;
  unitsE4?: number;
  priceE4?: number;
  /** For a new deposit, or the opening balance of one. */
  terms?: DepositTerms;
  /** For something bought on a card in installments. */
  months?: number;
  /** What approving would overwrite. */
  notice?: string;
  errors: Partial<
    Record<
      | 'amount'
      | 'account'
      | 'toAccount'
      | 'category'
      | 'person'
      | 'investment'
      | 'units'
      | 'price'
      | 'rate'
      | 'tax'
      | 'start'
      | 'maturity'
      | 'accountName'
      | 'months'
      | 'date',
      string
    >
  >;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Checks a draft about an investment. Money itself is checked together with every other draft. */
function checkInvestmentDraft(
  draft: VoiceDraftItem,
  currency: CurrencyCode,
  holdings: Holding[],
  batch: VoiceDraftItem[],
): Omit<DraftApprovalCheck, 'ready' | 'amountMinor'> {
  const errors: DraftApprovalCheck['errors'] = {};
  const name = draft.investmentName.trim();
  const holding = holdings.find((h) => sameName(h.investment.name, name));
  const isAddedHere = batch.some(
    (other) =>
      other.id !== draft.id &&
      other.status !== 'removed' &&
      (other.type === 'opening' || other.type === 'buy') &&
      sameName(other.investmentName, name),
  );

  if (!name) errors.investment = 'Enter the investment’s name.';
  else if (!holding && !isAddedHere && (draft.type === 'sell' || draft.type === 'price')) {
    errors.investment = 'You don’t have this investment yet. Check the name.';
  }

  const dateProblem =
    draft.type === 'price' && holding ? priceDateProblem(holding, draft.date, toLocalIsoDate()) : '';
  if (dateProblem) errors.date = dateProblem;

  if (!draftHasUnits(draft)) {
    const opening = draft.type === 'opening' ? holding?.investment : undefined;
    const notice = replacedOpening(opening, currency);
    if (!asksForTerms(draft, holding?.investment)) return { errors, notice };
    const { terms, errors: termErrors } = checkTerms(draft);
    return { errors: { ...errors, ...termErrors }, terms, notice };
  }

  if (draft.type === 'price') {
    const price = parseScaled(draft.priceInput, 'the price of one unit', { allowZero: true });
    if (!price.ok) errors.price = price.error;
    return { errors, priceE4: price.ok ? price.scaled : undefined };
  }

  const units = parseScaled(draft.unitsInput, 'the number of units');
  if (!units.ok) errors.units = units.error;
  else if (draft.type === 'sell' && holding && !isAddedHere && units.scaled > holding.unitsE4) {
    errors.units = `You only have ${formatUnits(holding.unitsE4)} to sell.`;
  }
  return {
    errors,
    unitsE4: units.ok ? units.scaled : undefined,
    notice: replacedOpening(draft.type === 'opening' ? holding?.investment : undefined, currency),
  };
}

function replacedOpening(investment: Investment | undefined, currency: CurrencyCode): string | undefined {
  if (!investment || (investment.openingUnitsE4 === 0 && investment.openingCostMinor === 0)) return undefined;
  return `This replaces the opening balance you already have for ${investment.name}: ${describeOpening(investment, currency)}.`;
}

export function validateVoiceDraftItem(
  draft: VoiceDraftItem,
  currency: CurrencyCode,
  accounts: Account[],
  categories: Category[],
  holdings: Holding[] = [],
  batch: VoiceDraftItem[] = [],
): DraftApprovalCheck {
  const investing = isInvestmentDraft(draft.type)
    ? checkInvestmentDraft(draft, currency, holdings, batch)
    : { errors: {} };
  const errors: DraftApprovalCheck['errors'] = { ...investing.errors };
  if (draft.type === 'account') {
    const name = draft.accountName.trim();
    const isTaken =
      accounts.some((a) => sameName(a.name, name)) ||
      batch.some(
        (other) =>
          other.id !== draft.id &&
          other.status !== 'removed' &&
          other.type === 'account' &&
          sameName(other.accountName, name),
      );
    if (!name) errors.accountName = 'Enter a name for the account.';
    else if (isTaken) errors.accountName = `You already have an account called “${name}”.`;
    const balance = parseMoneyToMinor(draft.amountInput.trim() || '0', currency, { allowZero: true });
    if (!balance.ok) errors.amount = balance.error;
    return {
      ready: Object.keys(errors).length === 0,
      amountMinor: balance.ok ? balance.minor : undefined,
      errors,
    };
  }
  // A unit price is all a price update needs.
  const needsAmount = !(draft.type === 'price' && draftHasUnits(draft));
  const parsed = parseMoneyToMinor(draft.amountInput, currency, {
    allowNegative: false,
    // An investment can be worth nothing.
    allowZero: draft.type === 'price',
  });

  if (needsAmount && !parsed.ok) {
    errors.amount =
      draft.amountInput.trim() === ''
        ? 'Missing amount — enter the exact amount.'
        : parsed.error;
  }

  const accIds = new Set(
    accounts.filter((a) => a.type !== 'loan' || draft.type === 'transfer').map((a) => a.id),
  );
  if (isEntryDraft(draft.type) && (!draft.accountId || !accIds.has(draft.accountId))) {
    errors.account = 'Choose an account.';
  }

  if (draft.type === 'transfer') {
    if (!draft.toAccountId || !accIds.has(draft.toAccountId)) {
      errors.toAccount = 'Choose destination account.';
    } else if (draft.toAccountId === draft.accountId) {
      errors.toAccount = 'Choose two different accounts.';
    }
  } else if (isOwedType(draft.type)) {
    if (!draft.personName.trim()) errors.person = 'Enter the person’s name.';
  } else if (!isInvestmentDraft(draft.type)) {
    const validCat = categories.some(
      (c) =>
        c.id === draft.categoryId &&
        c.kind === (draft.type === 'income' ? 'income' : 'expense'),
    );
    if (!validCat) {
      errors.category = 'Choose a category.';
    }
  }

  if (!isCalendarDate(draft.date)) {
    errors.date = 'Choose a valid date.';
  } else if (draft.type === 'price' && draft.date > toLocalIsoDate()) {
    errors.date = 'Choose today or an earlier day.';
  }

  const { months, error: monthsError } = asksForMonths(
    draft,
    accounts.find((a) => a.id === draft.accountId),
  )
    ? checkMonths(draft.monthsInput)
    : {};
  if (monthsError) errors.months = monthsError;

  return {
    ...investing,
    months,
    ready: Object.keys(errors).length === 0,
    amountMinor: parsed.ok ? parsed.minor : undefined,
    errors,
  };
}

/**
 * Drafts that take more out of an account than it has, with what to say about it. Everything coming
 * in from the same note counts, and so does what goes out before it.
 */
export function findLowBalances(
  drafts: VoiceDraftItem[],
  accounts: Account[],
  balanceFor: BalanceFor,
  currency: CurrencyCode,
): Record<string, string> {
  const moves = drafts.flatMap((draft) => {
    const amount = parseMoneyToMinor(draft.amountInput, currency);
    const { type } = draft;
    return amount.ok && isEntryDraft(type)
      ? [{ draft, minor: amount.minor, direction: accountDirection(type) }]
      : [];
  });
  const change: Record<string, number> = {};
  const add = (accountId: string, minor: number) => {
    change[accountId] = (change[accountId] ?? 0) + minor;
  };
  for (const { draft, minor, direction } of moves) {
    if (direction > 0) add(draft.accountId, minor);
    else if (draft.type === 'transfer') add(draft.toAccountId, minor);
  }
  const found: Record<string, string> = {};
  for (const { draft, minor, direction } of moves) {
    if (direction > 0) continue;
    const balance = balanceFor(draft.accountId, draft.date);
    const text = lowBalanceText(
      accounts.find((a) => a.id === draft.accountId),
      balance === undefined ? undefined : balance + (change[draft.accountId] ?? 0),
      minor,
      currency,
    );
    if (text) found[draft.id] = text;
    add(draft.accountId, -minor);
  }
  return found;
}

/**
 * Applies an edit to a draft: works out the third of amount, units and price, and takes the kind
 * from the investment when the name is one that exists.
 */
export function applyInvestmentEdit(
  previous: VoiceDraftItem,
  patch: Partial<VoiceDraftItem>,
  currency: CurrencyCode,
  investments: Investment[],
): VoiceDraftItem {
  const draft = { ...previous, ...patch };
  const known = findInvestmentByName(investments, draft.investmentName);
  const next = followDays(previous, { ...draft, investmentKind: known?.kind ?? draft.investmentKind });
  if (!draftHasUnits(next) || next.type === 'price') return next;
  for (const [key, field] of [
    ['amountInput', 'amount'],
    ['unitsInput', 'units'],
    ['priceInput', 'price'],
  ] as const) {
    if (key in patch) {
      const tradeOrder = lastTyped(next.tradeOrder, field);
      return { ...fillTrade(next, tradeOrder, currency), tradeOrder };
    }
  }
  return next;
}

export interface TranscriptSegment {
  text: string;
  highlighted: boolean;
}

/**
 * Safely splits transcript text so the exact sourcePhrase can be highlighted in JSX without raw HTML injection.
 */
export function splitTranscriptByPhrase(
  transcript: string,
  phrase: string,
): TranscriptSegment[] {
  const normTranscript = transcript.normalize('NFC');
  const cleanPhrase = phrase.normalize('NFC').trim();
  if (!normTranscript || !cleanPhrase) {
    return [{ text: normTranscript, highlighted: false }];
  }

  const lowerTranscript = normTranscript.toLowerCase();
  const lowerPhrase = cleanPhrase.toLowerCase();
  let idx = lowerTranscript.indexOf(lowerPhrase);
  let matchLen = cleanPhrase.length;

  // Fall back to trimming trailing punctuation if the model added/omitted a period or comma.
  if (idx === -1) {
    const stripped = cleanPhrase.replace(/^["'“”‘’\s]+|["'“”‘’,.;:!?()\s]+$/gu, '');
    if (stripped.length >= 2) {
      idx = lowerTranscript.indexOf(stripped.toLowerCase());
      matchLen = stripped.length;
    }
  }

  if (idx === -1) {
    return [{ text: normTranscript, highlighted: false }];
  }

  const segments: TranscriptSegment[] = [];
  if (idx > 0) {
    segments.push({ text: normTranscript.slice(0, idx), highlighted: false });
  }
  segments.push({
    text: normTranscript.slice(idx, idx + matchLen),
    highlighted: true,
  });
  const end = idx + matchLen;
  if (end < normTranscript.length) {
    segments.push({ text: normTranscript.slice(end), highlighted: false });
  }
  return segments;
}

/** An audio file with nothing recorded still has a header of 100 bytes or more. */
const MIN_RECORDING_BYTES = 300;
const MIN_RECORDING_MS = 500;

/** Why a finished recording can't be sent, or null when it can. */
export function recordingProblem(bytes: number, elapsedMs: number): string | null {
  if (elapsedMs < MIN_RECORDING_MS) {
    return 'That was too short. Tap the mic, say your note, then tap again to stop.';
  }
  if (bytes < MIN_RECORDING_BYTES) {
    return 'No sound was recorded. Check your microphone, then try again.';
  }
  return null;
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read the audio recording.'));
    reader.readAsDataURL(blob);
  });
}

export const UNCERTAIN_FIELD_LABELS: Record<VoiceUncertainField, string> = {
  amount: 'Amount missing',
  account: 'Confirm account',
  toAccount: 'Confirm destination',
  category: 'Confirm category',
  person: 'Confirm person',
  investment: 'Confirm investment',
  units: 'Confirm units',
  bank: 'Confirm bank',
  terms: 'Confirm interest and term',
  date: 'Confirm date',
  type: 'Confirm type',
};
