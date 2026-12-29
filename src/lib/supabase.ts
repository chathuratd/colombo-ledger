import { createClient, type SupabaseClient } from '@supabase/supabase-js';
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
