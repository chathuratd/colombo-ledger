import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';

const KEY = 'colombo-ledger-theme';

/** Each test gets the file afresh, as after a reload. */
let copy = 0;
async function reload(saved: Record<string, string>, works = true) {
  const localStorage = {
    getItem: (key: string) => {
      if (!works) throw new Error('not allowed');
      return saved[key] ?? null;
    },
    setItem: (key: string, value: string) => {
      if (!works) throw new Error('not allowed');
      saved[key] = value;
    },
    removeItem: (key: string) => void delete saved[key],
  };
  Object.assign(globalThis, { window: { localStorage } });
  return (await import(`./theme.ts?${++copy}`)) as typeof import('./theme');
}

describe('Light, dark or automatic', () => {
  afterEach(() => void Reflect.deleteProperty(globalThis, 'window'));

  it('is automatic until something is chosen on this device', async () => {
    assert.equal((await reload({})).readTheme(), 'auto');
    assert.equal((await reload({ [KEY]: 'dark' })).readTheme(), 'dark');
    assert.equal((await reload({ [KEY]: 'purple' })).readTheme(), 'auto');
  });

  it('remembers a choice, and forgets it for automatic', async () => {
    const saved: Record<string, string> = {};
    (await reload(saved)).saveTheme('light');
    assert.equal((await reload(saved)).readTheme(), 'light');
    // index.html takes nothing saved to mean automatic.
    (await reload(saved)).saveTheme('auto');
    assert.deepEqual(saved, {});
  });

  it('keeps the choice while the app is open when the browser allows no storage', async () => {
    const theme = await reload({}, false);
    assert.equal(theme.readTheme(), 'auto');
    theme.saveTheme('dark');
    assert.equal(theme.readTheme(), 'dark');
  });
});
