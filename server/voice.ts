import { GoogleGenAI } from '@google/genai';
import { projectOrigin } from '../src/lib/projectUrl.ts';
import { needsCode } from '../src/lib/signInLevel.ts';
import { DEFAULT_CURRENCY } from '../src/types.ts';
import { reply, setting } from './http.ts';

/**
 * Turns a spoken or typed note into draft entries. It takes and returns the web's own Request and
 * Response, so the same code runs on Vercel (api/), Netlify (netlify/functions/) and server.ts.
 * Settings are read on each request, and secrets come only from the environment.
 */

/** Vercel refuses request bodies over 4.5 MB and Netlify over 6 MB, so stop just before. */
const MAX_BODY_BYTES = 4_400_000;
/** Netlify ends a function after 60 seconds. Answer before that, so people see why. */
const DEADLINE_MS = 50_000;

/**
 * Voice entry spends the Gemini key's quota, so only people signed in to this app may use it.
 * Supabase itself checks the token, so an expired or revoked one is refused too.
 * Returns the refusal, or null when the person is signed in.
 */
async function refuseSignedOut(request: Request): Promise<Response | null> {
  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token) return reply(401, { error: 'Sign in to use voice entry.' });

  const origin = projectOrigin(setting('VITE_SUPABASE_URL'));
  const key = setting('VITE_SUPABASE_PUBLISHABLE_KEY');
  if (!origin || !key) {
    return reply(503, { error: 'Supabase is not connected yet, so sign-ins can’t be checked.' });
  }

  let status = 0;
  let isHalfway = false;
  try {
    const check = await fetch(`${origin}/auth/v1/user`, {
      headers: { apikey: key, Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(10_000),
    });
    status = check.status;
    if (check.ok) {
      const user = (await check.json()) as { factors?: Array<{ status: string }> };
      isHalfway = needsCode(token, user.factors);
    }
  } catch {
    status = 0; // Gives the last message below.
  }
  if (isHalfway) return reply(401, { error: 'Enter the code from your authenticator app first.' });
  if (status === 200) return null;
  if (status === 401 || status === 403) {
    return reply(401, { error: 'Your sign-in has expired. Sign out in Settings, then sign in again.' });
  }
  return reply(503, { error: 'Couldn’t check your sign-in just now. Your note is kept, so please retry.' });
}

/** Gives up at the deadline. The Gemini SDK alone would go on retrying for several seconds after it. */
function beforeDeadline<T>(deadline: AbortSignal, start: () => Promise<T>): Promise<T> {
  deadline.throwIfAborted();
  return Promise.race([
    start(),
    new Promise<never>((_, reject) => {
      deadline.addEventListener('abort', () => reject(deadline.reason), { once: true });
    }),
  ]);
}

/** The JSON body, or a refusal when it is too large or isn't JSON. */
async function readBody(request: Request): Promise<ParseRequestBody | Response> {
  const tooLarge = () =>
    reply(413, { error: 'That recording is too long to send. Please split it into shorter notes.' });
  if (Number(request.headers.get('content-length')) > MAX_BODY_BYTES) return tooLarge();

  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.byteLength;
      if (size > MAX_BODY_BYTES) {
        void reader.cancel().catch(() => undefined);
        return tooLarge();
      }
      text += decoder.decode(part.value, { stream: true });
    }
  }
  try {
    const parsed: unknown = JSON.parse(text + decoder.decode());
    if (parsed && typeof parsed === 'object') return parsed as ParseRequestBody;
  } catch {
    // Falls through to the refusal below.
  }
  return reply(400, { error: 'The note could not be read. Please retry.' });
}

/** Used unless GEMINI_TRANSCRIBE_MODEL or GEMINI_TEXT_MODEL says otherwise. */
const DEFAULT_TRANSCRIBE_MODEL = 'gemini-3.5-transcribe';
const DEFAULT_TEXT_MODEL = 'gemini-3.5-flash-lite';

const ALLOWED_AUDIO_MIME_TYPES = new Set([
  'audio/webm',
  'audio/mp4',
  'audio/ogg',
  'audio/wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/aac',
  'audio/flac',
]);

function normalizeAudioMimeType(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const base = raw.split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/x-wav') return 'audio/wav';
  return ALLOWED_AUDIO_MIME_TYPES.has(base) ? base : null;
}

interface ContextAccount {
  id: string;
  name: string;
  type: string;
}

interface ContextCategory {
  id: string;
  name: string;
  kind: 'expense' | 'income';
}

interface ContextInvestment {
  name: string;
  kind: string;
}

/** Everything a note can turn into. The four before "account" are about investments. */
const ITEM_TYPES = ['expense', 'income', 'transfer', 'gave', 'got', 'buy', 'sell', 'opening', 'price', 'account'];
const INVESTMENT_KINDS = ['unit_trust', 'stock', 'fixed_deposit', 'other'];
const ACCOUNT_TYPES = ['cash', 'bank', 'card', 'wallet'];
const TERM_UNITS = ['days', 'months', 'years'];
/** The ids of INTEREST_PLANS in src/lib/fixedDeposits.ts. */
const INTEREST_PLANS = ['at_maturity', 'monthly', 'quarterly', 'annually', 'added_monthly', 'added_quarterly', 'added_annually'];

