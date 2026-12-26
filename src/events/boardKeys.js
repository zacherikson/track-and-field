/**
 * WHERE EACH BOARD IS KEPT. A board's marks (online, on this phone and in your
 * account's progress) and its ghosts are saved under its id, until its event's
 * physics change so much that old marks don't compare: then it moves to a new
 * key here and starts empty everywhere. The old marks stay where they were,
 * unread. Shared by the game and the meet server; firestore.rules lists the keys.
 */
const KEYS = {
  sprint100: 'sprint100v2', // 1.24.0: the original's running model
  polevault: 'polevaultv2', // 1.25.0: the original's heights
};

export const boardKey = (id) => (Object.hasOwn(KEYS, id) ? KEYS[id] : id);
/** The board id kept under `key`. */
export const boardOf = (key) => Object.keys(KEYS).find((id) => KEYS[id] === key) ?? key;
