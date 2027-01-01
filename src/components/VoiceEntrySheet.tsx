import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCheck,
  Keyboard,
  Loader2,
  Mic,
  Pencil,
  RotateCcw,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ACCOUNT_TYPE_LABELS,
  accountSupportsInstitution,
  CURRENCIES,
  INVESTMENT_KIND_LABELS,
  isOwedType,
  isTradeType,
  type Account,
  type AccountType,
  type Category,
  type CurrencyCode,
  type Institution,
  type Investment,
  type InvestmentKind,
  type Person,
  type Transaction,
} from '../types';
import { accountFieldLabel } from '../lib/accountGroups';
import { LOAN_TRANSFER_HINT } from '../lib/credit';
import { formatDateWithYear, formatShortDate, toLocalIsoDate } from '../lib/dates';
import { formatRateBps } from '../lib/fixedDeposits';
import { findInstitutionByName } from '../lib/institutions';
import { findInvestmentByName, type Holding } from '../lib/investments';
import { describeTrade } from '../lib/investmentText';
import { accountDirection } from '../lib/ledger';
import type { BalanceFor } from '../lib/lowBalance';
import { formatMinor } from '../lib/money';
import { describeOwedEntry } from '../lib/owedText';
import { requireSupabase } from '../lib/supabase';
import { formatUnitPrice, formatUnits } from '../lib/units';
import { useUnloadWarning } from '../lib/useUnloadWarning';
import {
  applyInvestmentEdit,
  blobToBase64,
  draftHasUnits,
  findDuplicateMatches,
  findLowBalances,
  isEntryDraft,
  isInvestmentDraft,
  isInvestmentUpdate,
  normalizeVoiceItems,
  recordingProblem,
  splitTranscriptByPhrase,
  UNCERTAIN_FIELD_LABELS,
  validateVoiceDraftItem,
  type DraftApprovalCheck,
  type RawServerVoiceItem,
  VOICE_TYPE_LABELS,
  type VoiceDraftItem,
  type VoiceDraftType,
} from '../lib/voice';
import { asksForBank, asksForMonths, asksForTerms, type DepositTerms } from '../lib/voiceDetails';
import { AccountOptions } from './AccountOptions';
import { AccountIcon } from './AccountIcon';
import { EntryIcon } from './EntryIcon';
import { Sheet } from './Sheet';
import { btnDanger, btnPrimary, btnSecondary, btnSoft, card, Field, Segmented } from './ui';
import { VoiceAccountFields, VoiceBankField, VoiceTermsFields } from './VoiceDetailFields';

const EXAMPLE_TEXT_EN =
  'Took a tuk to work for 450, had lunch for 800, no it was 900, paid the 3,500 electricity bill from my bank, Nimal gave me back 2,000, bought groceries, and went for a walk.';
const EXAMPLE_TEXT_SI =
  'අද උදේ ත්‍රීවීල් එකට 450ක් ගියා, දවල් කෑමට 800ක්, නෑ 900ක් ගියා, බැංකුවෙන් 3,500 විදුලි බිල ගෙව්වා, නිමල් 2,000ක් ආපහු දුන්නා, බඩු ගත්තා, හවස ඇවිදින්න ගියා.';

const INVEST_EXAMPLE_EN =
  'I already have 2,000 units of Growth Fund that cost 45,000. Yesterday I bought 100 more units at 25.30 from my bank, and the price is 26.10 today.';
const INVEST_EXAMPLE_SI =
  'මට Growth Fund එකේ ඒකක 2,000ක් දැනටමත් තියෙනවා, ඒවට 45,000ක් ගියා. ඊයේ බැංකුවෙන් තව ඒකක 100ක් 25.30 ගානේ ගත්තා. අද ඒකකයක මිල 26.10යි.';

const DEPOSIT_EXAMPLE_EN =
  'I opened a fixed deposit at Sampath with 500,000 from my bank, for one year at 10%, with 5% tax.';
const DEPOSIT_EXAMPLE_SI =
  'බැංකුවෙන් 500,000ක් අරන් සම්පත් එකේ අවුරුද්දක ස්ථාවර තැන්පතුවක් දැම්මා, පොලිය 10%යි, බද්ද 5%යි.';

const VOICE_LANG_STORAGE_KEY = 'colombo-ledger-voice-lang';
/** Web hosts refuse uploads over about 4.5 MB. Three minutes fits even at a high bitrate. */
const MAX_RECORDING_SECONDS = 180;
/** Plenty for speech, and a quarter of the upload that browsers pick by default. */
const RECORDING_BITS_PER_SECOND = 32_000;

type SheetPhase = 'capture' | 'review';
type CaptureTab = 'speak' | 'type';
type VoiceLanguage = 'auto' | 'en' | 'si';
type MicState = 'idle' | 'requesting' | 'recording' | 'denied' | 'unsupported';

function readSavedVoiceLanguage(): VoiceLanguage {
  try {
    const raw = window.localStorage.getItem(VOICE_LANG_STORAGE_KEY);
    if (raw === 'en' || raw === 'si' || raw === 'auto') return raw;
  } catch {
    // Ignore storage errors in private browsing.
  }
  return 'auto';
}

interface RecordedAudio {
  blob: Blob;
  url: string;
  mimeType: string;
  durationSec: number;
}

export interface ApprovedVoiceItem {
  type: VoiceDraftType;
  /** 0 for the new price of one unit, which comes in `priceE4`. */
  amountMinor: number;
  accountId: string;
  toAccountId?: string;
  categoryId?: string;
  /** For money owed. May be someone new. */
  personName?: string;
  /** May be a new one, of `investmentKind`. */
  investmentName?: string;
  investmentKind?: InvestmentKind;
  unitsE4?: number;
  priceE4?: number;
  /** The bank or company of a new investment or account. May be a new one too. */
  institutionName?: string;
  terms?: DepositTerms;
  /** Bought on a card, and paid over this many months. */
  installmentMonths?: number;
  /** For a new account, which starts with `amountMinor` in it, or owed on it for a card. */
  accountName?: string;
  accountType?: AccountType;
  date: string;
  note: string;
}

function toPayload(
  item: VoiceDraftItem,
  { amountMinor = 0, unitsE4, priceE4, terms, months }: DraftApprovalCheck,
  investments: Investment[],
): ApprovedVoiceItem {
  const investmentName =
    isInvestmentDraft(item.type) || item.type === 'income' ? item.investmentName.trim() : '';
  const isAccount = item.type === 'account';
  const hasBank = isAccount
    ? accountSupportsInstitution(item.accountType)
    : asksForBank(item, findInvestmentByName(investments, investmentName));
  return {
    type: item.type,
    amountMinor,
    accountId: item.accountId,
    toAccountId: item.type === 'transfer' ? item.toAccountId : undefined,
    categoryId: item.type === 'expense' || item.type === 'income' ? item.categoryId : undefined,
    personName: isOwedType(item.type) ? item.personName.trim() : undefined,
    investmentName: investmentName || undefined,
    investmentKind: item.investmentKind,
    unitsE4,
    priceE4,
    institutionName: (hasBank && item.institutionName.trim()) || undefined,
    terms,
    installmentMonths: months,
    accountName: isAccount ? item.accountName.trim() : undefined,
    accountType: isAccount ? item.accountType : undefined,
    date: item.date,
    note: item.note.trim(),
  };
}