type VoiceLanguageHint = 'auto' | 'en' | 'si';

interface ParseRequestBody {
  mode?: 'audio' | 'text';
  text?: string;
  audioBase64?: string;
  mimeType?: string;
  languageHint?: VoiceLanguageHint;
  currency?: string;
  currencyDecimals?: number;
  todayIso?: string;
  accounts?: ContextAccount[];
  categories?: ContextCategory[];
  /** Names of people the user has lent to or borrowed from. */
  people?: string[];
  /** What the user already holds. */
  investments?: ContextInvestment[];
  /** Names of the banks and companies the user already has. */
  institutions?: string[];
}

const VOICE_RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    transactions: {
      type: 'array',
      description:
        'Money-involving transactions, and statements about investments or new accounts, extracted from the transcript. Empty array if there are none.',
      items: {
        type: 'object',
        properties: {
          type: {
            type: 'string',
            enum: ITEM_TYPES,
          },
          amountMinor: {
            type: ['integer', 'null'],
            description:
              'Positive integer in minor units (e.g. for 2 decimals: 450 -> 45000, 3500.50 -> 350050). Return null if no amount was stated. NEVER invent, calculate or estimate a missing amount.',
          },
          accountId: {
            type: ['string', 'null'],
            description:
              'Matching account ID from the provided list, or source account ID for transfers. Return null if not clearly stated.',
          },
          toAccountId: {
            type: ['string', 'null'],
            description:
              'Destination account ID for transfers only. Return null if not a transfer or unclear.',
          },
          categoryId: {
            type: ['string', 'null'],
            description:
              'Matching category ID from the provided list for expense/income. Return null for transfers or if unclear.',
          },
          personName: {
            type: ['string', 'null'],
            description:
              'For gave and got only: the name of the person the money went to or came from. Return null for other types or if no name was said.',
          },
          investmentName: {
            type: ['string', 'null'],
            description:
              'For buy, sell, opening and price: the name of the investment. For income: the investment that paid a dividend or interest. Return null for other types or if no name was said.',
          },
          investmentKind: {
            type: ['string', 'null'],
            description: `For buy, sell, opening and price: exactly one of ${INVESTMENT_KINDS.join(', ')}. Return null for other types or if unclear.`,
          },
          units: {
            type: ['number', 'null'],
            description:
              'For buy, sell and opening: how many units or shares, as a plain number exactly as stated (e.g. 1976.2845). Return null if not stated. NEVER calculate it.',
          },
          unitPrice: {
            type: ['number', 'null'],
            description:
              'Price of ONE unit or share in MAJOR currency units as a plain number (e.g. 25.30 -> 25.3, not 2530). Return null if not stated. NEVER calculate it.',
          },
          institutionName: {
            type: ['string', 'null'],
            description:
              'For buy, opening and account: the bank or company it is with, as said. Return null for other types or if none was said.',
          },
          interestRate: {
            type: ['number', 'null'],
            description:
              'For a fixed deposit (buy or opening): the yearly interest rate in percent as a plain number (10% -> 10). Return null if not stated.',
          },
          interestTax: {
            type: ['number', 'null'],
            description:
              'For a fixed deposit (buy or opening): the tax taken off the interest, in percent (5% tax -> 5). Return null if not stated.',
          },
          interestPlan: {
            type: ['string', 'null'],
            description: `For a fixed deposit (buy or opening), only if how the interest is paid was said: exactly one of ${INTEREST_PLANS.join(', ')}. The added_ ones are for interest that is added to the deposit. Otherwise null.`,
          },
          installmentMonths: {
            type: ['integer', 'null'],
            description:
              'For an expense paid by card in monthly installments: how many months were said ("12 months", "in 6 installments" -> 12, 6). Otherwise null.',
          },
          termValue: {
            type: ['integer', 'null'],
            description:
              'For a fixed deposit (buy or opening): how long it runs, as a whole number of termUnit (one year -> 1, 18 months -> 18). Return null if not stated.',
          },
          termUnit: {
            type: ['string', 'null'],
            description: `Exactly one of ${TERM_UNITS.join(', ')}, together with termValue. Otherwise null.`,
          },
          startDate: {
            type: ['string', 'null'],
            description:
              'For a fixed deposit (buy or opening): the ISO date YYYY-MM-DD it started, only if that day was said. Otherwise null.',
          },
          maturityDate: {
            type: ['string', 'null'],
            description:
              'For a fixed deposit (buy or opening): the ISO date YYYY-MM-DD it ends or matures, only if that day was said. NEVER calculate it from the term.',
          },
          newAccountName: {
            type: ['string', 'null'],
            description:
              'For account only: a short name for the new account (e.g. "HNB savings"). Otherwise null.',
          },
          newAccountType: {
            type: ['string', 'null'],
            description: `For account only: exactly one of ${ACCOUNT_TYPES.join(', ')}. Otherwise null.`,
          },
          date: {
            type: 'string',
            description:
              'Resolved ISO date YYYY-MM-DD based on todayIso and any relative phrases like yesterday, last Friday, or this morning.',
          },
          note: {
            type: 'string',
            description:
              'Concise, clean human-readable description in the same language as the transcript (English or Sinhala, e.g. "Tuk to work", "විදුලි බිල", "Lunch money").',
          },
          sourcePhrase: {
            type: 'string',
            description:
              'Exact verbatim phrase copied from the transcript in its original language/script that describes this transaction (including any correction phrase if corrected).',
          },
          uncertainFields: {
            type: 'array',
            items: {
              type: 'string',
              enum: [
                'amount',
                'account',
                'toAccount',
                'category',
                'person',
                'investment',
                'units',
                'bank',
                'terms',
                'date',
                'type',
              ],
            },
            description:
              'List of fields that were missing, ambiguous, corrected softly, or inferred with low confidence.',
          },
          question: {
            type: ['string', 'null'],
            description:
              'Short, friendly question in the same language as the transcript (Sinhala for Sinhala-dominant notes, English otherwise) if an important detail like missing amount or unclear account needs user confirmation.',
          },
        },
        required: [
          'type',
          'amountMinor',
          'accountId',
          'toAccountId',
          'categoryId',
          'personName',
          'investmentName',
          'investmentKind',
          'units',
          'unitPrice',
          'institutionName',
          'interestRate',
          'interestTax',
          'interestPlan',
          'installmentMonths',
          'termValue',
          'termUnit',
          'startDate',
          'maturityDate',
          'newAccountName',
          'newAccountType',
          'date',
          'note',
          'sourcePhrase',
          'uncertainFields',
          'question',
        ],
      },
    },
    ignoredPhrases: {
      type: 'array',
      description:
        'Activities mentioned in the transcript that involved NO money (e.g. "went to the gym", "called mom").',
      items: { type: 'string' },
    },
  },
  required: ['transactions', 'ignoredPhrases'],
};

