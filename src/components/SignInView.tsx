import type { AuthError } from '@supabase/supabase-js';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  CONNECTION_ERROR,
  isConnectionError,
  openedBrokenLink,
  requireSupabase,
} from '../lib/supabase';
import { btnPrimary, btnSecondary, card, Field, FieldError } from './ui';

const MIN_PASSWORD_LENGTH = 8;

const linkBtn =
  'min-h-12 px-2 rounded-xl text-[15px] font-semibold text-accent hover:bg-accent-soft transition-colors disabled:opacity-45';

/** Where Supabase's email links come back to. */
const returnUrl = () => `${window.location.origin}/`;

function describeAuthError(error: AuthError): string {
  if (isConnectionError(error.message)) return CONNECTION_ERROR;
  switch (error.code) {
    case 'invalid_credentials':
      return 'That email and password don’t match.';
    case 'email_not_confirmed':
      return 'Confirm your email first, using the link we sent you.';
    case 'user_already_exists':
    case 'email_exists':
      return 'There is already an account for that email. Sign in instead.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return 'Too many tries in a short time. Wait a while, then try again.';
    case 'email_address_not_authorized':
      return 'This app can’t send email to that address yet. Its owner needs to set up an email service in Supabase.';
    case 'signup_disabled':
      return 'New accounts are turned off for this app.';
    case 'same_password':
      return 'Choose a password that’s different from your current one.';
    default:
      return error.message;
  }
}

/** The centred card used by every screen outside the ledger. */
export function AuthPage({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <main
      id="main-content"
      className="min-h-dvh pt-safe pb-safe px-4 flex flex-col items-center justify-center"
    >
      <div className="w-full max-w-[420px] py-8 space-y-6">
        <p className="font-display text-2xl font-medium tracking-tight text-ink text-center">
          Colombo Ledger
        </p>
        <div className={`${card} p-5 sm:p-6 space-y-5`}>
          <div className="space-y-1">
            <h1 className="font-display text-xl font-medium text-ink">{title}</h1>
            {description && <p className="text-sm text-ink-muted leading-relaxed">{description}</p>}
          </div>
          {children}
        </div>
      </div>
    </main>
  );
}

function PasswordField({
  label,
  value,
  onChange,
  error,
  hint,
  isNew,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  error?: string;
  hint?: string;
  isNew: boolean;
}) {
  const [visible, setVisible] = useState(false);
  return (
    <Field label={label} error={error} hint={hint}>
      {({ className, ...control }) => (
        <div className="relative">
          <input
            {...control}
            type={visible ? 'text' : 'password'}
            autoComplete={isNew ? 'new-password' : 'current-password'}
            autoCapitalize="none"
            spellCheck={false}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className={`${className} pr-18`}
          />
          <button
            type="button"
            onClick={() => setVisible(!visible)}
            aria-pressed={visible}
            aria-label={visible ? 'Hide password' : 'Show password'}
            className="absolute right-0 inset-y-0 min-w-16 rounded-2xl text-[13px] font-semibold text-accent"
          >
            {visible ? 'Hide' : 'Show'}
          </button>
        </div>
      )}
    </Field>
  );
}

type Mode = 'sign-in' | 'sign-up' | 'forgot';

const COPY: Record<Mode, { title: string; description: string; submit: string; busy: string }> = {
  'sign-in': {
    title: 'Sign in',
    description: 'Your ledger is private to you and follows you to every device.',
    submit: 'Sign in',
    busy: 'Signing in…',
  },
  'sign-up': {
    title: 'Create your account',
    description: 'We’ll email you a link to confirm your address.',
    submit: 'Create account',
    busy: 'Creating account…',
  },
  forgot: {
    title: 'Reset your password',
    description: 'We’ll email you a link to choose a new one.',
    submit: 'Send link',
    busy: 'Sending…',
  },
};

