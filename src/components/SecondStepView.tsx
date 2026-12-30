import type { Session } from '@supabase/supabase-js';
import { useState, type FormEvent, type Ref } from 'react';
import { CODE_LENGTH, finishSignIn } from '../lib/twoStep';
import { AuthPage, linkBtn } from './SignInView';
import { btnPrimary, Field, FieldError } from './ui';

export const isWholeCode = (code: string) => code.length === CODE_LENGTH;
export const CODE_TOO_SHORT = `Enter all ${CODE_LENGTH} digits.`;

/** The code from an authenticator app. Phones offer to fill it in. */
export function CodeField({
  value,
  onChange,
  error,
  hint,
  inputRef,
}: {
  value: string;
  onChange: (code: string) => void;
  error?: string;
  hint?: string;
  inputRef?: Ref<HTMLInputElement>;
}) {
  return (
    <Field label="Code from your authenticator app" error={error} hint={hint}>
      {({ className, ...control }) => (
        <input
          {...control}
          ref={inputRef}
          type="text"
          name="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          enterKeyHint="done"
          value={value}
          // Apps show the code with a space in the middle, which comes along when it is pasted.
          onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, CODE_LENGTH))}
          className={`${className} font-mono text-xl tracking-[0.3em] tabular-nums`}
        />
      )}
    </Field>
  );
}

/** After the password, for people who turned on two-step sign-in. */
export function SecondStepView({
  session,
  onSignOut,
}: {
  session: Session;
  onSignOut: () => Promise<string>;
}) {
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState('');
  const [signOutError, setSignOutError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (!isWholeCode(code)) {
      setCodeError(CODE_TOO_SHORT);
      return;
    }
    setBusy(true);
    try {
      // On success AuthGate swaps this screen for the ledger.
      await finishSignIn(session, code);
    } catch (reason) {
      setCodeError((reason as Error).message);
      setBusy(false);
    }
  }

  return (
    <AuthPage title="Enter your code" description={`Signing in as ${session.user.email ?? 'you'}`}>
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
        <CodeField
          value={code}
          onChange={(next) => {
            setCode(next);
            setCodeError('');
          }}
          error={codeError}
          hint="It changes every 30 seconds."
        />
        <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>
          {busy ? 'Checking…' : 'Continue'}
        </button>
      </form>
      <p className="text-[13px] text-ink-muted leading-snug">
        Lost your authenticator app? Whoever runs this app can turn off two-step sign-in for you in Supabase.
        Its README explains how.
      </p>
      {signOutError && <FieldError>{signOutError}</FieldError>}
      <div className="-mx-2 -mb-2">
        <button
          type="button"
          onClick={() => void onSignOut().then(setSignOutError)}
          className={linkBtn}
        >
          Back to sign in
        </button>
      </div>
    </AuthPage>
  );
}
