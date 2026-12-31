import { Archive, ChevronRight, Link2, Pencil, Plus, Scale, Trash2 } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import {
  ACCOUNT_TYPE_LABELS,
  INVESTMENT_KIND_LABELS,
  type Account,
  type AccountType,
  type CurrencyCode,
  type Institution,
  type Investment,
  type Transaction,
} from '../types';
import { ACCOUNT_GROUP_LABELS, splitAccounts } from '../lib/accountGroups';
import {
  describeContents,
  findInstitutionByName,
  linkedTo,
  type InstitutionGroup,
  type InstitutionOverview,
} from '../lib/institutions';
import { countTransactionsForAccount } from '../lib/ledger';
import type { Credit } from '../lib/credit';
import { formatMinor } from '../lib/money';
import { AccountBadge } from './AccountIcon';
import { AccountRow } from './AccountRow';
import { BankBadge } from './BankParts';
import { ChipPicker } from './ChipPicker';
import { EmptyState } from './FeedbackStates';
import { InvestmentBadge } from './InvestmentParts';
import { InvestmentRow, type InvestmentHandlers } from './InvestmentRow';
import { SheetActions, type PlanSheetProps } from './PlanSheets';
import { RowActions } from './RowActions';
import { Sheet } from './Sheet';
import {
  btnPrimary,
  btnSecondary,
  btnSoft,
  card,
  Field,
  FieldError,
  PageHeading,
  pageClass,
  SectionBar,
} from './ui';

export interface AccountHandlers {
  onEditAccount: (account: Account) => void;
  onCorrectBalance: (account: Account) => void;
  onArchiveAccount: (account: Account) => void;
  onOpenAccount: (account: Account) => void;
}

/** An account or investment that isn't at a bank or company yet. */
export type Linkable = { account: Account; investment?: undefined } | { investment: Investment; account?: undefined };

type OpenSheet =
  | { kind: 'name'; institution?: Institution }
  | { kind: 'in-use'; institution: Institution; names: string[] }
  | { kind: 'link'; item: Linkable };