export function SignInView() {
  const [mode, setMode] = useState<Mode>('sign-in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<{ email?: string; password?: string; form?: string }>(
    openedBrokenLink ? { form: 'That link has expired or was already used. Sign in, or ask for a new one.' } : {},
  );
  const [busy, setBusy] = useState(false);
  /** What we just emailed, which replaces the form with "check your inbox". */
  const [emailed, setEmailed] = useState<'confirm' | 'reset' | null>(null);
  const [resendNote, setResendNote] = useState('');
  const formRef = useRef<HTMLFormElement>(null);

  // Take keyboard and screen reader users to the first field that needs fixing.
  useEffect(() => {
    if (errors.email || errors.password) {
      formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
    }
  }, [errors]);

  function switchTo(next: Mode) {
    setMode(next);
    setErrors({});
    setPassword('');
    setEmailed(null);
    setResendNote('');
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const address = email.trim();
    const found: typeof errors = {};
    if (!/^\S+@\S+\.\S+$/.test(address)) found.email = 'Enter your email address.';
    if (mode !== 'forgot' && !password) found.password = 'Enter your password.';
    else if (mode === 'sign-up' && password.length < MIN_PASSWORD_LENGTH) {
      found.password = `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
    }
    setErrors(found);
    if (Object.keys(found).length > 0) return;

    setBusy(true);
    const { auth } = requireSupabase();
    let error: AuthError | null;
    if (mode === 'sign-in') {
      // On success AuthGate swaps this screen for the ledger.
      ({ error } = await auth.signInWithPassword({ email: address, password }));
    } else if (mode === 'sign-up') {
      const result = await auth.signUp({
        email: address,
        password,
        options: { emailRedirectTo: returnUrl() },
      });
      error = result.error;
      // No session yet means Supabase is waiting for the email to be confirmed.
      if (!error && !result.data.session) setEmailed('confirm');
    } else {
      ({ error } = await auth.resetPasswordForEmail(address, { redirectTo: returnUrl() }));
      if (!error) setEmailed('reset');
    }
    setBusy(false);
    if (error) setErrors({ form: describeAuthError(error) });
  }

  async function resend() {
    setBusy(true);
    const { auth } = requireSupabase();
    const { error } =
      emailed === 'confirm'
        ? await auth.resend({
            type: 'signup',
            email: email.trim(),
            options: { emailRedirectTo: returnUrl() },
          })
        : await auth.resetPasswordForEmail(email.trim(), { redirectTo: returnUrl() });
    setBusy(false);
    setResendNote(error ? describeAuthError(error) : 'Sent again.');
  }

  if (emailed) {
    return (
      <AuthPage title="Check your email">
        <p role="status" className="text-[15px] text-ink-secondary leading-relaxed">
          {emailed === 'confirm' ? (
            <>
              Open the link we sent to <strong className="text-ink break-words">{email.trim()}</strong> to
              confirm your address, then sign in here. If you already have an account, just sign in.
            </>
          ) : (
            <>
              If there’s an account for <strong className="text-ink break-words">{email.trim()}</strong>, a
              link to choose a new password is on its way.
            </>
          )}
        </p>
        {resendNote && (
          <p role="status" className="text-[13px] font-medium text-ink-secondary">
            {resendNote}
          </p>
        )}
        <div className="flex flex-col gap-2">
          <button type="button" onClick={() => switchTo('sign-in')} className={btnPrimary}>
            Go to sign in
          </button>
          <button type="button" onClick={() => void resend()} disabled={busy} className={btnSecondary}>
            {busy ? 'Sending…' : 'Send it again'}
          </button>
        </div>
      </AuthPage>
    );
  }

  const copy = COPY[mode];
  return (
    <AuthPage title={copy.title} description={copy.description}>
      <form ref={formRef} onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
        <Field label="Email" error={errors.email}>
          {(control) => (
            <input
              {...control}
              type="email"
              name="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (errors.email) setErrors({ ...errors, email: undefined });
              }}
            />
          )}
        </Field>
        {mode !== 'forgot' && (
          <PasswordField
            // A fresh field per mode, so password managers see "new" and "current" correctly.
            key={mode}
            label="Password"
            isNew={mode === 'sign-up'}
            value={password}
            onChange={(value) => {
              setPassword(value);
              if (errors.password) setErrors({ ...errors, password: undefined });
            }}
            error={errors.password}
            hint={mode === 'sign-up' ? `At least ${MIN_PASSWORD_LENGTH} characters.` : undefined}
          />
        )}
        {errors.form && <FieldError>{errors.form}</FieldError>}
        <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>
          {busy ? copy.busy : copy.submit}
        </button>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-x-2 -mx-2 -mb-2">
        {mode === 'sign-in' ? (
          <>
            <button type="button" onClick={() => switchTo('sign-up')} className={linkBtn}>
              Create an account
            </button>
            <button type="button" onClick={() => switchTo('forgot')} className={linkBtn}>
              Forgot password?
            </button>
          </>
        ) : (
          <button type="button" onClick={() => switchTo('sign-in')} className={linkBtn}>
            Back to sign in
          </button>
        )}
      </div>
    </AuthPage>
  );
}

/** Opened from the link in a password reset email, which has already signed the person in. */
export function NewPasswordView({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    if (password.length < MIN_PASSWORD_LENGTH) {
      setError(`Use at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }
    setBusy(true);
    const result = await requireSupabase().auth.updateUser({ password });
    setBusy(false);
    if (result.error) setError(describeAuthError(result.error));
    else onDone();
  }

  return (
    <AuthPage title="Choose a new password">
      <form onSubmit={(e) => void submit(e)} noValidate className="space-y-4">
        <PasswordField
          label="New password"
          isNew
          value={password}
          onChange={(value) => {
            setPassword(value);
            setError('');
          }}
          error={error}
          hint={`At least ${MIN_PASSWORD_LENGTH} characters.`}
        />
        <button type="submit" disabled={busy} className={`${btnPrimary} w-full`}>
          {busy ? 'Saving…' : 'Save password'}
        </button>
      </form>
    </AuthPage>
  );
}
