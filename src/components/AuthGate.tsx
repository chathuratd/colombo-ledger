import type { Session } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';
import App from '../App';
import { forgetReminderDevice, refreshReminderDevice } from '../lib/reminderDevice';
import { needsCode } from '../lib/signInLevel';
import { CONNECTION_ERROR, isConnectionError, openedRecoveryLink, supabase } from '../lib/supabase';
import { LoadingLedgerSkeleton } from './FeedbackStates';
import { SecondStepView } from './SecondStepView';
import { AuthPage, NewPasswordView, SignInView } from './SignInView';

/** Shows the ledger only to a signed-in user, and starts it afresh when the user changes. */
export function AuthGate() {
  // undefined until the saved sign-in has been checked.
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [choosingPassword, setChoosingPassword] = useState(openedRecoveryLink);

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      setSession(next);
      if (event === 'PASSWORD_RECOVERY') setChoosingPassword(true);
      if (event === 'SIGNED_OUT') setChoosingPassword(false);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  const halfway = Boolean(session && needsCode(session.access_token, session.user.factors));
  const userId = halfway ? undefined : session?.user.id;
  useEffect(() => {
    if (userId) void refreshReminderDevice();
  }, [userId]);

  const signOut = useCallback(async () => {
    await forgetReminderDevice();
    // Only this device; other phones and computers stay signed in.
    const result = await supabase?.auth.signOut({ scope: 'local' });
    const message = result?.error?.message ?? '';
    // Whoever signs in next starts on Home, not on the last person's page.
    if (!message) window.history.replaceState(null, '', '#/');
    return isConnectionError(message) ? CONNECTION_ERROR : message;
  }, []);

  if (!supabase) return <ConnectSupabaseView />;
  if (session === undefined) {
    return (
      <div className="max-w-[1220px] mx-auto px-4 sm:px-6 pt-20">
        <LoadingLedgerSkeleton />
      </div>
    );
  }
  if (!session) return <SignInView />;
  // Before anything else, also before a new password from an email link.
  if (halfway) return <SecondStepView session={session} onSignOut={signOut} />;
  if (choosingPassword) return <NewPasswordView onDone={() => setChoosingPassword(false)} />;
  return <App key={session.user.id} email={session.user.email ?? ''} onSignOut={signOut} />;
}

/** For whoever runs the app: what is missing before anyone can sign in. */
function ConnectSupabaseView() {
  return (
    <AuthPage title="Connect Supabase" description="The app needs a Supabase project to keep ledgers in.">
      <ol className="list-decimal pl-5 space-y-3 text-[15px] text-ink-secondary leading-relaxed">
        <li>
          In Supabase, open the SQL Editor and run each file from <Code>supabase/migrations</Code>, oldest
          first.
        </li>
        <li>
          Add <Code>VITE_SUPABASE_URL</Code> and <Code>VITE_SUPABASE_PUBLISHABLE_KEY</Code> to{' '}
          <Code>.env.local</Code>, or to your host’s environment variables.
        </li>
        <li>Restart the app, or deploy it again.</li>
        <li>
          In Supabase, under Authentication, URL Configuration, add this address:{' '}
          <Code>{window.location.origin}</Code>
        </li>
      </ol>
      <p className="text-[13px] text-ink-muted leading-snug">
        Entries already saved in this browser are safe. You can bring them over after signing in.
      </p>
    </AuthPage>
  );
}

function Code({ children }: { children: string }) {
  return <code className="font-mono text-[13px] text-ink bg-subtle rounded px-1 py-0.5 break-words">{children}</code>;
}