function mapUpstreamError(error: unknown): { status: number; message: string } {
  const errObj = error as { status?: number; code?: number; message?: string } | null;
  const rawMessage = errObj?.message || 'Unexpected server error while contacting Gemini.';
  const status = typeof errObj?.status === 'number' ? errObj.status : typeof errObj?.code === 'number' ? errObj.code : 500;
  const lower = rawMessage.toLowerCase();

  if (status === 401 || status === 403 || lower.includes('permission_denied') || lower.includes('api_key_invalid') || lower.includes('api key')) {
    return {
      status: 403,
      message:
        'Gemini rejected the API key. Check GEMINI_API_KEY in the server’s settings.',
    };
  }
  if (status === 429 || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      status: 429,
      message:
        'Gemini quota or rate limit was reached. Wait a moment, or check your Gemini plan, then retry.',
    };
  }
  if (status === 404) {
    return {
      status: 502,
      message: 'Gemini doesn’t offer the voice model this app is set to use. Check the model settings on the server.',
    };
  }
  if (status === 400 && /empty, corrupted|malformed|unable to process input/.test(lower)) {
    return {
      status: 422,
      message: 'There was no usable sound in that recording. Please record it again, or type your note.',
    };
  }
  // Its own words may describe the server, so they only go to the host's log.
  console.error(`Voice: Gemini answered ${status}.`, rawMessage.slice(0, 300));
  return {
    status: 502,
    message: 'Gemini couldn’t read that just now. Your note is kept, so please retry.',
  };
}

function buildTranscriptionPrompt(languageHint: VoiceLanguageHint): string {
  const hintLine =
    languageHint === 'si'
      ? 'Expected primary language: Sinhala (සිංහල), possibly with some English brand names or numbers. Transcribe Sinhala speech in accurate Sinhala Unicode script.'
      : languageHint === 'en'
        ? 'Expected primary language: English, possibly with Sri Lankan names or local terms (e.g., tuk, CEB, Sampath, FriMi, Nimal).'
        : 'Languages may be English, Sinhala (සිංහල), or mixed Sinhala–English (code-switching). Preserve Sinhala speech in Sinhala Unicode script and English words in English.';

  return [
    'Transcribe this personal money note verbatim.',
    hintLine,
    'Preserve every number, spoken amount (including Sinhala number words like හාරසිය පනහ, නවසියය, දාහ, දෙදාහ, තුන්දාස් පන්සියය, පන්දාහ), currency, people/bank/account/fund names, numbers of units, unit prices and percentages with all their decimals, lengths of time, relative dates, and self-corrections (e.g., "no, it was 900", "නෑ 900යි") accurately.',
    'Do not summarize, translate, or omit any phrase. Return only the transcript text.',
  ].join(' ');
}

