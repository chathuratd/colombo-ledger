import { CalendarCheck, CalendarX, Check, ChevronRight, Layers, Pencil, Receipt, Trash2, Wallet } from 'lucide-react';
import { ACCOUNT_TYPE_LABELS, type Account, type CurrencyCode, type InstallmentPlan, type Transaction } from '../types';
import { addMonths, dueText, hasStatement, type CardInfo, type LoanInfo, type PlanInfo } from '../lib/credit';
import { formatDateWithYear } from '../lib/dates';
import { formatRateBps } from '../lib/fixedDeposits';
import { formatMinor } from '../lib/money';
import { AccountBadge } from './AccountIcon';
import { DetailActions, DetailRow, RecentEntries, useLeaveFor, type DetailAction } from './DetailParts';
import type { PlanSheetProps } from './PlanSheets';
import { Sheet } from './Sheet';
import { btnPrimary, btnSecondary, ProgressBar } from './ui';

export interface CreditHandlers {
  onPay: (account: Account) => void;
  onEditStatement: (account: Account) => void;
  onAddInstallments: (account: Account) => void;
  onOpenPlan: (plan: InstallmentPlan) => void;
}

/** How full a card is: quiet until it is nearly at its limit. */
const usedTone = (percent: number) => (percent >= 100 ? 'expense' : percent >= 80 ? 'warning' : 'accent');

export function LimitBar({ card, className }: { card: CardInfo; className?: string }) {
  const limit = card.account.creditLimitMinor;
  if (!limit) return null;
  const percent = Math.round((card.owedMinor / limit) * 100);
  return <ProgressBar percent={percent} tone={usedTone(percent)} className={className} />;
}

export const planText = ({ plan, paidCount, finished }: PlanInfo) =>
  finished ? `All ${plan.months} paid` : `${paidCount} of ${plan.months} paid`;

/** What a list says about a card or loan, most useful first. */
export function creditSummary(
  { card, loan }: { card?: CardInfo; loan?: LoanInfo },
  currency: CurrencyCode,
): string[] {
  const plain = (minor: number) => formatMinor(minor, currency, { hideCurrency: true });
  const lines: string[] = [];
  if (card) {
    const { account, availableMinor, statement } = card;
    if (availableMinor !== undefined) {
      lines.push(
        availableMinor < 0
          ? `${plain(-availableMinor)} over the limit`
          : `${plain(availableMinor)} available of ${plain(account.creditLimitMinor ?? 0)}`,
      );
    }
    if (statement && statement.dueMinor > 0) {
      lines.push(`${plain(statement.dueMinor)} ${dueText(statement.daysUntilDue).toLowerCase()}`);
    }
    if (card.laterMinor > 0) lines.push(`${plain(card.laterMinor)} in later installments`);
  }
  if (loan) {
    const { paymentsLeft, daysUntilDue } = loan;
    if (paymentsLeft) lines.push(`${paymentsLeft} ${paymentsLeft === 1 ? 'payment' : 'payments'} left`);
    if (daysUntilDue !== undefined) lines.push(`Next one ${dueText(daysUntilDue).toLowerCase()}`);
  }
  return lines;
}

interface DetailsProps extends Omit<PlanSheetProps, 'errorMessage'> {
  bankName?: string;
  /** Its entries, newest first. */
  entries: Transaction[];
  accountNames: Record<string, string>;
  /** False until there is an account the money can come from. */
  canPay: boolean;
  handlers: CreditHandlers;
  onEdit: (account: Account) => void;
  onOpenEntry: (entry: Transaction) => void;
  onViewEntries: (accountId: string) => void;
}

