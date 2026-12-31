import { ACCOUNT_TYPE_LABELS, accountSupportsInstitution, type AccountType, type Institution } from '../types';
import { INTEREST_PLANS } from '../lib/fixedDeposits';
import type { DraftApprovalCheck, VoiceDraftItem } from '../lib/voice';
import { Field } from './ui';

interface Props {
  item: VoiceDraftItem;
  errors: DraftApprovalCheck['errors'];
  institutions: Institution[];
  onChange: (patch: Partial<VoiceDraftItem>) => void;
}

const half = 'col-span-2 sm:col-span-1';

/** The bank or company, by name, so a new one can be typed as well. */
export function VoiceBankField({ item, institutions, onChange }: Omit<Props, 'errors'>) {
  const isBank = item.type === 'account' || item.investmentKind === 'fixed_deposit';
  return (
    <Field label={isBank ? 'Bank (optional)' : 'Bank or company (optional)'} className={half}>
      {(control) => (
        <>
          <input
            {...control}
            type="text"
            autoComplete="off"
            maxLength={80}
            list={`${item.id}-banks`}
            value={item.institutionName}
            onChange={(e) => onChange({ institutionName: e.target.value })}
            placeholder={isBank ? 'e.g. HNB' : 'e.g. NDB Wealth'}
          />
          <datalist id={`${item.id}-banks`}>
            {institutions.map((institution) => (
              <option key={institution.id} value={institution.name} />
            ))}
          </datalist>
        </>
      )}
    </Field>
  );
}

/** A deposit's interest and term. All of it is optional. */
export function VoiceTermsFields({ item, errors, onChange }: Omit<Props, 'institutions'>) {
  return (
    <>
      {(
        [
          { key: 'rateInput', label: 'Rate a year (%)', error: errors.rate, placeholder: 'e.g. 9.5' },
          { key: 'taxInput', label: 'Tax on it (%)', error: errors.tax, placeholder: 'e.g. 5' },
        ] as const
      ).map(({ key, label, error, placeholder }) => (
        <Field key={key} label={label} error={error}>
          {({ className, ...control }) => (
            <input
              {...control}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={item[key]}
              placeholder={placeholder}
              onChange={(e) => onChange({ [key]: e.target.value })}
              className={`${className} tabular-amount font-medium`}
            />
          )}
        </Field>
      ))}
      {(
        [
          { key: 'startDate', label: 'Started on', error: errors.start },
          { key: 'maturityDate', label: 'Matures on', error: errors.maturity },
        ] as const
      ).map(({ key, label, error }) => (
        <Field key={key} label={label} error={error} className={half}>
          {(control) => (
            <input
              {...control}
              type="date"
              value={item[key]}
              onChange={(e) => onChange({ [key]: e.target.value })}
            />
          )}
        </Field>
      ))}
      <Field label="Interest" className={half}>
        {(control) => (
          <select
            {...control}
            value={item.planId || INTEREST_PLANS[0].id}
            onChange={(e) => onChange({ planId: e.target.value })}
          >
            {INTEREST_PLANS.map((plan) => (
              <option key={plan.id} value={plan.id}>
                {plan.label}
              </option>
            ))}
          </select>
        )}
      </Field>
    </>
  );
}

/** A new account: its name, kind and bank. The balance is with the amounts. */
export function VoiceAccountFields({ item, errors, institutions, onChange }: Props) {
  return (
    <>
      <Field label="Account name" error={errors.accountName} className={half}>
        {(control) => (
          <input
            {...control}
            type="text"
            autoComplete="off"
            maxLength={80}
            value={item.accountName}
            onChange={(e) => onChange({ accountName: e.target.value })}
            placeholder="e.g. HNB savings"
          />
        )}
      </Field>
      <Field label="Kind of account" className={half}>
        {(control) => (
          <select
            {...control}
            value={item.accountType}
            onChange={(e) => onChange({ accountType: e.target.value as AccountType })}
          >
            {(Object.keys(ACCOUNT_TYPE_LABELS) as AccountType[]).filter((type) => type !== 'loan').map((type) => (
              <option key={type} value={type}>
                {ACCOUNT_TYPE_LABELS[type]}
              </option>
            ))}
          </select>
        )}
      </Field>
      {accountSupportsInstitution(item.accountType) && (
        <VoiceBankField item={item} institutions={institutions} onChange={onChange} />
      )}
    </>
  );
}
