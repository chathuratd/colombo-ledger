import { Sunrise, Sunset } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { formatShortDate, shiftIsoDate, toLocalIsoDate } from '../lib/dates';
import { readReminderPlan, saveReminderChoices, type ReminderPlan } from '../lib/reminderDevice';
import {
  comingReminders,
  LOOK_AHEAD_DAYS,
  nextCheck,
  type ReminderChoices,
  type ReminderData,
  type ReminderKind,
  type SendAt,
} from '../lib/reminders';
import { btnSecondary, FieldError, Segmented } from './ui';

const KINDS: Array<{ kind: ReminderKind; label: string }> = [
  { kind: 'bills', label: 'Bills' },
  { kind: 'cards', label: 'Card and loan payments' },
  { kind: 'deposits', label: 'Fixed deposits' },
  { kind: 'budgetsNear', label: 'Budgets close to their limit' },
  { kind: 'budgetsOver', label: 'Budgets I’ve gone over' },
];
const SHOWN = 5;

const clock = (date: Date) =>
  new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(date);

/** "Between 7:30 AM and 8:30 AM", in the time of the place this device is in. */
function sendTimes(sendAt: SendAt): string {
  const start = nextCheck(sendAt);
  return `Between ${clock(start)} and ${clock(new Date(start.getTime() + 3_600_000))}`;
}

function dayName(date: string): string {
  const today = toLocalIsoDate();
  if (date === today) return 'today';
  if (date === shiftIsoDate(today, 1)) return 'tomorrow';
  return `on ${formatShortDate(date)}`;
}

/** What to be reminded of, when, and what is coming up. */
export function ReminderChoicesSetting({ data }: { data: ReminderData }) {
  /** Undefined while loading, and null when the SQL file for this hasn't been run. */
  const [plan, setPlan] = useState<ReminderPlan | null | undefined>(undefined);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [tries, setTries] = useState(0);
  const kindsHintId = useId();
  const saved = useRef<ReminderChoices | null>(null);
  const saving = useRef<Promise<void>>(Promise.resolve());
  const newest = useRef(0);

  useEffect(() => {
    let isCurrent = true;
    const read = async (isAgain: boolean) => {
      const turn = newest.current;
      try {
        await saving.current;
        const next = await readReminderPlan();
        // A choice made meanwhile is newer than what was read.
        if (!isCurrent || turn !== newest.current) return;
        saved.current = next?.choices ?? null;
        setPlan(next);
      } catch (reason) {
        if (isCurrent && !isAgain) setLoadError((reason as Error).message);
      }
    };
    void read(false);
    // Coming back later, some of the list may have been sent.
    const onVisible = () => document.visibilityState === 'visible' && void read(true);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      isCurrent = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [tries]);

  function change(part: Partial<ReminderChoices>) {
    if (!plan) return;
    const choices = { ...plan.choices, ...part };
    setPlan({ ...plan, choices });
    setSaveError('');
    // One after the other, so quick taps are stored in the order they were made.
    const turn = ++newest.current;
    saving.current = saving.current.then(async () => {
      try {
        await saveReminderChoices(choices);
        saved.current = choices;
      } catch (reason) {
        if (turn !== newest.current) return;
        const last = saved.current;
        if (last) setPlan((now) => now && { ...now, choices: last });
        setSaveError(`That wasn’t saved. ${(reason as Error).message}`);
      }
    });
  }

  const coming = useMemo(
    () => (plan ? comingReminders(data, plan.choices, plan.sent) : []),
    [data, plan],
  );

  if (loadError) {
    return (
      <div className="space-y-2">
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
      </div>
    );
  }
  if (plan === undefined) return <p className="text-[13px] text-ink-muted">Loading your choices…</p>;
  if (plan === null) {
    return (
      <p className="text-[13px] text-ink-muted leading-snug">
        To choose what to be reminded of and when, run the newest SQL file first. Until then, you get
        everything in the morning.
      </p>
    );
  }

  const { choices } = plan;
  const wantsNothing = KINDS.every(({ kind }) => !choices[kind]);
  return (
    <>
      <fieldset aria-describedby={kindsHintId}>
        <legend className="text-[13px] font-semibold text-ink-secondary">Remind me about</legend>
        {KINDS.map(({ kind, label }) => (
          <label
            key={kind}
            className="min-h-12 flex items-center gap-3 text-[15px] text-ink cursor-pointer"
          >
            <input
              type="checkbox"
              checked={choices[kind]}
              onChange={(e) => change({ [kind]: e.target.checked })}
              className="size-5 shrink-0 accent-accent"
            />
            {label}
          </label>
        ))}
        <p id={kindsHintId} className="text-[13px] text-ink-muted leading-snug">
          How many days ahead is set in each bill, card, loan and deposit, under “Remind days before”.
        </p>
      </fieldset>

      <div className="space-y-1.5">
        <p className="text-[13px] font-semibold text-ink-secondary">When</p>
        <Segmented
          label="When to send reminders"
          options={[
            { value: 'morning' as SendAt, label: 'Morning', icon: Sunrise },
            { value: 'evening' as SendAt, label: 'Evening', icon: Sunset },
          ]}
          value={choices.sendAt}
          onChange={(sendAt) => sendAt !== choices.sendAt && change({ sendAt })}
        />
        <p className="text-[13px] text-ink-muted leading-snug">
          {sendTimes(choices.sendAt)}. These choices count for all your devices.
        </p>
      </div>
      {saveError && <FieldError>{saveError}</FieldError>}

      <div>
        <p className="text-[13px] font-semibold text-ink-secondary">Coming up</p>
        {coming.length > 0 ? (
          <ul className="divide-y divide-rule">
            {coming.slice(0, SHOWN).map(({ date, reminder }) => (
              <li key={reminder.key} className="py-2.5">
                <p className="text-[15px] font-medium text-ink break-words">{reminder.name}</p>
                <p className="text-[13px] text-ink-muted leading-snug">
                  Reminder {dayName(date)} · {reminder.about}
                  {reminder.dueDate && ` ${formatShortDate(reminder.dueDate)}`}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 text-[13px] text-ink-muted leading-snug">
            {wantsNothing
              ? 'Nothing is selected, so no reminders will be sent.'
              : `Nothing in the next ${LOOK_AHEAD_DAYS} days.`}
          </p>
        )}
        {coming.length > SHOWN && (
          <p className="text-[13px] text-ink-muted leading-snug">
            And {coming.length - SHOWN} more in the next {LOOK_AHEAD_DAYS} days.
          </p>
        )}
      </div>
    </>
  );
}