export function InstitutionsView({
  institutionId,
  institutions,
  overview,
  accounts,
  investments,
  transactions,
  balances,
  laterBalances,
  credit,
  currency,
  canTrade,
  errorMessage,
  onOpenSheet,
  onOpen,
  onOpenList,
  onAdd,
  onRename,
  onDelete,
  onLink,
  onAddAccount,
  onAddInvestment,
  accountHandlers,
  investmentHandlers,
}: {
  /** The one that is open, or empty for the list. */
  institutionId?: string;
  institutions: Institution[];
  overview: InstitutionOverview;
  accounts: Account[];
  investments: Investment[];
  transactions: Transaction[];
  balances: Record<string, number>;
  /** With the entries dated after today counted too. */
  laterBalances: Record<string, number>;
  credit: Credit;
  currency: CurrencyCode;
  canTrade: boolean;
  errorMessage: string;
  /** Clears the last error, so a form never opens with an old one. */
  onOpenSheet: () => void;
  onOpen: (institutionId: string) => void;
  onOpenList: () => void;
  /** Resolves to the new one's id, or null when saving failed. */
  onAdd: (name: string) => Promise<string | null>;
  onRename: (institution: Institution, name: string) => Promise<boolean>;
  onDelete: (institution: Institution) => void;
  onLink: (item: Linkable, institutionId: string) => Promise<boolean>;
  onAddAccount: (institutionId: string, type?: AccountType) => void;
  onAddInvestment: (institutionId: string) => void;
  accountHandlers: AccountHandlers;
  investmentHandlers: InvestmentHandlers;
}) {
  // Stays mounted while it animates out; a new id resets the form on each open.
  const [sheet, setSheet] = useState<{ id: number; open: boolean; target: OpenSheet } | null>(null);
  const openSheet = (target: OpenSheet) => {
    onOpenSheet();
    setSheet((prev) => ({ id: (prev?.id ?? 0) + 1, open: true, target }));
  };
  const closeSheet = () => setSheet((prev) => prev && { ...prev, open: false });

  /** One still in use can't go, so say what is using it instead. */
  const remove = (institution: Institution) => {
    const linked = linkedTo(institution.id, accounts, investments);
    const names = [...linked.accounts, ...linked.investments].map((item) => item.name);
    if (names.length > 0) openSheet({ kind: 'in-use', institution, names });
    else onDelete(institution);
  };

  const { groups, unlinkedAccounts, unlinkedHoldings } = overview;
  const group = groups.find((g) => g.institution.id === institutionId);
  const target = sheet?.target;

  return (
    <div className={`${pageClass} max-w-[860px]`}>
      {group ? (
        <BankPage
          key={group.institution.id}
          group={group}
          transactions={transactions}
          balances={balances}
          laterBalances={laterBalances}
          credit={credit}
          currency={currency}
          canTrade={canTrade}
          onRename={() => openSheet({ kind: 'name', institution: group.institution })}
          onDelete={() => remove(group.institution)}
          onAddAccount={(type) => onAddAccount(group.institution.id, type)}
          onAddInvestment={() => onAddInvestment(group.institution.id)}
          accountHandlers={accountHandlers}
          investmentHandlers={investmentHandlers}
        />
      ) : institutionId ? (
        <EmptyState
          title="This bank isn’t here any more"
          description="It was deleted, or the link is from another ledger."
          action={
            <button type="button" onClick={onOpenList} className={btnPrimary}>
              See all banks
            </button>
          }
        />
      ) : (
        <>
          <PageHeading
            title="Banks and companies"
            description="Everything you keep at each bank, broker, or fund company, added up."
          />
          {groups.length === 0 ? (
            <EmptyState
              title="No banks yet"
              description="Add the banks and companies you use to see your accounts, cards, deposits, and investments at each one."
              action={
                <button type="button" onClick={() => openSheet({ kind: 'name' })} className={btnPrimary}>
                  Add first bank
                </button>
              }
            />
          ) : (
            <section aria-labelledby="bank-list-heading">
              <SectionBar
                id="bank-list-heading"
                title="Your banks"
                action={
                  <button type="button" onClick={() => openSheet({ kind: 'name' })} className={btnSoft}>
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    Add bank
                  </button>
                }
              />
              <ul className={`${card} divide-y divide-rule overflow-hidden`}>
                {groups.map(({ institution, totalMinor, accounts: own, holdings }) => (
                  <li key={institution.id}>
                    <button
                      type="button"
                      onClick={() => onOpen(institution.id)}
                      className="w-full px-4 py-3.5 flex items-center gap-3 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
                    >
                      <BankBadge institution={institution} />
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-col sm:flex-row sm:items-baseline justify-between sm:gap-3">
                          <span className="min-w-0 text-[15px] font-semibold text-ink leading-snug break-words">
                            {institution.name}
                          </span>
                          <span
                            className={`tabular-amount text-[15px] font-semibold shrink-0 ${
                              totalMinor < 0 ? 'text-expense' : 'text-ink'
                            }`}
                          >
                            {formatMinor(totalMinor, currency, { hideCurrency: true })}
                          </span>
                        </span>
                        <span className="block text-[13px] text-ink-muted leading-snug mt-0.5">
                          {describeContents(own, holdings.map((h) => h.investment)) || 'Nothing here yet'}
                        </span>
                      </span>
                      <ChevronRight className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {groups.length > 0 && unlinkedAccounts.length + unlinkedHoldings.length > 0 && (
            <section aria-labelledby="unlinked-heading">
              <h2 id="unlinked-heading" className="font-display text-xl font-medium text-ink pl-1">
                Not at a bank yet
              </h2>
              <p className="pl-1 mb-2.5 text-[13px] text-ink-muted">
                Choose where each one is kept, and it’s counted there.
              </p>
              <ul className={`${card} divide-y divide-rule overflow-hidden`}>
                {unlinkedAccounts.map((account) => (
                  <LinkRow
                    key={account.id}
                    badge={<AccountBadge account={account} className="size-9" />}
                    name={account.name}
                    detail={ACCOUNT_TYPE_LABELS[account.type]}
                    onChoose={() => openSheet({ kind: 'link', item: { account } })}
                  />
                ))}
                {unlinkedHoldings.map(({ investment }) => (
                  <LinkRow
                    key={investment.id}
                    badge={<InvestmentBadge kind={investment.kind} className="size-9" />}
                    name={investment.name}
                    detail={INVESTMENT_KIND_LABELS[investment.kind]}
                    onChoose={() => openSheet({ kind: 'link', item: { investment } })}
                  />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {sheet && target?.kind === 'name' && (
        <NameSheet
          key={sheet.id}
          open={sheet.open}
          onClose={closeSheet}
          currency={currency}
          errorMessage={errorMessage}
          institution={target.institution}
          institutions={institutions}
          onSave={async (name) => {
            if (target.institution) return onRename(target.institution, name);
            return (await onAdd(name)) !== null;
          }}
        />
      )}
      {sheet && target?.kind === 'in-use' && (
        <Sheet
          key={sheet.id}
          open={sheet.open}
          onClose={closeSheet}
          title="Still in use"
          description={target.institution.name}
          footer={
            <button type="button" onClick={closeSheet} className={`${btnPrimary} flex-1`}>
              Got it
            </button>
          }
        >
          <p className="text-[15px] text-ink leading-relaxed">
            To delete it, first edit these and choose another bank or none. Archived accounts and closed
            investments count too.
          </p>
          <ul className="list-disc pl-5 space-y-1 text-[15px] text-ink">
            {target.names.map((name, index) => (
              <li key={index} className="break-words">
                {name}
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {sheet && target?.kind === 'link' && (
        <LinkSheet
          key={sheet.id}
          open={sheet.open}
          onClose={closeSheet}
          currency={currency}
          errorMessage={errorMessage}
          item={target.item}
          institutions={institutions}
          onAdd={onAdd}
          onSave={onLink}
        />
      )}
    </div>
  );
}

function LinkRow({
  badge,
  name,
  detail,
  onChoose,
}: {
  badge: ReactNode;
  name: string;
  detail: string;
  onChoose: () => void;
}) {
  return (
    <li className="px-4 py-2.5 flex items-center gap-3">
      {badge}
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-medium text-ink leading-snug break-words">{name}</span>
        <span className="block text-[13px] text-ink-muted">{detail}</span>
      </span>
      <button
        type="button"
        onClick={onChoose}
        aria-label={`Choose the bank for ${name}`}
        className={`${btnSecondary} shrink-0`}
      >
        <Link2 className="w-4 h-4" aria-hidden="true" />
        Choose
      </button>
    </li>
  );
}

/** One bank or company: its total, then the same rows Accounts and Investments show. */
function BankPage({
  group,
  transactions,
  balances,
  laterBalances,
  credit,
  currency,
  canTrade,
  onRename,
  onDelete,
  onAddAccount,
  onAddInvestment,
  accountHandlers,
  investmentHandlers,
}: {
  group: InstitutionGroup;
  transactions: Transaction[];
  balances: Record<string, number>;
  laterBalances: Record<string, number>;
  credit: Credit;
  currency: CurrencyCode;
  canTrade: boolean;
  onRename: () => void;
  onDelete: () => void;
  onAddAccount: (type?: AccountType) => void;
  onAddInvestment: () => void;
  accountHandlers: AccountHandlers;
  investmentHandlers: InvestmentHandlers;
}) {
  const { institution, accounts, holdings, accountsMinor, cardsMinor, loansMinor, investmentsMinor, totalMinor } = group;
  const split = splitAccounts(accounts);
  // The form for a new account can make a card too, so an empty card list isn't needed.
  const lists = [
    { kind: 'accounts' as const, add: 'account', type: undefined },
    ...(split.cards.length > 0 ? [{ kind: 'cards' as const, add: 'card', type: 'card' as const }] : []),
    ...(split.loans.length > 0 ? [{ kind: 'loans' as const, add: 'loan', type: 'loan' as const }] : []),
  ];
  const parts = [
    { label: 'Accounts', minor: accountsMinor, show: split.accounts.length > 0 },
    { label: 'Cards', minor: cardsMinor, show: split.cards.length > 0 },
    { label: 'Loans', minor: loansMinor, show: split.loans.length > 0 },
    { label: 'Investments', minor: investmentsMinor, show: holdings.length > 0 },
  ].filter((part) => part.show);

  return (
    <>
      <PageHeading title={institution.name} />
      <section aria-label={`Total at ${institution.name}`} className={`${card} p-4 sm:p-5`}>
        <div className="flex items-center justify-between gap-3">
          <p className="text-[13px] text-ink-muted">You have here</p>
          <div className="-my-3.5 -mr-2.5">
            <RowActions
              subject={institution.name}
              alwaysMenu
              actions={[
                { label: 'Rename', icon: Pencil, onSelect: onRename },
                { label: 'Delete', icon: Trash2, onSelect: onDelete, danger: true },
              ]}
            />
          </div>
        </div>
        <p
          data-testid="bank-total"
          className="font-display text-[clamp(1.75rem,8vw,2.25rem)] leading-tight font-medium text-ink tabular-nums break-words"
        >
          {formatMinor(totalMinor, currency)}
        </p>
        {parts.length > 1 && (
          <dl className="mt-3 pt-3 border-t border-rule grid grid-cols-2 gap-4">
            {parts.map((part) => (
              <div key={part.label} className="min-w-0">
                <dt className="text-[13px] text-ink-muted">{part.label}</dt>
                <dd className="tabular-amount text-[15px] font-semibold text-ink break-words">
                  {formatMinor(part.minor, currency, { hideCurrency: true })}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>

      {lists.map(({ kind, add, type }) => (
        <section key={kind} aria-labelledby={`bank-${kind}-heading`}>
          <SectionBar
            id={`bank-${kind}-heading`}
            title={ACCOUNT_GROUP_LABELS[kind]}
            action={
              <button type="button" onClick={() => onAddAccount(type)} className={btnSoft}>
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>
                  Add<span className="sr-only sm:not-sr-only"> {add}</span>
                </span>
              </button>
            }
          />
          {split[kind].length > 0 ? (
            <ul className={`${card} divide-y divide-rule overflow-hidden`}>
              {split[kind].map((account) => (
                <AccountRow
                  key={account.id}
                  account={account}
                  balanceMinor={balances[account.id] ?? 0}
                  laterMinor={laterBalances[account.id] ?? balances[account.id] ?? 0}
                  entryCount={countTransactionsForAccount(transactions, account.id)}
                  card={credit.cards[account.id]}
                  loan={credit.loans[account.id]}
                  currency={currency}
                  onOpen={() => accountHandlers.onOpenAccount(account)}
                  actions={[
                    { label: 'Correct balance', icon: Scale, onSelect: () => accountHandlers.onCorrectBalance(account) },
                    { label: 'Edit', icon: Pencil, onSelect: () => accountHandlers.onEditAccount(account) },
                    { label: 'Archive', icon: Archive, onSelect: () => accountHandlers.onArchiveAccount(account) },
                  ]}
                />
              ))}
            </ul>
          ) : (
            <p className={`${card} p-4 text-sm text-ink-muted`}>
              {split.cards.length > 0 ? 'No accounts here.' : 'No accounts or cards here.'}
            </p>
          )}
        </section>
      ))}

      <section aria-labelledby="bank-investments-heading">
        <SectionBar
          id="bank-investments-heading"
          title="Investments"
          action={
            <button type="button" onClick={onAddInvestment} className={btnSoft}>
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>
                Add<span className="sr-only sm:not-sr-only"> investment</span>
              </span>
            </button>
          }
        />
        {holdings.length > 0 ? (
          <ul className={`${card} divide-y divide-rule overflow-hidden`}>
            {holdings.map((holding) => (
              <InvestmentRow
                key={holding.investment.id}
                holding={holding}
                currency={currency}
                canTrade={canTrade}
                handlers={investmentHandlers}
              />
            ))}
          </ul>
        ) : (
          <p className={`${card} p-4 text-sm text-ink-muted`}>No deposits or investments here.</p>
        )}
      </section>
    </>
  );
}

function NameSheet({
  open,
  onClose,
  errorMessage,
  institution,
  institutions,
  onSave,
}: PlanSheetProps & {
  institution?: Institution;
  institutions: Institution[];
  onSave: (name: string) => Promise<boolean>;
}) {
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(institution?.name ?? '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    const trimmed = name.trim();
    const same = findInstitutionByName(institutions, trimmed);
    if (!trimmed) return setError('Enter a name.');
    if (same && same.id !== institution?.id) return setError(`You already have “${same.name}”.`);
    setSaving(true);
    const saved = await onSave(trimmed);
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      isDirty={!saving && name !== (institution?.name ?? '')}
      title={institution ? 'Rename' : 'Add bank or company'}
      description={institution?.name}
      closeLabel="Close bank form"
      initialFocusRef={nameRef}
      onSubmit={() => void submit()}
      footer={<SheetActions onCancel={onClose} saving={saving} label={institution ? 'Save name' : 'Add bank'} />}
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <Field
        label="Name"
        error={error}
        hint={
          institution
            ? undefined
            : 'It can hold accounts, cards, fixed deposits, unit trusts, and shares.'
        }
      >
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
            placeholder="e.g. HNB"
          />
        )}
      </Field>
    </Sheet>
  );
}

function LinkSheet({
  open,
  onClose,
  errorMessage,
  item,
  institutions,
  onAdd,
  onSave,
}: PlanSheetProps & {
  item: Linkable;
  institutions: Institution[];
  onAdd: (name: string) => Promise<string | null>;
  onSave: (item: Linkable, institutionId: string) => Promise<boolean>;
}) {
  const [chosenId, setChosenId] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (!chosenId) return setError('Choose one, or add a new one.');
    setSaving(true);
    const saved = await onSave(item, chosenId);
    setSaving(false);
    if (saved) onClose();
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Where is it kept?"
      description={(item.account ?? item.investment).name}
      closeLabel="Close bank choice"
      onSubmit={() => void submit()}
      footer={<SheetActions onCancel={onClose} saving={saving} label="Save" />}
    >
      {errorMessage && <FieldError>{errorMessage}</FieldError>}
      <ChipPicker
        label="Bank or company"
        noun="bank"
        placeholder="e.g. HNB"
        items={institutions}
        recentIds={[]}
        value={chosenId}
        error={error}
        onChange={(id) => {
          setChosenId(id);
          setError('');
        }}
        onCreate={onAdd}
      />
    </Sheet>
  );
}
