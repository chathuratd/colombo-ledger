import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentType,
} from 'react';
import { AlertCircle, X } from 'lucide-react';
import type {
  Account,
  AccountDraft,
  AccountType,
  AppRoute,
  AppSettings,
  BillType,
  Budget,
  Category,
  CategoryKind,
  CurrencyCode,
  InstallmentPlan,
  Institution,
  Investment,
  InvestmentValue,
  InvestmentKind,
  Person,
  RecurringFrequency,
  RecurringRule,
  SavingsGoal,
  ThemeMode,
  Transaction,
  TransactionDraft,
  TransactionType,
  UndoEntry,
} from './types';
import { DEFAULT_CURRENCY, isOwedType, isTradeType, tracksUnits } from './types';
import {
  clearAllLedgerData,
  deleteAccountRecord,
  deleteBudgetsBulk,
  deleteCategoryRecord,
  deleteGoalRecord,
  deleteInstitutionRecord,
  deleteInvestmentRecord,
  deletePersonRecord,
  deleteRecurringRecord,
  deleteTransactionRecord,
  loadLedger,
  mergeCategoryRecords,
  putAccount,
  putAccountsBulk,
  putBudgetsBulk,
  putCategoriesBulk,
  putCategory,
  putGoal,
  putInstitution,
  putInstitutionsBulk,
  saveDepositStep,
  saveInstallmentPlan,
  saveLoanPayment,
  putInvestmentsBulk,
  putInvestmentValuesBulk,
  putPeopleBulk,
  putPerson,
  putRecurring,
  putSettings,
  putTransaction,
  putTransactionsBulk,
  recordRecurring,
  refreshLedger,
  resetToSampleData,
  restoreFullBackup,
  sortAccountsStable,
  undoRecordRecurring,
  type LedgerSnapshot,
} from './lib/db';
import { accountColorOf, nextAccountColor } from './lib/accountColors';
import { accountNoun } from './lib/accountGroups';
import { formatMonthName, toLocalIsoDate, toMonthKey } from './lib/dates';
import {
  chargeIdsOf,
  computeCredit,
  confirmLoanPayment,
  earlyChargeIdOf,
  feeIdOf,
  firstPaymentDate,
  interestIdOf,
  otherOwedMinor,
  planOfEntry,
  type CardInfo,
  type LoanInfo,
  type LoanPayment,
  type PlanInfo,
} from './lib/credit';
import { creditDraftOf } from './lib/creditDraft';
import {
  confirmClosing,
  confirmInterest,
  confirmRenewal,
  depositInfo,
  type DepositChange,
  type InterestPayment,
  type Renewal,
} from './lib/fixedDeposits';
import { findInstitutionByName, groupByInstitution, sortInstitutions } from './lib/institutions';
import {
  applyInvestmentUpdates,
  computePortfolio,
  findInvestmentByName,
  withInvestmentDetails,
  withNamedInvestments,
  type Holding,
  type InvestmentUpdate,
} from './lib/investments';
import { computeAccountBalances, countTransactionsForAccount } from './lib/ledger';
import { hasOwnMoney, type BalanceFor } from './lib/lowBalance';
import { formatMinor, minorToInputString } from './lib/money';
import { DEFAULT_FILTERS } from './lib/filters';
import { parseHash, toHash, type PlanTab } from './lib/navigation';
import { computeOwedSummary, findPersonByName } from './lib/owed';
import {
  nextDueDateAfter,
  planBudgetChange,
  withFollowedAmounts,
  type BudgetChange,
} from './lib/planning';
import { describeProblem } from './lib/problems';
import { onReminderTap } from './lib/reminderDevice';
import { deviceIsDark, onDeviceThemeChange, readTheme, saveTheme } from './lib/theme';
import { fillTrade, scaledToInputString } from './lib/units';
import { useAppLocation } from './lib/useAppLocation';
import { useStableHandlers } from './lib/useStableHandlers';
import {
  CREATE_CATEGORY,
  csvCategoryKey,
  listUnknownCategories,
  type CsvImportPreview,
  type FullLedgerBackup,
} from './lib/portability';
import { withLatestValues } from './lib/worth';
import { AccountDrawer, type AccountPayload } from './components/AccountDrawer';
import { AccountsView } from './components/AccountsView';
import { AppShell } from './components/AppShell';
import { CreditDetailsSheet, PlanDetailsSheet, type CreditHandlers } from './components/CreditDetailsSheet';
import {
  InstallmentsSheet,
  PayCardSheet,
  payingAccounts,
  PayLoanSheet,
  SettleSheet,
  StatementSheet,
  type InstallmentTerms,
} from './components/CreditSheets';
import { DepositSheet, EndDepositSheet, RecordInterestSheet } from './components/DepositSheets';
import { BalanceSheet } from './components/BalanceSheet';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ErrorState, LoadingLedgerSkeleton } from './components/FeedbackStates';
import {
  InvestmentSheet,
  PricesSheet,
  type InvestmentPayload,
} from './components/InvestmentSheets';
import type { InvestmentHandlers } from './components/InvestmentRow';
import { InstitutionsView, type AccountHandlers, type Linkable } from './components/InstitutionsView';
import { InvestmentsView } from './components/InvestmentsView';
import { OverviewView } from './components/OverviewView';
import { InvestmentDetailsSheet } from './components/InvestmentDetailsSheet';
import { PersonDetailsSheet } from './components/PersonDetailsSheet';
import {
  PersonSheet,
  RecordBillSheet,
  type BillRecord,
  type PersonPayload,
} from './components/PlanSheets';
import { PlanView } from './components/PlanView';
import { TransactionDrawer } from './components/TransactionDrawer';
import { TransactionsView } from './components/TransactionsView';
import { UndoToast } from './components/UndoToast';
import { iconBtn } from './components/ui';
import type { ApprovedVoiceItem, VoiceEntrySheet as VoiceEntrySheetType } from './components/VoiceEntrySheet';

// These are fetched on their own, so the app opens sooner. See loadOtherParts.
const loadReports = () => import('./components/ReportsView');
const loadSettings = () => import('./components/SettingsView');
const loadVoice = () => import('./components/VoiceEntrySheet');

// A page is drawn again only when what it shows has changed, not when a form opens on top of it.
const HomePage = memo(OverviewView);
const HistoryPage = memo(TransactionsView);
const AccountsPage = memo(AccountsView);
const InvestmentsPage = memo(InvestmentsView);
const BanksPage = memo(InstitutionsView);
const PlanPage = memo(PlanView);
const ReportsPage = lazy(async () => ({ default: memo((await loadReports()).ReportsView) }));
const SettingsPage = lazy(async () => ({ default: memo((await loadSettings()).SettingsView) }));
const WelcomePage = lazy(async () => ({
  default: (await import('./components/WelcomeView')).WelcomeView,
}));

/**
 * Fetches the rest while nothing else is going on. Opening it later then needs no waiting and no
 * connection, and still works after a new version has replaced these files.
 */
function loadOtherParts(): () => void {
  const load = () => void Promise.allSettled([loadVoice(), loadReports(), loadSettings()]);
  // Not in every Safari.
  if (typeof window.requestIdleCallback !== 'function') {
    const timer = window.setTimeout(load, 1000);
    return () => window.clearTimeout(timer);
  }
  const id = window.requestIdleCallback(load, { timeout: 3000 });
  return () => window.cancelIdleCallback(id);
}

function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

const nameOf = (items: Array<{ id: string; name: string }>, id: string | undefined) =>
  items.find((item) => item.id === id)?.name;

const DEFAULT_SETTINGS: AppSettings = {
  id: 'app',
  currency: DEFAULT_CURRENCY,
  // index.html applies this before first paint; start from the same value.
  theme: readTheme(),
  seeded: true,
};

const LAST_ACCOUNT_STORAGE_KEY = 'colombo-ledger-last-account';

