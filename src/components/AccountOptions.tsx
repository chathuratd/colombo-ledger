import type { Account } from '../types';
import { groupAccounts } from '../lib/accountGroups';

/** The choices of an account list, with cards and loans under their own headings. */
export function AccountOptions({
  accounts,
  markArchived = false,
  alwaysHeaded = false,
}: {
  accounts: Account[];
  markArchived?: boolean;
  /** For a list that also offers other things. */
  alwaysHeaded?: boolean;
}) {
  const options = (list: Account[]) =>
    list.map((account) => (
      <option key={account.id} value={account.id}>
        {account.name}
        {markArchived && account.archived ? ' (archived)' : ''}
      </option>
    ));
  const groups = groupAccounts(accounts);
  // Accounts alone need no heading.
  if (!alwaysHeaded && groups.every((group) => group.kind === 'accounts')) return <>{options(accounts)}</>;
  return (
    <>
      {groups.map(({ kind, label, accounts: list }) => (
        <optgroup key={kind} label={label}>
          {options(list)}
        </optgroup>
      ))}
    </>
  );
}
