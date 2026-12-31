import type { CurrencyCode } from '../types';
import { CURRENCIES, DEFAULT_CURRENCY } from '../types';
import type { LedgerData } from './ledgerRows';

/**
 * Before accounts existed, the ledger lived in this browser's IndexedDB. This only reads it, so it
 * can be brought into the signed-in ledger. The old copy is never changed or deleted here.
 */
const DB_NAME = 'colombo-ledger-db';
const IMPORTED_KEY = 'colombo-ledger-local-imported';

export interface LocalLedger {
  data: LedgerData;
  currency: CurrencyCode;
}

function openExisting(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    const request = indexedDB.open(DB_NAME);
    // Only runs when there is no such database. Cancel, so that looking doesn't create one.
    request.onupgradeneeded = () => request.transaction?.abort();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

export async function readLocalLedger(): Promise<LocalLedger | null> {
  try {
    if (window.localStorage.getItem(IMPORTED_KEY)) return null;
    const db = await openExisting();
    if (!db) return null;
    const readAll = <T>(store: string): Promise<T[]> =>
      new Promise((resolve, reject) => {
        // The first version had fewer stores.
        if (!db.objectStoreNames.contains(store)) {
          resolve([]);
          return;
        }
        const request = db.transaction(store, 'readonly').objectStore(store).getAll();
        request.onsuccess = () => resolve(request.result as T[]);
        request.onerror = () => reject(request.error);
      });
    const [accounts, categories, transactions, budgets, recurring, goals, settings] =
      await Promise.all([
        readAll<LedgerData['accounts'][number]>('accounts'),
        readAll<LedgerData['categories'][number]>('categories'),
        readAll<LedgerData['transactions'][number]>('transactions'),
        readAll<LedgerData['budgets'][number]>('budgets'),
        readAll<LedgerData['recurring'][number]>('recurring'),
        readAll<LedgerData['goals'][number]>('goals'),
        readAll<{ currency?: string }>('settings'),
      ]);
    db.close();
    if (accounts.length === 0 && transactions.length === 0) return null;
    const currency = settings[0]?.currency;
    return {
      data: {
        institutions: [],
        accounts,
        categories,
        transactions,
        budgets,
        recurring,
        goals,
        people: [],
        investments: [],
        investmentValues: [],
        installmentPlans: [],
      },
      currency: currency && currency in CURRENCIES ? (currency as CurrencyCode) : DEFAULT_CURRENCY,
    };
  } catch {
    return null;
  }
}

/** After this, the old copy is not offered to the next person who signs in on this browser. */
export function markLocalLedgerImported() {
  try {
    window.localStorage.setItem(IMPORTED_KEY, new Date().toISOString());
  } catch {
    // Ignore storage errors in private browsing.
  }
}
