// The self-update check (core/update.js): reload once for a newer release, and only then.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { releaseIn, newerRelease, updateTo } from '../src/core/update.js';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const release = (v) => page.replace('src="src/main.js"', `src="${v}/src/main.js"`); // as the deploy does

/** A phone running release `mine`, with the site at `latest` (null: offline). */
function phone(mine, latest) {
  const kept = {};
  const calls = { reloads: 0, fetches: [] };
  globalThis.document = { querySelector: () => ({ getAttribute: () => `${mine}/src/main.js` }) };
  globalThis.sessionStorage = { getItem: (k) => kept[k] ?? null, setItem: (k, v) => (kept[k] = v) };
  globalThis.location = { pathname: '/', href: 'https://x/', reload: () => calls.reloads++ };
  globalThis.fetch = async (url, o) => {
    calls.fetches.push(o.cache);
    if (!latest) throw new Error('offline');
    return { ok: true, text: async () => release(latest) };
  };
  return calls;
}

test('the page names its release, local and deployed', () => {
  assert.equal(releaseIn(page), 'src/main.js');
  assert.equal(releaseIn(release('v/abcd1234')), 'v/abcd1234/src/main.js');
  assert.equal(releaseIn('<h1>Not found</h1>'), null);
});

test('a newer release is loaded once, past the saved page; never in a loop', async () => {
  const calls = phone('v/old', 'v/new');
  const r = await newerRelease();
  assert.equal(r, 'v/new/src/main.js');
  await updateTo(r);
  assert.equal(calls.reloads, 1);
  assert.deepEqual(calls.fetches, ['no-store', 'reload']);
  assert.equal(await newerRelease(), null); // still the old one after the reload: don't try again
});

test('up to date or offline: nothing happens', async () => {
  phone('v/new', 'v/new');
  assert.equal(await newerRelease(), null);
  phone('v/old', null);
  assert.equal(await newerRelease(), null);
});