function buildExtractionInstruction(
  currency: string,
  decimals: number,
  todayIso: string,
  accounts: ContextAccount[],
  categories: ContextCategory[],
  people: string[],
  investments: ContextInvestment[],
  institutions: string[],
  languageHint: VoiceLanguageHint,
): string {
  const factor = 10 ** decimals;
  const outputLangRule =
    languageHint === 'si'
      ? 'Write note and question in pure, clean Sinhala Unicode (සිංහල, U+0D80–U+0DFF) only — never mix in Bengali, Devanagari, Tamil, Arabic, or any other script. Use simple everyday questions such as "කීයක් ගියාද?", "මේක ගෙව්වේ කුමන ගිණුමෙන්ද?", or "මේ මුදල ලැබුණේ කුමන ගිණුමටද?".'
      : languageHint === 'en'
        ? 'Write note and question in natural, concise English.'
        : 'Write note and question in the dominant language of the transcript (pure, clean Sinhala Unicode U+0D80–U+0DFF with simple questions for Sinhala script notes; natural English for English or romanized Singlish notes). Never mix in Bengali, Devanagari, Tamil, or Arabic characters.';

  return [
    `You extract personal finance transactions from natural spoken or typed notes into exact JSON.`,
    `The note may be in English, Sinhala (සිංහල Unicode), romanized Singlish, or mixed Sinhala–English.`,
    `Context:`,
    `- Today's local date: ${todayIso}`,
    `- Currency: ${currency} (1 major unit = ${factor} minor units; decimals = ${decimals})`,
    `- Available accounts: ${JSON.stringify(accounts)}`,
    `- Available categories: ${JSON.stringify(categories)}`,
    `- People the user already lends to or borrows from: ${JSON.stringify(people)}`,
    `- Investments the user already has: ${JSON.stringify(investments)}`,
    `- Banks and companies the user already has: ${JSON.stringify(institutions)}`,
    ``,
    `Rules:`,
    `1. Apart from investments already held and their new prices (rule 13) and new accounts (rule 14), ONLY include activities that actually involve money moving (spent, paid, received, earned, repaid, transferred, withdrew, topped up — or Sinhala/Singlish equivalents: ගියා, ගෙව්වා, වියදම්, ලැබුණා, ආපහු දුන්නා, මාරු කළා, සල්ලි ගත්තා, දැම්මා, පඩි, gewwa, dunna, apahu dunna, hambuna, damma, gatta, padi).`,
    `2. Ignore non-money activities (e.g. "went for a walk", "called mom", "හවස ඇවිදින්න ගියා", "අම්මට කෝල් කළා") and list them briefly in ignoredPhrases using verbatim phrasing.`,
    `3. NEVER invent, guess, or estimate a missing amount. If an expense/income/transfer has no stated amount (e.g. "bought groceries today", "බඩු ගත්තා", "kade gihin badu gatta"), set amountMinor to null, include "amount" in uncertainFields, and set question to a short prompt asking how much (e.g. "How much did you spend on groceries?" or "බඩු ගන්න කීයක් ගියාද?").`,
    `4. Handle self-corrections cleanly: if the speaker says "lunch for 800, no, it was 900", "දවල් කෑමට 800ක්, නෑ 900ක් ගියා", or "lunch 800 na na 900", output ONE transaction with amountMinor for 900 (${900 * factor}).`,
    `5. Money that is owed is neither income nor spending. If the user lent money to a person or paid a person back (e.g. "lent Nimal 5,000", "paid Nimal back 2,000", "නිමල්ට ණයට දුන්නා", "නිමල්ට ආපහු දුන්නා"), use type="gave". If a person lent money to the user or paid the user back (e.g. "Nimal gave me back 2,000", "borrowed 1,000 from Ayesha", "නිමල් 2,000ක් ආපහු දුන්නා", "Nimal mata 2000 apahu dunna"), use type="got". For both, set categoryId=null and personName to the person's name, using the exact spelling from the people list when it is the same person. If no name was said, set personName to null and include "person" in uncertainFields. Paying a shop, a company or a bill is an expense, and salary is income, not owed money.`,
    `6. Handle transfers between the user's own accounts (e.g. "withdrew 5,000 from bank to cash", "බැංකුවෙන් 5,000ක් අතට ගත්තා", "Sampath eken FriMi ekata 10000 damma") as type="transfer" with accountId (source) and toAccountId (destination) and categoryId=null.`,
    `7. Resolve relative dates in English, Sinhala, and Singlish into YYYY-MM-DD using ${todayIso}: today/අද/ada, yesterday/ඊයේ/iye, day before yesterday/පෙරේදා/pereda, this morning/උදේ/ude, last Friday/ගිය සිකුරාදා. If no date is stated, use ${todayIso}.`,
    `8. Match accountId and toAccountId ONLY to exact verbatim ID strings from the available accounts list (never change prefixes like "acc-" to "cat-"). Map Sinhala/Singlish terms naturally (බැංකුව/බැංකුවෙන්/bank -> bank account; කෑෂ්/අතේ/cash -> cash account; කාඩ්/card -> card account; වොලට්/wallet/FriMi -> wallet account; named banks like Sampath/HNB/Commercial/BOC to matching names). If no account is mentioned, set accountId to null and include "account" in uncertainFields. For transfers, if either side is unclear, include "account" or "toAccount" in uncertainFields.`,
    `9. Match categoryId ONLY to exact verbatim ID strings from the available categories list matching the transaction type (expense vs income). Common Sinhala/Singlish mappings: ත්‍රීවීල්/ටුක්/බස්/පෙට්‍රල්/tuk -> Transport; කෑම/බත්/තේ/දවල් කෑම/කඩේ/බඩු/kema/badu -> Food or Groceries; විදුලි බිල/වතුර බිල/බිල්/ෆෝන් බිල -> Bills & Utilities; පඩි/වැටුප/padi -> Salary. If uncertain, pick null and include "category" in uncertainFields.`,
    `10. sourcePhrase MUST be an exact verbatim substring copied from the transcript in its original script/language so the UI can highlight it.`,
    `11. Convert amounts carefully into positive integer minor units (multiply by ${factor}). Understand both digits (450, 3,500) and Sinhala spoken number words (හාරසිය පනහ=450, අටසියය=800, නවසියය=900, දාහ=1000, එක්දාස් පන්සියය=1500, දෙදාහ=2000, තුන්දාස් පන්සියය=3500, පන්දාහ=5000, දසදාහ=10000, ලක්ෂය=100000). E.g. 450 -> ${450 * factor}, 3,500 -> ${3500 * factor}.`,
    `12. ${outputLangRule} Preserve helpful people/place names cleanly.`,
    `13. Investments are unit trusts and funds (units, ඒකක, ඒකක භාර), company shares (කොටස්, shares), fixed deposits (ස්ථාවර තැන්පතුව, FD), treasury bills, gold and similar. They have their own types, and are never "expense" or "transfer":`,
    `   - "buy": money goes into one now (bought, invested, topped up, opened a fixed deposit; ගත්තා, මිලදී ගත්තා, ආයෝජනය කළා, FD එකක් දැම්මා, invest kala, units gatta).`,
    `   - "sell": money comes out of one (sold, redeemed, withdrew, the deposit matured and paid back; වික්කා, විකුණුවා, ආපහු ගත්තා, wikka, vikka).`,
    `   - "opening": the user says what they already hold, and no money moves now (I have, I already own, my opening balance is; දැනටමත් තියෙනවා, මගේ ළඟ තියෙනවා, danatamath thiyenawa).`,
    `   - "price": the user only says what one unit costs now, or what the whole investment is worth now (the price is, it is worth now; අද මිල, ඒකකයක මිල, දැන් වටිනවා, ada mila).`,
    `   - A dividend or interest that an investment paid (ලාභාංශ, පොලිය, dividend, poliya) is type="income" with investmentName set and a fitting income category.`,
    `   For buy, sell, opening and price: set investmentName using the exact spelling from the investments list when it is the same one, otherwise the name as spoken without words like "units of". If no name was said and the list has exactly one that fits, use it; if it stays unclear, set null and include "investment" in uncertainFields. Set investmentKind, categoryId=null and personName=null.`,
    `   units and unitPrice are plain numbers with every decimal that was said: "100 units at 25.30" -> units=100, unitPrice=25.3. amountMinor is only a TOTAL that was said. When units and unit price were said but no total, set amountMinor=null and do NOT add "amount" to uncertainFields or ask a question, because the app multiplies them.`,
    `   For opening, amountMinor is what it cost in total, or the money put in, and unitPrice is what one unit cost. If the user also says today's price or value, add a separate "price" item for it. For price, use unitPrice for one unit, or amountMinor for what all of it is worth. For opening and price set accountId=null and do NOT add "account" to uncertainFields.`,
    `   For buy and opening, set institutionName to the bank or company it is with if one was said, using the exact spelling from the banks list when it is the same one.`,
    `   For a fixed deposit (buy or opening), also set everything that was said about it: interestRate and interestTax in percent ("at 10%" / "සියයට 10ට" -> 10, "with 5% tax" / "බද්ද 5%" -> 5), termValue and termUnit ("for one year" / "අවුරුද්දකට" -> 1 and years, "හය මාසයකට" / "maasa hayakata" -> 6 and months), startDate or maturityDate if that day was said, and interestPlan if how it is paid was said ("interest every month" / "පොලිය මාසෙන් මාසෙට" -> monthly, "interest is added every month" -> added_monthly). NEVER calculate dates or interest, because the app does. Use the "terms" uncertain field only when a rate or a length of time was unclear.`,
    `   Name a fixed deposit only by a name the user gave it. If they only said the bank, set investmentName=null, do NOT add "investment" to uncertainFields and do not ask, because the app names it after the bank. A deposit that is described with a rate or a term is a new one. If a deposit was only renewed by the bank, no money moved, so put that in ignoredPhrases.`,
    `   Example: "I opened a fixed deposit with 500,000 at Beta Bank for one year at 10%, with 5% tax" -> {type:"buy", investmentKind:"fixed_deposit", investmentName:null, institutionName:"Beta Bank", amountMinor:${500000 * factor}, interestRate:10, interestTax:5, termValue:1, termUnit:"years", startDate:null, maturityDate:null}. The account it was paid from follows rule 8.`,
    `   Example: "I have 2000 units of Alpha Fund that cost 45,000, the price is 26.10 today" -> {type:"opening", investmentName:"Alpha Fund", units:2000, unitPrice:null, amountMinor:${45000 * factor}} and {type:"price", investmentName:"Alpha Fund", units:null, unitPrice:26.1, amountMinor:null}.`,
    `14. "account": the user opened, or asks to add, a bank account, card or wallet of their own that is NOT in the accounts list ("I opened a savings account at HNB with 20,000", "add my new Beta Bank card", "HNB එකේ ගිණුමක් ඇරියා", "HNB eke ginumak eriya"). Never use it for an account that is only mentioned as where money came from or went. Set newAccountName to a short name such as "HNB savings", newAccountType, and institutionName to its bank. amountMinor is the balance in it now, or what is owed now on a card. Set accountId=null and categoryId=null, and do NOT add "account" or, when no balance was said, "amount" to uncertainFields. If the money in it was moved from one of the available accounts, set amountMinor=null and question to a short reminder to add that transfer once the account is there.`,
    `15. Buying something on a card in installments ("bought a phone for 120,000 on my card, 12 months", "6 month easy payment plan", "මාස 12කට කාඩ් එකෙන්", "card eken masa 12kata") is ONE "expense" with the full price as amountMinor and installmentMonths set. NEVER split it into several entries or calculate what one month is. If only the monthly amount was said, set amountMinor=null, include "amount" in uncertainFields and ask for the full price.`,
    `16. An account of type "loan" is money the user owes, so nothing is spent from it. A payment towards it ("paid 34,000 for the car lease", "ලීසිං වාරිකය ගෙව්වා", "lease eka gewwa") is type="transfer" with accountId=the account it was paid from and toAccountId=the loan. If no loan in the accounts list fits, it is an ordinary expense.`,
  ].join('\n');
}

