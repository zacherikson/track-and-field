/**
 * KEEPING UP TO DATE. GitHub Pages lets a phone reuse its saved copy of the
 * page for 10 minutes without asking, even if you close the app, and the page
 * names the release it runs (v/<commit>/src/main.js, .github/workflows). So
 * the game itself asks for the page fresh as it opens, and as you come back to
 * it on the home screen: if that names another release, it reloads into it.
 */

/** The game's main script as `html` (index.html) names it, or null. */
export function releaseIn(html) {
  return /<script[^>]*\ssrc="([^"]*src\/main\.js)"/.exec(html ?? '')?.[1] ?? null;
}

/** The release this page is running. */
const running = () => document.querySelector('script[type="module"][src$="src/main.js"]')?.getAttribute('src') ?? null;

const KEY = 'tr-updated-to'; // the release last reloaded for: never twice, so it can't go round and round

/** The newer release there is to load, or null: up to date, offline, or already tried. */
export async function newerRelease() {
  try {
    const res = await fetch(location.pathname, { cache: 'no-store' });
    const latest = res.ok ? releaseIn(await res.text()) : null;
    const mine = running();
    return latest && mine && latest !== mine && sessionStorage.getItem(KEY) !== latest ? latest : null;
  } catch {
    return null;
  }
}

/** Reloads into `release`, replacing the phone's saved copy of the page first. */
export async function updateTo(release) {
  try {
    sessionStorage.setItem(KEY, release);
  } catch {
    return; // nowhere to note it: better old than reloading for ever
  }
  await fetch(location.href, { cache: 'reload' }).catch(() => {});
  location.reload();
}

/** Coming back to the app: update if there's a newer release, but only while `idle()` (never mid-event). */
export function updateOnReturn(idle) {
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !idle()) return;
    const release = await newerRelease();
    if (release && idle()) updateTo(release);
  });
}
