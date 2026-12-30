import { createClient, type AuthError, type SupabaseClient } from '@supabase/supabase-js';
import { projectOrigin } from './projectUrl';

// Links in Supabase emails land here with details after the "#". Read them first, because the
// client clears them from the address bar.
const linkDetails = new URLSearchParams(window.location.hash.replace(/^#\/?/, ''));
export const openedRecoveryLink =
  linkDetails.get('type') === 'recovery' && linkDetails.has('access_token');
export const openedBrokenLink = linkDetails.has('error') || linkDetails.has('error_code');
if (openedBrokenLink) window.history.replaceState(null, '', window.location.pathname);

const url = projectOrigin(import.meta.env.VITE_SUPABASE_URL);
const publishableKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim();

/** Null until .env.local has both values. Row-level security protects the data, not this key. */
export const supabase: SupabaseClient | null =
  url && publishableKey ? createClient(url, publishableKey) : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) throw new Error('Supabase is not connected yet.');
  return supabase;
}

export const CONNECTION_ERROR =
  'Couldn’t reach the server. Check your internet connection and try again.';

export function isConnectionError(message: string): boolean {
  return /failed to fetch|fetch failed|networkerror|load failed|network request failed/i.test(message);
}

/** What went wrong with signing in, in words for the person doing it. */
export function describeAuthError(error: AuthError): string {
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
    case 'mfa_verification_failed':
    case 'mfa_challenge_expired':
      return 'That code isn’t right, or has just changed. Try the one your app shows now.';
    case 'mfa_ip_address_mismatch':
      return 'Your connection changed halfway. Please try again.';
    case 'mfa_totp_enroll_not_enabled':
      return 'Authenticator apps are turned off for this Supabase project, under Authentication.';
    case 'same_password':
      return 'Choose a password that’s different from your current one.';
    default:
      return error.message;
  }
}
