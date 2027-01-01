import { BOARDS, SURVIVAL_BOARD } from '../events/registry.js';
import { getBest, setBest, getGhost, setGhost, getBestTournament, saveBestTournament, addTopMark, forgetTopMarks, getCampaign, getSpecialLevel, getUnposted, setUnposted, kidsMode } from '../core/storage.js';
import { player } from '../athletes/roster.js';
import { changes } from '../tuning/store.js';
import { myEntries, fetchGhost, isSignedIn, submitMark } from './firebase.js';
import { isReplayable } from './ghost.js';
import { isTrace } from './trace.js';
import { CONFIG } from '../config.js';

/**
 * PERSONAL BESTS come from the online boards: your entry on an event's board is
 * your best at it. The phone keeps a copy (core/storage.js) so the game works
 * offline and shows it at once; syncBests() brings that copy in line with the
 * boards whenever you're back at the menu. A board that's been reset (your
 * entry gone) clears your best, your ghost and, for the tournaments, your best
 * tournament.
 *
 * Only marks made with the shipped physics can go on a board, so only those
 * count as a best at all (see counts()).
 *
 * Only signed-in players go on the boards. A guest's bests stay on the phone
 * alone (syncBests leaves them be) until they sign in, when postBests() puts
 * them up.
 */

/** True if this phone plays the shipped physics (no changed tuning). */
const shipped = () => changes().length === 0;

/** True if a run made now can be a personal best: tuning is as shipped, and it's not kids mode. */
export function counts() {
  return shipped() && !kidsMode();
}

/**
 * Puts a mark on your own top list for `board` (an event, or a tournament
 * kind's board), if it counts like a best does and makes the top five: who
 * set it, where (a campaign, Training or live) and when. Returns its place, or 0.
 */
export function recordTopMark(board, mark, live = false) {
  if (!counts() || mark == null || !Number.isFinite(mark)) return 0;
  const who = player(board.id).name;
  const where = live ? 'live' : board.special ? getSpecialLevel() : (getCampaign() ?? 'training'); // special events always have rivals
  return addTopMark(board.id, { mark, at: Date.now(), who, where }, board.lowerIsBetter);
}

// Bumped by every post, so a sync that started before it doesn't undo it.
let posts = 0;
export function posted() {
  posts++;
}

const same = (a, b) => a != null && b != null && Math.abs(a - b) < 1e-9;
const beats = (board, a, b) => (board.lowerIsBetter ? a < b : a > b);

/**
 * A mark the server refused because it doesn't know this version's boards yet
 * (the game updates a minute or so before or after it): it's kept, and
 * syncBests tries it again. Returns true if that's what `err` was.
 */
export function waitToPost(board, mark, err) {
  if (err?.code !== 'bad-board') return false;
  if (same(getBest(board.id), mark)) setUnposted(board.id, mark);
  return true;
}

/** `board`'s saved recording, if it's of this mark and can go up with it. */
function recordingOf(board, mark) {
  const saved = board.tournament ? null : getGhost(board.id);
  if (!saved || !same(saved.mark, mark)) return null;
  return (board.ghosts ? isReplayable(saved, { runner: CONFIG.runner, dip: CONFIG.dip }) : isTrace(saved, board.id, board.traceProps)) ? saved : null;
}

/** Tries a waiting mark again. Resolves true to leave this board be for now: it went up, or still can't. */
async function retryPost(board, entry) {
  const mark = getUnposted(board.id);
  if (mark == null || !shipped()) return false;
  if (!same(getBest(board.id), mark) || (entry && !beats(board, mark, entry.mark))) {
    setUnposted(board.id, null);
    return false;
  }
  try {
    await submitMark(board, mark, recordingOf(board, mark));
  } catch (e) {
    // Still can't be taken (or no answer): it waits. Refused for itself: it doesn't.
    if (!['implausible', 'replay', 'bad-ghost', 'bad-mark', 'old-version'].includes(e?.code)) return true;
    setUnposted(board.id, null);
    return false;
  }
  setUnposted(board.id, null);
  return true;
}

/**
 * Makes your saved bests match your board entries. Resolves true if anything
 * changed. Does nothing (resolves false) offline, before you've an online id,
 * or as a guest (your bests aren't on the boards).
 */
export async function syncBests() {
  if (!isSignedIn()) return false;
  const started = posts;
  // A board the database doesn't let us read yet (a new one, before its rules are
  // published: firestore.rules) fails the whole read: then without the newest.
  const ids = BOARDS.map((b) => b.id);
  const entries = await myEntries(ids).catch(() => myEntries(ids.filter((id) => id !== SURVIVAL_BOARD.id)).catch(() => null));
  if (!entries || posts !== started) return false;
  let changed = false;
  for (const board of BOARDS) {
    if (!entries.has(board.id)) continue; // not read: keep what's here
    const entry = entries.get(board.id);
    const waited = await retryPost(board, entry);
    if (posts !== started) return changed; // a race finished meanwhile: what was read is out of date
    if (waited) continue;
    const mark = entry?.mark ?? null;
    const saved = getBest(board.id);
    if ((saved != null || mark != null) && !same(saved, mark)) {
      setBest(board.id, mark, board.lowerIsBetter);
      changed = true;
    }
    if (board.tournament) {
      // Your best tournament (kept for its ghosts) can't be better than your board entry.
      const best = getBestTournament();
      if (best && (mark == null || beats(board, best.total, mark))) saveBestTournament(null);
      continue;
    }
    if (board.points) continue; // no recordings
    await syncGhost(board, entry);
  }
  return changed;
}

/** Your ghost for an event: the recording on your board entry, else a local one no better than it. */
async function syncGhost(board, entry) {
  const mine = getGhost(board.id);
  if (!entry) {
    if (mine) setGhost(board.id, null);
    return;
  }
  if (mine && same(mine.mark, entry.mark)) return; // already the one
  let online = null;
  if (board.ghosts) online = isReplayable(entry.ghost, { runner: CONFIG.runner, dip: CONFIG.dip }) ? entry.ghost : null;
  else if (entry.traced) online = await fetchGhost(board, entry).catch(() => null);
  if (online && (board.ghosts || isTrace(online, board.id, board.traceProps))) setGhost(board.id, online);
  else if (mine && beats(board, mine.mark, entry.mark)) setGhost(board.id, null); // better than your best: not a real one
}

/**
 * Forgets your saved bests, ghosts and best tournament: they belonged to the
 * player you were (you signed out, or signed in as someone else). The next
 * syncBests() fills them in again for the player you are now.
 */
export function forgetBests() {
  for (const board of BOARDS) {
    setBest(board.id, null);
    setGhost(board.id, null);
    setUnposted(board.id, null);
  }
  saveBestTournament(null);
  forgetTopMarks();
}

/**
 * Puts your saved bests on the boards (with their ghosts, where the saved
 * ghost is of that mark): what you did as a guest, now that you've signed in.
 * A board only takes a mark that beats your entry there. Resolves to how many
 * boards took one.
 */
export async function postBests() {
  if (!shipped()) return 0;
  posted();
  let n = 0;
  for (const board of BOARDS) {
    const mark = getBest(board.id);
    if (!board.online || mark == null) continue;
    const ghost = recordingOf(board, mark);
    if (board.ghosts && !ghost) continue; // the 100m goes up with its run or not at all
    const r = await submitMark(board, mark, ghost).catch((e) => (console.warn('best not posted', board.id, e), waitToPost(board, mark, e), null));
    if (r?.improved) n++;
  }
  return n;
}