function readLastAccountId(): string {
  try {
    return window.localStorage.getItem(LAST_ACCOUNT_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function writeLastAccountId(id: string) {
  try {
    if (id) window.localStorage.setItem(LAST_ACCOUNT_STORAGE_KEY, id);
  } catch {
    // Ignore storage errors in private browsing.
  }
}

/** Coming back to the app after this long picks up changes made on other devices. */
const REFRESH_AFTER_MS = 60_000;

/** The signed-in app. AuthGate mounts a fresh copy for each user, so nothing carries over. */
export default function App({
  email,
  onSignOut,
}: {
  email: string;
  /** Resolves to an error message, or an empty string when signed out. */
  onSignOut: () => Promise<string>;
}) {
  const [status, setStatus] = useState<'loading' | 'welcome' | 'ready' | 'error'>('loading');
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');

  const [institutions, setInstitutions] = useState<Institution[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [recurring, setRecurring] = useState<RecurringRule[]>([]);
  const [storedGoals, setGoals] = useState<SavingsGoal[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [investments, setInvestments] = useState<Investment[]>([]);
  const [investmentValues, setInvestmentValues] = useState<InvestmentValue[]>([]);
  const [installmentPlans, setInstallmentPlans] = useState<InstallmentPlan[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);

  const { location, navigate, goBack, filters, setFilters, startAction, clearStartAction } =
    useAppLocation();
  const { route, planTab } = location;
  useEffect(
    () =>
      onReminderTap((hash) => {
        // Never leaves a form that is open.
        if (!document.querySelector('dialog[open]')) navigate(parseHash(hash));
      }),
    [navigate],
  );
  const [selectedMonth, setSelectedMonth] = useState<string>(() => toMonthKey());

  const [txDrawerOpen, setTxDrawerOpen] = useState(false);
  const [txDrawerMode, setTxDrawerMode] = useState<'create' | 'edit'>('create');
  const [txInitialDraft, setTxInitialDraft] = useState<TransactionDraft>({
    type: 'expense',
    amountInput: '',
    accountId: '',
    toAccountId: '',
    categoryId: '',
    personId: '',
    investmentId: '',
    unitsInput: '',
    priceInput: '',
    date: toLocalIsoDate(),
    note: '',
  });

  const [accountDrawerOpen, setAccountDrawerOpen] = useState(false);
  const [accountDrawerMode, setAccountDrawerMode] = useState<'create' | 'edit'>('create');
  const [accountInitialDraft, setAccountInitialDraft] = useState<AccountDraft>({
    name: '',
    type: 'cash',
    color: 'ochre',
    openingBalanceInput: '',
    institutionId: '',
    note: '',
    credit: creditDraftOf(undefined, DEFAULT_CURRENCY),
  });

  const [voiceOpen, setVoiceOpen] = useState(false);
  // Stays once it has been opened, because it keeps drafts that aren't approved yet.
  const [VoiceSheet, setVoiceSheet] = useState<ComponentType<
    Parameters<typeof VoiceEntrySheetType>[0]
  > | null>(null);
  const openVoice = useCallback(async () => {
    try {
      const { VoiceEntrySheet } = await loadVoice();
      setVoiceSheet(() => VoiceEntrySheet);
      setVoiceOpen(true);
    } catch (error) {
      const { title, message } = describeProblem(error, navigator.onLine);
      setActionError(`${title}. ${message}`);
    }
  }, []);

  // Stays mounted while it animates out; a new id resets the form on each open.
  const [moneySheet, setMoneySheet] = useState<{
    id: number;
    open: boolean;
    target:
      | { kind: 'record'; rule: RecurringRule }
      | { kind: 'balance'; account: Account }
      | { kind: 'investment'; investment?: Investment; institutionId?: string }
      | { kind: 'prices'; holdings: Holding[] }
      | { kind: 'person'; person: Person }
      | { kind: 'person-form'; person?: Person }
      | { kind: 'investment-details'; holding: Holding }
      | { kind: 'deposit'; holding: Holding }
      | { kind: 'deposit-interest'; holding: Holding }
      | { kind: 'deposit-end'; holding: Holding }
      | { kind: 'credit'; accountId: string }
      | { kind: 'pay-card'; card: CardInfo }
      | { kind: 'statement'; card: CardInfo }
      | { kind: 'pay-loan'; loan: LoanInfo }
      | { kind: 'plan'; info: PlanInfo }
      | { kind: 'installments'; account: Account; purchase?: Transaction; current?: PlanInfo }
      | { kind: 'settle'; info: PlanInfo };
  } | null>(null);
  type MoneySheetTarget = NonNullable<typeof moneySheet>['target'];
  const openMoneySheet = useCallback((target: MoneySheetTarget) => {
    setActionError('');
    setMoneySheet((prev) => ({ id: (prev?.id ?? 0) + 1, open: true, target }));
  }, []);
  const closeMoneySheet = useCallback(
    () => setMoneySheet((prev) => prev && { ...prev, open: false }),
    [],
  );

  const [undoEntry, setUndoEntry] = useState<UndoEntry | null>(null);
  const [noticeToast, setNoticeToast] = useState<{ id: string; label: string } | null>(null);
  const undoTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const loadedAtRef = useRef(0);
  const applySnapshot = useCallback((snapshot: LedgerSnapshot) => {
    setInstitutions(sortInstitutions(snapshot.institutions));
    setAccounts(snapshot.accounts);
    setCategories(snapshot.categories);
    setTransactions(snapshot.transactions);
    setBudgets(snapshot.budgets);
    setRecurring(snapshot.recurring);
    setGoals(snapshot.goals);
    setPeople(snapshot.people);
    setInvestments(snapshot.investments);
    setInvestmentValues(snapshot.investmentValues);
    setInstallmentPlans(snapshot.installmentPlans);
    setSettings(snapshot.settings);
    setStatus('ready');
    loadedAtRef.current = Date.now();
  }, []);

  const loadData = useCallback(async () => {
    setStatus('loading');
    setLoadError('');
    try {
      const snapshot = await loadLedger();
      if (snapshot) applySnapshot(snapshot);
      else setStatus('welcome');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to open your ledger.');
      setStatus('error');
    }
  }, [applySnapshot]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (status === 'ready') return loadOtherParts();
  }, [status]);

  useEffect(() => {
    if (status !== 'ready') return;
    const onVisible = async () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - loadedAtRef.current < REFRESH_AFTER_MS) return;
      // Never change what is under an open form.
      const formOpen = () => document.querySelector('dialog[open]') !== null;
      if (formOpen()) return;
      try {
        const snapshot = await refreshLedger();
        if (snapshot && !formOpen()) applySnapshot(snapshot);
      } catch {
        // Offline or a hiccup: keep showing what is already here.
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [status, applySnapshot]);

  // The database writes down each new price as an investment is saved. Do the same here.
  useEffect(() => {
    setInvestmentValues((prev) => withLatestValues(prev, investments));
  }, [investments]);

  const deviceDark = useSyncExternalStore(onDeviceThemeChange, deviceIsDark);
  const isDark = settings.theme === 'auto' ? deviceDark : settings.theme === 'dark';
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    // Colour the phone's status bar to match the app bar.
    const appBarColor = getComputedStyle(document.documentElement).getPropertyValue('--bg-sheet').trim();
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', appBarColor);
  }, [isDark]);
  const changeTheme = useCallback((theme: ThemeMode) => {
    saveTheme(theme);
    setSettings((prev) => ({ ...prev, theme }));
  }, []);

  const showUndo = useCallback((entry: UndoEntry) => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setNoticeToast(null);
    setUndoEntry(entry);
    undoTimerRef.current = window.setTimeout(() => {
      setUndoEntry(null);
      undoTimerRef.current = null;
    }, 8000);
  }, []);

  const showNotice = useCallback((label: string) => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoEntry(null);
    setNoticeToast({ id: createId('note'), label });
    noticeTimerRef.current = window.setTimeout(() => {
      setNoticeToast(null);
      noticeTimerRef.current = null;
    }, 3200);
  }, []);

  const dismissUndo = useCallback(() => {
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setUndoEntry(null);
    setNoticeToast(null);
  }, []);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null) window.clearTimeout(undoTimerRef.current);
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    };
  }, []);

  // Entries dated later wait for their day, so today's figures match what is really there.
  const todayIso = toLocalIsoDate();
  const balances = useMemo(
    () => computeAccountBalances(accounts, transactions, todayIso),
    [accounts, transactions, todayIso],
  );
  const laterBalances = useMemo(
    () => computeAccountBalances(accounts, transactions, '9999-12-31'),
    [accounts, transactions],
  );
  const activeAccounts = useMemo(() => accounts.filter((a) => !a.archived), [accounts]);
  /** Where money can be spent from. A loan only takes part in transfers. */
  const spendingAccounts = useMemo(
    () => activeAccounts.filter((a) => a.type !== 'loan'),
    [activeAccounts],
  );
  const credit = useMemo(
    () => computeCredit(accounts, transactions, installmentPlans, todayIso),
    [accounts, transactions, installmentPlans, todayIso],
  );
  const owed = useMemo(
    () => computeOwedSummary(people, transactions, todayIso),
    [people, transactions, todayIso],
  );
  /** For pickers: whoever has something open comes first. */
  const peopleByBalance = useMemo(
    () => [...owed.open, ...owed.settled].map((row) => row.person),
    [owed],
  );
  const personBalances = useMemo(
    () => Object.fromEntries(owed.open.map((row) => [row.person.id, row.balanceMinor])),
    [owed],
  );

  const portfolio = useMemo(
    () => computePortfolio(investments, transactions, settings.currency, todayIso),
    [investments, transactions, settings.currency, todayIso],
  );
  /** Goals that follow an account or investment show what is in it now. */
  const goals = useMemo(
    () => withFollowedAmounts(storedGoals, balances, portfolio.byId),
    [storedGoals, balances, portfolio],
  );
  /** What is held at each bank or company. */
  const banks = useMemo(
    () => groupByInstitution(institutions, accounts, portfolio.open, balances),
    [institutions, accounts, portfolio, balances],
  );
  /** For pickers: the one used last comes first, and the ones no longer held last. */
  const investmentsByUse = useMemo(() => {
    const lastUsed = new Map<string, string>();
    for (const tx of transactions) {
      if (tx.investmentId && tx.createdAt > (lastUsed.get(tx.investmentId) ?? '')) {
        lastUsed.set(tx.investmentId, tx.createdAt);
      }
    }
    const usedAt = (holding: Holding) => lastUsed.get(holding.investment.id) ?? '';
    return [portfolio.open, portfolio.closed].flatMap((holdings) =>
      [...holdings].sort((a, b) => usedAt(b).localeCompare(usedAt(a))).map((h) => h.investment),
    );
  }, [portfolio, transactions]);
  const holdingFor = useCallback(
    (investmentId: string, dateIso: string, exceptId?: string): Holding | undefined => {
      const investment = investments.find((i) => i.id === investmentId);
      return (
        investment &&
        computePortfolio(
          [investment],
          transactions.filter((t) => t.id !== exceptId),
          settings.currency,
          dateIso,
        ).byId[investmentId]
      );
    },
    [investments, transactions, settings.currency],
  );

  /** What an account has for an entry on a day. One in the past still comes out of today's balance. */
  const balanceFor = useCallback<BalanceFor>(
    (accountId, dateIso, exceptId) => {
      const account = accounts.find((a) => a.id === accountId);
      return (
        account &&
        computeAccountBalances(
          [account],
          transactions.filter((t) => t.id !== exceptId),
          dateIso > todayIso ? dateIso : todayIso,
        )[accountId]
      );
    },
    [accounts, transactions, todayIso],
  );

  const transactionCountByCategory = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const tx of transactions) {
      if (tx.categoryId) {
        counts[tx.categoryId] = (counts[tx.categoryId] ?? 0) + 1;
      }
    }
    return counts;
  }, [transactions]);

  const recentCategoryIdsByType = useMemo(() => {
    const expense: string[] = [];
    const income: string[] = [];
    const validIds = new Set(categories.map((c) => c.id));
    const sorted = [...transactions].sort((a, b) => {
      const cmp = b.date.localeCompare(a.date);
      return cmp !== 0 ? cmp : b.createdAt.localeCompare(a.createdAt);
    });
    for (const tx of sorted) {
      if (!tx.categoryId || !validIds.has(tx.categoryId)) continue;
      if (tx.type === 'expense' && expense.length < 4 && !expense.includes(tx.categoryId)) {
        expense.push(tx.categoryId);
      } else if (tx.type === 'income' && income.length < 4 && !income.includes(tx.categoryId)) {
        income.push(tx.categoryId);
      }
      if (expense.length >= 4 && income.length >= 4) break;
    }
    return { expense, income };
  }, [transactions, categories]);

  const openNewTransaction = useCallback(
    (initialType: TransactionType = 'expense', prefill: Partial<TransactionDraft> = {}) => {
      const remembered = readLastAccountId();
      const defaultAccount =
        spendingAccounts.find((a) => a.id === remembered)?.id ?? spendingAccounts[0]?.id ?? '';
      const secondAccount = spendingAccounts.find((a) => a.id !== defaultAccount)?.id ?? '';
      const matchingCats = categories.filter((c) =>
        initialType === 'income' ? c.kind === 'income' : c.kind === 'expense',
      );
      const recentList =
        initialType === 'income'
          ? recentCategoryIdsByType.income
          : recentCategoryIdsByType.expense;
      const smartCategoryId =
        initialType === 'transfer' || isOwedType(initialType) || isTradeType(initialType)
          ? ''
          : recentList.find((id) => matchingCats.some((c) => c.id === id)) ??
            matchingCats[0]?.id ??
            '';
      const draft: TransactionDraft = {
        type: initialType,
        amountInput: '',
        accountId: defaultAccount,
        toAccountId: initialType === 'transfer' ? secondAccount : '',
        categoryId: smartCategoryId,
        personId: '',
        investmentId: isTradeType(initialType) ? (investmentsByUse[0]?.id ?? '') : '',
        unitsInput: '',
        priceInput: '',
        date: toLocalIsoDate(),
        note: '',
        ...prefill,
      };
      const holding = portfolio.byId[draft.investmentId];
      const isPriced =
        isTradeType(initialType) && holding?.priceE4 && tracksUnits(holding.investment.kind);
      if (isPriced) draft.priceInput = scaledToInputString(holding.priceE4!);
      setTxDrawerMode('create');
      setTxInitialDraft(
        isPriced ? fillTrade(draft, ['price', 'amount', 'units'], settings.currency) : draft,
      );
      setActionError('');
      setTxDrawerOpen(true);
    },
    [
      activeAccounts,
      categories,
      recentCategoryIdsByType,
      investmentsByUse,
      portfolio,
      settings.currency,
    ],
  );

  const openEditTransaction = useCallback(
    (tx: Transaction) => {
      setTxDrawerMode('edit');
      const draft: TransactionDraft = {
        id: tx.id,
        type: tx.type,
        amountInput: minorToInputString(tx.amountMinor, settings.currency),
        accountId: tx.accountId,
        toAccountId: tx.toAccountId ?? '',
        categoryId: tx.categoryId ?? '',
        personId: tx.personId ?? '',
        investmentId: tx.investmentId ?? '',
        unitsInput: tx.unitsE4 ? scaledToInputString(tx.unitsE4) : '',
        priceInput: '',
        date: tx.date,
        note: tx.note,
      };
      setTxInitialDraft(
        tx.unitsE4 ? fillTrade(draft, ['amount', 'units', 'price'], settings.currency) : draft,
      );
      setActionError('');
      setTxDrawerOpen(true);
    },
    [settings.currency],
  );

  const handleSaveTransaction = useCallback(
    async (
      payload: {
        id?: string;
        type: TransactionType;
        amountMinor: number;
        accountId: string;
        toAccountId?: string;
        categoryId?: string;
        personId?: string;
        investmentId?: string;
        unitsE4?: number;
        date: string;
        note: string;
      },
      addAnother: boolean,
    ): Promise<boolean> => {
      setActionError('');
      const now = new Date().toISOString();
      try {
        if (payload.id) {
          const previous = transactions.find((t) => t.id === payload.id);
          const plan = planOfEntry(installmentPlans, payload.id);
          if (
            plan &&
            previous &&
            (payload.amountMinor !== previous.amountMinor ||
              payload.accountId !== previous.accountId ||
              payload.type !== previous.type ||
              payload.date > plan.firstDate)
          ) {
            setActionError(
              `This entry is part of the installments “${plan.name}”, so its amount and account stay as they are. Remove the installments first.`,
            );
            return false;
          }
          const updated: Transaction = {
            id: payload.id,
            type: payload.type,
            amountMinor: payload.amountMinor,
            accountId: payload.accountId,
            toAccountId: payload.toAccountId,
            categoryId: payload.categoryId,
            personId: payload.personId,
            investmentId: payload.investmentId,
            unitsE4: payload.unitsE4,
            date: payload.date,
            note: payload.note,
            source: previous?.source ?? 'manual',
            createdAt: previous?.createdAt ?? now,
            updatedAt: now,
          };
          await putTransaction(updated);
          setTransactions((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
          setTxDrawerOpen(false);
          if (previous) {
            showUndo({
              id: createId('undo'),
              label: 'Entry updated',
              kind: 'update-transaction',
              previousTransaction: previous,
            });
          }
        } else {
          const created: Transaction = {
            id: createId('tx'),
            type: payload.type,
            amountMinor: payload.amountMinor,
            accountId: payload.accountId,
            toAccountId: payload.toAccountId,
            categoryId: payload.categoryId,
            personId: payload.personId,
            investmentId: payload.investmentId,
            unitsE4: payload.unitsE4,
            date: payload.date,
            note: payload.note,
            source: 'manual',
            createdAt: now,
            updatedAt: now,
          };
          await putTransaction(created);
          writeLastAccountId(created.accountId);
          setTransactions((prev) => [created, ...prev]);
          setSelectedMonth(created.date.slice(0, 7));
          if (!addAnother) {
            setTxDrawerOpen(false);
          }
          showUndo({
            id: createId('undo'),
            label: created.note ? `Added “${created.note}”` : 'Entry added',
            kind: 'create-transaction',
            createdTransactionId: created.id,
          });
        }
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save transaction.');
        return false;
      }
    },
    [transactions, installmentPlans, showUndo],
  );

  /** Adds an entry made by the app itself, with Undo. Resolves to false when saving failed. */
  const addEntry = useCallback(
    async (
      entry: Omit<Transaction, 'id' | 'source' | 'createdAt' | 'updatedAt'>,
      label: string,
    ): Promise<boolean> => {
      setActionError('');
      const now = new Date().toISOString();
      const created: Transaction = {
        ...entry,
        id: createId('tx'),
        source: 'manual',
        createdAt: now,
        updatedAt: now,
      };
      try {
        await putTransaction(created);
        setTransactions((prev) => [created, ...prev]);
        setSelectedMonth(created.date.slice(0, 7));
        showUndo({
          id: createId('undo'),
          label,
          kind: 'create-transaction',
          createdTransactionId: created.id,
        });
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save the entry.');
        return false;
      }
    },
    [showUndo],
  );

  const repeatingRef = useRef(false);
  const handleRepeatTransaction = useCallback(
    async (tx: Transaction) => {
      const usable = (id?: string) => activeAccounts.some((a) => a.id === id);
      const isComplete =
        usable(tx.accountId) &&
        (tx.type !== 'transfer' || usable(tx.toAccountId)) &&
        (tx.type === 'transfer' || Boolean(tx.categoryId || tx.personId));
      if (!isComplete) {
        // Something it used is archived or missing, or it's about units, whose price has moved on.
        openNewTransaction(tx.type, {
          amountInput: minorToInputString(tx.amountMinor, settings.currency),
          accountId: usable(tx.accountId) ? tx.accountId : '',
          toAccountId: usable(tx.toAccountId) ? tx.toAccountId : '',
          categoryId: tx.categoryId ?? '',
          personId: tx.personId ?? '',
          investmentId: tx.investmentId ?? '',
          note: tx.note,
        });
        return;
      }
      // A double tap must not add it twice.
      if (repeatingRef.current) return;
      repeatingRef.current = true;
      const { type, amountMinor, accountId, toAccountId, categoryId, personId, investmentId, note } = tx;
      const saved = await addEntry(
        {
          type,
          amountMinor,
          accountId,
          toAccountId,
          categoryId,
          personId,
          investmentId,
          note,
          date: toLocalIsoDate(),
        },
        note ? `Added “${note}” for today` : 'Entry added for today',
      );
      repeatingRef.current = false;
      if (saved) setTxDrawerOpen(false);
    },
    [activeAccounts, addEntry, openNewTransaction, settings.currency],
  );

  const handleCorrectBalance = useCallback(
    (account: Account, differenceMinor: number, categoryId?: string): Promise<boolean> =>
      addEntry(
        {
          type: differenceMinor < 0 ? 'expense' : 'income',
          amountMinor: Math.abs(differenceMinor),
          accountId: account.id,
          categoryId,
          date: toLocalIsoDate(),
          note: 'Balance correction',
        },
        `Corrected ${account.name}`,
      ),
    [addEntry],
  );

  /** Finds people by name, and adds the ones that aren't there yet. */
  const ensurePeople = useCallback(
    async (names: string[]): Promise<Person[]> => {
      const now = new Date().toISOString();
      const added: Person[] = [];
      for (const name of names) {
        if (findPersonByName([...people, ...added], name)) continue;
        added.push({
          id: createId('per'),
          name: name.trim(),
          openingBalanceMinor: 0,
          createdAt: now,
          updatedAt: now,
        });
      }
      await putPeopleBulk(added);
      if (added.length > 0) setPeople((prev) => [...prev, ...added]);
      return [...people, ...added];
    },
    [people],
  );

  const handleAddPersonByName = useCallback(
    async (name: string): Promise<string | null> => {
      setActionError('');
      try {
        return findPersonByName(await ensurePeople([name]), name)?.id ?? null;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to add person.');
        return null;
      }
    },
    [ensurePeople],
  );

  const handleSavePerson = useCallback(
    async (payload: PersonPayload): Promise<boolean> => {
      setActionError('');
      const now = new Date().toISOString();
      const existing = people.find((p) => p.id === payload.id);
      const record: Person = {
        id: existing?.id ?? createId('per'),
        name: payload.name,
        openingBalanceMinor: payload.openingBalanceMinor,
        note: payload.note,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      try {
        await putPerson(record);
        setPeople((prev) =>
          existing ? prev.map((p) => (p.id === record.id ? record : p)) : [...prev, record],
        );
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save person.');
        return false;
      }
    },
    [people],
  );

  const handleDeletePerson = useCallback(
    async (person: Person) => {
      setActionError('');
      try {
        await deletePersonRecord(person.id);
        setPeople((prev) => prev.filter((p) => p.id !== person.id));
        showUndo({
          id: createId('undo'),
          label: `Deleted “${person.name}”`,
          kind: 'delete-person',
          previousPerson: person,
        });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to delete person.');
      }
    },
    [showUndo],
  );

  const viewPerson = useCallback(
    (personId: string) => {
      setFilters({ ...DEFAULT_FILTERS, personId });
      navigate({ route: 'transactions' });
    },
    [navigate],
  );

  /** Resolves to the new investment's id, or null when saving failed. */
  const handleAddInvestmentByName = useCallback(
    async (name: string, kind: InvestmentKind): Promise<string | null> => {
      setActionError('');
      const all = withNamedInvestments(
        investments,
        [{ name, kind }],
        () => createId('inv'),
        new Date().toISOString(),
      );
      try {
        await putInvestmentsBulk(all.slice(investments.length));
        setInvestments(all);
        return findInvestmentByName(all, name)?.id ?? null;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to add investment.');
        return null;
      }
    },
    [investments],
  );

  const handleSaveInvestment = useCallback(
    async (payload: InvestmentPayload): Promise<boolean> => {
      setActionError('');
      const now = new Date().toISOString();
      const existing = investments.find((i) => i.id === payload.id);
      const record: Investment = {
        ...payload,
        id: existing?.id ?? createId('inv'),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      try {
        await putInvestmentsBulk([record]);
        setInvestments((prev) =>
          existing ? prev.map((i) => (i.id === record.id ? record : i)) : [...prev, record],
        );
        if (existing) {
          showUndo({
            id: createId('undo'),
            label: `Updated “${record.name}”`,
            kind: 'update-investments',
            previousInvestments: [existing],
          });
        } else {
          showNotice(`Added “${record.name}”`);
        }
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save investment.');
        return false;
      }
    },
    [investments, showUndo, showNotice],
  );

  const handleUpdatePrices = useCallback(
    async (updated: Investment[]): Promise<boolean> => {
      setActionError('');
      const byId = new Map(updated.map((i) => [i.id, i]));
      try {
        await putInvestmentsBulk(updated);
        setInvestments((prev) => prev.map((i) => byId.get(i.id) ?? i));
        showUndo({
          id: createId('undo'),
          label:
            updated.length === 1 ? `Updated “${updated[0].name}”` : `Updated ${updated.length} prices`,
          kind: 'update-investments',
          previousInvestments: investments.filter((i) => byId.has(i.id)),
        });
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save the new prices.');
        return false;
      }
    },
    [investments, showUndo],
  );

  /** With no fitting one it's left open, rather than filed under something like Salary. */
  const interestCategoryId = useMemo((): string | undefined => {
    const income = categories.filter((c) => c.kind === 'income');
    return (
      income.find((c) => /interest|dividend|invest/i.test(c.name)) ??
      income.find((c) => /other/i.test(c.name))
    )?.id;
  }, [categories]);

  /** Saves a deposit's next step with its entries, and offers to take it all back. */
  const saveDepositChange = useCallback(
    async (previous: Investment, change: DepositChange, label: string): Promise<boolean> => {
      setActionError('');
      const now = new Date().toISOString();
      const investment: Investment = { ...change.investment, updatedAt: now };
      const added = change.entries.map(
        (entry, index): Transaction => ({
          ...entry,
          id: createId(`dep${index}`),
          source: 'manual',
          createdAt: now,
          updatedAt: now,
        }),
      );
      try {
        await saveDepositStep(previous, investment, { add: added });
        setInvestments((prev) => prev.map((i) => (i.id === investment.id ? investment : i)));
        setTransactions((prev) => [...added, ...prev]);
        showUndo({
          id: createId('undo'),
          label,
          kind: 'deposit-step',
          previousInvestments: [previous],
          savedInvestment: investment,
          createdTransactionIds: added.map((t) => t.id),
        });
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save the deposit.');
        return false;
      }
    },
    [showUndo],
  );

  const handleRecordInterest = useCallback(
    async (holding: Holding, payment: InterestPayment): Promise<boolean> => {
      const { next } = depositInfo(holding);
      if (!next) return false;
      return saveDepositChange(
        holding.investment,
        confirmInterest(holding, next, payment, interestCategoryId),
        payment.amountMinor > 0 ? 'Interest recorded' : 'Marked as recorded',
      );
    },
    [interestCategoryId, saveDepositChange],
  );

  /* ---------- Cards and loans ---------- */

  /** For the interest of a loan. A category made for it, or whatever holds the rest. */
  const loanInterestCategoryId = useMemo((): string => {
    const spending = categories.filter((c) => c.kind === 'expense');
    return (
      spending.find((c) => /interest|loan|leas|bank|fee/i.test(c.name)) ??
      spending.find((c) => /other/i.test(c.name))
    )?.id ?? '';
  }, [categories]);

  const handleSaveStatement = useCallback(
    async (account: Account, statementMinor: number | undefined): Promise<boolean> => {
      setActionError('');
      const statementDate = credit.cards[account.id]?.statement?.date;
      const updated: Account = {
        ...account,
        statementDate: statementMinor === undefined ? undefined : statementDate,
        statementMinor,
        updatedAt: new Date().toISOString(),
      };
      try {
        await putAccount(updated);
        setAccounts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        showUndo({
          id: createId('undo'),
          label: 'Statement amount saved',
          kind: 'archive-account',
          previousAccount: account,
        });
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save the statement.');
        return false;
      }
    },
    [credit, showUndo],
  );

  const handlePayLoan = useCallback(
    async (loan: Account, payment: LoanPayment): Promise<boolean> => {
      setActionError('');
      const now = new Date().toISOString();
      const change = confirmLoanPayment(loan, payment);
      const saved: Account = { ...change.account, updatedAt: now };
      const added = change.entries.map(
        (entry, index): Transaction => ({
          ...entry,
          id: createId(`loan${index}`),
          source: 'manual',
          createdAt: now,
          updatedAt: now,
        }),
      );
      try {
        await saveLoanPayment(loan, saved, { add: added });
        setAccounts((prev) => prev.map((a) => (a.id === saved.id ? saved : a)));
        setTransactions((prev) => [...added, ...prev]);
        showUndo({
          id: createId('undo'),
          label: added.length > 0 ? `Paid “${loan.name}”` : 'Marked as paid',
          kind: 'loan-payment',
          previousAccount: loan,
          savedAccount: saved,
          createdTransactionIds: added.map((t) => t.id),
        });
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save the payment.');
        return false;
      }
    },
    [showUndo],
  );

  /** Saves a plan with its entries, here and in the database. */
  const applyPlanChange = useCallback(
    async (change: Parameters<typeof saveInstallmentPlan>[0]): Promise<void> => {
      const { accountId, before, after, openingChangeMinor = 0, add = [], remove = [] } = change;
      await saveInstallmentPlan(change);
      setInstallmentPlans((prev) => [
        ...prev.filter((p) => p.id !== before?.id && p.id !== after?.id),
        ...(after ? [after] : []),
      ]);
      setTransactions((prev) => [...add, ...prev.filter((t) => !remove.includes(t.id))]);
      if (openingChangeMinor !== 0) {
        setAccounts((prev) =>
          prev.map((a) =>
            a.id === accountId
              ? { ...a, openingBalanceMinor: a.openingBalanceMinor + openingChangeMinor }
              : a,
          ),
        );
      }
    },
    [],
  );

  /** Changes a plan and offers to take it back. `charges` replace the ones with the same id. */
  const savePlan = useCallback(
    async (
      account: Account,
      {
        before,
        after,
        charges = [],
        dropIds = [],
        addToOwedMinor = 0,
        label,
      }: {
        before?: InstallmentPlan;
        after?: InstallmentPlan;
        charges?: Array<{ id: string; amountMinor: number; date: string; note: string }>;
        dropIds?: string[];
        addToOwedMinor?: number;
        label: string;
      },
    ): Promise<boolean> => {
      setActionError('');
      const now = new Date().toISOString();
      const purchase = transactions.find((t) => t.id === (after ?? before)?.transactionId);
      const add = charges
        .filter((c) => c.amountMinor > 0)
        .map(
          (c): Transaction => ({
            ...c,
            type: 'expense',
            accountId: account.id,
            categoryId: purchase?.categoryId,
            source: 'manual',
            createdAt: now,
            updatedAt: now,
          }),
        );
      const dropped = transactions.filter((t) => dropIds.includes(t.id));
      try {
        await applyPlanChange({
          accountId: account.id,
          before,
          after,
          openingChangeMinor: -addToOwedMinor || 0,
          add,
          remove: dropped.map((t) => t.id),
        });
        showUndo({
          id: createId('undo'),
          label,
          kind: 'installment-plan',
          previousAccount: account,
          savedAccount: {
            ...account,
            openingBalanceMinor: account.openingBalanceMinor - addToOwedMinor,
          },
          previousPlan: before,
          savedPlan: after,
          previousTransactions: dropped,
          createdTransactionIds: add.map((t) => t.id),
        });
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save the installments.');
        return false;
      }
    },
    [applyPlanChange, showUndo, transactions],
  );

  const handleSaveInstallments = useCallback(
    (
      account: Account,
      terms: InstallmentTerms,
      purchase: Transaction | undefined,
      before: InstallmentPlan | undefined,
    ): Promise<boolean> => {
      const now = new Date().toISOString();
      const { feeMinor, addToOwedMinor, ...planTerms } = terms;
      const after: InstallmentPlan = {
        ...before,
        ...planTerms,
        id: before?.id ?? createId('plan'),
        accountId: account.id,
        transactionId: purchase?.id,
        createdAt: before?.createdAt ?? now,
        updatedAt: now,
      };
      const feeId = feeIdOf(after.id);
      const interestId = interestIdOf(after.id);
      const feeDate =
        transactions.find((t) => t.id === feeId)?.date ??
        (purchase && purchase.date > todayIso ? purchase.date : todayIso);
      return savePlan(account, {
        before,
        after,
        addToOwedMinor,
        dropIds: [feeId, interestId],
        // The interest belongs to the purchase, so both count as spending on the same day.
        charges: purchase
          ? [
              {
                id: interestId,
                amountMinor: terms.totalMinor - terms.amountMinor,
                date: purchase.date,
                note: `${terms.name} interest`,
              },
              { id: feeId, amountMinor: feeMinor, date: feeDate, note: `${terms.name} installment fee` },
            ]
          : [],
        label: before ? 'Installments updated' : 'Installments added',
      });
    },
    [savePlan, todayIso, transactions],
  );

  const handleRenewDeposit = useCallback(
    (holding: Holding, renewal: Renewal): Promise<boolean> =>
      saveDepositChange(
        holding.investment,
        confirmRenewal(holding, renewal, interestCategoryId),
        `Renewed “${holding.investment.name}”`,
      ),
    [interestCategoryId, saveDepositChange],
  );

  const handleCloseDeposit = useCallback(
    (holding: Holding, payment: InterestPayment): Promise<boolean> =>
      saveDepositChange(
        holding.investment,
        confirmClosing(holding, payment, interestCategoryId),
        `Closed “${holding.investment.name}”`,
      ),
    [interestCategoryId, saveDepositChange],
  );

  const handleAddInstitution = useCallback(
    async (name: string): Promise<string | null> => {
      setActionError('');
      const trimmed = name.trim();
      const existing = findInstitutionByName(institutions, trimmed);
      if (existing) return existing.id;
      const now = new Date().toISOString();
      const created: Institution = {
        id: createId('ins'),
        name: trimmed,
        createdAt: now,
        updatedAt: now,
      };
      try {
        await putInstitution(created);
        setInstitutions((prev) => sortInstitutions([...prev, created]));
        return created.id;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to add it.');
        return null;
      }
    },
    [institutions],
  );

  const handleRenameInstitution = useCallback(
    async (institution: Institution, name: string): Promise<boolean> => {
      setActionError('');
      const updated: Institution = { ...institution, name, updatedAt: new Date().toISOString() };
      try {
        await putInstitution(updated);
        setInstitutions((prev) =>
          sortInstitutions(prev.map((i) => (i.id === updated.id ? updated : i))),
        );
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to rename it.');
        return false;
      }
    },
    [],
  );

  const handleDeleteInstitution = useCallback(
    async (institution: Institution) => {
      setActionError('');
      try {
        await deleteInstitutionRecord(institution.id);
        goBack();
        setInstitutions((prev) => prev.filter((i) => i.id !== institution.id));
        showUndo({
          id: createId('undo'),
          label: `Deleted “${institution.name}”`,
          kind: 'delete-institution',
          previousInstitution: institution,
        });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : `Failed to delete “${institution.name}”.`);
      }
    },
    [goBack, showUndo],
  );

  const handleLinkInstitution = useCallback(
    async (item: Linkable, institutionId: string): Promise<boolean> => {
      setActionError('');
      const changes = { institutionId, updatedAt: new Date().toISOString() };
      try {
        if (item.account) {
          const updated: Account = { ...item.account, ...changes };
          await putAccount(updated);
          setAccounts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        } else {
          const updated: Investment = { ...item.investment, ...changes };
          await putInvestmentsBulk([updated]);
          setInvestments((prev) => prev.map((i) => (i.id === updated.id ? updated : i)));
        }
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save the bank.');
        return false;
      }
    },
    [],
  );

  const handleDeleteInvestment = useCallback(
    async (investment: Investment) => {
      const goal = goals.find((g) => g.investmentId === investment.id);
      if (goal) {
        setActionError(
          `The goal “${goal.name}” is kept in this investment. Change or delete it under Plan first.`,
        );
        return;
      }
      setActionError('');
      try {
        await deleteInvestmentRecord(investment.id);
        setInvestments((prev) => prev.filter((i) => i.id !== investment.id));
        showUndo({
          id: createId('undo'),
          label: `Deleted “${investment.name}”`,
          kind: 'delete-investment',
          previousInvestments: [investment],
          previousInvestmentValues: investmentValues.filter((v) => v.investmentId === investment.id),
        });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to delete investment.');
      }
    },
    [goals, investmentValues, showUndo],
  );

  const viewInvestment = useCallback(
    (investmentId: string) => {
      setFilters({ ...DEFAULT_FILTERS, investmentId });
      navigate({ route: 'transactions' });
    },
    [navigate],
  );

  /** The banks and companies with the named ones added when they aren't there yet. */
  const ensureInstitutions = useCallback(
    async (names: string[]): Promise<Institution[]> => {
      const now = new Date().toISOString();
      const added: Institution[] = [];
      for (const name of names) {
        if (findInstitutionByName([...institutions, ...added], name)) continue;
        added.push({ id: createId('ins'), name: name.trim(), createdAt: now, updatedAt: now });
      }
      await putInstitutionsBulk(added);
      if (added.length > 0) setInstitutions((prev) => sortInstitutions([...prev, ...added]));
      return [...institutions, ...added];
    },
    [institutions],
  );

  const handleApproveVoiceItems = useCallback(
    async (items: ApprovedVoiceItem[]) => {
      if (items.length === 0) return;
      setActionError('');
      const now = new Date().toISOString();
      try {
        const known = await ensurePeople(items.flatMap((item) => item.personName ?? []));
        const banks = await ensureInstitutions(items.flatMap((item) => item.institutionName ?? []));
        const bankId = (name?: string) => (name ? findInstitutionByName(banks, name)?.id : undefined);

        const newAccounts: Account[] = [];
        for (const { accountName, accountType, amountMinor, institutionName } of items) {
          if (!accountName || !accountType) continue;
          newAccounts.push({
            id: createId('acc'),
            name: accountName,
            type: accountType,
            color: nextAccountColor([...accounts, ...newAccounts]),
            // What is owed on a card is a balance below zero.
            openingBalanceMinor: accountType === 'card' ? -amountMinor || 0 : amountMinor,
            institutionId: bankId(institutionName),
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
        }
        await putAccountsBulk(newAccounts);
        if (newAccounts.length > 0) {
          setAccounts((prev) => sortAccountsStable([...prev, ...newAccounts]));
        }

        const named = withInvestmentDetails(
          withNamedInvestments(
            investments,
            items.flatMap(({ investmentName: name, investmentKind: kind }) =>
              name && kind ? [{ name, kind }] : [],
            ),
            () => createId('inv'),
            now,
          ),
          items.flatMap(({ investmentName, institutionName, terms }) =>
            investmentName
              ? [{ investmentName, details: { institutionId: bankId(institutionName), ...terms } }]
              : [],
          ),
          now,
        );
        const updates: InvestmentUpdate[] = [];
        const created: Transaction[] = [];
        const planned: Array<{ purchase: Transaction; months: number }> = [];
        for (const { type, personName, investmentName = '', unitsE4, priceE4, ...item } of items) {
          if (type === 'account') continue;
          if (type === 'opening' || type === 'price') {
            updates.push({
              type,
              investmentName,
              amountMinor: item.amountMinor,
              unitsE4,
              priceE4,
              date: item.date,
            });
            continue;
          }
          created.push({
            id: createId(`vtx${created.length}`),
            type,
            amountMinor: item.amountMinor,
            accountId: item.accountId,
            toAccountId: item.toAccountId,
            categoryId: item.categoryId,
            personId: personName ? findPersonByName(known, personName)?.id : undefined,
            investmentId: findInvestmentByName(named, investmentName)?.id,
            unitsE4,
            date: item.date,
            note: item.note,
            source: 'voice',
            createdAt: now,
            updatedAt: now,
          });
          if (item.installmentMonths) {
            planned.push({ purchase: created[created.length - 1], months: item.installmentMonths });
          }
        }
        const nextInvestments = applyInvestmentUpdates(
          named,
          updates,
          [...created, ...transactions],
          settings.currency,
          toLocalIsoDate(),
          now,
        );
        // Entries need their investment to be there first.
        await putInvestmentsBulk(nextInvestments.filter((i) => !investments.includes(i)));
        setInvestments(nextInvestments);
        await putTransactionsBulk(created);
        setTransactions((prev) => [...created, ...prev]);
        if (created.length > 0) setSelectedMonth(created[0].date.slice(0, 7));
        const plans: InstallmentPlan[] = [];
        for (const { purchase, months } of planned) {
          const card = accounts.find((a) => a.id === purchase.accountId);
          if (!card) continue;
          const after: InstallmentPlan = {
            id: createId(`plan${plans.length}`),
            accountId: card.id,
            transactionId: purchase.id,
            name: purchase.note.slice(0, 80) || 'Installments',
            amountMinor: purchase.amountMinor,
            totalMinor: purchase.amountMinor,
            months,
            firstDate: firstPaymentDate(card, purchase.date),
            createdAt: now,
            updatedAt: now,
          };
          try {
            await applyPlanChange({ accountId: card.id, after });
            plans.push(after);
          } catch {
            // The entries are in, so approving again would add them twice.
            setActionError(
              `“${after.name}” is saved, but not its installments. Open the entry and choose Convert to installments.`,
            );
          }
        }
        const changed = nextInvestments.filter((i) => !investments.includes(i));
        if (newAccounts.length === 1 && items.length === 1) {
          showNotice(`Added “${newAccounts[0].name}”`);
        } else if (created.length === 0 && changed.length > 0 && named.length === investments.length) {
          showUndo({
            id: createId('undo'),
            label: changed.length === 1 ? `Updated “${changed[0].name}”` : 'Investments updated',
            kind: 'update-investments',
            previousInvestments: investments.filter((i) => !nextInvestments.includes(i)),
          });
        } else if (created.length === 1 && updates.length === 0 && plans.length === 1) {
          const card = accounts.find((a) => a.id === created[0].accountId)!;
          showUndo({
            id: createId('undo'),
            label: `Saved “${plans[0].name}” in installments`,
            kind: 'installment-plan',
            previousAccount: card,
            savedAccount: card,
            savedPlan: plans[0],
            createdTransactionIds: [created[0].id],
          });
        } else if (created.length === 1 && updates.length === 0) {
          showUndo({
            id: createId('undo'),
            label: created[0].note ? `Saved “${created[0].note}”` : 'Voice entry saved',
            kind: 'create-transaction',
            createdTransactionId: created[0].id,
          });
        }
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save approved entries.');
        throw err;
      }
    },
    [
      accounts,
      applyPlanChange,
      ensurePeople,
      ensureInstitutions,
      investments,
      transactions,
      settings.currency,
      showUndo,
      showNotice,
    ],
  );

  const handleDeleteTransaction = useCallback(
    async (txOrId: Transaction | string) => {
      const id = typeof txOrId === 'string' ? txOrId : txOrId.id;
      const existing = transactions.find((t) => t.id === id);
      if (!existing) return;
      const plan = planOfEntry(installmentPlans, id);
      if (plan) {
        setActionError(
          `This entry is part of the installments “${plan.name}”. Remove the installments first, then delete it.`,
        );
        return;
      }

      setActionError('');
      try {
        await deleteTransactionRecord(id);
        setTransactions((prev) => prev.filter((t) => t.id !== id));
        setTxDrawerOpen(false);
        showUndo({
          id: createId('undo'),
          label: existing.note ? `Deleted “${existing.note}”` : 'Entry deleted',
          kind: 'delete-transaction',
          previousTransaction: existing,
        });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to delete transaction.');
      }
    },
    [transactions, installmentPlans, showUndo],
  );

  const handleUndo = useCallback(async () => {
    if (!undoEntry) return;
    const entry = undoEntry;
    dismissUndo();
    setActionError('');
    try {
      if (entry.kind === 'delete-transaction' && entry.previousTransaction) {
        await putTransaction(entry.previousTransaction);
        setTransactions((prev) => [entry.previousTransaction!, ...prev]);
      } else if (entry.kind === 'update-transaction' && entry.previousTransaction) {
        await putTransaction(entry.previousTransaction);
        setTransactions((prev) =>
          prev.map((t) =>
            t.id === entry.previousTransaction!.id ? entry.previousTransaction! : t,
          ),
        );
      } else if (entry.kind === 'create-transaction' && entry.createdTransactionId) {
        await deleteTransactionRecord(entry.createdTransactionId);
        setTransactions((prev) => prev.filter((t) => t.id !== entry.createdTransactionId));
      } else if (entry.kind === 'delete-account' && entry.previousAccount) {
        await putAccount(entry.previousAccount);
        setAccounts((prev) => sortAccountsStable([...prev, entry.previousAccount!]));
      } else if (entry.kind === 'archive-account' && entry.previousAccount) {
        await putAccount(entry.previousAccount);
        setAccounts((prev) =>
          prev.map((a) => (a.id === entry.previousAccount!.id ? entry.previousAccount! : a)),
        );
      } else if (entry.kind === 'delete-person' && entry.previousPerson) {
        await putPerson(entry.previousPerson);
        setPeople((prev) => [...prev, entry.previousPerson!]);
      } else if (
        (entry.kind === 'delete-investment' || entry.kind === 'update-investments') &&
        entry.previousInvestments
      ) {
        const restored = entry.previousInvestments;
        const values = entry.previousInvestmentValues ?? [];
        await putInvestmentsBulk(restored);
        await putInvestmentValuesBulk(values);
        setInvestmentValues((prev) => [...prev, ...values]);
        setInvestments((prev) => [
          ...prev.filter((i) => !restored.some((old) => old.id === i.id)),
          ...restored,
        ]);
      } else if (
        entry.kind === 'deposit-step' &&
        entry.previousInvestments &&
        entry.savedInvestment
      ) {
        const [previous] = entry.previousInvestments;
        const removed = entry.createdTransactionIds ?? [];
        await saveDepositStep(entry.savedInvestment, previous, { remove: removed });
        setTransactions((prev) => prev.filter((t) => !removed.includes(t.id)));
        setInvestments((prev) => prev.map((i) => (i.id === previous.id ? previous : i)));
      } else if (entry.kind === 'loan-payment' && entry.previousAccount && entry.savedAccount) {
        const { previousAccount: previous } = entry;
        const removed = entry.createdTransactionIds ?? [];
        await saveLoanPayment(entry.savedAccount, previous, { remove: removed });
        setTransactions((prev) => prev.filter((t) => !removed.includes(t.id)));
        setAccounts((prev) =>
          prev.map((a) => (a.id === previous.id ? { ...a, nextDueDate: previous.nextDueDate } : a)),
        );
      } else if (entry.kind === 'installment-plan' && entry.previousAccount && entry.savedAccount) {
        await applyPlanChange({
          accountId: entry.previousAccount.id,
          before: entry.savedPlan,
          after: entry.previousPlan,
          openingChangeMinor:
            entry.previousAccount.openingBalanceMinor - entry.savedAccount.openingBalanceMinor,
          add: entry.previousTransactions,
          remove: entry.createdTransactionIds,
        });
      } else if (entry.kind === 'delete-institution' && entry.previousInstitution) {
        await putInstitution(entry.previousInstitution);
        setInstitutions((prev) => sortInstitutions([...prev, entry.previousInstitution!]));
      } else if (entry.kind === 'change-budgets') {
        const restored = entry.previousBudgets ?? [];
        const created = entry.createdBudgetIds ?? [];
        await putBudgetsBulk(restored);
        await deleteBudgetsBulk(created);
        const replaced = new Set([...created, ...restored.map((b) => b.id)]);
        setBudgets((prev) => [...prev.filter((b) => !replaced.has(b.id)), ...restored]);
      } else if (entry.kind === 'delete-recurring' && entry.previousRecurring) {
        await putRecurring(entry.previousRecurring);
        setRecurring((prev) => [...prev, entry.previousRecurring!]);
      } else if (entry.kind === 'delete-goal' && entry.previousGoal) {
        await putGoal(entry.previousGoal);
        setGoals((prev) => [...prev, entry.previousGoal!]);
      } else if (
        entry.kind === 'post-recurring' &&
        entry.createdTransactionId &&
        entry.previousRecurring
      ) {
        await undoRecordRecurring(entry.previousRecurring, entry.createdTransactionId);
        setTransactions((prev) => prev.filter((t) => t.id !== entry.createdTransactionId));
        setRecurring((prev) =>
          prev.map((r) => (r.id === entry.previousRecurring!.id ? entry.previousRecurring! : r)),
        );
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Could not undo the last action.');
    }
  }, [undoEntry, dismissUndo]);

  const handleOpenNewAccount = useCallback((institutionId = '', type: AccountType = 'bank') => {
    setAccountDrawerMode('create');
    setAccountInitialDraft({
      name: '',
      type,
      color: nextAccountColor(accounts),
      openingBalanceInput: '',
      institutionId,
      note: '',
      credit: creditDraftOf(undefined, settings.currency),
    });
    setActionError('');
    setAccountDrawerOpen(true);
  }, [accounts, settings.currency]);

  const handleOpenEditAccount = useCallback(
    (account: Account) => {
      setAccountDrawerMode('edit');
      setAccountInitialDraft({
        id: account.id,
        name: account.name,
        type: account.type,
        color: accountColorOf(account),
        openingBalanceInput: minorToInputString(
          account.type === 'loan' ? -account.openingBalanceMinor || 0 : account.openingBalanceMinor,
          settings.currency,
        ),
        institutionId: account.institutionId ?? '',
        note: account.note ?? '',
        credit: creditDraftOf(account, settings.currency),
      });
      setActionError('');
      setAccountDrawerOpen(true);
    },
    [applyPlanChange, settings.currency],
  );

  const handleSaveAccount = useCallback(
    async (payload: AccountPayload) => {
      setActionError('');
      if (payload.type !== 'card' && installmentPlans.some((p) => p.accountId === payload.id)) {
        setActionError('This card has installments, so it stays a card. Remove the installments first.');
        return;
      }
      const now = new Date().toISOString();
      try {
        if (payload.id) {
          const existing = accounts.find((a) => a.id === payload.id);
          const updated: Account = {
            id: payload.id,
            name: payload.name,
            type: payload.type,
            color: payload.color,
            openingBalanceMinor: payload.openingBalanceMinor,
            institutionId: payload.institutionId,
            note: payload.note || undefined,
            ...payload.details,
            archived: existing?.archived ?? false,
            createdAt: existing?.createdAt ?? now,
            updatedAt: now,
          };
          await putAccount(updated);
          setAccounts((prev) =>
            sortAccountsStable(prev.map((a) => (a.id === updated.id ? updated : a))),
          );
        } else {
          const created: Account = {
            id: createId('acc'),
            name: payload.name,
            type: payload.type,
            color: payload.color,
            openingBalanceMinor: payload.openingBalanceMinor,
            institutionId: payload.institutionId,
            note: payload.note || undefined,
            ...payload.details,
            archived: false,
            createdAt: now,
            updatedAt: now,
          };
          await putAccount(created);
          setAccounts((prev) => sortAccountsStable([...prev, created]));
        }
        setAccountDrawerOpen(false);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save account.');
      }
    },
    [accounts, installmentPlans],
  );

  /** Why Plan still needs the account, or an empty string. */
  const describeAccountUse = useCallback(
    (id: string): string => {
      const noun = accountNoun(accounts.find((a) => a.id === id) ?? { type: 'bank' });
      const bill = recurring.find((r) => r.accountId === id || r.toAccountId === id);
      if (bill) {
        return `The bill “${bill.title}” uses this ${noun}. Change or delete it under Plan first.`;
      }
      const goal = goals.find((g) => g.accountId === id);
      if (goal) {
        return `The goal “${goal.name}” uses this ${noun}. Change or delete it under Plan first.`;
      }
      const deposit = investments.find((i) => i.maturityAccountId === id);
      if (deposit) {
        return `The deposit “${deposit.name}” is paid into this ${noun}. Edit the deposit first.`;
      }
      return '';
    },
    [accounts, recurring, goals, investments],
  );

  const handleArchiveAccount = useCallback(
    async (account: Account, archived: boolean) => {
      if (archived) {
        const balance = balances[account.id] ?? 0;
        const hasLater = transactions.some(
          (t) => t.date > toLocalIsoDate() && (t.accountId === account.id || t.toAccountId === account.id),
        );
        const problem =
          balance !== 0
            ? balance < 0 && !hasOwnMoney(account)
              ? `You still owe ${formatMinor(-balance, settings.currency)} on ${account.name}. Pay it, or correct the balance to 0, then archive it.`
              : `${account.name} still has ${formatMinor(balance, settings.currency)}. Transfer it to another account, or correct the balance to 0, then archive it.`
            : hasLater
              ? `${account.name} has entries dated later. Archive it once they’ve happened, or delete them.`
              : describeAccountUse(account.id);
        if (problem) {
          setActionError(problem);
          return;
        }
      }
      setActionError('');
      const updated: Account = { ...account, archived, updatedAt: new Date().toISOString() };
      try {
        await putAccount(updated);
        setAccounts((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
        showUndo({
          id: createId('undo'),
          label: `${archived ? 'Archived' : 'Unarchived'} “${account.name}”`,
          kind: 'archive-account',
          previousAccount: account,
        });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to update account.');
      }
    },
    [balances, transactions, settings.currency, describeAccountUse, showUndo],
  );

  const handleDeleteAccount = useCallback(
    async (id: string) => {
      const existing = accounts.find((a) => a.id === id);
      if (!existing) return;
      if (countTransactionsForAccount(transactions, id) > 0) {
        setActionError(`Delete or reassign linked transactions before deleting this ${accountNoun(existing)}.`);
        return;
      }
      const inUse = describeAccountUse(id);
      const plan = installmentPlans.find((p) => p.accountId === id);
      if (inUse || plan) {
        setActionError(inUse || `The installments “${plan?.name}” are on this card. Remove them first.`);
        return;
      }
      setActionError('');
      try {
        await deleteAccountRecord(id);
        setAccounts((prev) => prev.filter((a) => a.id !== id));
        setAccountDrawerOpen(false);
        showUndo({
          id: createId('undo'),
          label: `Deleted ${accountNoun(existing)} “${existing.name}”`,
          kind: 'delete-account',
          previousAccount: existing,
        });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to delete account.');
      }
    },
    [accounts, transactions, installmentPlans, describeAccountUse, showUndo],
  );

  const updateSettings = useCallback(
    async (patch: Partial<AppSettings>, noticeLabel?: string) => {
      const next = { ...settings, ...patch };
      setSettings(next);
      try {
        await putSettings(next);
        if (noticeLabel) showNotice(noticeLabel);
      } catch (err) {
        setSettings(settings);
        setActionError(err instanceof Error ? err.message : 'Failed to save settings.');
      }
    },
    [settings, showNotice],
  );

  /** Resolves to the new category's id, or null when saving failed. */
  const createCategory = useCallback(async (name: string, kind: CategoryKind): Promise<string | null> => {
    setActionError('');
    const category: Category = {
      id: createId('cat'),
      name,
      kind,
      isDefault: false,
      createdAt: new Date().toISOString(),
    };
    try {
      await putCategory(category);
      setCategories((prev) => [...prev, category]);
      return category.id;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to add category.');
      return null;
    }
  }, []);

  const handleAddCategory = useCallback(
    async (name: string, kind: CategoryKind): Promise<boolean> => {
      const saved = (await createCategory(name, kind)) !== null;
      if (saved) showNotice(`Added category “${name}”`);
      return saved;
    },
    [createCategory, showNotice],
  );

  const handleRenameCategory = useCallback(
    async (id: string, name: string): Promise<boolean> => {
      setActionError('');
      const existing = categories.find((c) => c.id === id);
      if (!existing) return false;
      const updated: Category = { ...existing, name };
      try {
        await putCategory(updated);
        setCategories((prev) => prev.map((c) => (c.id === id ? updated : c)));
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to rename category.');
        return false;
      }
    },
    [categories],
  );

  const handleMergeCategory = useCallback(
    async (fromId: string, intoId: string): Promise<boolean> => {
      setActionError('');
      const from = categories.find((c) => c.id === fromId);
      const into = categories.find((c) => c.id === intoId);
      if (!from || !into) return false;
      try {
        await mergeCategoryRecords(fromId, intoId);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to merge categories.');
        return false;
      }
      setFilters((prev) => (prev.categoryId === fromId ? DEFAULT_FILTERS : prev));
      // The database did the work, so read back what it made.
      const snapshot = await refreshLedger().catch(() => null);
      if (snapshot) applySnapshot(snapshot);
      else await loadData();
      showNotice(`Merged “${from.name}” into “${into.name}”`);
      return true;
    },
    [categories, applySnapshot, loadData, showNotice],
  );

  const handleDeleteCategory = useCallback(
    async (id: string): Promise<boolean> => {
      setActionError('');
      if ((transactionCountByCategory[id] ?? 0) > 0) return false;
      try {
        await deleteCategoryRecord(id);
        setCategories((prev) => prev.filter((c) => c.id !== id));
        setBudgets((prev) => prev.filter((b) => b.categoryId !== id));
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to delete category.');
        return false;
      }
    },
    [transactionCountByCategory],
  );

  /** Resolves to how to undo the change, or null when saving failed. */
  const changeBudget = useCallback(
    async (
      change: BudgetChange,
    ): Promise<Pick<UndoEntry, 'previousBudgets' | 'createdBudgetIds'> | null> => {
      setActionError('');
      const { put, removeIds } = planBudgetChange(
        budgets,
        change,
        () => createId('bud'),
        new Date().toISOString(),
      );
      const touched = new Set([...removeIds, ...put.map((b) => b.id)]);
      const previousBudgets = budgets.filter((b) => touched.has(b.id));
      try {
        await putBudgetsBulk(put);
        await deleteBudgetsBulk(removeIds);
        setBudgets((prev) => [...prev.filter((b) => !touched.has(b.id)), ...put]);
        return {
          previousBudgets,
          createdBudgetIds: put
            .filter((b) => !previousBudgets.some((old) => old.id === b.id))
            .map((b) => b.id),
        };
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save budget.');
        // Part of it may have been saved, so show the budgets as they are now.
        const latest = await refreshLedger().catch(() => null);
        if (latest) applySnapshot(latest);
        return null;
      }
    },
    [budgets, applySnapshot],
  );

  const handleSaveBudget = useCallback(
    async (change: BudgetChange): Promise<boolean> => (await changeBudget(change)) !== null,
    [changeBudget],
  );

  const handleDeleteBudget = useCallback(
    async (budget: Budget) => {
      const undo = await changeBudget({
        categoryId: budget.categoryId,
        month: selectedMonth,
        limitMinor: 0,
        onlyThisMonth: false,
      });
      if (undo) {
        showUndo({
          id: createId('undo'),
          label: `Budget removed from ${formatMonthName(selectedMonth)} on`,
          kind: 'change-budgets',
          ...undo,
        });
      }
    },
    [changeBudget, selectedMonth, showUndo],
  );

  const handleSaveRecurring = useCallback(
    async (payload: {
      id?: string;
      title: string;
      type: BillType;
      amountMinor: number;
      accountId: string;
      toAccountId?: string;
      categoryId?: string;
      frequency: RecurringFrequency;
      nextDueDate: string;
      dueDay?: number;
      reminderDaysBefore: number;
    }): Promise<boolean> => {
      setActionError('');
      const now = new Date().toISOString();
      const existing = payload.id ? recurring.find((r) => r.id === payload.id) : undefined;
      const record: RecurringRule = {
        id: existing?.id ?? createId('rec'),
        title: payload.title,
        type: payload.type,
        amountMinor: payload.amountMinor,
        accountId: payload.accountId,
        toAccountId: payload.toAccountId,
        categoryId: payload.categoryId,
        frequency: payload.frequency,
        nextDueDate: payload.nextDueDate,
        dueDay: payload.dueDay,
        reminderDaysBefore: payload.reminderDaysBefore,
        active: existing?.active ?? true,
        lastPostedDate: existing?.lastPostedDate,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      try {
        await putRecurring(record);
        setRecurring((prev) =>
          existing ? prev.map((r) => (r.id === record.id ? record : r)) : [...prev, record],
        );
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save recurring rule.');
        return false;
      }
    },
    [recurring],
  );

  const handleDeleteRecurring = useCallback(
    async (rule: RecurringRule) => {
      setActionError('');
      try {
        await deleteRecurringRecord(rule.id);
        setRecurring((prev) => prev.filter((r) => r.id !== rule.id));
        showUndo({
          id: createId('undo'),
          label: `Deleted “${rule.title}”`,
          kind: 'delete-recurring',
          previousRecurring: rule,
        });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to delete recurring rule.');
      }
    },
    [showUndo],
  );

  const recordingRulesRef = useRef(new Set<string>());
  const handleRecordRecurring = useCallback(
    async (rule: RecurringRule, record: BillRecord): Promise<boolean> => {
      // A double tap must not record the bill twice.
      if (recordingRulesRef.current.has(rule.id)) return false;
      recordingRulesRef.current.add(rule.id);
      setActionError('');
      const now = new Date().toISOString();
      const tx: Transaction = {
        id: createId('rtx'),
        type: rule.type,
        amountMinor: record.amountMinor,
        accountId: record.accountId,
        toAccountId: rule.toAccountId,
        categoryId: rule.categoryId,
        date: record.date,
        note: rule.title,
        source: 'manual',
        createdAt: now,
        updatedAt: now,
      };
      const updatedRule: RecurringRule = {
        ...rule,
        lastPostedDate: record.date,
        nextDueDate: nextDueDateAfter(rule),
        updatedAt: now,
      };
      try {
        await recordRecurring(rule, updatedRule.nextDueDate, tx);
        setTransactions((prev) => [tx, ...prev]);
        setRecurring((prev) => prev.map((r) => (r.id === updatedRule.id ? updatedRule : r)));
        setSelectedMonth(record.date.slice(0, 7));
        showUndo({
          id: createId('undo'),
          label: `Recorded “${rule.title}”`,
          kind: 'post-recurring',
          createdTransactionId: tx.id,
          previousRecurring: rule,
        });
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to record recurring entry.');
        // Another device may have recorded it, so show the bill as it is now.
        const latest = await refreshLedger().catch(() => null);
        if (latest) applySnapshot(latest);
        return false;
      } finally {
        recordingRulesRef.current.delete(rule.id);
      }
    },
    [applySnapshot, showUndo],
  );

  const handleSkipRecurring = useCallback(async (rule: RecurringRule) => {
    setActionError('');
    const updated: RecurringRule = {
      ...rule,
      nextDueDate: nextDueDateAfter(rule),
      updatedAt: new Date().toISOString(),
    };
    try {
      await putRecurring(updated);
      setRecurring((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to skip occurrence.');
    }
  }, []);

  const handleToggleRecurringActive = useCallback(async (rule: RecurringRule) => {
    setActionError('');
    const updated: RecurringRule = {
      ...rule,
      active: !rule.active,
      updatedAt: new Date().toISOString(),
    };
    try {
      await putRecurring(updated);
      setRecurring((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update rule.');
    }
  }, []);

  const handleSaveGoal = useCallback(
    async (payload: {
      id?: string;
      name: string;
      targetMinor: number;
      savedMinor: number;
      targetDate?: string;
      accountId?: string;
      investmentId?: string;
      followsBalance: boolean;
      note?: string;
    }): Promise<boolean> => {
      setActionError('');
      const now = new Date().toISOString();
      const existing = payload.id ? goals.find((g) => g.id === payload.id) : undefined;
      const record: SavingsGoal = {
        id: existing?.id ?? createId('goal'),
        name: payload.name,
        targetMinor: payload.targetMinor,
        savedMinor: payload.savedMinor,
        targetDate: payload.targetDate,
        accountId: payload.accountId,
        investmentId: payload.investmentId,
        followsBalance: payload.followsBalance,
        note: payload.note,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      try {
        await putGoal(record);
        setGoals((prev) =>
          existing ? prev.map((g) => (g.id === record.id ? record : g)) : [...prev, record],
        );
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to save goal.');
        return false;
      }
    },
    [goals],
  );

  const handleAdjustGoalSaved = useCallback(async (goal: SavingsGoal, deltaMinor: number): Promise<boolean> => {
    setActionError('');
    const nextSaved = Math.max(0, goal.savedMinor + deltaMinor);
    const updated: SavingsGoal = {
      ...goal,
      savedMinor: nextSaved,
      updatedAt: new Date().toISOString(),
    };
    try {
      await putGoal(updated);
      setGoals((prev) => prev.map((g) => (g.id === updated.id ? updated : g)));
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update goal balance.');
      return false;
    }
  }, []);

  const handleDeleteGoal = useCallback(
    async (goal: SavingsGoal) => {
      setActionError('');
      try {
        await deleteGoalRecord(goal.id);
        setGoals((prev) => prev.filter((g) => g.id !== goal.id));
        showUndo({
          id: createId('undo'),
          label: `Deleted goal “${goal.name}”`,
          kind: 'delete-goal',
          previousGoal: goal,
        });
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to delete goal.');
      }
    },
    [showUndo],
  );

  const handleImportCsvTransactions = useCallback(
    async (
      items: CsvImportPreview['valid'],
      choices: Record<string, string>,
    ): Promise<boolean> => {
      if (items.length === 0) return true;
      setActionError('');
      const now = new Date().toISOString();
      const newCategories: Category[] = [];
      const categoryIdByKey = new Map<string, string | undefined>();
      for (const unknown of listUnknownCategories(items)) {
        const choice = choices[unknown.key];
        if (choice !== CREATE_CATEGORY) {
          categoryIdByKey.set(unknown.key, choice || undefined);
          continue;
        }
        // It is there already when an earlier try got this far and then lost the connection.
        const existing = categories.find(
          (c) => c.kind === unknown.kind && c.name.toLowerCase() === unknown.name.toLowerCase(),
        );
        if (existing) {
          categoryIdByKey.set(unknown.key, existing.id);
          continue;
        }
        const category: Category = {
          id: createId('cat'),
          name: unknown.name,
          kind: unknown.kind,
          isDefault: false,
          createdAt: now,
        };
        newCategories.push(category);
        categoryIdByKey.set(unknown.key, category.id);
      }
      try {
        await putCategoriesBulk(newCategories);
        setCategories((prev) => [...prev, ...newCategories]);
        const known = await ensurePeople(
          items.flatMap((item) => (item.personName && !item.personId ? item.personName : [])),
        );
        const allInvestments = withNamedInvestments(
          investments,
          items.flatMap(({ investmentName: name }) =>
            name
              ? [{
                  name,
                  // Units on any of its rows mean that it is counted in units.
                  kind: items.some((i) => i.unitsE4 && i.investmentName?.toLowerCase() === name.toLowerCase())
                    ? 'unit_trust'
                    : 'other',
                }]
              : [],
          ),
          () => createId('inv'),
          now,
        );
        await putInvestmentsBulk(allInvestments.slice(investments.length));
        setInvestments(allInvestments);
        const created: Transaction[] = items.map((item, idx) => ({
          id: createId(`imp${idx}`),
          type: item.type,
          amountMinor: item.amountMinor,
          accountId: item.accountId,
          toAccountId: item.toAccountId,
          categoryId: item.categoryId ?? categoryIdByKey.get(csvCategoryKey(item) ?? ''),
          personId:
            item.personId ??
            (item.personName ? findPersonByName(known, item.personName)?.id : undefined),
          investmentId:
            item.investmentId ??
            (item.investmentName
              ? findInvestmentByName(allInvestments, item.investmentName)?.id
              : undefined),
          unitsE4: item.unitsE4,
          date: item.date,
          note: item.note,
          source: 'import',
          createdAt: now,
          updatedAt: now,
        }));
        await putTransactionsBulk(created);
        setTransactions((prev) => [...created, ...prev]);
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to import CSV entries.');
        return false;
      }
    },
    [categories, ensurePeople, investments],
  );

  const handleRestoreBackup = useCallback(
    async (backup: FullLedgerBackup): Promise<boolean> => {
      setActionError('');
      try {
        applySnapshot(await restoreFullBackup(backup.data));
        changeTheme(backup.data.settings.theme);
        setFilters(DEFAULT_FILTERS);
        setSelectedMonth(toMonthKey());
        dismissUndo();
        return true;
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Failed to restore backup.');
        return false;
      }
    },
    [applySnapshot, changeTheme, dismissUndo],
  );

  const handleResetSampleData = useCallback(async (): Promise<boolean> => {
    setActionError('');
    try {
      applySnapshot(await resetToSampleData(settings.currency));
      setFilters(DEFAULT_FILTERS);
      setSelectedMonth(toMonthKey());
      dismissUndo();
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to restore sample data.');
      return false;
    }
  }, [settings.currency, applySnapshot, dismissUndo]);

  const handleStartEmpty = useCallback(async (): Promise<boolean> => {
    setActionError('');
    try {
      await clearAllLedgerData(settings.currency);
      setInstitutions([]);
      setAccounts([]);
      setCategories([]);
      setTransactions([]);
      setBudgets([]);
      setRecurring([]);
      setGoals([]);
      setPeople([]);
      setInvestments([]);
      setInstallmentPlans([]);
      setInvestmentValues([]);
      setFilters(DEFAULT_FILTERS);
      dismissUndo();
      return true;
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete your data.');
      return false;
    }
  }, [settings.currency, dismissUndo]);

  // Global keyboard shortcuts when not typing in form controls.
  useEffect(() => {
    if (status !== 'ready') return;
    function onKeyDown(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return;
      const target = e.target as HTMLElement | null;
      const isEditingText =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isEditingText) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && undoEntry) {
        e.preventDefault();
        void handleUndo();
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey) {
        if (e.key === 'v') {
          e.preventDefault();
          void openVoice();
        } else if (e.key === 'n') {
          e.preventDefault();
          openNewTransaction('expense');
        } else if (e.key === '/') {
          e.preventDefault();
          navigate({ route: 'transactions' });
          window.setTimeout(() => searchInputRef.current?.focus(), 40);
        } else if (e.key === 'z' && undoEntry) {
          e.preventDefault();
          void handleUndo();
        }
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [status, undoEntry, handleUndo, openNewTransaction, openVoice, navigate]);

  // Held down, the app's icon offers these two.
  useEffect(() => {
    if (status !== 'ready' || !startAction) return;
    clearStartAction();
    if (startAction === 'add') openNewTransaction('expense');
    else void openVoice();
  }, [status, startAction, clearStartAction, openNewTransaction, openVoice]);

  const editingAccountLinkedCount = accountInitialDraft.id
    ? countTransactionsForAccount(transactions, accountInitialDraft.id)
    : 0;

  const canTrade = spendingAccounts.length > 0;
  const openInstitution =
    route === 'institutions' && institutions.find((i) => i.id === location.institutionId);
  const creditHandlers = useStableHandlers<CreditHandlers>({
    onPay: (account) => {
      const card = credit.cards[account.id];
      const loan = credit.loans[account.id];
      if (card) openMoneySheet({ kind: 'pay-card', card });
      else if (loan) openMoneySheet({ kind: 'pay-loan', loan });
    },
    onEditStatement: (account) => openMoneySheet({ kind: 'statement', card: credit.cards[account.id] }),
    onAddInstallments: (account) => openMoneySheet({ kind: 'installments', account }),
    onOpenPlan: (plan) => {
      const info = credit.cards[plan.accountId]?.plans.find((p) => p.plan.id === plan.id);
      if (info) openMoneySheet({ kind: 'plan', info });
    },
  });
  /** Cards and loans have more to say than their entries. */
  const openAccount = (account: Account) =>
    account.type === 'card' || account.type === 'loan'
      ? openMoneySheet({ kind: 'credit', accountId: account.id })
      : viewAccount(account.id);
  const viewAccount = (accountId: string) => {
    setFilters({ ...DEFAULT_FILTERS, accountId });
    navigate({ route: 'transactions' });
  };
  const confirmDepositInterest = (holding: Holding) =>
    openMoneySheet({ kind: 'deposit-interest', holding });

  const accountHandlers = useStableHandlers<AccountHandlers>({
    onEditAccount: handleOpenEditAccount,
    onCorrectBalance: (account) => openMoneySheet({ kind: 'balance', account }),
    onArchiveAccount: (account) => void handleArchiveAccount(account, true),
    onOpenAccount: openAccount,
  });
  const investmentHandlers = useStableHandlers<InvestmentHandlers>({
    onEditInvestment: (investment) => openMoneySheet({ kind: 'investment', investment }),
    onDeleteInvestment: (investment) => void handleDeleteInvestment(investment),
    onTrade: (type, investment) =>
      openNewTransaction(type, investment && { investmentId: investment.id }),
    onAddIncome: (investment) =>
      openNewTransaction('income', {
        investmentId: investment.id,
        categoryId: interestCategoryId ?? '',
      }),
    onUpdatePrices: (holdings) => openMoneySheet({ kind: 'prices', holdings }),
    onEndDeposit: (holding) => openMoneySheet({ kind: 'deposit-end', holding }),
    onOpenInvestment: (holding) =>
      openMoneySheet({
        kind: holding.investment.kind === 'fixed_deposit' ? 'deposit' : 'investment-details',
        holding,
      }),
  });
  const openedInvestmentId =
    moneySheet && 'holding' in moneySheet.target ? moneySheet.target.holding.investment.id : '';
  const openedPersonId = moneySheet?.target.kind === 'person' ? moneySheet.target.person.id : '';
  const openedPerson = [...owed.open, ...owed.settled].find((row) => row.person.id === openedPersonId);
  const openedCreditId = moneySheet?.target.kind === 'credit' ? moneySheet.target.accountId : '';
  const openedPlanId =
    moneySheet?.target.kind === 'installments' ? (moneySheet.target.current?.plan.id ?? '') : '';
  /** The plan an entry belongs to, as its purchase or as one of its charges. */
  const planInfoOf = (entryId: string) => {
    const plan = planOfEntry(installmentPlans, entryId);
    return plan && credit.cards[plan.accountId]?.plans.find((p) => p.plan.id === plan.id);
  };
  const openInstallments = (entryId: string) => {
    const info = planInfoOf(entryId);
    const purchase = transactions.find((t) => t.id === entryId);
    const account = accounts.find((a) => a.id === purchase?.accountId);
    if (info) openMoneySheet({ kind: 'plan', info });
    else if (account) openMoneySheet({ kind: 'installments', account, purchase });
  };
  const settleWith = (person: Person, balanceMinor: number) =>
    openNewTransaction(balanceMinor > 0 ? 'got' : 'gave', {
      personId: person.id,
      amountInput: minorToInputString(Math.abs(balanceMinor), settings.currency),
    });
  /** Everything else a page can ask for. */
  const pageHandlers = useStableHandlers({
    openPage: (next: AppRoute) => navigate({ route: next }),
    openPlan: (nextTab: PlanTab) => navigate({ route: 'plan', planTab: nextTab }),
    openBank: (institutionId: string) => navigate({ route: 'institutions', institutionId }),
    openCategory: (categoryId: string, month: string) => {
      setFilters({ ...DEFAULT_FILTERS, categoryId, month });
      navigate({ route: 'transactions' });
    },
    clearFilters: () => setFilters(DEFAULT_FILTERS),
    clearError: () => setActionError(''),
    addExpense: () => openNewTransaction('expense'),
    repeatEntry: (tx: Transaction) => void handleRepeatTransaction(tx),
    deleteEntry: (tx: Transaction) => void handleDeleteTransaction(tx),
    addAccount: () => handleOpenNewAccount(),
    addCard: () => handleOpenNewAccount('', 'card'),
    addLoan: () => handleOpenNewAccount('', 'loan'),
    unarchiveAccount: (account: Account) => void handleArchiveAccount(account, false),
    addInvestment: () => openMoneySheet({ kind: 'investment' }),
    addInvestmentAt: (institutionId: string) => openMoneySheet({ kind: 'investment', institutionId }),
    confirmDepositInterest,
    deleteInstitution: (institution: Institution) => void handleDeleteInstitution(institution),
    recordBill: (rule: RecurringRule) => openMoneySheet({ kind: 'record', rule }),
    addPerson: () => openMoneySheet({ kind: 'person-form' }),
    editPerson: (person: Person) => openMoneySheet({ kind: 'person-form', person }),
    deletePerson: (person: Person) => void handleDeletePerson(person),
    openPerson: (person: Person) => openMoneySheet({ kind: 'person', person }),
    addOwedEntry: () => openNewTransaction('gave'),
    settleWith,
    changeCurrency: (currency: CurrencyCode) =>
      void updateSettings({ currency }, `Display currency set to ${currency}`),
  });
  /** For the sheets with everything about one investment or person. */
  const entriesOf = (belongs: (tx: Transaction) => boolean) => ({
    entries: transactions
      .filter(belongs)
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt)),
    accountNames: Object.fromEntries(accounts.map((a) => [a.id, a.name])),
    onOpenEntry: openEditTransaction,
  });

  const renderPlan = (opened: PlanInfo) => {
    // The plan as it was opened, so nothing disappears while the sheet closes after removing it.
    const account = accounts.find((a) => a.id === opened.plan.accountId);
    if (!moneySheet || !account) return null;
    const info = credit.cards[account.id]?.plans.find((p) => p.plan.id === opened.plan.id) ?? opened;
    const { plan } = info;
    const purchase = transactions.find((t) => t.id === plan.transactionId);
    const charges = transactions.filter((t) => chargeIdsOf(plan.id).includes(t.id));
    const updatedAt = new Date().toISOString();
    return (
      <PlanDetailsSheet
        key={moneySheet.id}
        open={moneySheet.open}
        onClose={closeMoneySheet}
        currency={settings.currency}
        info={info}
        account={account}
        purchase={purchase}
        chargesMinor={charges.reduce((sum, t) => sum + t.amountMinor, 0)}
        onEdit={() => openMoneySheet({ kind: 'installments', account, purchase, current: info })}
        onSettle={() => openMoneySheet({ kind: 'settle', info })}
        onReopen={() =>
          void savePlan(account, {
            before: plan,
            after: { ...plan, endedOn: undefined, updatedAt },
            dropIds: [earlyChargeIdOf(plan.id)],
            label: `“${plan.name}” is paid monthly again`,
          })
        }
        onRemove={() =>
          void savePlan(account, {
            before: plan,
            dropIds: chargeIdsOf(plan.id),
            label: 'Installments removed',
          })
        }
        onOpenPurchase={openEditTransaction}
      />
    );
  };

  const pageSkeleton = (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-10 pt-4 md:pt-8 lg:pt-10">
      <LoadingLedgerSkeleton />
    </div>
  );

  if (status === 'welcome') {
    return (
      <Suspense fallback={null}>
        <WelcomePage email={email} onReady={applySnapshot} onSignOut={onSignOut} />
      </Suspense>
    );
  }

  return (
    <AppShell
      route={route}
      title={openInstitution ? openInstitution.name : undefined}
      onNavigate={pageHandlers.openPage}
      onBack={goBack}
      isDark={isDark}
      onToggleTheme={() => changeTheme(isDark ? 'light' : 'dark')}
      onAddEntry={() => openNewTransaction('expense')}
      onOpenVoice={() => void openVoice()}
    >
      {actionError && (
        <div
          role="alert"
          className="sticky z-20 top-[calc(var(--app-bar-height)+env(safe-area-inset-top,0px))] md:top-0 bg-expense-soft text-expense border-b border-expense/25 pl-4 sm:pl-6 pr-1 py-1 flex items-center gap-2.5 text-sm font-medium"
        >
          <AlertCircle className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          <span className="flex-1 min-w-0 py-2">{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError('')}
            aria-label="Dismiss error"
            className={`${iconBtn} text-expense hover:text-expense hover:bg-expense/10`}
          >
            <X className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
        </div>
      )}

      <ErrorBoundary resetKey={toHash(location)}>
        <Suspense fallback={pageSkeleton}>
          {status === 'loading' ? (
            pageSkeleton
          ) : status === 'error' ? (
            <div className="px-4 py-16">
              <ErrorState message={loadError} onRetry={() => void loadData()} />
            </div>
          ) : route === 'overview' ? (
            <HomePage
              accounts={accounts}
              categories={categories}
              transactions={transactions}
              budgets={budgets}
              recurring={recurring}
              goals={goals}
              people={people}
              owed={owed}
              investments={investments}
              portfolio={portfolio}
              banks={banks}
              balances={balances}
              currency={settings.currency}
              selectedMonth={selectedMonth}
              onMonthChange={setSelectedMonth}
              onOpenNewTransaction={openNewTransaction}
              onEditTransaction={openEditTransaction}
              onRepeatTransaction={pageHandlers.repeatEntry}
              onDeleteTransaction={pageHandlers.deleteEntry}
              onOpenPage={pageHandlers.openPage}
              credit={credit}
              onOpenAccount={accountHandlers.onOpenAccount}
              onPayCredit={creditHandlers.onPay}
              onOpenInvestment={investmentHandlers.onOpenInvestment}
              onOpenPlan={pageHandlers.openPlan}
              onRecordRecurring={pageHandlers.recordBill}
              onConfirmInterest={pageHandlers.confirmDepositInterest}
              onEndDeposit={investmentHandlers.onEndDeposit}
            />
          ) : route === 'transactions' ? (
            <HistoryPage
              accounts={accounts}
              categories={categories}
              transactions={transactions}
              people={people}
              personBalances={personBalances}
              investments={investments}
              holdings={portfolio.byId}
              currency={settings.currency}
              filters={filters}
              onFiltersChange={setFilters}
              onClearFilters={pageHandlers.clearFilters}
              onOpenNewTransaction={pageHandlers.addExpense}
              onEditTransaction={openEditTransaction}
              onRepeatTransaction={pageHandlers.repeatEntry}
              onDeleteTransaction={pageHandlers.deleteEntry}
              searchInputRef={searchInputRef}
            />
          ) : route === 'accounts' ? (
            <AccountsPage
              accounts={accounts}
              institutions={institutions}
              transactions={transactions}
              balances={balances}
              laterBalances={laterBalances}
              currency={settings.currency}
              credit={credit}
              onAddAccount={pageHandlers.addAccount}
              onAddCard={pageHandlers.addCard}
              onAddLoan={pageHandlers.addLoan}
              {...accountHandlers}
              onUnarchiveAccount={pageHandlers.unarchiveAccount}
            />
          ) : route === 'investments' ? (
            <InvestmentsPage
              portfolio={portfolio}
              institutions={institutions}
              currency={settings.currency}
              canTrade={canTrade}
              handlers={investmentHandlers}
              onAdd={pageHandlers.addInvestment}
              onConfirmInterest={pageHandlers.confirmDepositInterest}
            />
          ) : route === 'institutions' ? (
            <BanksPage
              institutionId={location.institutionId}
              institutions={institutions}
              overview={banks}
              accounts={accounts}
              investments={investments}
              transactions={transactions}
              balances={balances}
              laterBalances={laterBalances}
              currency={settings.currency}
              canTrade={canTrade}
              errorMessage={actionError}
              onOpenSheet={pageHandlers.clearError}
              onOpen={pageHandlers.openBank}
              onOpenPage={pageHandlers.openPage}
              onAdd={handleAddInstitution}
              onRename={handleRenameInstitution}
              onDelete={pageHandlers.deleteInstitution}
              onLink={handleLinkInstitution}
              credit={credit}
              onAddAccount={handleOpenNewAccount}
              onAddInvestment={pageHandlers.addInvestmentAt}
              accountHandlers={accountHandlers}
              investmentHandlers={investmentHandlers}
            />
          ) : route === 'plan' ? (
            <PlanPage
              tab={planTab}
              onTabChange={pageHandlers.openPlan}
              accounts={accounts}
              balances={balances}
              holdings={portfolio.open}
              categories={categories}
              transactions={transactions}
              budgets={budgets}
              recurring={recurring}
              goals={goals}
              owed={owed}
              currency={settings.currency}
              selectedMonth={selectedMonth}
              errorMessage={actionError}
              onOpenSheet={pageHandlers.clearError}
              onMonthChange={setSelectedMonth}
              onSaveBudget={handleSaveBudget}
              onDeleteBudget={handleDeleteBudget}
              onSaveRecurring={handleSaveRecurring}
              onDeleteRecurring={handleDeleteRecurring}
              onRecordRecurring={pageHandlers.recordBill}
              onSkipRecurring={handleSkipRecurring}
              onToggleRecurringActive={handleToggleRecurringActive}
              onSaveGoal={handleSaveGoal}
              onAdjustGoalSaved={handleAdjustGoalSaved}
              onDeleteGoal={handleDeleteGoal}
              onAddPerson={pageHandlers.addPerson}
              onEditPerson={pageHandlers.editPerson}
              onDeletePerson={pageHandlers.deletePerson}
              onAddOwedEntry={pageHandlers.addOwedEntry}
              onSettle={pageHandlers.settleWith}
              onOpenPerson={pageHandlers.openPerson}
              onFilterByCategory={pageHandlers.openCategory}
            />
          ) : route === 'reports' ? (
            <ReportsPage
              accounts={accounts}
              categories={categories}
              transactions={transactions}
              investments={investments}
              investmentValues={investmentValues}
              installmentPlans={installmentPlans}
              currency={settings.currency}
              selectedMonth={selectedMonth}
              onMonthChange={setSelectedMonth}
              onFilterByCategory={pageHandlers.openCategory}
            />
          ) : (
            <SettingsPage
              email={email}
              onSignOut={onSignOut}
              currency={settings.currency}
              theme={settings.theme}
              accounts={accounts}
              institutions={institutions}
              categories={categories}
              transactions={transactions}
              budgets={budgets}
              recurring={recurring}
              goals={goals}
              people={people}
              investments={investments}
              investmentValues={investmentValues}
              installmentPlans={installmentPlans}
              transactionCountByCategory={transactionCountByCategory}
              onCurrencyChange={pageHandlers.changeCurrency}
              onThemeChange={changeTheme}
              onOpenPage={pageHandlers.openPage}
              onAddCategory={handleAddCategory}
              onRenameCategory={handleRenameCategory}
              onMergeCategory={handleMergeCategory}
              onDeleteCategory={handleDeleteCategory}
              onImportCsvTransactions={handleImportCsvTransactions}
              onRestoreBackup={handleRestoreBackup}
              onResetSampleData={handleResetSampleData}
              onStartEmpty={handleStartEmpty}
            />
          )}
        </Suspense>
      </ErrorBoundary>

      <TransactionDrawer
        isOpen={txDrawerOpen}
        mode={txDrawerMode}
        initialDraft={txInitialDraft}
        accounts={accounts}
        categories={categories}
        people={peopleByBalance}
        personBalances={personBalances}
        investments={investmentsByUse}
        holdingFor={holdingFor}
        balanceFor={balanceFor}
        planFor={planInfoOf}
        onOpenInstallments={openInstallments}
        recentCategoryIdsByType={recentCategoryIdsByType}
        currency={settings.currency}
        errorMessage={actionError}
        banner={
          undoEntry && (
            <UndoToast
              inline
              entry={undoEntry}
              onUndo={() => void handleUndo()}
              onDismiss={dismissUndo}
            />
          )
        }
        onClose={() => setTxDrawerOpen(false)}
        onUseVoice={() => {
          setTxDrawerOpen(false);
          void openVoice();
        }}
        onAddAccount={() => {
          setTxDrawerOpen(false);
          handleOpenNewAccount();
        }}
        onAddCategory={createCategory}
        onAddPerson={handleAddPersonByName}
        onAddInvestment={handleAddInvestmentByName}
        onSave={handleSaveTransaction}
        onRepeat={async (id) => {
          const tx = transactions.find((t) => t.id === id);
          if (tx) await handleRepeatTransaction(tx);
        }}
        onDelete={txDrawerMode === 'edit' ? handleDeleteTransaction : undefined}
      />

      <AccountDrawer
        isOpen={accountDrawerOpen}
        mode={accountDrawerMode}
        initialDraft={accountInitialDraft}
        existing={accounts.find((a) => a.id === accountInitialDraft.id)}
        institutions={institutions}
        currency={settings.currency}
        linkedTransactionCount={editingAccountLinkedCount}
        errorMessage={actionError}
        onClose={() => setAccountDrawerOpen(false)}
        onAddInstitution={handleAddInstitution}
        onSave={handleSaveAccount}
        onDelete={accountDrawerMode === 'edit' ? handleDeleteAccount : undefined}
      />

      {moneySheet?.target.kind === 'record' && (
        <RecordBillSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          errorMessage={actionError}
          rule={moneySheet.target.rule}
          accounts={accounts}
          balanceFor={balanceFor}
          onRecord={handleRecordRecurring}
        />
      )}
      {moneySheet?.target.kind === 'balance' && (
        <BalanceSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          errorMessage={actionError}
          account={moneySheet.target.account}
          balanceMinor={balances[moneySheet.target.account.id] ?? 0}
          categories={categories}
          onCorrect={handleCorrectBalance}
        />
      )}

      {moneySheet?.target.kind === 'investment' && (
        <InvestmentSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          errorMessage={actionError}
          investment={moneySheet.target.investment}
          institutionId={moneySheet.target.institutionId}
          investments={investments}
          institutions={institutions}
          accounts={accounts}
          hasEntries={(portfolio.byId[moneySheet.target.investment?.id ?? '']?.entryCount ?? 0) > 0}
          onAddInstitution={handleAddInstitution}
          onSave={handleSaveInvestment}
        />
      )}
      {moneySheet?.target.kind === 'prices' && (
        <PricesSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          errorMessage={actionError}
          holdings={moneySheet.target.holdings}
          onSave={handleUpdatePrices}
        />
      )}
      {moneySheet?.target.kind === 'person' && openedPerson && (
        <PersonDetailsSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          row={openedPerson}
          {...entriesOf((tx) => tx.personId === openedPerson.person.id)}
          canSettle={canTrade}
          onSettle={settleWith}
          onEdit={(person) => openMoneySheet({ kind: 'person-form', person })}
          onViewEntries={viewPerson}
        />
      )}
      {moneySheet?.target.kind === 'person-form' && (
        <PersonSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          errorMessage={actionError}
          person={moneySheet.target.person}
          people={people}
          onSave={handleSavePerson}
        />
      )}
      {moneySheet?.target.kind === 'investment-details' && (
        <InvestmentDetailsSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          holding={moneySheet.target.holding}
          bankName={nameOf(institutions, moneySheet.target.holding.investment.institutionId)}
          {...entriesOf((tx) => tx.investmentId === openedInvestmentId)}
          canTrade={canTrade}
          handlers={investmentHandlers}
          onViewEntries={viewInvestment}
        />
      )}
      {moneySheet?.target.kind === 'credit' && (credit.cards[openedCreditId] || credit.loans[openedCreditId]) && (
        <CreditDetailsSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          card={credit.cards[openedCreditId]}
          loan={credit.loans[openedCreditId]}
          bankName={nameOf(institutions, accounts.find((a) => a.id === openedCreditId)?.institutionId)}
          {...entriesOf((tx) => tx.accountId === openedCreditId || tx.toAccountId === openedCreditId)}
          canPay={payingAccounts(accounts).length > 0}
          handlers={creditHandlers}
          onEdit={handleOpenEditAccount}
          onViewEntries={viewAccount}
        />
      )}
      {moneySheet?.target.kind === 'pay-card' && (
        <PayCardSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          errorMessage={actionError}
          card={moneySheet.target.card}
          accounts={accounts}
          transactions={transactions}
          balanceFor={balanceFor}
          onPay={(entry) => addEntry(entry, 'Payment saved')}
        />
      )}
      {moneySheet?.target.kind === 'statement' && (
        <StatementSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          errorMessage={actionError}
          card={moneySheet.target.card}
          onSave={handleSaveStatement}
        />
      )}
      {moneySheet?.target.kind === 'pay-loan' && (
        <PayLoanSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          errorMessage={actionError}
          loan={moneySheet.target.loan}
          accounts={accounts}
          transactions={transactions}
          balanceFor={balanceFor}
          categories={categories.filter((c) => c.kind === 'expense')}
          defaultCategoryId={loanInterestCategoryId}
          onPay={handlePayLoan}
        />
      )}
      {moneySheet?.target.kind === 'plan' && renderPlan(moneySheet.target.info)}
      {moneySheet?.target.kind === 'installments' && (
        <InstallmentsSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          errorMessage={actionError}
          account={moneySheet.target.account}
          purchase={moneySheet.target.purchase}
          current={moneySheet.target.current}
          feeMinor={
            transactions.find((t) => t.id === feeIdOf(openedPlanId))?.amountMinor
          }
          otherOwedMinor={otherOwedMinor(credit.cards[moneySheet.target.account.id])}
          onSave={(terms) => {
            const { account, purchase, current } = moneySheet.target as Extract<
              MoneySheetTarget,
              { kind: 'installments' }
            >;
            return handleSaveInstallments(account, terms, purchase, current?.plan);
          }}
        />
      )}
      {moneySheet?.target.kind === 'settle' && (
        <SettleSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          errorMessage={actionError}
          info={moneySheet.target.info}
          onSettle={async (plan, { date, chargeMinor }) => {
            const account = accounts.find((a) => a.id === plan.accountId);
            if (!account) return false;
            return savePlan(account, {
              before: plan,
              after: { ...plan, endedOn: date, updatedAt: new Date().toISOString() },
              dropIds: [earlyChargeIdOf(plan.id)],
              charges: [
                {
                  id: earlyChargeIdOf(plan.id),
                  amountMinor: chargeMinor,
                  date,
                  note: `${plan.name} early payment charge`,
                },
              ],
              label: `“${plan.name}” will be paid off`,
            });
          }}
        />
      )}
      {moneySheet?.target.kind === 'deposit' && (
        <DepositSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          holding={moneySheet.target.holding}
          bankName={nameOf(institutions, moneySheet.target.holding.investment.institutionId)}
          payoutAccountName={nameOf(accounts, moneySheet.target.holding.investment.maturityAccountId)}
          {...entriesOf((tx) => tx.investmentId === openedInvestmentId)}
          canConfirm={canTrade}
          onConfirmInterest={confirmDepositInterest}
          onEnd={investmentHandlers.onEndDeposit}
          onEdit={investmentHandlers.onEditInvestment}
          onViewEntries={viewInvestment}
        />
      )}
      {moneySheet?.target.kind === 'deposit-interest' && (
        <RecordInterestSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          errorMessage={actionError}
          holding={moneySheet.target.holding}
          accounts={accounts}
          onRecord={handleRecordInterest}
        />
      )}
      {moneySheet?.target.kind === 'deposit-end' && (
        <EndDepositSheet
          key={moneySheet.id}
          open={moneySheet.open}
          onClose={closeMoneySheet}
          currency={settings.currency}
          errorMessage={actionError}
          holding={moneySheet.target.holding}
          accounts={accounts}
          onRenew={handleRenewDeposit}
          onCloseDeposit={handleCloseDeposit}
        />
      )}

      {VoiceSheet && (
        <VoiceSheet
          isOpen={voiceOpen}
          accounts={activeAccounts}
          categories={categories}
          people={peopleByBalance}
          investments={investmentsByUse}
          institutions={institutions}
          holdings={portfolio.byId}
          balanceFor={balanceFor}
          transactions={transactions}
          currency={settings.currency}
          onClose={() => setVoiceOpen(false)}
          onViewHistory={() => {
            setVoiceOpen(false);
            navigate({ route: 'transactions' });
          }}
          onApprove={handleApproveVoiceItems}
        />
      )}

      <UndoToast
        entry={undoEntry}
        notice={noticeToast}
        onUndo={() => void handleUndo()}
        onDismiss={dismissUndo}
      />
    </AppShell>
  );
}