function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const type of candidates) {
    if (MediaRecorder.isTypeSupported?.(type)) return type;
  }
  return '';
}

function formatDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function VoiceEntrySheet({
  isOpen,
  accounts,
  categories,
  people,
  investments,
  institutions,
  holdings: holdingsById,
  balanceFor,
  transactions,
  currency,
  onClose,
  onViewHistory,
  onApprove,
}: {
  isOpen: boolean;
  accounts: Account[];
  categories: Category[];
  people: Person[];
  investments: Investment[];
  institutions: Institution[];
  holdings: Record<string, Holding>;
  balanceFor: BalanceFor;
  transactions: Transaction[];
  currency: CurrencyCode;
  onClose: () => void;
  onViewHistory?: () => void;
  onApprove: (items: ApprovedVoiceItem[]) => Promise<void>;
}) {
  const holdings = useMemo(() => Object.values(holdingsById), [holdingsById]);
  const [phase, setPhase] = useState<SheetPhase>('capture');
  const [captureTab, setCaptureTab] = useState<CaptureTab>('speak');
  const [languageHint, setLanguageHint] = useState<VoiceLanguage>(() => readSavedVoiceLanguage());
  const [micState, setMicState] = useState<MicState>('idle');
  const [micError, setMicError] = useState('');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [livePreviewSupported] = useState<boolean>(() => Boolean(getSpeechRecognitionCtor()));
  const [levelBars, setLevelBars] = useState<number[]>(() => Array(12).fill(0.15));
  const [recordSeconds, setRecordSeconds] = useState(0);

  const [recordedAudio, setRecordedAudio] = useState<RecordedAudio | null>(null);
  const [typedText, setTypedText] = useState('');
  const [lastSubmittedMode, setLastSubmittedMode] = useState<'audio' | 'text' | null>(null);

  const [parsing, setParsing] = useState(false);
  const [parseStageLabel, setParseStageLabel] = useState('');
  const [parseError, setParseError] = useState('');

  const [transcript, setTranscript] = useState('');
  const [drafts, setDrafts] = useState<VoiceDraftItem[]>([]);
  const [ignoredPhrases, setIgnoredPhrases] = useState<string[]>([]);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  /** Drafts opened for editing. Drafts missing something are always shown open. */
  const [editingDraftIds, setEditingDraftIds] = useState<ReadonlySet<string>>(new Set());
  const [lastRemoved, setLastRemoved] = useState<VoiceDraftItem | null>(null);
  const [approving, setApproving] = useState(false);
  const [approvedCountThisSession, setApprovedCountThisSession] = useState(0);
  const [showIgnored, setShowIgnored] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const speechRecRef = useRef<BrowserSpeechRecognition | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const recordStartedAtRef = useRef<number>(0);
  const abortRef = useRef<AbortController | null>(null);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  const handleLanguageChange = useCallback((next: VoiceLanguage) => {
    setLanguageHint(next);
    try {
      window.localStorage.setItem(VOICE_LANG_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const stopAudioMonitoring = useCallback(() => {
    if (speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // Ignore stop errors if already ended.
      }
      speechRecRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setLevelBars(Array(12).fill(0.15));
  }, []);

  // Leaving the screen cancels the request and turns the microphone off. Keep this apart from the
  // recording below: a new recording replaces the old one while the microphone is already on.
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopAudioMonitoring();
    };
  }, [stopAudioMonitoring]);

  // Free each recording once it has been replaced.
  useEffect(() => {
    if (!recordedAudio) return;
    return () => URL.revokeObjectURL(recordedAudio.url);
  }, [recordedAudio]);

  const parseInput = useCallback(
    async (mode: 'audio' | 'text', audioOverride?: RecordedAudio | null) => {
      const targetAudio = audioOverride ?? recordedAudio;
      setParseError('');
      setLastSubmittedMode(mode);

      if (mode === 'audio' && !targetAudio) {
        setParseError('Record an audio note first, or switch to Type or paste.');
        return;
      }
      if (mode === 'text' && !typedText.trim()) {
        setParseError('Type or paste what you spent, earned, or transferred first.');
        return;
      }

      setParsing(true);
      setParseStageLabel(mode === 'audio' ? 'Transcribing audio…' : 'Reading your note…');

      try {
        const currencyMeta = CURRENCIES[currency];
        const todayIso = toLocalIsoDate();
        const body: Record<string, unknown> = {
          mode,
          languageHint,
          currency,
          currencyDecimals: currencyMeta.decimals,
          todayIso,
          accounts: accounts.map((a) => ({ id: a.id, name: a.name, type: a.type })),
          categories: categories.map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
          people: people.map((p) => p.name),
          investments: investments.map((i) => ({ name: i.name, kind: i.kind })),
          institutions: institutions.map((i) => i.name),
        };

        if (mode === 'audio' && targetAudio) {
          body.audioBase64 = await blobToBase64(targetAudio.blob);
          body.mimeType = targetAudio.mimeType;
        } else {
          body.text = typedText.trim();
        }

        abortRef.current?.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        // getSession renews an expired sign-in first.
        const { data: auth } = await requireSupabase().auth.getSession();
        const response = await fetch('/api/voice/parse', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${auth.session?.access_token ?? ''}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });

        let payload: {
          transcript?: string;
          transactions?: RawServerVoiceItem[];
          ignoredPhrases?: string[];
          error?: string;
        } = {};
        try {
          payload = (await response.json()) as typeof payload;
        } catch {
          // The host answered instead of the app, for example because of its own size limit.
          throw new Error(
            response.status === 413
              ? 'That recording is too long to send. Please split it into shorter notes.'
              : 'The server didn’t answer properly. Your note is kept, so please retry.',
          );
        }

        if (!response.ok) {
          throw new Error(payload.error || 'Could not parse your note. Please retry.');
        }

        const parsedTranscript = (payload.transcript ?? '').trim();
        const normalized = normalizeVoiceItems(
          Array.isArray(payload.transactions) ? payload.transactions : [],
          accounts,
          categories,
          people,
          currency,
          todayIso,
          holdings,
          institutions,
        );

        setTranscript(parsedTranscript);
        setDrafts(normalized);
        // Open drafts that need an answer, and keep them open while it is being typed.
        setEditingDraftIds(
          new Set(
            normalized
              .filter(
                (d) =>
                  !validateVoiceDraftItem(d, currency, accounts, categories, holdings, normalized).ready,
              )
              .map((d) => d.id),
          ),
        );
        setIgnoredPhrases(Array.isArray(payload.ignoredPhrases) ? payload.ignoredPhrases : []);
        setActiveDraftId(normalized[0]?.id ?? null);
        setApprovedCountThisSession(0);
        setLastRemoved(null);
        setShowIgnored(false);
        setPhase('review');
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          setParseError('Cancelled. Your recording or text is still here whenever you’re ready.');
          return;
        }
        setParseError(
          err instanceof Error
            ? err.message
            : 'Connection failed. Your recording or text is saved so you can retry.',
        );
      } finally {
        abortRef.current = null;
        setParsing(false);
        setParseStageLabel('');
      }
    },
    [
      recordedAudio,
      typedText,
      languageHint,
      currency,
      accounts,
      categories,
      people,
      investments,
      holdings,
      institutions,
    ],
  );

  const startRecording = useCallback(async () => {
    setParseError('');
    setMicError('');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setMicState('unsupported');
      setMicError('This browser cannot record audio here. You can type or paste your note instead.');
      return;
    }

    setMicState('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!isOpenRef.current) {
        // Closed while the browser was asking for permission.
        for (const track of stream.getTracks()) track.stop();
        setMicState('idle');
        return;
      }
      streamRef.current = stream;

      const mimeType = pickRecorderMimeType();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType && { mimeType }),
        audioBitsPerSecond: RECORDING_BITS_PER_SECOND,
      });

      chunksRef.current = [];
      mediaRecorderRef.current = recorder;
      recordStartedAtRef.current = Date.now();
      setRecordSeconds(0);

      setRecordedAudio(null);

      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) {
          chunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = (recorder.mimeType || mimeType || 'audio/webm').split(';')[0];
        const elapsedMs = Date.now() - recordStartedAtRef.current;
        const blob = new Blob(chunksRef.current, { type: finalMime });
        stopAudioMonitoring();
        setMicState('idle');

        const problem = recordingProblem(blob.size, elapsedMs);
        if (problem) {
          setMicError(problem);
          return;
        }

        const nextAudio: RecordedAudio = {
          blob,
          url: URL.createObjectURL(blob),
          mimeType: finalMime,
          durationSec: Math.max(1, Math.round(elapsedMs / 1000)),
        };
        setRecordedAudio(nextAudio);
        void parseInput('audio', nextAudio);
      };

      // Live level visualization via Web Audio API.
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 64;
        source.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        const tick = () => {
          analyser.getByteFrequencyData(data);
          const nextBars = Array.from({ length: 12 }, (_, i) => {
            const idx = Math.min(data.length - 1, Math.floor((i / 12) * data.length));
            return Math.max(0.14, data[idx] / 255);
          });
          setLevelBars(nextBars);
          rafRef.current = requestAnimationFrame(tick);
        };
        rafRef.current = requestAnimationFrame(tick);
      }

      timerRef.current = window.setInterval(() => {
        const seconds = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
        setRecordSeconds(seconds);
        if (seconds >= MAX_RECORDING_SECONDS && recorder.state === 'recording') recorder.stop();
      }, 250);

      recorder.start();
      setLiveTranscript('');
      const SpeechCtor = getSpeechRecognitionCtor();
      if (SpeechCtor) {
        try {
          const rec = new SpeechCtor();
          rec.continuous = true;
          rec.interimResults = true;
          rec.lang = languageHint === 'si' ? 'si-LK' : 'en-US';
          rec.onresult = (event) => {
            let text = '';
            for (let i = 0; i < event.results.length; i += 1) {
              const part = event.results[i]?.[0]?.transcript ?? '';
              text += part;
            }
            if (text.trim()) setLiveTranscript(text.trim());
          };
          rec.onerror = () => {
            // Silently fall back to server-side transcription after stopping.
          };
          rec.start();
          speechRecRef.current = rec;
        } catch {
          speechRecRef.current = null;
        }
      }
      setMicState('recording');
    } catch (err) {
      stopAudioMonitoring();
      const domErr = err as { name?: string };
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'PermissionDeniedError') {
        setMicState('denied');
        setMicError(
          'Microphone permission was denied. Allow mic access in your browser settings, or switch to Type or paste below.',
        );
      } else {
        setMicState('idle');
        setMicError('Could not access the microphone. You can try again or type your note instead.');
      }
    }
  }, [stopAudioMonitoring, parseInput, languageHint]);

  const stopRecording = useCallback(() => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
      mediaRecorderRef.current.stop();
    }
  }, []);

  const updateDraft = useCallback((id: string, patch: Partial<VoiceDraftItem>) => {
    setDrafts((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const next = applyInvestmentEdit(item, patch, currency, investments);
        // Clear resolved uncertainty markers automatically as the user edits.
        const remaining = new Set(next.uncertainFields);
        if ('amountInput' in patch && next.amountInput.trim() !== '') remaining.delete('amount');
        if ('accountId' in patch && next.accountId) remaining.delete('account');
        if ('toAccountId' in patch && next.toAccountId) remaining.delete('toAccount');
        if ('categoryId' in patch && next.categoryId) remaining.delete('category');
        if ('personName' in patch && next.personName.trim()) remaining.delete('person');
        if ('date' in patch && next.date) remaining.delete('date');
        if ('investmentName' in patch && next.investmentName.trim()) remaining.delete('investment');
        if ('institutionName' in patch) remaining.delete('bank');
        if ('rateInput' in patch || 'taxInput' in patch || 'startDate' in patch || 'maturityDate' in patch) {
          remaining.delete('terms');
        }
        if ('unitsInput' in patch || 'priceInput' in patch || 'startDate' in patch) {
          remaining.delete('units');
          // The figures are the person's own now, so nothing said about them applies.
          next.question = null;
        }
        if ('type' in patch) {
          remaining.delete('type');
          const spending = accounts.filter((a) => a.type !== 'loan');
          if (next.type !== 'transfer' && accounts.some((a) => a.id === next.accountId && a.type === 'loan')) {
            next.accountId = spending[0]?.id ?? '';
          }
          if (next.type === 'transfer') {
            next.categoryId = '';
            if (!next.toAccountId || next.toAccountId === next.accountId) {
              next.toAccountId = spending.find((a) => a.id !== next.accountId)?.id ?? '';
            }
          } else if (isOwedType(next.type) || isInvestmentDraft(next.type) || next.type === 'account') {
            next.toAccountId = '';
            next.categoryId = '';
          } else {
            next.toAccountId = '';
            const kind = next.type === 'income' ? 'income' : 'expense';
            if (!categories.some((c) => c.id === next.categoryId && c.kind === kind)) {
              next.categoryId = categories.find((c) => c.kind === kind)?.id ?? '';
            }
          }
          if (!isEntryDraft(next.type)) remaining.delete('account');
          if (next.type === 'account') {
            remaining.delete('amount');
            next.question = null;
          }
          if (!isInvestmentDraft(next.type)) {
            remaining.delete('investment');
            remaining.delete('units');
            remaining.delete('terms');
          }
        }
        next.uncertainFields = Array.from(remaining);
        return next;
      }),
    );
  }, [accounts, categories, currency, investments]);

  const pendingDrafts = useMemo(
    () => drafts.filter((d) => d.status === 'pending'),
    [drafts],
  );

  const checksById = useMemo(() => {
    const map: Record<string, ReturnType<typeof validateVoiceDraftItem>> = {};
    for (const d of pendingDrafts) {
      map[d.id] = validateVoiceDraftItem(d, currency, accounts, categories, holdings, pendingDrafts);
    }
    return map;
  }, [pendingDrafts, currency, accounts, categories, holdings]);

  const duplicatesById = useMemo(() => {
    const map: Record<string, ReturnType<typeof findDuplicateMatches>> = {};
    for (const d of pendingDrafts) {
      map[d.id] = findDuplicateMatches(
        d,
        currency,
        transactions,
        pendingDrafts,
        people,
        investments,
      );
    }
    return map;
  }, [pendingDrafts, currency, transactions, people, investments]);

  const lowBalanceById = useMemo(
    () => findLowBalances(pendingDrafts, accounts, balanceFor, currency),
    [pendingDrafts, accounts, balanceFor, currency],
  );

  const readyDrafts = pendingDrafts.filter((d) => checksById[d.id]?.ready);
  const blockedCount = pendingDrafts.length - readyDrafts.length;

  const activeDraft = pendingDrafts.find((d) => d.id === activeDraftId) ?? null;
  const transcriptSegments = useMemo(
    () => splitTranscriptByPhrase(transcript, activeDraft?.sourcePhrase ?? ''),
    [transcript, activeDraft?.sourcePhrase],
  );

  const approveSingle = async (item: VoiceDraftItem) => {
    const check = checksById[item.id];
    if (!check?.ready) return;
    setApproving(true);
    try {
      await onApprove([toPayload(item, check, investments)]);
      setDrafts((prev) => prev.map((d) => (d.id === item.id ? { ...d, status: 'approved' } : d)));
      setApprovedCountThisSession((c) => c + 1);
      const nextPending = pendingDrafts.find((d) => d.id !== item.id);
      setActiveDraftId(nextPending?.id ?? null);
    } finally {
      setApproving(false);
    }
  };

  const approveAllReady = async () => {
    if (readyDrafts.length === 0) return;
    setApproving(true);
    try {
      const payloads: ApprovedVoiceItem[] = [];
      const approvedIds = new Set<string>();
      for (const item of readyDrafts) {
        const check = checksById[item.id];
        if (!check?.ready) continue;
        payloads.push(toPayload(item, check, investments));
        approvedIds.add(item.id);
      }
      if (payloads.length === 0) return;
      await onApprove(payloads);
      setDrafts((prev) =>
        prev.map((d) => (approvedIds.has(d.id) ? { ...d, status: 'approved' } : d)),
      );
      setApprovedCountThisSession((c) => c + payloads.length);
      const remaining = pendingDrafts.find((d) => !approvedIds.has(d.id));
      setActiveDraftId(remaining?.id ?? null);
    } finally {
      setApproving(false);
    }
  };

  const removeDraft = (item: VoiceDraftItem) => {
    setDrafts((prev) => prev.map((d) => (d.id === item.id ? { ...d, status: 'removed' } : d)));
    setLastRemoved(item);
    if (activeDraftId === item.id) {
      const next = pendingDrafts.find((d) => d.id !== item.id);
      setActiveDraftId(next?.id ?? null);
    }
  };

  const undoRemoveDraft = () => {
    if (!lastRemoved) return;
    setDrafts((prev) =>
      prev.map((d) => (d.id === lastRemoved.id ? { ...d, status: 'pending' } : d)),
    );
    setActiveDraftId(lastRemoved.id);
    setLastRemoved(null);
  };

  const startFreshNote = () => {
    setPhase('capture');
    setParseError('');
    setMicError('');
    setDrafts([]);
    setTranscript('');
    setIgnoredPhrases([]);
    setActiveDraftId(null);
    setLastRemoved(null);
  };

  const currencyMeta = CURRENCIES[currency];
  const isRecording = micState === 'recording';
  // Also while the sheet is closed, because the note is still here when it opens again.
  useUnloadWarning(
    isRecording ||
      pendingDrafts.length > 0 ||
      (phase === 'capture' && (recordedAudio !== null || typedText.trim() !== '')),
  );

  const toggleEditing = (id: string) => {
    setActiveDraftId(id);
    setEditingDraftIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderDraftFields = (item: VoiceDraftItem) => {
    const errors = checksById[item.id]?.errors ?? {};
    const matchingCategories = categories.filter((c) =>
      item.type === 'income' ? c.kind === 'income' : c.kind === 'expense',
    );
    const offeredAccounts = accounts.filter((a) => a.type !== 'loan' || item.type === 'transfer');
    const accountOptions = <AccountOptions accounts={offeredAccounts} />;

    const isInvestment = isInvestmentDraft(item.type);
    const isAccount = item.type === 'account';
    const existing = findInvestmentByName(investments, item.investmentName);
    const change = (patch: Partial<VoiceDraftItem>) => updateDraft(item.id, patch);
    const hasUnits = draftHasUnits(item);
    const isUpdate = !isEntryDraft(item.type);
    const isUnitPrice = item.type === 'price' && hasUnits;
    const amountLabel = isAccount
      ? item.accountType === 'card'
        ? 'Owed on it now'
        : 'Balance now'
      : item.type === 'opening'
        ? hasUnits
          ? 'Total cost'
          : 'Money put in'
        : item.type === 'price'
          ? 'Worth now'
          : 'Amount';
    // The names of the investment types are too long for half a phone's width.
    const wide = isInvestment || isAccount ? 'col-span-2 sm:col-span-1' : undefined;
    const numberField = (
      label: string,
      key: 'amountInput' | 'unitsInput' | 'priceInput',
      error: string | undefined,
      placeholder: string,
      className?: string,
    ) => (
      <Field label={label} error={error} className={className}>
        {({ className, ...control }) => (
          <input
            {...control}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={item[key]}
            onChange={(e) => updateDraft(item.id, { [key]: e.target.value })}
            placeholder={placeholder}
            className={`${className} tabular-amount font-medium`}
          />
        )}
      </Field>
    );

    return (
      <div className="grid grid-cols-2 gap-3">
        {isUnitPrice
          ? numberField('Price of one unit', 'priceInput', errors.price, '0.00', wide)
          : numberField(
              `${amountLabel} (${currencyMeta.code})`,
              'amountInput',
              errors.amount,
              currencyMeta.decimals === 0 ? '0' : '0.00',
              wide,
            )}
        <Field label="Type" className={wide}>
          {(control) => (
            <select
              {...control}
              value={item.type}
              onChange={(e) => updateDraft(item.id, { type: e.target.value as VoiceDraftType })}
            >
              {(Object.keys(VOICE_TYPE_LABELS) as VoiceDraftType[]).map((type) => (
                <option key={type} value={type}>
                  {VOICE_TYPE_LABELS[type]}
                </option>
              ))}
            </select>
          )}
        </Field>
        {hasUnits && !isUnitPrice && (
          <>
            {numberField('Units', 'unitsInput', errors.units, '0')}
            {numberField(
              item.type === 'opening' ? 'Cost of one unit' : 'Price of one unit',
              'priceInput',
              undefined,
              '0.00',
            )}
          </>
        )}
        {isInvestment && (
          <>
            <Field label="Investment" error={errors.investment} className="col-span-2 sm:col-span-1">
              {(control) => (
                <>
                  <input
                    {...control}
                    type="text"
                    autoComplete="off"
                    maxLength={80}
                    list={`${item.id}-investments`}
                    value={item.investmentName}
                    onChange={(e) => updateDraft(item.id, { investmentName: e.target.value })}
                    placeholder="e.g. Growth fund"
                  />
                  <datalist id={`${item.id}-investments`}>
                    {investments.map((investment) => (
                      <option key={investment.id} value={investment.name} />
                    ))}
                  </datalist>
                </>
              )}
            </Field>
            {!existing && (
              <Field label="Kind of investment" className="col-span-2 sm:col-span-1">
                {(control) => (
                  <select
                    {...control}
                    value={item.investmentKind}
                    onChange={(e) =>
                      updateDraft(item.id, { investmentKind: e.target.value as InvestmentKind })
                    }
                  >
                    {(Object.keys(INVESTMENT_KIND_LABELS) as InvestmentKind[]).map((kind) => (
                      <option key={kind} value={kind}>
                        {INVESTMENT_KIND_LABELS[kind]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            )}
            {asksForBank(item, existing) && (
              <VoiceBankField item={item} institutions={institutions} onChange={change} />
            )}
            {asksForTerms(item, existing) && (
              <VoiceTermsFields item={item} errors={errors} onChange={change} />
            )}
          </>
        )}
        {isAccount && (
          <VoiceAccountFields item={item} errors={errors} institutions={institutions} onChange={change} />
        )}
        {!isUpdate && (
          <>
            <Field label="Note" className="col-span-2 sm:col-span-1">
              {(control) => (
                <input
                  {...control}
                  type="text"
                  autoComplete="off"
                  value={item.note}
                  onChange={(e) => updateDraft(item.id, { note: e.target.value })}
                />
              )}
            </Field>
            <Field
              label={item.type === 'transfer' ? 'From account' : accountFieldLabel(offeredAccounts)}
              error={errors.account}
              className="col-span-2 sm:col-span-1"
            >
              {(control) => (
                <select
                  {...control}
                  value={item.accountId}
                  onChange={(e) => updateDraft(item.id, { accountId: e.target.value })}
                >
                  {accounts.length === 0 && <option value="">No accounts</option>}
                  {accountOptions}
                </select>
              )}
            </Field>
          </>
        )}
        {item.type === 'transfer' ? (
          <Field label="To account" error={errors.toAccount} className="col-span-2 sm:col-span-1">
            {(control) => (
              <select
                {...control}
                value={item.toAccountId}
                onChange={(e) => updateDraft(item.id, { toAccountId: e.target.value })}
              >
                <option value="">Choose account</option>
                {accountOptions}
              </select>
            )}
          </Field>
        ) : isOwedType(item.type) ? (
          <Field label="Person" error={errors.person} className="col-span-2 sm:col-span-1">
            {(control) => (
              <>
                <input
                  {...control}
                  type="text"
                  autoComplete="off"
                  list={`${item.id}-people`}
                  value={item.personName}
                  onChange={(e) => updateDraft(item.id, { personName: e.target.value })}
                  placeholder="e.g. Nimal"
                />
                <datalist id={`${item.id}-people`}>
                  {people.map((person) => (
                    <option key={person.id} value={person.name} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
        ) : isInvestment || isAccount ? null : (
          <Field label="Category" error={errors.category} className="col-span-2 sm:col-span-1">
            {(control) => (
              <select
                {...control}
                value={item.categoryId}
                onChange={(e) => updateDraft(item.id, { categoryId: e.target.value })}
              >
                {matchingCategories.length === 0 && <option value="">No categories</option>}
                {matchingCategories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {item.type === 'income' && investments.length > 0 && (
          <Field label="From an investment" className="col-span-2 sm:col-span-1">
            {(control) => (
              <select
                {...control}
                value={item.investmentName}
                onChange={(e) => updateDraft(item.id, { investmentName: e.target.value })}
              >
                <option value="">No</option>
                {investments.map((investment) => (
                  <option key={investment.id} value={investment.name}>
                    {investment.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        {asksForMonths(item, accounts.find((a) => a.id === item.accountId)) && (
          <Field label="Months to pay" error={errors.months} className="col-span-2 sm:col-span-1">
            {(control) => (
              <input
                {...control}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="Blank if not in installments"
                value={item.monthsInput}
                onChange={(e) => updateDraft(item.id, { monthsInput: e.target.value })}
              />
            )}
          </Field>
        )}
        {/* An opening balance is from before every entry, whatever day it is. */}
        {item.type !== 'opening' && !isAccount && (
          <Field label="Date" error={errors.date} className="col-span-2 sm:col-span-1">
            {(control) => (
              <input
                {...control}
                type="date"
                value={item.date}
                onChange={(e) => updateDraft(item.id, { date: e.target.value })}
              />
            )}
          </Field>
        )}
      </div>
    );
  };

  const renderDraftCard = (item: VoiceDraftItem, idx: number) => {
    const check: DraftApprovalCheck | undefined = checksById[item.id];
    const ready = Boolean(check?.ready);
    const isUnitPrice = item.type === 'price' && draftHasUnits(item);
    const existingInvestment = findInvestmentByName(investments, item.investmentName);
    const isNewInvestment = isInvestmentDraft(item.type) && !existingInvestment;
    const isAccount = item.type === 'account';
    const dupes = duplicatesById[item.id] ?? [];
    const missingAmount = !isUnitPrice && !isAccount && item.amountInput.trim() === '';
    const isOpenForEditing = editingDraftIds.has(item.id) || !ready;
    const categoryName = categories.find((c) => c.id === item.categoryId)?.name ?? '';
    const accountName = accounts.find((a) => a.id === item.accountId)?.name ?? 'No account';
    const toAccountName = accounts.find((a) => a.id === item.toAccountId)?.name ?? '';
    // Its own spelling once it's recognized as one that is already there.
    const investmentName = existingInvestment?.name ?? item.investmentName.trim();
    const bankName =
      (isAccount
        ? accountSupportsInstitution(item.accountType)
        : isInvestmentDraft(item.type) && asksForBank(item, existingInvestment)) && item.institutionName.trim();
    const isNewBank = Boolean(bankName) && !findInstitutionByName(institutions, bankName || '');
    const { interestRateBps, interestTaxBps, maturityDate } = check?.terms ?? {};
    // Its bank, interest and last day, to check without opening the form.
    const extra = [
      bankName && `${bankName}${isNewBank ? ' (new)' : ''}`,
      interestRateBps !== undefined &&
        `${formatRateBps(interestRateBps)}${interestTaxBps ? `, less ${formatRateBps(interestTaxBps)} tax` : ''}`,
      maturityDate && `matures ${formatDateWithYear(maturityDate).replaceAll(' ', '\u00a0')}`,
      check?.months && `${check.months} monthly installments`,
      item.type === 'transfer' &&
        accounts.some((a) => a.id === item.toAccountId && a.type === 'loan') &&
        LOAN_TRANSFER_HINT,
    ]
      .filter(Boolean)
      .join(' · ');
    const name =
      (isInvestmentUpdate(item.type) && investmentName) ||
      (isAccount && item.accountName.trim()) ||
      item.note ||
      item.sourcePhrase ||
      VOICE_TYPE_LABELS[item.type];
    const amountMinor = isUnitPrice ? undefined : check?.amountMinor;

    const warnings = [
      missingAmount || item.question
        ? item.question || 'No amount was mentioned. Enter it before approving.'
        : '',
      check?.notice ?? '',
      lowBalanceById[item.id] ?? '',
      dupes.length > 0
        ? `Possible duplicate: ${dupes
            .map(
              (m) =>
                `${m.label} (${formatMinor(m.amountMinor, currency)}, ${formatShortDate(m.date)}${
                  m.source === 'batch' ? ', in this list' : ''
                })`,
            )
            .join(' · ')}`
        : '',
    ].filter(Boolean);

    return (
      <li
        key={item.id}
        onFocusCapture={() => setActiveDraftId(item.id)}
        onClick={() => setActiveDraftId(item.id)}
        className={`${card} p-4 space-y-3 transition-colors ${
          !ready ? 'border-warning' : item.id === activeDraftId ? 'border-accent' : ''
        }`}
      >
        <div className="flex items-start gap-3">
          {isAccount ? (
            <span className="size-10 rounded-xl shrink-0 inline-flex items-center justify-center bg-transfer-soft text-transfer">
              <AccountIcon type={item.accountType} className="w-[18px] h-[18px]" />
            </span>
          ) : (
            <EntryIcon
              type={isEntryDraft(item.type) ? item.type : 'buy'}
              categoryName={categoryName}
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-3">
              <h3 className="min-w-0 text-[15px] font-semibold text-ink leading-snug break-words">
                <span className="sr-only">Entry {idx + 1}: </span>
                {name}
              </h3>
              <p
                className={`tabular-amount text-[15px] font-semibold leading-snug whitespace-nowrap ${
                  amountMinor === undefined && !check?.priceE4
                    ? 'text-warning'
                    : lowBalanceById[item.id]
                      ? 'text-expense'
                    : item.type === 'income'
                      ? 'text-income'
                      : item.type === 'expense'
                        ? 'text-ink'
                        : 'text-transfer'
                }`}
              >
                {isUnitPrice && check?.priceE4 !== undefined
                  ? formatUnitPrice(check.priceE4, currency)
                  : amountMinor === undefined
                    ? isUnitPrice
                      ? 'No price'
                      : 'No amount'
                    : item.type === 'transfer' || !isEntryDraft(item.type)
                      ? formatMinor(amountMinor, currency, { hideCurrency: true })
                      : formatMinor(accountDirection(item.type) * amountMinor, currency, {
                          showSign: accountDirection(item.type) > 0,
                          hideCurrency: true,
                        })}
              </p>
            </div>
            <p className="text-[13px] text-ink-muted leading-snug mt-0.5">
              {[
                item.type === 'transfer'
                  ? `${accountName} to ${toAccountName || '…'}`
                  : isOwedType(item.type)
                    ? describeOwedEntry(
                        item.type,
                        item.personName.trim() || (item.type === 'got' ? 'Someone' : 'someone'),
                      )
                    : isTradeType(item.type)
                      ? describeTrade(item.type, check?.unitsE4)
                      : !isEntryDraft(item.type)
                        ? VOICE_TYPE_LABELS[item.type]
                        : categoryName,
                isAccount ? ACCOUNT_TYPE_LABELS[item.accountType] : '',
                item.type === 'opening' && check?.unitsE4 ? formatUnits(check.unitsE4) : '',
                isInvestmentDraft(item.type) || item.type === 'income' ? investmentName : '',
                isNewInvestment && investmentName ? 'New investment' : '',
                item.type === 'transfer' || !isEntryDraft(item.type) ? '' : accountName,
                item.type === 'opening' || isAccount
                  ? ''
                  : item.date
                    ? formatShortDate(item.date).replaceAll(' ', '\u00a0')
                    : 'No date',
              ]
                .filter((part) => part && part !== name)
                .join(' · ')}
            </p>
            {extra && <p className="text-[13px] text-ink-muted leading-snug mt-0.5 break-words">{extra}</p>}
            {item.uncertainFields.length > 0 && (
              <p className="text-[13px] font-medium text-warning leading-snug mt-0.5">
                {item.uncertainFields.map((field) => UNCERTAIN_FIELD_LABELS[field]).join(' · ')}
              </p>
            )}
          </div>
        </div>

        {warnings.map((warning) => (
          <p
            key={warning}
            className="bg-warning-soft text-warning rounded-xl px-3 py-2.5 text-[13px] leading-snug flex items-start gap-2"
          >
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{warning}</span>
          </p>
        ))}

        {isOpenForEditing && renderDraftFields(item)}

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              removeDraft(item);
            }}
            aria-label={`Remove ${name}`}
            className={`${btnDanger} !px-0 w-12 shrink-0`}
          >
            <Trash2 className="w-[18px] h-[18px]" aria-hidden="true" />
          </button>
          {ready && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleEditing(item.id);
              }}
              aria-expanded={isOpenForEditing}
              aria-label={`${isOpenForEditing ? 'Finish editing' : 'Edit'} ${name}`}
              className={`${btnSecondary} flex-1`}
            >
              {!isOpenForEditing && <Pencil className="w-4 h-4" aria-hidden="true" />}
              {isOpenForEditing ? 'Done' : 'Edit'}
            </button>
          )}
          <button
            type="button"
            disabled={!ready || approving}
            onClick={(e) => {
              e.stopPropagation();
              void approveSingle(item);
            }}
            aria-label={`Approve ${name}`}
            className={`${btnSoft} flex-1`}
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            Approve
          </button>
        </div>
      </li>
    );
  };

  const captureView = (
    <div className="relative flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] space-y-4">
      <div className="grid sm:grid-cols-2 gap-2.5">
        <Segmented
          label="Input method"
          options={[
            { value: 'speak' as CaptureTab, label: 'Speak', icon: Mic },
            { value: 'type' as CaptureTab, label: 'Type', icon: Keyboard },
          ]}
          value={captureTab}
          onChange={setCaptureTab}
        />
        <Segmented
          label="Language"
          options={[
            { value: 'auto' as VoiceLanguage, label: 'Auto', ariaLabel: 'Detect English or Sinhala' },
            { value: 'en' as VoiceLanguage, label: 'English' },
            { value: 'si' as VoiceLanguage, label: 'සිංහල', ariaLabel: 'Sinhala' },
          ]}
          value={languageHint}
          onChange={handleLanguageChange}
        />
      </div>

      {accounts.length === 0 && (
        <p role="alert" className="text-sm font-medium text-warning bg-warning-soft p-3.5 rounded-2xl">
          You don’t have any accounts yet. Add one first so approved entries can be saved.
        </p>
      )}

      {captureTab === 'speak' ? (
        <section className={`${card} px-5 py-7 sm:p-8 flex flex-col items-center text-center gap-5`}>
          <div className="h-10 flex items-center justify-center gap-1.5" aria-hidden="true">
            {levelBars.map((val, idx) => (
              <span
                key={idx}
                className={`w-1 h-9 rounded-full transition-transform duration-100 ${
                  isRecording ? 'bg-accent' : 'bg-rule-strong'
                }`}
                style={{ transform: `scaleY(${isRecording ? val : 0.2})` }}
              />
            ))}
          </div>

          <button
            type="button"
            disabled={parsing || micState === 'requesting'}
            onClick={() => {
              if (isRecording) stopRecording();
              else void startRecording();
            }}
            aria-label={isRecording ? 'Stop recording and extract entries' : 'Start voice recording'}
            className={`size-24 rounded-full inline-flex items-center justify-center ring-8 transition-[background-color,transform] duration-150 active:scale-95 focus-visible:outline-offset-[10px] disabled:opacity-60 ${
              isRecording
                ? 'bg-expense text-sheet ring-expense-soft'
                : 'bg-accent text-accent-ink ring-accent-soft'
            }`}
          >
            {isRecording ? (
              <Square className="w-8 h-8 fill-current" aria-hidden="true" />
            ) : parsing ? (
              <Loader2 className="w-9 h-9 animate-spin" aria-hidden="true" />
            ) : (
              <Mic className="w-9 h-9" aria-hidden="true" />
            )}
          </button>

          <p role="status" className="text-base font-semibold text-ink">
            {micState === 'requesting'
              ? 'Waiting for microphone access…'
              : isRecording
                ? 'Listening. Tap to stop.'
                : parsing
                  ? parseStageLabel || 'Processing…'
                  : 'Tap to speak'}
          </p>
          {isRecording && (
            <p className="tabular-amount text-sm text-ink-muted -mt-4">
              {formatDuration(recordSeconds)} of {formatDuration(MAX_RECORDING_SECONDS)}
            </p>
          )}
          {parsing && (
            <button type="button" onClick={() => abortRef.current?.abort()} className={btnSecondary}>
              Cancel
            </button>
          )}

          {isRecording ? (
            <div className="w-full max-w-md rounded-2xl bg-accent-soft px-4 py-3 text-left space-y-1">
              <p className="text-xs font-semibold text-accent">Live transcript</p>
              <p className="text-[15px] text-ink leading-relaxed break-words">
                {liveTranscript ||
                  (livePreviewSupported
                    ? 'Listening for your voice…'
                    : 'Live preview isn’t supported in this browser. Your audio is transcribed when you stop.')}
              </p>
            </div>
          ) : (
            !parsing &&
            !micError && (
              <p className="text-sm text-ink-muted max-w-sm leading-relaxed">
                Say it in English, <span lang="si">සිංහල</span> or a mix: dates, repayments,
                investments and quick corrections all work.
              </p>
            )
          )}

          {micError && (
            <div
              role="alert"
              className="w-full max-w-md bg-warning-soft text-warning rounded-2xl p-3.5 text-sm text-left space-y-3"
            >
              <p className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                {micError}
              </p>
              <button type="button" onClick={() => setCaptureTab('type')} className={`${btnSecondary} w-full`}>
                <Keyboard className="w-4 h-4" aria-hidden="true" />
                Type instead
              </button>
            </div>
          )}

          {recordedAudio && !parsing && !isRecording && (
            <div className="w-full max-w-md pt-4 border-t border-rule space-y-3 text-left">
              <p className="text-[13px] text-ink-muted">
                Saved recording ({formatDuration(recordedAudio.durationSec)})
              </p>
              <audio controls src={recordedAudio.url} className="w-full h-11" />
              <button
                type="button"
                onClick={() => void parseInput('audio', recordedAudio)}
                className={`${btnSoft} w-full`}
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                Try this recording again
              </button>
            </div>
          )}
        </section>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void parseInput('text');
          }}
          className="space-y-3"
        >
          <Field label="Describe what you spent, earned, moved or invested">
            {({ className, ...control }) => (
              <textarea
                {...control}
                rows={5}
                value={typedText}
                onChange={(e) => {
                  setTypedText(e.target.value);
                  if (parseError) setParseError('');
                }}
                placeholder={
                  languageHint === 'si'
                    ? 'අද උදේ ත්‍රීවීල් එකට 450ක් ගියා, දවල් කෑමට 800ක්…'
                    : 'Tuk to work 450, lunch 800…'
                }
                className={`${className} !p-4 leading-relaxed resize-y !bg-sheet`}
              />
            )}
          </Field>
          <div className="flex items-center gap-2">
            {parsing && (
              <button type="button" onClick={() => abortRef.current?.abort()} className={btnSecondary}>
                Cancel
              </button>
            )}
            <button type="submit" disabled={parsing || !typedText.trim()} className={`${btnPrimary} flex-1`}>
              {parsing && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              {parsing ? parseStageLabel || 'Extracting…' : 'Extract entries'}
            </button>
          </div>
        </form>
      )}

      {parseError && (
        <div role="alert" className="bg-expense-soft text-expense rounded-2xl p-3.5 text-sm space-y-3">
          <p className="flex items-start gap-2.5 leading-relaxed">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            {parseError}
          </p>
          {lastSubmittedMode && (
            <button
              type="button"
              disabled={parsing}
              onClick={() => void parseInput(lastSubmittedMode)}
              className={`${btnSecondary} w-full`}
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              Try again
            </button>
          )}
        </div>
      )}

      {parsing && (
        <div aria-busy="true" aria-label="Reading your note" className="space-y-3 animate-pulse">
          {[0, 1].map((i) => (
            <div key={i} className={`${card} p-4 flex items-center gap-3`}>
              <div className="size-10 rounded-xl bg-subtle shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="h-4 w-1/2 bg-subtle rounded" />
                <div className="h-3 w-2/3 bg-subtle rounded" />
              </div>
            </div>
          ))}
        </div>
      )}

      {!parsing && !isRecording && (
        <section aria-labelledby="voice-examples" className="space-y-2">
          <h3 id="voice-examples" className="px-1 text-[13px] font-semibold text-ink-secondary">
            {captureTab === 'type' ? 'Tap an example to try it' : 'Try saying'}
          </h3>
          {(
            [
              { lang: 'en', text: EXAMPLE_TEXT_EN },
              { lang: 'si', text: EXAMPLE_TEXT_SI },
              { lang: 'en', text: INVEST_EXAMPLE_EN },
              { lang: 'si', text: INVEST_EXAMPLE_SI },
              { lang: 'en', text: DEPOSIT_EXAMPLE_EN },
              { lang: 'si', text: DEPOSIT_EXAMPLE_SI },
            ] as const
          ).map((example) =>
            captureTab === 'type' ? (
              <button
                key={example.text}
                type="button"
                lang={example.lang}
                onClick={() => {
                  setTypedText(example.text);
                  handleLanguageChange(example.lang);
                  setParseError('');
                }}
                className={`${card} block w-full p-3.5 text-left text-sm text-ink-secondary leading-relaxed hover:bg-subtle active:bg-hover transition-colors`}
              >
                {example.text}
              </button>
            ) : (
              <p
                key={example.text}
                lang={example.lang}
                className="px-1 text-sm text-ink-muted leading-relaxed"
              >
                “{example.text}”
              </p>
            ),
          )}
        </section>
      )}
    </div>
  );

  const reviewView = (
    <>
      {/* Stays in view so each draft can be checked against what was said. */}
      <section
        aria-label="Transcript"
        className="shrink-0 max-h-[7.5rem] sm:max-h-[13rem] overflow-y-auto overscroll-contain border-b border-rule px-4 sm:px-6 py-3"
      >
        <p className="text-sm leading-relaxed text-ink-secondary">
          {transcriptSegments.map((seg, i) =>
            seg.highlighted ? (
              <mark
                key={i}
                className="bg-accent-soft text-ink rounded px-1 py-0.5 underline decoration-accent decoration-2 underline-offset-4"
              >
                {seg.text}
              </mark>
            ) : (
              <span key={i}>{seg.text}</span>
            ),
          )}
        </p>
      </section>

      <div className="relative flex-1 min-h-0 overflow-y-auto overscroll-contain bg-canvas px-4 sm:px-6 py-4 space-y-3">
        {lastRemoved && (
          <div
            role="status"
            className="bg-subtle rounded-2xl pl-4 pr-1.5 flex items-center justify-between gap-3 text-sm"
          >
            <span className="text-ink-secondary truncate">
              Removed “{lastRemoved.note || lastRemoved.sourcePhrase || 'entry'}”
            </span>
            <button
              type="button"
              onClick={undoRemoveDraft}
              className="min-h-12 px-3 font-semibold text-accent inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Undo2 className="w-4 h-4" aria-hidden="true" />
              Restore
            </button>
          </div>
        )}

        {pendingDrafts.length === 0 ? (
          <div className={`${card} p-6 sm:p-8 text-center space-y-5`}>
            <div
              className={`size-12 rounded-full mx-auto flex items-center justify-center ${
                approvedCountThisSession > 0 ? 'bg-income-soft text-income' : 'bg-subtle text-ink-muted'
              }`}
            >
              {approvedCountThisSession > 0 ? (
                <CheckCheck className="w-6 h-6" aria-hidden="true" />
              ) : (
                <Mic className="w-6 h-6" aria-hidden="true" />
              )}
            </div>
            <div className="space-y-1 max-w-sm mx-auto" role="status">
              <h3 className="font-display text-xl font-medium text-ink">
                {approvedCountThisSession > 0
                  ? `Saved ${approvedCountThisSession} ${
                      approvedCountThisSession === 1 ? 'entry' : 'entries'
                    }`
                  : 'No money entries found'}
              </h3>
              <p className="text-sm text-ink-muted leading-relaxed">
                {approvedCountThisSession > 0
                  ? 'Your ledger is up to date.'
                  : 'Nothing was saved. Try naming an item and an amount, like “lunch for 800”.'}
              </p>
            </div>
            <div className="grid gap-2 sm:flex sm:justify-center">
              {approvedCountThisSession > 0 && (
                <button type="button" onClick={onClose} className={btnPrimary}>
                  Done
                </button>
              )}
              <button
                type="button"
                onClick={startFreshNote}
                className={approvedCountThisSession > 0 ? btnSecondary : btnPrimary}
              >
                {approvedCountThisSession > 0 ? 'Record another' : 'Try again'}
              </button>
              {approvedCountThisSession > 0 && onViewHistory && (
                <button type="button" onClick={onViewHistory} className={btnSecondary}>
                  View history
                </button>
              )}
            </div>
          </div>
        ) : (
          <ul className="space-y-3">{pendingDrafts.map(renderDraftCard)}</ul>
        )}

        {ignoredPhrases.length > 0 && (
          <div className="px-1">
            <button
              type="button"
              onClick={() => setShowIgnored((s) => !s)}
              aria-expanded={showIgnored}
              className="min-h-12 text-sm text-ink-muted hover:text-ink font-medium text-left"
            >
              {showIgnored ? 'Hide' : 'Show'} {ignoredPhrases.length} skipped{' '}
              {ignoredPhrases.length === 1 ? 'phrase' : 'phrases'} (no money involved)
            </button>
            {showIgnored && (
              <p className="text-sm text-ink-muted leading-relaxed">{ignoredPhrases.join(' · ')}</p>
            )}
          </div>
        )}
      </div>
    </>
  );

  return (
    <Sheet
      open={isOpen}
      onClose={() => {
        if (isRecording) stopRecording();
        else onClose();
      }}
      // Everything is saved, so the next visit starts with a new note.
      onExited={() => {
        if (approvedCountThisSession > 0 && pendingDrafts.length === 0) startFreshNote();
      }}
      variant="side"
      widthClass="md:max-w-[640px]"
      heightClass="h-[94dvh]"
      title={phase === 'review' ? 'Review entries' : 'Voice entry'}
      description={phase === 'review' ? 'Nothing is saved until you approve it.' : undefined}
      closeLabel={isRecording ? 'Stop recording' : 'Close voice entry'}
      headerAction={
        phase === 'review' &&
        pendingDrafts.length > 0 && (
          <button
            type="button"
            onClick={startFreshNote}
            className="min-h-12 px-3 rounded-full text-sm font-semibold text-accent hover:bg-accent-soft whitespace-nowrap transition-colors"
          >
            Start over
          </button>
        )
      }
      bodyClass={null}
      footer={
        phase === 'review' &&
        pendingDrafts.length > 0 && (
          <>
            {blockedCount > 0 && (
              <p className="text-[13px] font-medium text-warning leading-snug max-w-28">
                {blockedCount} {blockedCount === 1 ? 'entry needs' : 'entries need'} a fix
              </p>
            )}
            <button
              type="button"
              disabled={readyDrafts.length === 0 || approving}
              onClick={() => void approveAllReady()}
              className={`${btnPrimary} flex-1`}
            >
              <CheckCheck className="w-[18px] h-[18px]" aria-hidden="true" />
              Approve {readyDrafts.length === pendingDrafts.length ? 'all' : 'ready'} ({readyDrafts.length})
            </button>
          </>
        )
      }
    >
      {phase === 'capture' ? captureView : reviewView}
    </Sheet>
  );
}