export async function handleVoiceRequest(request: Request): Promise<Response> {
  const deadline = AbortSignal.timeout(DEADLINE_MS);
  if (request.method !== 'POST') return reply(405, { error: 'Use POST.' });

  // Before the body is read, so strangers can't make the server take in large uploads.
  const refusal = await refuseSignedOut(request);
  if (refusal) return refusal;

  const apiKey = setting('GEMINI_API_KEY');
  if (!apiKey) {
    return reply(503, {
      error:
        'Voice entry isn’t set up yet. GEMINI_API_KEY is missing from the server’s settings.',
    });
  }

  const body = await readBody(request);
  if (body instanceof Response) return body;
  const mode = body.mode === 'audio' ? 'audio' : body.mode === 'text' ? 'text' : null;
  if (!mode) {
    return reply(400, { error: 'Specify mode as "audio" or "text".' });
  }

  const languageHint: VoiceLanguageHint =
    body.languageHint === 'en' || body.languageHint === 'si' ? body.languageHint : 'auto';
  const currency =
    typeof body.currency === 'string' && /^[A-Z]{3}$/.test(body.currency) ? body.currency : DEFAULT_CURRENCY;
  const decimals =
    typeof body.currencyDecimals === 'number' &&
    Number.isInteger(body.currencyDecimals) &&
    body.currencyDecimals >= 0 &&
    body.currencyDecimals <= 2
      ? body.currencyDecimals
      : 2;
  const todayIso =
    typeof body.todayIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.todayIso)
      ? body.todayIso
      : new Date().toISOString().slice(0, 10);

  const accounts: ContextAccount[] = Array.isArray(body.accounts)
    ? body.accounts
        .filter((a) => a && typeof a.id === 'string' && typeof a.name === 'string')
        .slice(0, 50)
        .map((a) => ({
          id: a.id.slice(0, 64),
          name: a.name.slice(0, 80),
          type: typeof a.type === 'string' ? a.type.slice(0, 20) : 'bank',
        }))
    : [];

  const categories: ContextCategory[] = Array.isArray(body.categories)
    ? body.categories
        .filter(
          (c) =>
            c &&
            typeof c.id === 'string' &&
            typeof c.name === 'string' &&
            (c.kind === 'expense' || c.kind === 'income'),
        )
        .slice(0, 100)
        .map((c) => ({
          id: c.id.slice(0, 64),
          name: c.name.slice(0, 80),
          kind: c.kind,
        }))
    : [];

  const people: string[] = Array.isArray(body.people)
    ? body.people
        .filter((name): name is string => typeof name === 'string' && name.trim() !== '')
        .slice(0, 100)
        .map((name) => name.slice(0, 80))
    : [];

  const investments: ContextInvestment[] = Array.isArray(body.investments)
    ? body.investments
        .filter((i) => i && typeof i.name === 'string' && i.name.trim() !== '')
        .slice(0, 100)
        .map((i) => ({
          name: i.name.slice(0, 80),
          kind: INVESTMENT_KINDS.includes(i.kind) ? i.kind : 'other',
        }))
    : [];

  const institutions: string[] = Array.isArray(body.institutions)
    ? body.institutions
        .filter((name): name is string => typeof name === 'string' && name.trim() !== '')
        .slice(0, 100)
        .map((name) => name.slice(0, 80))
    : [];

  let transcript = '';

  try {
    if (mode === 'audio') {
      const mimeType = normalizeAudioMimeType(body.mimeType);
      const audioBase64 = typeof body.audioBase64 === 'string' ? body.audioBase64.trim() : '';

      if (!mimeType) {
        return reply(400, { error: 'Unsupported audio format. Please record again or paste text.' });
      }
      if (!audioBase64 || audioBase64.length < 32) {
        return reply(400, { error: 'The recording appears to be empty. Please try speaking again.' });
      }

      // Audio transcription is only in v1beta; the SDK uses v1 by default.
      const audioAi = new GoogleGenAI({ apiKey, apiVersion: 'v1beta' });
      const transcription = await beforeDeadline(deadline, () =>
        audioAi.interactions.create({
          model: setting('GEMINI_TRANSCRIBE_MODEL') || DEFAULT_TRANSCRIBE_MODEL,
          input: [
            {
              type: 'audio',
              mime_type: mimeType,
              data: audioBase64,
            },
            {
              type: 'text',
              text: buildTranscriptionPrompt(languageHint),
            },
          ],
          store: false,
        }, { signal: deadline }),
      );

      transcript = (transcription.output_text ?? '').trim();
      if (!transcript) {
        return reply(422, {
          error:
            'Could not hear clear speech in the recording. Play it back below, try recording again, or type your note.',
        });
      }
    } else {
      const rawText = typeof body.text === 'string' ? body.text.trim() : '';
      if (!rawText) {
        return reply(400, { error: 'Type or paste a description before parsing.' });
      }
      if (rawText.length > 8000) {
        return reply(400, { error: 'Please keep your note under 8,000 characters.' });
      }
      transcript = rawText;
    }

    const ai = new GoogleGenAI({ apiKey });
    const extraction = await beforeDeadline(deadline, () =>
      ai.interactions.create({
        model: setting('GEMINI_TEXT_MODEL') || DEFAULT_TEXT_MODEL,
        input: `Transcript:\n"""\n${transcript}\n"""`,
        system_instruction: buildExtractionInstruction(
          currency,
          decimals,
          todayIso,
          accounts,
          categories,
          people,
          investments,
          institutions,
          languageHint,
        ),
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: VOICE_RESPONSE_SCHEMA,
        },
        store: false,
      }, { signal: deadline }),
    );

    const rawJson = (extraction.output_text ?? '').trim();
    if (!rawJson) {
      return reply(502, {
        error: 'Received an empty response while parsing your note. Your input is preserved — please retry.',
      });
    }

    let parsed: { transactions?: unknown[]; ignoredPhrases?: unknown[] };
    try {
      parsed = JSON.parse(rawJson);
    } catch {
      return reply(502, {
        error: 'Could not read the structured response. Your input is preserved — please retry.',
      });
    }

    const validAccountIds = new Set(accounts.map((a) => a.id));
    const validCategories = new Map(categories.map((c) => [c.id, c.kind]));
    const FOREIGN_NOISE_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\u0900-\u0D7F]/;
    const FOREIGN_NOISE_GLOBAL_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\u0900-\u0D7F]+/g;
    const hasForeignNoise = (value: string) => FOREIGN_NOISE_RE.test(value);

    const sanitizedTransactions = (Array.isArray(parsed.transactions) ? parsed.transactions : []).map(
      (rawItem) => {
        if (!rawItem || typeof rawItem !== 'object') return rawItem;
        const item = rawItem as Record<string, unknown>;
        const type =
          typeof item.type === 'string' && ITEM_TYPES.includes(item.type) ? item.type : 'expense';
        const isOwed = type === 'gave' || type === 'got';
        const isUpdate = type === 'opening' || type === 'price';
        const isInvestment = isUpdate || type === 'buy' || type === 'sell';
        const isAccount = type === 'account';
        const uncertain = new Set<string>(
          Array.isArray(item.uncertainFields)
            ? item.uncertainFields.filter((x): x is string => typeof x === 'string')
            : [],
        );

        let accountId = typeof item.accountId === 'string' ? item.accountId : null;
        if (isUpdate || isAccount) {
          accountId = null;
          uncertain.delete('account');
        } else if (accountId && !validAccountIds.has(accountId)) {
          accountId = null;
          uncertain.add('account');
        }

        let toAccountId = typeof item.toAccountId === 'string' ? item.toAccountId : null;
        if (type !== 'transfer') {
          toAccountId = null;
        } else if (toAccountId && !validAccountIds.has(toAccountId)) {
          toAccountId = null;
          uncertain.add('toAccount');
        }

        let categoryId = typeof item.categoryId === 'string' ? item.categoryId : null;
        if (type === 'transfer' || isOwed || isInvestment || isAccount) {
          categoryId = null;
        } else if (categoryId && validCategories.get(categoryId) !== type) {
          categoryId = null;
          uncertain.add('category');
        }

        const personName = isOwed && typeof item.personName === 'string' ? item.personName.trim() : null;
        if (isOwed && !personName) uncertain.add('person');

        const investmentName =
          (isInvestment || type === 'income') && typeof item.investmentName === 'string'
            ? item.investmentName.trim() || null
            : null;
        const investmentKind =
          isInvestment && INVESTMENT_KINDS.includes(String(item.investmentKind))
            ? item.investmentKind
            : null;
        const canHaveBank = isAccount || type === 'buy' || type === 'opening';
        // One without a name is called after its bank.
        const isDeposit = !isAccount && canHaveBank && investmentKind === 'fixed_deposit';
        if (isInvestment && !investmentName && !isDeposit) uncertain.add('investment');
        const words = (value: unknown, applies: boolean) =>
          applies && typeof value === 'string' && !hasForeignNoise(value) ? value.trim().slice(0, 80) || null : null;
        const oneOf = (value: unknown, allowed: string[], applies: boolean) =>
          applies && allowed.includes(String(value)) ? String(value) : null;
        const isoDay = (value: unknown) =>
          isDeposit && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
        const ofDeposit = (value: unknown) =>
          isDeposit && typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
        const plainNumber = (value: unknown) =>
          isInvestment && typeof value === 'number' && Number.isFinite(value) && value > 0
            ? value
            : null;

        const rawQuestion = typeof item.question === 'string' ? item.question.trim() : null;
        let question = rawQuestion || null;
        if (question && hasForeignNoise(question)) {
          question = uncertain.has('amount')
            ? languageHint === 'si'
              ? 'මේ සඳහා කීයක් ගියාද?'
              : 'How much was this entry?'
            : uncertain.has('account')
              ? languageHint === 'si'
                ? type === 'income' || type === 'got'
                  ? 'මේ මුදල ලැබුණේ කුමන ගිණුමටද?'
                  : 'මේක ගෙව්වේ කුමන ගිණුමෙන්ද?'
                : type === 'income' || type === 'got'
                  ? 'Which account received this amount?'
                  : 'Which account did you pay from?'
              : null;
        }

        const rawNote = typeof item.note === 'string' ? item.note.trim() : '';
        const note = hasForeignNoise(rawNote)
          ? rawNote.replace(FOREIGN_NOISE_GLOBAL_RE, '').replace(/\s{2,}/g, ' ').trim()
          : rawNote;

        return {
          ...item,
          type,
          accountId,
          toAccountId,
          categoryId,
          personName,
          investmentName,
          investmentKind,
          units: plainNumber(item.units),
          unitPrice: plainNumber(item.unitPrice),
          institutionName: words(item.institutionName, canHaveBank),
          interestRate: ofDeposit(item.interestRate),
          interestTax: ofDeposit(item.interestTax),
          interestPlan: oneOf(item.interestPlan, INTEREST_PLANS, isDeposit),
          termValue: ofDeposit(item.termValue),
          termUnit: oneOf(item.termUnit, TERM_UNITS, isDeposit),
          installmentMonths:
            type === 'expense' && Number.isInteger(item.installmentMonths) ? item.installmentMonths : null,
          startDate: isoDay(item.startDate),
          maturityDate: isoDay(item.maturityDate),
          newAccountName: words(item.newAccountName, isAccount),
          newAccountType: oneOf(item.newAccountType, ACCOUNT_TYPES, isAccount),
          note,
          uncertainFields: Array.from(uncertain),
          question,
        };
      },
    );

    return reply(200, {
      transcript,
      transactions: sanitizedTransactions,
      ignoredPhrases: Array.isArray(parsed.ignoredPhrases)
        ? parsed.ignoredPhrases.filter((x): x is string => typeof x === 'string')
        : [],
    });
  } catch (error) {
    if (deadline.aborted) {
      return reply(504, { error: 'That took too long. Your note is kept, so please retry, or split it into shorter notes.' });
    }
    const mapped = mapUpstreamError(error);
    return reply(mapped.status, { error: mapped.message });
  }
}
