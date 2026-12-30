import { Check, Copy, ExternalLink, LogOut, ShieldCheck, ShieldOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { forgetOtherDevices } from '../lib/reminderDevice';
import {
  finishTwoStep,
  readTwoStepState,
  signOutElsewhere,
  startTwoStep,
  turnOffTwoStep,
  type TwoStepSetup,
  type TwoStepState,
} from '../lib/twoStep';
import { SheetActions } from './PlanSheets';
import { CODE_TOO_SHORT, CodeField, isWholeCode } from './SecondStepView';
import { Sheet } from './Sheet';
import { btnSecondary, FieldError } from './ui';

const ABOUT: Record<TwoStepState, string> = {
  on: 'On. Signing in takes your password and a code from your authenticator app.',
  off: 'Off. Anyone who learns your password can sign in. Turn this on to also ask for a code from an app on your phone.',
  'not-set-up': 'To use this, run the newest SQL file in Supabase first. The README explains how.',
};

/** Extra locks on the account: two-step sign-in, and signing out devices that are lost or shared. */
export function SecuritySetting() {
  const [state, setState] = useState<TwoStepState | null>(null);
  const [loadError, setLoadError] = useState('');
  const [tries, setTries] = useState(0);
  const [sheet, setSheet] = useState<'on' | 'off' | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const [signOutNote, setSignOutNote] = useState('');
  const [signOutError, setSignOutError] = useState('');

  useEffect(() => {
    let isCurrent = true;
    readTwoStepState().then(
      (next) => isCurrent && setState(next),
      (reason: Error) => isCurrent && setLoadError(reason.message),
    );
    return () => {
      isCurrent = false;
    };
  }, [tries]);

  function openSheet(kind: 'on' | 'off') {
    setNotice('');
    setSheet(kind);
    setSheetOpen(true);
  }

  function finish(next: 'on' | 'off') {
    setState(next);
    setNotice(
      next === 'on'
        ? 'Two-step sign-in is on. Your other devices are signed out, and need a code to come back.'
        : 'Two-step sign-in is off.',
    );
    setSheetOpen(false);
  }

  async function signOutOthers() {
    setSigningOut(true);
    setSignOutNote('');
    setSignOutError('');
    try {
      await signOutElsewhere();
      await forgetOtherDevices();
      setSignOutNote('Done. A device that has the app open now can keep it open for up to an hour.');
    } catch (reason) {
      setSignOutError((reason as Error).message);
    }
    setSigningOut(false);
  }

  return (
    <>
      <div className="space-y-1.5">
        <p className="text-[13px] font-semibold text-ink-secondary">Two-step sign-in</p>
        {!loadError && (
          <p className="text-[13px] text-ink-muted leading-snug">{state ? ABOUT[state] : 'Checking…'}</p>
        )}
        {loadError && (
          <>
            <FieldError>{loadError}</FieldError>
            <button
              type="button"
              onClick={() => {
                setLoadError('');
                setTries((n) => n + 1);
              }}
              className={btnSecondary}
            >
              Try again
            </button>
          </>
        )}
        <p role="status" className={notice ? 'text-[13px] font-medium text-ink-secondary' : 'sr-only'}>
          {notice}
        </p>
        {(state === 'on' || state === 'off') && (
          <button
            type="button"
            onClick={() => openSheet(state === 'on' ? 'off' : 'on')}
            className={`${btnSecondary} mt-1.5`}
          >
            {state === 'on' ? (
              <ShieldOff className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            )}
            {state === 'on' ? 'Turn off' : 'Turn on'}
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        <p className="text-[13px] font-semibold text-ink-secondary">Other devices</p>
        <p className="text-[13px] text-ink-muted leading-snug">
          Lost a phone, or used a shared computer? This signs out everything except this device.
        </p>
        {signOutError && <FieldError>{signOutError}</FieldError>}
        <p role="status" className={signOutNote ? 'text-[13px] font-medium text-ink-secondary' : 'sr-only'}>
          {signOutNote}
        </p>
        <button
          type="button"
          disabled={signingOut}
          onClick={() => void signOutOthers()}
          className={`${btnSecondary} mt-1.5`}
        >
          <LogOut className="w-4 h-4" aria-hidden="true" />
          {signingOut ? 'Signing out…' : 'Sign out other devices'}
        </button>
      </div>

      {sheet === 'on' && (
        <TurnOnSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          onExited={() => setSheet(null)}
          onDone={() => finish('on')}
        />
      )}
      {sheet === 'off' && (
        <TurnOffSheet
          open={sheetOpen}
          onClose={() => setSheetOpen(false)}
          onExited={() => setSheet(null)}
          onDone={() => finish('off')}
        />
      )}
    </>
  );
}

interface TwoStepSheetProps {
  open: boolean;
  onClose: () => void;
  onExited: () => void;
  onDone: () => void;
}

/** The code field and what happens to it, the same for turning it on and off. */
function useCode(send: (code: string) => Promise<void>, onDone: () => void) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (saving) return;
    if (!isWholeCode(code)) {
      setError(CODE_TOO_SHORT);
      return;
    }
    setSaving(true);
    try {
      await send(code);
      onDone();
    } catch (reason) {
      setError((reason as Error).message);
    }
    setSaving(false);
  }

  const field = {
    value: code,
    onChange: (next: string) => {
      setCode(next);
      setError('');
    },
    error,
  };
  return { field, saving, submit };
}

const stepClass = 'flex gap-3 text-[15px] text-ink leading-relaxed';
function StepNumber({ children }: { children: number }) {
  return (
    <span
      aria-hidden="true"
      className="size-7 shrink-0 rounded-full bg-accent-soft text-accent text-[13px] font-semibold flex items-center justify-center"
    >
      {children}
    </span>
  );
}

function TurnOnSheet({ open, onClose, onExited, onDone }: TwoStepSheetProps) {
  const [setup, setSetup] = useState<TwoStepSetup | null>(null);
  const [setupError, setSetupError] = useState('');
  const [copied, setCopied] = useState(false);
  const started = useRef(false);
  const { field, saving, submit } = useCode((code) => finishTwoStep(setup?.factorId ?? '', code), onDone);

  useEffect(() => {
    // Only once: a second start would replace the first QR code while it is on the screen.
    if (started.current) return;
    started.current = true;
    startTwoStep().then(setSetup, (reason: Error) => setSetupError(reason.message));
  }, []);

  async function copyKey() {
    if (!setup) return;
    try {
      await navigator.clipboard.writeText(setup.key);
      setCopied(true);
    } catch {
      // The key stays on the screen, to select or type in.
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      onExited={onExited}
      title="Turn on two-step sign-in"
      closeLabel="Close two-step sign-in"
      onSubmit={setup ? () => void submit() : undefined}
      footer={
        setup ? (
          <SheetActions onCancel={onClose} saving={saving} label="Turn on" />
        ) : (
          <button type="button" onClick={onClose} className={btnSecondary}>
            Cancel
          </button>
        )
      }
    >
      {setupError ? (
        <FieldError>{setupError}</FieldError>
      ) : !setup ? (
        <div className="h-64 rounded-2xl bg-subtle animate-pulse" aria-busy="true" aria-label="Loading" />
      ) : (
        <ol className="space-y-5">
          <li className={stepClass}>
            <StepNumber>{1}</StepNumber>
            <p className="min-w-0">
              Install an authenticator app, such as Google Authenticator or Microsoft Authenticator. Turn on
              its backup, so a lost phone doesn’t lock you out.
            </p>
          </li>
          <li className={stepClass}>
            <StepNumber>{2}</StepNumber>
            <div className="min-w-0 flex-1 space-y-3">
              <p>Add Colombo Ledger to it, in one of these ways.</p>
              <a href={setup.link} className={`${btnSecondary} w-full md:hidden`}>
                <ExternalLink className="w-4 h-4" aria-hidden="true" />
                Open the app on this phone
              </a>
              <div className="space-y-1.5">
                <p className="text-[13px] text-ink-muted leading-snug">Scan this with the app:</p>
                <img
                  src={setup.qrCode}
                  alt="QR code for your authenticator app"
                  width={176}
                  height={176}
                  className="size-44 rounded-2xl border border-rule bg-white p-2"
                />
              </div>
              <div className="space-y-1.5">
                <p className="text-[13px] text-ink-muted leading-snug">Or type in this key:</p>
                <p className="font-mono text-sm text-ink bg-subtle rounded-2xl px-3.5 py-2.5 break-words select-all">
                  {setup.key.replace(/(.{4})(?=.)/g, '$1 ')}
                </p>
                <button type="button" onClick={() => void copyKey()} className={btnSecondary}>
                  {copied ? (
                    <Check className="w-4 h-4" aria-hidden="true" />
                  ) : (
                    <Copy className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span aria-live="polite">{copied ? 'Copied' : 'Copy key'}</span>
                </button>
              </div>
            </div>
          </li>
          <li className={stepClass}>
            <StepNumber>{3}</StepNumber>
            <div className="min-w-0 flex-1">
              <CodeField {...field} hint="The app shows 6 digits that change every 30 seconds." />
            </div>
          </li>
        </ol>
      )}
    </Sheet>
  );
}

function TurnOffSheet({ open, onClose, onExited, onDone }: TwoStepSheetProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const { field, saving, submit } = useCode(turnOffTwoStep, onDone);
  return (
    <Sheet
      open={open}
      onClose={onClose}
      onExited={onExited}
      title="Turn off two-step sign-in"
      description="After this, your password alone opens your ledger."
      closeLabel="Close two-step sign-in"
      initialFocusRef={inputRef}
      onSubmit={() => void submit()}
      footer={<SheetActions onCancel={onClose} saving={saving} label="Turn off" />}
    >
      <CodeField {...field} inputRef={inputRef} />
    </Sheet>
  );
}
