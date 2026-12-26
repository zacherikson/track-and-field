/**
 * WHERE EACH BOARD IS KEPT. A board's marks (online, on this phone and in your
 * account's progress) and its ghosts are saved under its id, until its event's
 * physics change so much that old marks don't compare: then it moves to a new
 * key here and starts empty everywhere. The old marks stay where they were,
 * unread. Shared by the game and the meet server; firestore.rules lists the keys.
 */
const KEYS = {
  sprint100: 'sprint100v2', // 1.24.0: the original's running model
  polevault: 'polevaultv3', // the original's vault, rounding and all: about 5% lower than 1.25.0's (v2)
  hurdles110: 'hurdles110v2', // the original's hurdles: its running, rules and 120 m course
  longjump: 'longjumpv2', // the original's long jump: about 5% shorter, and short without the stretch
  javelin: 'javelinv2', // the original's javelin: it flies, and speed counts for more
};

export const boardKey = (id) => (Object.hasOwn(KEYS, id) ? KEYS[id] : id);
/** The board id kept under `key`. */
export const boardOf = (key) => Object.keys(KEYS).find((id) => KEYS[id] === key) ?? key;

/**
 * THE NAME A PHONE POSTS A MARK UNDER, so a phone left open on an old version
 * can't put old-rules marks on a restarted board. Up to 1.25.0 phones sent the
 * event's id alone, meaning the boards as they were then (BY_ID). A board
 * restarted since is posted to by its key: an old phone doesn't know it (its
 * plain id is refused, 'old-version'), and an old server doesn't either (it
 * refuses a new phone's mark, 'bad-board', rather than file it on the old
 * board). Never add to BY_ID.
 */
const BY_ID = { sprint100: 'sprint100v2', polevault: 'polevaultv2' };

export const postName = (id) => {
  const key = boardKey(id);
  return (Object.hasOwn(BY_ID, id) ? BY_ID[id] : id) === key ? id : key;
};
/** What a posted name means: { id, old }, `old` when it's a phone from before that board restarted. */
export const readPostName = (name) => {
  if (typeof name !== 'string') return { id: null, old: false };
  if (postName(name) !== name) return { id: name, old: true }; // the plain id of a board posted to by its key
  const id = boardOf(name);
  return postName(id) === name ? { id, old: false } : { id: null, old: false };
};
