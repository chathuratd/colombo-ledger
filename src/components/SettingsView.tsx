import {
  AlertCircle,
  Check,
  ChevronRight,
  Download,
  FileSpreadsheet,
  LogOut,
  Merge,
  Moon,
  Plus,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useId, useRef, useState } from 'react';
import {
  CURRENCIES,
  INSTITUTION_KIND_LABELS,
  TRANSACTION_TYPE_LABELS,
  type Account,
  type Budget,
  type Category,
  type CategoryKind,
  type CurrencyCode,
  type Institution,
  type InstitutionKind,
  type Investment,
  type Person,
  type RecurringRule,
  type SavingsGoal,
  type ThemeMode,
  type Transaction,
} from '../types';
import { formatShortDate, toLocalIsoDate } from '../lib/dates';
import { countInstitutionUse, institutionsOfKind } from '../lib/institutions';
import { formatMinor } from '../lib/money';
import {
  listUnknownCategories,
  parseAndValidateBackupJson,
  parseTransactionsCsv,
  serializeBackupJson,
  serializeTransactionsCsv,
  type CsvImportPreview,
  type CsvUnknownCategory,
  type FullLedgerBackup,
} from '../lib/portability';
import { prepareForUpload } from '../lib/ledgerRows';
import { Sheet } from './Sheet';
import { SkippedList } from './WelcomeView';
import {
  btnDanger,
  btnDangerSolid,
  btnPrimary,
  btnSecondary,
  btnSoft,
  card,
  Field,
  FieldError,
  PageHeading,
  pageClass,
  SectionBar,
  Segmented,
} from './ui';

const CSV_PREVIEW_ROWS = 8;
/** Answers for categories a CSV names but the ledger doesn't have: this, a category id, or ''. */
export const CREATE_CATEGORY = 'create';

const KIND_OPTIONS = [
  { value: 'expense' as CategoryKind, label: 'Expense' },
  { value: 'income' as CategoryKind, label: 'Income' },
];

const INSTITUTION_KIND_OPTIONS = [
  { value: 'bank' as InstitutionKind, label: 'Banks' },
  { value: 'investment' as InstitutionKind, label: 'Investments' },
];