/** Everything about one card or loan. */
export function CreditDetailsSheet({
  open,
  onClose,
  currency,
  card,
  loan,
  bankName,
  entries,
  accountNames,
  canPay,
  handlers,
  onEdit,
  onOpenEntry,
  onViewEntries,
}: DetailsProps & { card?: CardInfo; loan?: LoanInfo }) {
  const { leaveFor, onExited } = useLeaveFor(onClose);
  const account = (card ?? loan)!.account;
  const plain = (minor: number) => (
    <span className="tabular-nums">{formatMinor(minor, currency, { hideCurrency: true })}</span>
  );

  const actions: DetailAction[] = [];
  if (canPay && !account.archived) {
    actions.push({
      label: 'Pay',
      fullLabel: `Pay ${account.name}`,
      icon: Wallet,
      onSelect: () => leaveFor(() => handlers.onPay(account)),
    });
  }
  if (card && !account.archived) {
    if (card.statement) {
      actions.push({
        label: 'Statement',
        fullLabel: `Correct the statement amount of ${account.name}`,
        icon: Receipt,
        onSelect: () => leaveFor(() => handlers.onEditStatement(account)),
      });
    }
    actions.push({
      label: 'Installments',
      fullLabel: `Add installments to ${account.name}`,
      icon: Layers,
      onSelect: () => leaveFor(() => handlers.onAddInstallments(account)),
    });
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      onExited={onExited}
      title={account.name}
      description={[ACCOUNT_TYPE_LABELS[account.type], bankName !== account.name && bankName]
        .filter(Boolean)
        .join(' · ')}
      closeLabel="Close details"
      footer={
        <>
          <button
            type="button"
            onClick={() => leaveFor(() => onEdit(account))}
            className={btnSecondary}
          >
            <Pencil className="w-4 h-4" aria-hidden="true" />
            Edit
          </button>
          <button type="button" onClick={onClose} className={`${btnPrimary} flex-1`}>
            Done
          </button>
        </>
      }
    >
      {card && <CardSummary card={card} currency={currency} />}
      {loan && <LoanSummary loan={loan} currency={currency} />}

      <DetailActions actions={actions} />

      {card && (
        <dl className="divide-y divide-rule border-y border-rule">
          {card.availableMinor !== undefined && (
            <DetailRow label="Owed in all">{plain(card.owedMinor)}</DetailRow>
          )}
          {card.statement && (
            <>
              <DetailRow label={`Statement of ${formatDateWithYear(card.statement.date)}`}>
                {plain(card.statement.amountMinor)}
                {card.statement.paidMinor > 0 && card.statement.amountMinor > 0 && (
                  <span className="block text-[13px] font-normal text-ink-muted">
                    {plain(card.statement.paidMinor)} paid since
                  </span>
                )}
              </DetailRow>
              {card.next && (
                <DetailRow label={`Next one, ${formatDateWithYear(card.next.date)}`}>
                  {plain(card.next.soFarMinor)} so far
                </DetailRow>
              )}
            </>
          )}
          {(card.next ?? card).laterMinor > 0 && (
            <DetailRow label={card.next ? 'After that, in installments' : 'Later, in installments'}>
              {plain((card.next ?? card).laterMinor)}
            </DetailRow>
          )}
          {account.note && <DetailRow label="Note">{account.note}</DetailRow>}
        </dl>
      )}
      {card && !hasStatement(account) && (
        <p className="text-[13px] text-ink-muted leading-snug">
          Tap Edit to add the statement and payment days. The app can then show what is due, and remind you.
        </p>
      )}

      {loan && (
        <dl className="divide-y divide-rule border-y border-rule">
          {account.nextDueDate && (
            <DetailRow label="Next payment">
              {loan.nextPaymentMinor > 0 && plain(loan.nextPaymentMinor)}
              <span className="block text-[13px] font-normal text-ink-muted">
                {formatDateWithYear(account.nextDueDate)}
              </span>
            </DetailRow>
          )}
          {account.interestRateBps !== undefined && (
            <DetailRow label="Interest rate">{formatRateBps(account.interestRateBps)} a year</DetailRow>
          )}
          {loan.interestMinor > 0 && account.nextDueDate && (
            <DetailRow label="Interest in the next one">about {plain(loan.interestMinor)}</DetailRow>
          )}
          {account.nextDueDate && account.finalDueDate && (
            <DetailRow label="Last payment">{formatDateWithYear(account.finalDueDate)}</DetailRow>
          )}
          {account.note && <DetailRow label="Note">{account.note}</DetailRow>}
        </dl>
      )}

      {card && card.plans.length > 0 && (
        <section aria-label="Installments">
          <h3 className="text-base font-semibold text-ink">Installments</h3>
          <ul className="mt-1 divide-y divide-rule">
            {card.plans.map((info) => (
              <li key={info.plan.id}>
                <button
                  type="button"
                  onClick={() => leaveFor(() => handlers.onOpenPlan(info.plan))}
                  className="-mx-2 w-[calc(100%+1rem)] min-h-14 px-2 py-2.5 rounded-xl flex items-center gap-2 text-left hover:bg-subtle/60 active:bg-subtle transition-colors"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium text-ink leading-snug break-words">
                      {info.plan.name}
                    </span>
                    <span className="block text-[13px] text-ink-muted leading-snug">
                      {info.plan.endedOn && !info.finished ? 'Paying off early' : planText(info)}
                      {!info.finished && (
                        <>
                          {' · '}
                          {plain(info.leftMinor)} left
                        </>
                      )}
                    </span>
                    {!info.finished && (
                      <ProgressBar
                        percent={(info.paidCount / info.plan.months) * 100}
                        className="h-1.5 mt-1.5"
                      />
                    )}
                  </span>
                  <ChevronRight className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <RecentEntries
        entries={entries}
        currency={currency}
        accountNames={accountNames}
        describe={(entry) =>
          entry.note || (entry.type === 'transfer' ? (entry.toAccountId === account.id ? 'Payment' : 'Transfer') : 'Entry')
        }
        onOpen={(entry) => leaveFor(() => onOpenEntry(entry))}
        onViewAll={() => leaveFor(() => onViewEntries(account.id))}
      />
    </Sheet>
  );
}

const figure = 'font-display text-2xl leading-tight font-medium text-ink tabular-nums break-words';

/** "35,000 due on January 5", or that there is nothing to pay. */
export function StatementDue({ card, currency }: { card: CardInfo; currency: CurrencyCode }) {
  const { statement } = card;
  if (!statement) return null;
  if (statement.dueMinor <= 0) {
    return (
      <p className="text-[13px] font-medium text-ink-secondary inline-flex items-center gap-1">
        <Check className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
        {statement.amountMinor > 0 ? 'Statement paid' : 'Nothing due'}
      </p>
    );
  }
  return (
    <p className={`text-[13px] font-semibold ${statement.daysUntilDue < 0 ? 'text-expense' : 'text-warning'}`}>
      <span className="tabular-nums">{formatMinor(statement.dueMinor, currency, { hideCurrency: true })}</span>{' '}
      {statement.daysUntilDue < 0
        ? dueText(statement.daysUntilDue).toLowerCase()
        : `due ${formatDateWithYear(statement.dueDate)}`}
    </p>
  );
}

function CardSummary({ card, currency }: { card: CardInfo; currency: CurrencyCode }) {
  const { account, availableMinor } = card;
  const hasLimit = availableMinor !== undefined;
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-3">
        <AccountBadge account={account} className="size-11" />
        <div className="min-w-0">
          <p className="text-[13px] text-ink-muted">
            {!hasLimit ? 'Owed' : availableMinor < 0 ? 'Over the limit by' : 'Available'}
          </p>
          <p className={figure}>{formatMinor(hasLimit ? Math.abs(availableMinor) : card.owedMinor, currency)}</p>
          <StatementDue card={card} currency={currency} />
        </div>
      </div>
      {hasLimit && (
        <div className="space-y-1">
          <LimitBar card={card} className="h-2" />
          <p className="text-[13px] text-ink-muted">
            <span className="tabular-nums">
              {formatMinor(card.owedMinor, currency, { hideCurrency: true })}
            </span>{' '}
            used of a{' '}
            <span className="tabular-nums">
              {formatMinor(account.creditLimitMinor ?? 0, currency, { hideCurrency: true })}
            </span>{' '}
            limit
          </p>
        </div>
      )}
    </div>
  );
}

function LoanSummary({ loan, currency }: { loan: LoanInfo; currency: CurrencyCode }) {
  const { account, owedMinor, paymentsLeft, daysUntilDue } = loan;
  return (
    <div className="flex items-center gap-3">
      <AccountBadge account={account} className="size-11" />
      <div className="min-w-0">
        <p className="text-[13px] text-ink-muted">{owedMinor > 0 ? 'Still owed' : 'Paid off'}</p>
        <p className={figure}>{formatMinor(owedMinor, currency)}</p>
        {daysUntilDue !== undefined && (
          <p className="text-[13px] text-ink-muted">
            <span className={`font-semibold ${daysUntilDue < 0 ? 'text-expense' : 'text-ink-secondary'}`}>
              {dueText(daysUntilDue)}
            </span>
            {paymentsLeft !== undefined &&
              ` · ${paymentsLeft} ${paymentsLeft === 1 ? 'payment' : 'payments'} left`}
          </p>
        )}
      </div>
    </div>
  );
}

/* ---------- One plan ---------- */

export function PlanDetailsSheet({
  open,
  onClose,
  currency,
  info,
  account,
  purchase,
  chargesMinor,
  onEdit,
  onSettle,
  onReopen,
  onRemove,
  onOpenPurchase,
}: Omit<PlanSheetProps, 'errorMessage'> & {
  info: PlanInfo;
  account: Account;
  purchase?: Transaction;
  /** Interest and fees that were added with it. */
  chargesMinor: number;
  onEdit: () => void;
  onSettle: () => void;
  onReopen: () => void;
  onRemove: () => void;
  onOpenPurchase: (purchase: Transaction) => void;
}) {
  const { leaveFor, onExited } = useLeaveFor(onClose);
  const { plan, finished, leftMinor, paidCount, nextDate } = info;
  const isEnding = Boolean(plan.endedOn) && !finished;
  const plain = (minor: number) => (
    <span className="tabular-nums">{formatMinor(minor, currency, { hideCurrency: true })}</span>
  );
  const actions: DetailAction[] = [];
  if (isEnding) {
    actions.push({
      label: 'Pay monthly',
      fullLabel: `Go back to paying ${plan.name} monthly`,
      icon: CalendarX,
      onSelect: () => leaveFor(onReopen),
    });
  } else if (nextDate) {
    actions.push({
      label: 'Pay off early',
      fullLabel: `Pay off ${plan.name} early`,
      icon: CalendarCheck,
      onSelect: () => leaveFor(onSettle),
    });
  }
  actions.push({
    label: 'Remove',
    fullLabel: `Remove the installments of ${plan.name}`,
    icon: Trash2,
    onSelect: () => leaveFor(onRemove),
  });

  return (
    <Sheet
      open={open}
      onClose={onClose}
      onExited={onExited}
      title={plan.name}
      description={`Installments on ${account.name}`}
      closeLabel="Close installments"
      footer={
        <>
          <button type="button" onClick={() => leaveFor(onEdit)} className={btnSecondary}>
            <Pencil className="w-4 h-4" aria-hidden="true" />
            Edit
          </button>
          <button type="button" onClick={onClose} className={`${btnPrimary} flex-1`}>
            Done
          </button>
        </>
      }
    >
      <div className="space-y-2.5">
        <div>
          <p className="text-[13px] text-ink-muted">{finished ? 'Paid off' : 'Left to pay'}</p>
          <p className={figure}>{formatMinor(finished ? plan.totalMinor : leftMinor, currency)}</p>
        </div>
        <ProgressBar percent={(paidCount / plan.months) * 100} className="h-2" />
        <p className="text-[13px] text-ink-muted">{planText(info)}</p>
      </div>

      <DetailActions actions={actions} />

      <dl className="divide-y divide-rule border-y border-rule">
        {!isEnding && <DetailRow label="Each month">{plain(info.monthlyMinor)}</DetailRow>}
        {isEnding ? (
          <DetailRow label="The rest is due with">the next statement</DetailRow>
        ) : (
          nextDate && (
            <DetailRow label={hasStatement(account) ? 'Next added on' : 'Next payment'}>
              {formatDateWithYear(nextDate)}
            </DetailRow>
          )
        )}
        {!plan.endedOn && (
          <DetailRow label={hasStatement(account) ? 'Last added on' : 'Last payment'}>
            {formatDateWithYear(addMonths(plan.firstDate, plan.months - 1))}
          </DetailRow>
        )}
        <DetailRow label={purchase ? 'Purchase' : 'All payments'}>
          {plain(purchase ? plan.amountMinor : plan.totalMinor)}
        </DetailRow>
        {chargesMinor > 0 && <DetailRow label="Interest and fees">{plain(chargesMinor)}</DetailRow>}
      </dl>

      {purchase && (
        <button
          type="button"
          onClick={() => leaveFor(() => onOpenPurchase(purchase))}
          className={`${btnSecondary} w-full`}
        >
          <Receipt className="w-4 h-4" aria-hidden="true" />
          See the purchase
        </button>
      )}
    </Sheet>
  );
}
