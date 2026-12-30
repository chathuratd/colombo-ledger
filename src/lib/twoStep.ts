import type { AuthError, Factor, Session } from '@supabase/supabase-js';
import { describeAuthError, requireSupabase } from './supabase';

/**
 * Two-step sign-in: after the password, a code from an authenticator app. Supabase checks the code, and
 * the database refuses a sign-in without it, so these screens only ask for what is needed anyway.
 */

/** What the authenticator app lists the codes under. */
const APP_NAME = 'Colombo Ledger';
export const CODE_LENGTH = 6;

const isInUse = (factor: Factor) => factor.factor_type === 'totp' && factor.status === 'verified';

function check<T>(result: { data: T; error: AuthError | null }): NonNullable<T> {
  if (result.error || !result.data) {
    throw new Error(result.error ? describeAuthError(result.error) : 'Please try again.');
  }
  return result.data;
}

async function listFactors(): Promise<Factor[]> {
  return check(await requireSupabase().auth.mfa.listFactors()).all;
}

async function enterCode(factors: Factor[] | undefined, code: string): Promise<string> {
  const factor = factors?.find(isInUse);
  if (!factor) throw new Error('No authenticator app is set up. Sign out, then sign in again.');
  check(await requireSupabase().auth.mfa.challengeAndVerify({ factorId: factor.id, code }));
  return factor.id;
}

/** The second step itself. AuthGate opens the ledger when it succeeds. */
export async function finishSignIn(session: Session, code: string): Promise<void> {
  await enterCode(session.user.factors, code);
}

export type TwoStepState = 'on' | 'off' | 'not-set-up';

export async function readTwoStepState(): Promise<TwoStepState> {
  const [factors, database] = await Promise.all([
    listFactors(),
    requireSupabase().rpc('passed_second_step'),
  ]);
  if (factors.some(isInUse)) return 'on';
  // Without its SQL file, the database would still open to a password alone.
  if (database.error?.code === 'PGRST202') return 'not-set-up';
  if (database.error) throw new Error(database.error.message);
  return 'off';
}

export interface TwoStepSetup {
  factorId: string;
  qrCode: string;
  /** The same as the QR code, for typing in. */
  key: string;
  /** Opens the authenticator app on this phone. */
  link: string;
}

export async function startTwoStep(): Promise<TwoStepSetup> {
  const { mfa } = requireSupabase().auth;
  // One that was left halfway would be in the way of a new one.
  for (const factor of await listFactors()) {
    if (factor.status !== 'verified') check(await mfa.unenroll({ factorId: factor.id }));
  }
  const { id, totp } = check(
    await mfa.enroll({ factorType: 'totp', issuer: APP_NAME, friendlyName: APP_NAME }),
  );
  const picture = totp.qr_code.slice(totp.qr_code.indexOf('<'));
  return {
    factorId: id,
    qrCode: `data:image/svg+xml,${encodeURIComponent(picture)}`,
    key: totp.secret,
    link: totp.uri,
  };
}

/** Turns it on. Supabase then signs out the other devices, because they haven't entered a code. */
export async function finishTwoStep(factorId: string, code: string): Promise<void> {
  check(await requireSupabase().auth.mfa.challengeAndVerify({ factorId, code }));
}

/** Asks for a code first, so nobody can turn it off on a phone that was left open. */
export async function turnOffTwoStep(code: string): Promise<void> {
  const { auth } = requireSupabase();
  const factorId = await enterCode(await listFactors(), code);
  check(await auth.mfa.unenroll({ factorId }));
  // The new token no longer mentions the code. If this fails, the next one a little later will do.
  await auth.refreshSession();
}

/**
 * Turned on from another device, this one has to enter a code before the database opens again. Until then
 * it would find an empty ledger, which looks as if everything was lost.
 */
export async function refuseWithoutCode(): Promise<void> {
  const client = requireSupabase();
  const { data } = await client.rpc('passed_second_step');
  if (data !== false) return;
  // Brings AuthGate up to date, which then asks for the code or the password.
  await client.auth.refreshSession();
  throw new Error('This device has to sign in again. Your ledger is safe.');
}

/** Signs out every other phone and computer. */
export async function signOutElsewhere(): Promise<void> {
  const { error } = await requireSupabase().auth.signOut({ scope: 'others' });
  if (error) throw new Error(describeAuthError(error));
}