/** Adds, renames, or deletes a bank or investment institution. Give it a new `key` per opening. */
function InstitutionSheet({
  open,
  onClose,
  institution,
  initialKind,
  institutions,
  usedAccounts,
  usedInvestments,
  onAdd,
  onRename,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  institution?: Institution;
  initialKind: InstitutionKind;
  institutions: Institution[];
  usedAccounts: number;
  usedInvestments: number;
  onAdd: (name: string, kind: InstitutionKind) => Promise<string | null>;
  onRename: (id: string, name: string) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(institution?.name ?? '');
  const [kind, setKind] = useState<InstitutionKind>(institution?.kind ?? initialKind);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const usedTotal = usedAccounts + usedInvestments;
  const noun = kind === 'bank' ? 'bank' : 'institution';

  async function submit() {
    const trimmed = name.trim();
    if (!trimmed) {
      setError(`Enter a ${noun} name.`);
      return;
    }
    const taken = institutions.some(
      (i) => i.id !== institution?.id && i.kind === kind && i.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (taken) {
      setError(`You already have a ${noun} called “${trimmed}”.`);
      return;
    }
    setBusy(true);
    const done = institution
      ? await onRename(institution.id, trimmed)
      : (await onAdd(trimmed, kind)) !== null;
    setBusy(false);
    if (done) onClose();
    else setError('That didn’t save. Please try again.');
  }

  async function handleDelete() {
    if (!institution || usedTotal > 0) return;
    setBusy(true);
    const done = await onDelete(institution.id);
    setBusy(false);
    if (done) onClose();
    else setError('That didn’t delete. Please try again.');
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={institution ? `Edit ${INSTITUTION_KIND_LABELS[institution.kind].toLowerCase()}` : `Add ${noun}`}
      closeLabel="Close institution form"
      initialFocusRef={nameRef}
      onSubmit={() => void submit()}
      footer={
        <>
          {institution ? (
            <button
              type="button"
              disabled={busy || usedTotal > 0}
              onClick={() => void handleDelete()}
              className={btnDanger}
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              Delete
            </button>
          ) : (
            <button type="button" onClick={onClose} className={btnSecondary}>
              Cancel
            </button>
          )}
          <button type="submit" disabled={busy} className={`${btnPrimary} flex-1`}>
            {busy ? 'Saving…' : institution ? 'Save' : `Add ${noun}`}
          </button>
        </>
      }
    >
      <Field label="Name" error={error}>
        {(control) => (
          <input
            {...control}
            ref={nameRef}
            type="text"
            autoComplete="off"
            maxLength={80}
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError('');
            }}
            placeholder={kind === 'bank' ? 'e.g. HNB, Sampath Bank' : 'e.g. CAL, NDB Wealth'}
          />
        )}
      </Field>
      {!institution && (
        <div className="space-y-1.5">
          <p className="text-[13px] font-semibold text-ink-secondary">Group</p>
          <Segmented
            label="Institution group"
            options={INSTITUTION_KIND_OPTIONS}
            value={kind}
            onChange={(next) => {
              setKind(next);
              setError('');
            }}
          />
          <p className="text-[13px] text-ink-muted leading-snug">
            {kind === 'bank'
              ? 'Used for bank accounts, cards, and fixed deposits.'
              : 'Used for unit trusts, shares, and other investments.'}
          </p>
        </div>
      )}
      {institution && usedTotal > 0 && (
        <p className="text-sm text-ink-muted bg-subtle p-3.5 rounded-2xl leading-relaxed">
          Used by{' '}
          {[
            usedAccounts > 0 && `${usedAccounts} ${usedAccounts === 1 ? 'account' : 'accounts'}`,
            usedInvestments > 0 &&
              `${usedInvestments} ${usedInvestments === 1 ? 'investment' : 'investments'}`,
          ]
            .filter(Boolean)
            .join(' and ')}
          . Remove those links before deleting it.
        </p>
      )}
    </Sheet>
  );
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function SettingsRow({
  icon: Icon,
  title,
  description,
  danger = false,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full min-h-16 px-4 py-2.5 flex items-center gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
    >
      <span
        className={`size-10 rounded-xl flex items-center justify-center shrink-0 ${
          danger ? 'bg-expense-soft text-expense' : 'bg-accent-soft text-accent'
        }`}
      >
        <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={`block text-[15px] font-semibold ${danger ? 'text-expense' : 'text-ink'}`}>
          {title}
        </span>
        <span className="block text-[13px] text-ink-muted leading-snug">{description}</span>
      </span>
      <ChevronRight className="w-[18px] h-[18px] text-ink-muted shrink-0" aria-hidden="true" />
    </button>
  );
}

function countUsing(items: Array<{ categoryId?: string }>, category: Category | undefined): number {
  return category ? items.filter((item) => item.categoryId === category.id).length : 0;
}

/** Adds a category, or renames, merges and deletes an existing one. Give it a new `key` per opening. */
function CategorySheet({
  open,
  onClose,
  category,
  initialKind,
  categories,
  usedCount,
  billCount,
  budgetCount,
  onAdd,
  onRename,
  onMerge,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  category?: Category;
  initialKind: CategoryKind;
  categories: Category[];
  usedCount: number;
  billCount: number;
  budgetCount: number;
  onAdd: (name: string, kind: CategoryKind) => Promise<boolean>;
  onRename: (id: string, name: string) => Promise<boolean>;
  onMerge: (fromId: string, intoId: string) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(category?.name ?? '');
  const [kind, setKind] = useState<CategoryKind>(category?.kind ?? initialKind);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [merging, setMerging] = useState(false);
  const [mergeIntoId, setMergeIntoId] = useState('');
  const mergeTargets = category
    ? categories.filter((c) => c.kind === category.kind && c.id !== category.id)
    : [];
  const mergeInto = mergeTargets.find((c) => c.id === mergeIntoId);
  const users = [
    usedCount > 0 && `${usedCount} ${usedCount === 1 ? 'entry' : 'entries'}`,
    billCount > 0 && `${billCount} ${billCount === 1 ? 'bill' : 'bills'}`,
  ].filter(Boolean);

  async function run(action: () => Promise<boolean>) {
    setBusy(true);
    const done = await action();
    setBusy(false);
    if (done) onClose();
    else setError('That didn’t save. Please try again.');
  }

  function submit() {
    if (merging) {
      if (!category || !mergeInto) setError('Choose a category to move everything to.');
      else void run(() => onMerge(category.id, mergeInto.id));
      return;
    }
    const trimmed = name.trim();
    if (!trimmed) {
      setError('Enter a category name.');
      return;
    }
    const taken = categories.some(
      (c) => c.id !== category?.id && c.kind === kind && c.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (taken) {
      setError(`You already have an ${kind} category called “${trimmed}”.`);
      return;
    }
    void run(() => (category ? onRename(category.id, trimmed) : onAdd(trimmed, kind)));
  }

  if (merging && category) {
    const moved = [
      ...users,
      budgetCount > 0 && 'its budgets',
    ].filter(Boolean);
    return (
      <Sheet
        open={open}
        onClose={onClose}
        title={`Merge “${category.name}”`}
        closeLabel="Close merge form"
        onSubmit={submit}
        footer={
          <>
            {/* Keys keep these apart from the edit form's buttons, so colors don't fade across. */}
            <button
              key="back"
              type="button"
              onClick={() => {
                setMerging(false);
                setError('');
                window.setTimeout(() => nameRef.current?.focus(), 0);
              }}
              className={btnSecondary}
            >
              Back
            </button>
            <button
              key="merge"
              type="submit"
              disabled={busy}
              className={`${btnDangerSolid} flex-1`}
            >
              {busy ? 'Merging…' : 'Merge categories'}
            </button>
          </>
        }
      >
        <Field label="Move everything to" error={error}>
          {(control) => (
            <select
              {...control}
              autoFocus
              value={mergeIntoId}
              onChange={(e) => {
                setMergeIntoId(e.target.value);
                setError('');
              }}
            >
              <option value="">Choose category</option>
              {mergeTargets.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <p className="text-[15px] text-ink-secondary leading-relaxed">
          {moved.length > 0
            ? `This moves ${moved.join(', ')} to ${mergeInto ? `“${mergeInto.name}”` : 'that category'} and deletes “${category.name}”.`
            : `This deletes “${category.name}”, which isn’t used by anything.`}
          {budgetCount > 0 && ' Where both have a budget, the two limits are added together.'} It
          can’t be undone.
        </p>
      </Sheet>
    );
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!busy && name.trim() !== (category?.name ?? '')}
      title={category ? 'Edit category' : 'Add category'}
      closeLabel="Close category form"
      initialFocusRef={category ? undefined : nameRef}
      onSubmit={submit}
      footer={
        <>
          {category ? (
            <button
              type="button"
              disabled={users.length > 0 || busy}
              onClick={() => void run(() => onDelete(category.id))}
              className={btnDanger}
            >
              <Trash2 className="w-4 h-4" aria-hidden="true" />
              Delete
            </button>
          ) : (
            <button type="button" onClick={onClose} className={btnSecondary}>
              Cancel
            </button>
          )}
          <button type="submit" disabled={busy} className={`${btnPrimary} flex-1`}>
            {category ? 'Save name' : 'Add category'}
          </button>
        </>
      }
    >
      {!category && (
        <Segmented label="Category type" options={KIND_OPTIONS} value={kind} onChange={setKind} />
      )}
      <Field
        label="Name"
        error={error}
        hint={
          users.length > 0
            ? `Used by ${users.join(' and ')}, so it can’t be deleted${
                mergeTargets.length > 0 ? ', but you can merge it into another one' : ''
              }.`
            : budgetCount > 0
              ? 'Deleting it also removes its budgets.'
              : undefined
        }
      >
        {(control) => (
          <input
            {...control}
            ref={nameRef}
            type="text"
            autoComplete="off"
            enterKeyHint="done"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError('');
            }}
            placeholder="e.g. Pet care"
          />
        )}
      </Field>
      {mergeTargets.length > 0 && (
        <button
          type="button"
          onClick={() => {
            setMerging(true);
            setError('');
          }}
          className={`${btnSecondary} w-full`}
        >
          <Merge className="w-4 h-4" aria-hidden="true" />
          Merge into another category
        </button>
      )}
    </Sheet>
  );
}

/** What to do with each category a CSV names that the ledger doesn't have. */
function UnknownCategories({
  unknown,
  categories,
  choices,
  onChange,
}: {
  unknown: CsvUnknownCategory[];
  categories: Category[];
  choices: Record<string, string>;
  onChange: (key: string, choice: string) => void;
}) {
  return (
    <div className="space-y-4">
      <p className="text-[13px] text-ink-muted leading-snug">
        Some rows have a category you don’t have yet. Choose where they go.
      </p>
      {unknown.map((item) => (
        <Field
          key={item.key}
          label={`${item.name ? `“${item.name}”` : `No category, ${item.kind}`} · ${item.count} ${
            item.count === 1 ? 'entry' : 'entries'
          }`}
        >
          {(control) => (
            <select
              {...control}
              value={choices[item.key]}
              onChange={(e) => onChange(item.key, e.target.value)}
            >
              {item.name && <option value={CREATE_CATEGORY}>Create “{item.name}”</option>}
              <option value="">Leave without a category</option>
              {categories
                .filter((c) => c.kind === item.kind)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          )}
        </Field>
      ))}
    </div>
  );
}

type DataSheet =
  | { kind: 'csv'; preview: CsvImportPreview }
  | { kind: 'restore'; backup: FullLedgerBackup }
  | { kind: 'reset' }
  | { kind: 'clear' };

export function SettingsView({
  email,
  onSignOut,
  currency,
  theme,
  accounts,
  institutions,
  categories,
  transactions,
  budgets,
  recurring,
  goals,
  people,
  investments,
  transactionCountByCategory,
  onCurrencyChange,
  onThemeChange,
  onManageAccounts,
  onAddInstitution,
  onRenameInstitution,
  onDeleteInstitution,
  onAddCategory,
  onRenameCategory,
  onMergeCategory,
  onDeleteCategory,
  onImportCsvTransactions,
  onRestoreBackup,
  onResetSampleData,
  onStartEmpty,
}: {
  email: string;
  onSignOut: () => Promise<string>;
  currency: CurrencyCode;
  theme: ThemeMode;
  accounts: Account[];
  institutions: Institution[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  recurring: RecurringRule[];
  goals: SavingsGoal[];
  people: Person[];
  investments: Investment[];
  transactionCountByCategory: Record<string, number>;
  onCurrencyChange: (code: CurrencyCode) => void;
  onThemeChange: (mode: ThemeMode) => void;
  onManageAccounts: () => void;
  onAddInstitution: (name: string, kind: InstitutionKind) => Promise<string | null>;
  onRenameInstitution: (id: string, name: string) => Promise<boolean>;
  onDeleteInstitution: (id: string) => Promise<boolean>;
  /** These resolve to false when saving failed. */
  onAddCategory: (name: string, kind: CategoryKind) => Promise<boolean>;
  onRenameCategory: (id: string, name: string) => Promise<boolean>;
  onMergeCategory: (fromId: string, intoId: string) => Promise<boolean>;
  onDeleteCategory: (id: string) => Promise<boolean>;
  /** `choices` has an answer for each key from listUnknownCategories. */
  onImportCsvTransactions: (
    items: CsvImportPreview['valid'],
    choices: Record<string, string>,
  ) => Promise<boolean>;
  onRestoreBackup: (backup: FullLedgerBackup) => Promise<boolean>;
  onResetSampleData: () => Promise<boolean>;
  onStartEmpty: () => Promise<boolean>;
}) {
  const [listKind, setListKind] = useState<CategoryKind>('expense');
  const [institutionKind, setInstitutionKind] = useState<InstitutionKind>('bank');
  // Sheets stay mounted while they animate out; a new id resets the form on each open.
  const [categorySheet, setCategorySheet] = useState<{
    id: number;
    open: boolean;
    category?: Category;
  } | null>(null);
  const [institutionSheet, setInstitutionSheet] = useState<{
    id: number;
    open: boolean;
    institution?: Institution;
  } | null>(null);
  const [dataSheet, setDataSheet] = useState<{ open: boolean; target: DataSheet } | null>(null);
  const [includeDuplicates, setIncludeDuplicates] = useState(false);
  const [categoryChoices, setCategoryChoices] = useState<Record<string, string>>({});
  const duplicatesId = useId();
  const [dataBusy, setDataBusy] = useState(false);
  const [dataError, setDataError] = useState('');
  const [signOutError, setSignOutError] = useState('');
  const [dataNotice, setDataNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);

  const csvInputRef = useRef<HTMLInputElement>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  const activeAccountCount = accounts.filter((a) => !a.archived).length;
  const visibleCategories = categories.filter((c) => c.kind === listKind);
  const visibleInstitutions = institutionsOfKind(institutions, institutionKind);

  const openCategory = (category?: Category) =>
    setCategorySheet((prev) => ({ id: (prev?.id ?? 0) + 1, open: true, category }));
  const openInstitution = (institution?: Institution) =>
    setInstitutionSheet((prev) => ({ id: (prev?.id ?? 0) + 1, open: true, institution }));
  const openDataSheet = (target: DataSheet) => {
    setDataNotice(null);
    setDataError('');
    setDataSheet({ open: true, target });
  };
  const closeDataSheet = () => setDataSheet((prev) => prev && { ...prev, open: false });

  async function runDataAction(action: () => Promise<boolean>, successText: string) {
    setDataBusy(true);
    const done = await action();
    setDataBusy(false);
    if (!done) {
      setDataError('That didn’t work, and your entries were not changed. Please try again.');
      return;
    }
    closeDataSheet();
    setDataNotice({ kind: 'success', text: successText });
  }

  function exportCsv() {
    downloadTextFile(
      `colombo-ledger-${toLocalIsoDate()}.csv`,
      serializeTransactionsCsv(transactions, accounts, categories, people, investments, currency),
      'text/csv;charset=utf-8',
    );
    setDataNotice({ kind: 'success', text: `Exported ${transactions.length} entries to CSV.` });
  }

  function exportBackup() {
    downloadTextFile(
      `colombo-ledger-backup-${toLocalIsoDate()}.json`,
      serializeBackupJson({
        institutions,
        accounts,
        categories,
        transactions,
        budgets,
        recurring,
        goals,
        people,
        investments,
        settings: { id: 'app', currency, theme, seeded: true },
      }),
      'application/json',
    );
    setDataNotice({ kind: 'success', text: 'Backup downloaded.' });
  }

  async function readCsvFile(file: File) {
    try {
      const preview = parseTransactionsCsv(
        await file.text(),
        accounts,
        categories,
        people,
        investments,
        transactions,
        currency,
      );
      setIncludeDuplicates(false);
      setCategoryChoices(
        Object.fromEntries(
          listUnknownCategories(preview.valid).map((u) => [u.key, u.name ? CREATE_CATEGORY : '']),
        ),
      );
      openDataSheet({ kind: 'csv', preview });
    } catch {
      setDataNotice({ kind: 'error', text: 'Could not read that CSV file.' });
    }
  }

  async function readBackupFile(file: File) {
    try {
      const parsed = parseAndValidateBackupJson(await file.text());
      if (parsed.ok) openDataSheet({ kind: 'restore', backup: parsed.backup });
      else setDataNotice({ kind: 'error', text: parsed.error });
    } catch {
      setDataNotice({ kind: 'error', text: 'Could not read that backup file.' });
    }
  }

  const target = dataSheet?.target;
  const csvPreview = target?.kind === 'csv' ? target.preview : null;
  const duplicateCount = csvPreview?.valid.filter((item) => item.isDuplicate).length ?? 0;
  const csvItems = csvPreview?.valid.filter((item) => includeDuplicates || !item.isDuplicate) ?? [];
  const csvCount = csvItems.length;
  const csvUnknown = listUnknownCategories(csvItems);
  const uniqueNames = (names: Array<string | undefined>) => [
    ...new Map(names.flatMap((name) => (name ? [[name.toLowerCase(), name]] : []))).values(),
  ];
  const csvNewPeople = uniqueNames(csvItems.map((item) => (item.personId ? undefined : item.personName)));
  const csvNewInvestments = uniqueNames(
    csvItems.map((item) => (item.investmentId ? undefined : item.investmentName)),
  );
  const dataSheetCopy = {
    csv: { title: 'Import entries', confirm: `Import ${csvCount}`, danger: false },
    restore: { title: 'Restore this backup?', confirm: 'Replace and restore', danger: true },
    reset: { title: 'Restore sample data?', confirm: 'Replace with samples', danger: true },
    clear: { title: 'Delete everything?', confirm: 'Delete everything', danger: true },
  }[target?.kind ?? 'csv'];

  function confirmDataSheet() {
    if (!target) return;
    if (target.kind === 'csv') {
      void runDataAction(
        () => onImportCsvTransactions(csvItems, categoryChoices),
        `Imported ${csvCount} ${csvCount === 1 ? 'entry' : 'entries'} from CSV.`,
      );
    } else if (target.kind === 'restore') {
      void runDataAction(() => onRestoreBackup(target.backup), 'Backup restored.');
    } else if (target.kind === 'reset') {
      void runDataAction(onResetSampleData, 'Sample data restored.');
    } else {
      void runDataAction(onStartEmpty, 'Your ledger is now empty.');
    }
  }

  return (
    <div className={`${pageClass} max-w-[720px]`}>
      <PageHeading
        title="Settings"
        description="Your sign-in, currency, appearance, categories, and data."
      />

      <section aria-label="Your sign-in" className={`${card} p-4 sm:px-5 space-y-2`}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <div className="min-w-0">
            <p className="text-[13px] text-ink-muted">Signed in as</p>
            <p className="text-[15px] font-semibold text-ink break-all">{email}</p>
          </div>
          <button
            type="button"
            onClick={() => void onSignOut().then(setSignOutError)}
            className={btnSecondary}
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
            Sign out
          </button>
        </div>
        {signOutError && <FieldError>{signOutError}</FieldError>}
      </section>

      <section aria-label="Accounts" className={`md:hidden ${card} overflow-hidden`}>
        <SettingsRow
          icon={Wallet}
          title="Accounts"
          description={`${activeAccountCount} ${activeAccountCount === 1 ? 'account' : 'accounts'}`}
          onClick={onManageAccounts}
        />
      </section>

      <section aria-label="Preferences" className={`${card} p-4 sm:p-5 space-y-5`}>
        <Field label="Currency" hint="Changes how amounts are shown. It doesn’t convert them.">
          {(control) => (
            <select
              {...control}
              value={currency}
              onChange={(e) => onCurrencyChange(e.target.value as CurrencyCode)}
            >
              {Object.values(CURRENCIES).map((meta) => (
                <option key={meta.code} value={meta.code}>
                  {meta.code}, {meta.label}
                </option>
              ))}
            </select>
          )}
        </Field>
        <div className="space-y-1.5">
          <p className="text-[13px] font-semibold text-ink-secondary">Appearance</p>
          <Segmented
            label="Appearance"
            options={[
              { value: 'light' as ThemeMode, label: 'Light', icon: Sun },
              { value: 'dark' as ThemeMode, label: 'Dark', icon: Moon },
            ]}
            value={theme}
            onChange={onThemeChange}
          />
        </div>
      </section>

      <section aria-labelledby="categories-heading">
        <SectionBar
          id="categories-heading"
          title="Categories"
          action={
            <button type="button" onClick={() => openCategory()} className={btnSoft}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add category
            </button>
          }
        />
        <div className={`${card} overflow-hidden`}>
          <div className="p-3 border-b border-rule">
            <Segmented
              label="Category type"
              options={KIND_OPTIONS}
              value={listKind}
              onChange={setListKind}
            />
          </div>
          {visibleCategories.length === 0 ? (
            <p className="p-4 text-sm text-ink-muted">No {listKind} categories yet.</p>
          ) : (
            <ul className="divide-y divide-rule">
              {visibleCategories.map((cat) => {
                const usedCount = transactionCountByCategory[cat.id] ?? 0;
                return (
                  <li key={cat.id}>
                    <button
                      type="button"
                      onClick={() => openCategory(cat)}
                      className="w-full min-h-13 px-4 py-2 flex items-center gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
                    >
                      <span className="min-w-0 flex-1 text-[15px] font-medium text-ink break-words">
                        {cat.name}
                      </span>
                      <span className="text-[13px] text-ink-muted whitespace-nowrap">
                        {usedCount === 0
                          ? 'Unused'
                          : `${usedCount} ${usedCount === 1 ? 'entry' : 'entries'}`}
                      </span>
                      <ChevronRight className="w-[18px] h-[18px] text-ink-muted shrink-0" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="institutions-heading">
        <SectionBar
          id="institutions-heading"
          title="Banks & institutions"
          action={
            <button type="button" onClick={() => openInstitution()} className={btnSoft}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              Add
            </button>
          }
        />
        <div className={`${card} overflow-hidden`}>
          <div className="p-3 border-b border-rule">
            <Segmented
              label="Institution list"
              options={INSTITUTION_KIND_OPTIONS}
              value={institutionKind}
              onChange={setInstitutionKind}
            />
          </div>
          {visibleInstitutions.length === 0 ? (
            <p className="p-4 text-sm text-ink-muted">
              {institutionKind === 'bank'
                ? 'No banks yet. Add one here or when creating a bank account, card, or fixed deposit.'
                : 'No investment institutions yet. Add providers like CAL or NDB Wealth.'}
            </p>
          ) : (
            <ul className="divide-y divide-rule">
              {visibleInstitutions.map((inst) => {
                const use = countInstitutionUse(inst.id, accounts, investments);
                return (
                  <li key={inst.id}>
                    <button
                      type="button"
                      onClick={() => openInstitution(inst)}
                      className="w-full min-h-13 px-4 py-2 flex items-center gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
                    >
                      <span className="min-w-0 flex-1 text-[15px] font-medium text-ink break-words">
                        {inst.name}
                      </span>
                      <span className="text-[13px] text-ink-muted whitespace-nowrap">
                        {use.total === 0
                          ? 'Unused'
                          : `${use.total} ${use.total === 1 ? 'item' : 'items'}`}
                      </span>
                      <ChevronRight className="w-[18px] h-[18px] text-ink-muted shrink-0" aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      <section aria-labelledby="data-heading">
        <SectionBar id="data-heading" title="Your data" />
        <p className="pl-1 -mt-1.5 mb-3 text-[13px] text-ink-muted leading-snug">
          Your ledger is saved to your account, so it’s there on any device you sign in on. A backup
          is your own copy of it.
        </p>

        {dataNotice && (
          <p
            role={dataNotice.kind === 'error' ? 'alert' : 'status'}
            className={`mb-3 text-sm font-medium px-3.5 py-3 rounded-2xl flex items-start gap-2 ${
              dataNotice.kind === 'error' ? 'bg-expense-soft text-expense' : 'bg-income-soft text-income'
            }`}
          >
            {dataNotice.kind === 'error' ? (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <Check className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            )}
            {dataNotice.text}
          </p>
        )}

        <div className={`${card} overflow-hidden divide-y divide-rule`}>
          <SettingsRow
            icon={Download}
            title="Download backup"
            description="Everything, as one JSON file"
            onClick={exportBackup}
          />
          <SettingsRow
            icon={Upload}
            title="Restore backup"
            description="Replaces what’s here with a JSON backup"
            onClick={() => jsonInputRef.current?.click()}
          />
          <SettingsRow
            icon={FileSpreadsheet}
            title="Export to CSV"
            description={`${transactions.length} ${transactions.length === 1 ? 'entry' : 'entries'} for a spreadsheet`}
            onClick={exportCsv}
          />
          <SettingsRow
            icon={Upload}
            title="Import from CSV"
            description="Adds entries, with a preview first"
            onClick={() => csvInputRef.current?.click()}
          />
        </div>

        <div className={`${card} overflow-hidden divide-y divide-rule mt-4`}>
          <SettingsRow
            icon={RotateCcw}
            title="Restore sample data"
            description="Replaces your entries with examples"
            onClick={() => openDataSheet({ kind: 'reset' })}
          />
          <SettingsRow
            icon={Trash2}
            title="Delete everything"
            description="Starts again with an empty ledger"
            danger
            onClick={() => openDataSheet({ kind: 'clear' })}
          />
        </div>

        {[
          {
            ref: csvInputRef,
            accept: '.csv,text/csv',
            label: 'Choose CSV file to import',
            read: readCsvFile,
          },
          {
            ref: jsonInputRef,
            accept: '.json,application/json',
            label: 'Choose JSON backup file to restore',
            read: readBackupFile,
          },
        ].map((picker) => (
          <input
            key={picker.accept}
            ref={picker.ref}
            type="file"
            accept={picker.accept}
            aria-label={picker.label}
            // Opened by the rows above, so it is not a second stop for keyboards.
            tabIndex={-1}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void picker.read(file);
            }}
          />
        ))}
      </section>

      {institutionSheet && (() => {
        const use = institutionSheet.institution
          ? countInstitutionUse(institutionSheet.institution.id, accounts, investments)
          : { accounts: 0, investments: 0, total: 0 };
        return (
          <InstitutionSheet
            key={institutionSheet.id}
            open={institutionSheet.open}
            onClose={() => setInstitutionSheet((prev) => prev && { ...prev, open: false })}
            institution={institutionSheet.institution}
            initialKind={institutionKind}
            institutions={institutions}
            usedAccounts={use.accounts}
            usedInvestments={use.investments}
            onAdd={onAddInstitution}
            onRename={onRenameInstitution}
            onDelete={onDeleteInstitution}
          />
        );
      })()}

      {categorySheet && (
        <CategorySheet
          key={categorySheet.id}
          open={categorySheet.open}
          onClose={() => setCategorySheet((prev) => prev && { ...prev, open: false })}
          category={categorySheet.category}
          initialKind={listKind}
          categories={categories}
          usedCount={
            categorySheet.category ? transactionCountByCategory[categorySheet.category.id] ?? 0 : 0
          }
          billCount={countUsing(recurring, categorySheet.category)}
          budgetCount={countUsing(budgets, categorySheet.category)}
          onAdd={onAddCategory}
          onRename={onRenameCategory}
          onMerge={onMergeCategory}
          onDelete={onDeleteCategory}
        />
      )}

      <Sheet
        open={dataSheet?.open ?? false}
        onClose={closeDataSheet}
        title={dataSheetCopy.title}
        footer={
          <>
            <button type="button" onClick={closeDataSheet} className={btnSecondary}>
              Cancel
            </button>
            <button
              type="button"
              disabled={dataBusy || (target?.kind === 'csv' && csvCount === 0)}
              onClick={confirmDataSheet}
              className={`${dataSheetCopy.danger ? btnDangerSolid : btnPrimary} flex-1`}
            >
              {dataBusy ? 'Working…' : dataSheetCopy.confirm}
            </button>
          </>
        }
      >
        {dataError && <FieldError>{dataError}</FieldError>}

        {target?.kind === 'restore' && (
          <>
            <p className="text-[15px] text-ink-secondary leading-relaxed">
              This replaces everything in this ledger and can’t be undone. The backup contains:
            </p>
            <ul className="text-[15px] text-ink space-y-1">
              <li>{target.backup.data.institutions.length} banks and institutions</li>
              <li>{target.backup.data.accounts.length} accounts</li>
              <li>{target.backup.data.transactions.length} entries</li>
              <li>{target.backup.data.budgets.length} budgets</li>
              <li>{target.backup.data.recurring.length} recurring bills</li>
              <li>{target.backup.data.goals.length} goals</li>
              <li>{target.backup.data.people.length} people for money owed</li>
              <li>{target.backup.data.investments.length} investments</li>
            </ul>
            <SkippedList items={prepareForUpload(target.backup.data).skipped} />
          </>
        )}
        {target?.kind === 'reset' && (
          <p className="text-[15px] text-ink-secondary leading-relaxed">
            Your accounts, entries, budgets, bills, goals, money owed, and investments are replaced with
            sample ones. This can’t be undone, so download a backup first if you want to keep them.
          </p>
        )}
        {target?.kind === 'clear' && (
          <p className="text-[15px] text-ink-secondary leading-relaxed">
            This deletes all accounts, categories, entries, budgets, bills, goals, money owed, and
            investments from your account, on every device.
            It can’t be undone, so download a backup first if you might need them.
          </p>
        )}
        {csvPreview && (
          <>
            <p className="text-[15px] font-semibold text-ink">
              {csvCount} {csvCount === 1 ? 'entry' : 'entries'} to import
              {csvPreview.errors.length > 0 && (
                <span className="text-warning"> · {csvPreview.errors.length} skipped</span>
              )}
            </p>
            {csvPreview.errors.length > 0 && (
              <ul className="bg-warning-soft text-warning rounded-2xl p-3.5 text-[13px] space-y-1 max-h-40 overflow-y-auto">
                {csvPreview.errors.map((err, i) => (
                  <li key={i}>
                    Row {err.rowNumber}: {err.message}
                  </li>
                ))}
              </ul>
            )}
            {duplicateCount > 0 && (
              <div className="bg-subtle rounded-2xl p-3.5 space-y-1">
                <p id={duplicatesId} className="text-sm text-ink leading-relaxed">
                  {duplicateCount === 1
                    ? '1 entry is already in your ledger'
                    : `${duplicateCount} entries are already in your ledger`}
                  , with the same day, amount, account, and note.{' '}
                  {includeDuplicates
                    ? duplicateCount === 1
                      ? 'It will be added a second time.'
                      : 'They will be added a second time.'
                    : duplicateCount === 1
                      ? 'It’s left out.'
                      : 'They’re left out.'}
                </p>
                <label className="min-h-11 flex items-center gap-3 text-[15px] text-ink cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeDuplicates}
                    aria-describedby={duplicatesId}
                    onChange={(e) => setIncludeDuplicates(e.target.checked)}
                    className="size-5 shrink-0 accent-accent"
                  />
                  Import {duplicateCount === 1 ? 'it' : 'them'} anyway
                </label>
              </div>
            )}
            {csvUnknown.length > 0 && (
              <UnknownCategories
                unknown={csvUnknown}
                categories={categories}
                choices={categoryChoices}
                onChange={(key, choice) => setCategoryChoices((prev) => ({ ...prev, [key]: choice }))}
              />
            )}
            {csvNewPeople.length > 0 && (
              <p className="text-[13px] text-ink-muted leading-snug">
                New under money owed: {csvNewPeople.join(', ')}.
              </p>
            )}
            {csvNewInvestments.length > 0 && (
              <p className="text-[13px] text-ink-muted leading-snug">
                New investments: {csvNewInvestments.join(', ')}. You can add their opening balances and
                change their type under Investments.
              </p>
            )}
            {csvCount > 0 && (
              <ul className="divide-y divide-rule">
                {csvItems.slice(0, CSV_PREVIEW_ROWS).map((item) => (
                  <li key={item.rowNumber} className="py-2.5 flex items-baseline justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block text-[15px] text-ink break-words">
                        {item.note ||
                          item.investmentName ||
                          item.categoryName ||
                          item.personName ||
                          TRANSACTION_TYPE_LABELS[item.type]}
                      </span>
                      <span className="block text-[13px] text-ink-muted">
                        {formatShortDate(item.date)} · {TRANSACTION_TYPE_LABELS[item.type]} · {item.accountName}
                      </span>
                    </span>
                    <span className="tabular-amount text-[15px] font-medium text-ink whitespace-nowrap">
                      {formatMinor(item.amountMinor, currency, { hideCurrency: true })}
                    </span>
                  </li>
                ))}
                {csvCount > CSV_PREVIEW_ROWS && (
                  <li className="py-2.5 text-[13px] text-ink-muted">
                    and {csvCount - CSV_PREVIEW_ROWS} more
                  </li>
                )}
              </ul>
            )}
          </>
        )}
      </Sheet>
    </div>
  );
}
