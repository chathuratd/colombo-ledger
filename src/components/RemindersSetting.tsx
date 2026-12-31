import { Bell, BellOff, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  readReminderState,
  sendTestReminder,
  turnOffReminders,
  turnOnReminders,
  type ReminderState,
} from '../lib/reminderDevice';
import type { ReminderData } from '../lib/reminders';
import { ReminderChoicesSetting } from './ReminderChoicesSetting';
import { btnSecondary, FieldError, Segmented } from './ui';

const WHY_NOT: Partial<Record<ReminderState['kind'], string>> = {
  blocked:
    'Notifications are blocked for this app. Allow them in your browser’s or phone’s settings, then come back here.',
  'add-to-home':
    'On an iPhone or iPad, add this app to your home screen first. Then open it from there and come back here.',
  unsupported: 'This browser can’t show reminders. Try Chrome.',
  'not-set-up': 'Reminders aren’t set up for this site yet. Its README explains how.',
};

/** Reminders are turned on for each phone or computer. What they are about is the same on all of them. */
export function RemindersSetting({ data }: { data: ReminderData }) {
  const [state, setState] = useState<ReminderState | null>(null);
  const [busy, setBusy] = useState<'' | 'switching' | 'testing'>('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [tries, setTries] = useState(0);
  const busyRef = useRef(false);

  useEffect(() => {
    let isCurrent = true;
    const read = () =>
      readReminderState().then(
        (next) => {
          if (!isCurrent || busyRef.current) return;
          setState(next);
          setError('');
        },
        (reason: Error) => isCurrent && setError(reason.message),
      );
    void read();
    // Notifications may have been allowed or blocked in the phone's settings meanwhile.
    const onVisible = () => document.visibilityState === 'visible' && void read();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      isCurrent = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [tries]);

  async function run(kind: 'switching' | 'testing', action: () => Promise<void>) {
    busyRef.current = true;
    setBusy(kind);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (reason) {
      setError((reason as Error).message);
    }
    busyRef.current = false;
    setBusy('');
  }

  const test = async () => {
    await sendTestReminder();
    setNotice('A test is on its way. It can take a minute to arrive.');
  };

  function choose(next: 'on' | 'off') {
    if (busy || !state || !('publicKey' in state) || next === state.kind) return;
    const { publicKey } = state;
    void run('switching', async () => {
      if (next === 'off') {
        await turnOffReminders();
        setState({ kind: 'off', publicKey });
        return;
      }
      const result = await turnOnReminders(publicKey);
      setState(result);
      if (result.kind === 'on') await test();
      else if (result.kind === 'off') setNotice('Allow notifications when your browser asks, to turn reminders on.');
    });
  }

  const canChoose = state && 'publicKey' in state;

  return (
    <>
      <div className="space-y-1.5">
        <p className="text-[13px] font-semibold text-ink-secondary">On this device</p>
        {(canChoose || (!state && !error)) && (
          <div aria-busy={!state || Boolean(busy)} className={state ? '' : 'opacity-60'}>
            <Segmented
              label="Reminders on this device"
              options={[
                { value: 'off', label: 'Off', icon: BellOff },
                { value: 'on', label: 'On', icon: Bell },
              ]}
              value={state?.kind === 'on' ? 'on' : 'off'}
              onChange={choose}
            />
          </div>
        )}
        <p className="text-[13px] text-ink-muted leading-snug">
          {(state && WHY_NOT[state.kind]) ||
            'Once a day at most, for bills, card and loan payments, fixed deposits and budgets. They show names, but never amounts.'}
        </p>
        {error && <FieldError>{error}</FieldError>}
        <p role="status" className={notice || busy === 'switching' ? 'text-[13px] font-medium text-ink-secondary' : 'sr-only'}>
          {busy === 'switching' ? 'Just a moment. The first time can take up to a minute.' : notice}
        </p>
        {!state && error && (
          <button
            type="button"
            onClick={() => {
              setError('');
              setTries((n) => n + 1);
            }}
            className={btnSecondary}
          >
            Try again
          </button>
        )}
        {state?.kind === 'on' && (
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={() => void run('testing', test)}
            className={`${btnSecondary} mt-1.5`}
          >
            <Send className="w-4 h-4" aria-hidden="true" />
            {busy === 'testing' ? 'Sending…' : 'Send a test'}
          </button>
        )}
      </div>
      {state?.kind === 'on' && <ReminderChoicesSetting data={data} />}
    </>
  );
}
