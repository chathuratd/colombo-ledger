import type { Institution } from '../types';
import { initialsOf } from '../lib/institutions';

/** A bank's initials, where accounts and investments have an icon. */
export function BankBadge({
  institution,
  className = 'size-10',
}: {
  institution: Institution;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`rounded-xl shrink-0 inline-flex items-center justify-center bg-accent-soft text-accent text-[13px] font-semibold tracking-tight ${className}`}
    >
      {initialsOf(institution.name)}
    </span>
  );
}
