import { CONNECTION_ERROR, isConnectionError, requireSupabase, supabase } from './supabase';

/** Turning reminders on and off for this phone or computer. The server sends them (server/reminders.ts). */

export type ReminderState =
  | { kind: 'on'; publicKey: string }
  | { kind: 'off'; publicKey: string }
  /** Notifications were refused for this site. Only the person can allow them again. */
  | { kind: 'blocked' }
  /** iPhones and iPads only allow them once the app is on the home screen. */
  | { kind: 'add-to-home' }
  | { kind: 'unsupported' }
  | { kind: 'not-set-up' };

const DEVICES = 'reminder_devices';

const isSupported = () =>
  'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

const isApplePhone = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) ||
  (navigator.userAgent.includes('Macintosh') && navigator.maxTouchPoints > 1);

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration('/');
  return (await registration?.pushManager.getSubscription()) ?? null;
}

/** The key reminders are signed with, or '' when the site's owner hasn't set them up. */
async function fetchPublicKey(): Promise<string> {
  const response = await fetch('/api/reminders');
  // A host without this function answers with a page of its own.
  if (!response.ok || !response.headers.get('content-type')?.includes('json')) return '';
  const { publicKey } = (await response.json()) as { publicKey?: unknown };
  return typeof publicKey === 'string' ? publicKey : '';
}

function failure(error: unknown): Error {
  const message = error instanceof Error ? error.message : '';
  return new Error(isConnectionError(message) ? CONNECTION_ERROR : message || 'Please try again.');
}

export async function readReminderState(): Promise<ReminderState> {
  if (!isSupported()) return { kind: isApplePhone() ? 'add-to-home' : 'unsupported' };
  try {
    const [publicKey, subscription] = await Promise.all([fetchPublicKey(), currentSubscription()]);
    if (!publicKey) return { kind: 'not-set-up' };
    const { data, error } = await requireSupabase()
      .from(DEVICES)
      .select('endpoint')
      .eq('endpoint', subscription?.endpoint ?? '');
    // The SQL file for reminders hasn't been run.
    if (error?.code === 'PGRST205' || error?.code === '42P01') return { kind: 'not-set-up' };
    if (error) throw new Error(error.message);
    if (Notification.permission === 'denied') return { kind: 'blocked' };
    return { kind: data.length > 0 ? 'on' : 'off', publicKey };
  } catch (error) {
    throw failure(error);
  }
}

/** Has to start from a tap, or the browser won't ask for permission. */
export async function turnOnReminders(publicKey: string): Promise<ReminderState> {
  const permission = await Notification.requestPermission();
  if (permission === 'denied') return { kind: 'blocked' };
  if (permission !== 'granted') return { kind: 'off', publicKey };
  try {
    await navigator.serviceWorker.register('/sw.js');
    const { pushManager } = await navigator.serviceWorker.ready;
    // An old one may be from another key, or from someone else who signed in here.
    await (await pushManager.getSubscription())?.unsubscribe();
    const subscription = await pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: publicKey,
    });
    const { endpoint, keys } = subscription.toJSON();
    const { error } = await requireSupabase()
      .from(DEVICES)
      .insert({
        endpoint,
        p256dh: keys?.p256dh,
        auth: keys?.auth,
        time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
    if (error) {
      await subscription.unsubscribe();
      throw new Error(error.message);
    }
    return { kind: 'on', publicKey };
  } catch (error) {
    if (error instanceof DOMException) {
      throw new Error('This browser couldn’t sign up for notifications. Try again, or use Chrome.');
    }
    throw failure(error);
  }
}

export async function turnOffReminders(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  const { error } = await requireSupabase().from(DEVICES).delete().eq('endpoint', subscription.endpoint);
  if (error) throw failure(new Error(error.message));
  await subscription.unsubscribe();
}

/** Asks the server to send one now, the same way as the daily check. */
export async function sendTestReminder(): Promise<void> {
  try {
    const [{ data }, subscription] = await Promise.all([
      requireSupabase().auth.getSession(),
      currentSubscription(),
    ]);
    const response = await fetch('/api/reminders', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${data.session?.access_token ?? ''}`,
      },
      body: JSON.stringify({ endpoint: subscription?.endpoint }),
    });
    if (response.ok) return;
    const answer = (await response.json().catch(() => ({}))) as { error?: string };
    throw new Error(answer.error ?? 'The test couldn’t be sent just now. Please try again.');
  } catch (error) {
    throw failure(error);
  }
}

/** Keeps the time zone right for someone who travels. Nothing depends on it, so it fails quietly. */
export async function refreshReminderDevice(): Promise<void> {
  if (!supabase || !isSupported() || Notification.permission !== 'granted') return;
  try {
    const subscription = await currentSubscription();
    if (!subscription) return;
    await supabase
      .from(DEVICES)
      .update({
        time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        seen_at: new Date().toISOString(),
      })
      .eq('endpoint', subscription.endpoint);
  } catch {
    // The next visit tries again.
  }
}

/** Before signing out, so whoever uses this device next doesn't see the last person's reminders. */
export async function forgetReminderDevice(): Promise<void> {
  if (!isSupported()) return;
  const giveUp = new Promise<void>((resolve) => window.setTimeout(resolve, 4000));
  await Promise.race([
    currentSubscription()
      .then(async (subscription) => {
        if (!subscription) return;
        // Even without a connection the browser stops showing them.
        await turnOffReminders().catch(() => subscription.unsubscribe());
      })
      .catch(() => {}),
    giveUp,
  ]);
}

/** Calls back with the page to open when a reminder is tapped while the app is already open. */
export function onReminderTap(open: (hash: string) => void): () => void {
  if (!('serviceWorker' in navigator)) return () => {};
  const listen = ({ data }: MessageEvent<{ openPage?: unknown } | null>) => {
    if (typeof data?.openPage === 'string') open(data.openPage);
  };
  navigator.serviceWorker.addEventListener('message', listen);
  return () => navigator.serviceWorker.removeEventListener('message', listen);
}
