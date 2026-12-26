// Phones posting to the server, whole: the game's own posting code (src/online)
// talking to the server's own (src/api.js), every request answered from memory.
// Anything else a phone asks for fails: nothing reaches the network. The two
// sides can come from different versions of the game (`client`, `server`: a
// checkout's root). Not a test file itself.
import assert from 'node:assert/strict';
import { env, fakeGoogle, PROJECT } from './fakeGoogle.mjs';

const HERE = new URL('../../', import.meta.url).href;
const LIVE = 'https://track-royale-live.trackroyale.workers.dev/api/';
const REST = /^https:\/\/firestore\.googleapis\.com\/v1\/projects\/[^/]+\/databases\/\(default\)\/documents(.*)$/;
export const strays = []; // requests nothing here answers

/** The server and its (fake) database. `handle` stands in for the server's answers to /api/mark (an old one's). */
export async function makeServer({ root = HERE, readable = null, handle = null } = {}) {
  const { handleApi } = await import(`${root}server/src/api.js`);
  const admin = await import(`${root}server/src/firestoreAdmin.js`);
  admin.resetToken();
  const g = fakeGoogle();
  const o = { fetcher: g.fetcher };
  const deps = {
    verify: async (t) => (/^dev:/.test(t) ? { uid: t.split(':')[1], provider: 'google.com' } : null),
    change: () => {},
    getDocs: (e, paths) => admin.getDocs(e, paths, o),
    setDocs: (e, docs) => admin.setDocs(e, docs, o),
    athlete: { read: (e, uid) => admin.readAthlete(e, uid, o) },
    audit: { fetcher: g.fetcher },
  };
  const s = {
    readable, // boards its rules let phones read (null: all)
    refusals: [],
    set: (path, data) => admin.setDocs(env, [{ path, data }], o),
    read: async (path) => (await admin.getDocs(env, [path], o))[0],
    paths: () => [...g.docs.keys()].map((k) => k.split('/documents/')[1]).sort(),
    async answer(url, init = {}) {
      if (url.startsWith(LIVE)) {
        const path = url.slice(LIVE.length);
        const body = JSON.parse(init.body);
        const res = (handle && path === 'mark' && handle(body)) || (await handleApi(new Request(url, init), env, path, deps));
        if (!res.ok) s.refusals.push((await res.clone().json()).error);
        return res;
      }
      const at = REST.exec(url)?.[1].split('?')[0];
      if (at == null) return null;
      const name = (p) => `projects/${PROJECT}/databases/(default)/documents/${p}`;
      const allowed = (p) => !s.readable || !/^(leaderboards|ghosts)\//.test(p) || s.readable.includes(p.split('/')[1]);
      if (at === ':batchGet') {
        const paths = JSON.parse(init.body).documents.map((d) => d.split('/documents/')[1]);
        if (!paths.every(allowed)) return Response.json({}, { status: 403 });
        return Response.json(paths.map((p) => (g.docs.has(name(p)) ? { found: { name: name(p), fields: g.docs.get(name(p)) } } : { missing: name(p) })));
      }
      if (!allowed(at.slice(1))) return Response.json({}, { status: 403 });
      if (at.endsWith(':runAggregationQuery')) return Response.json([{ result: { aggregateFields: { n: { integerValue: '0' } } } }]);
      const doc = g.docs.get(name(at.slice(1)));
      return doc ? Response.json({ name: name(at.slice(1)), fields: doc }) : Response.json({}, { status: 404 });
    },
  };
  await s.set('users/u1', { name: 'Kai', key: 'kai' });
  return s;
}

/** A signed-in phone running the game from `root`. phone.server: who answers it now. */
export async function makePhone(server, { root = HERE } = {}) {
  const kept = new Map([['trackroyale.signedin', '1'], ['trackroyale.uid', 'u1']]);
  const phone = { server, kept, posts: [] };
  phone.use = () => {
    globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
    globalThis.fetch = async (url, init) => {
      if (String(url).endsWith('/api/mark')) phone.posts.push(JSON.parse(init.body));
      const res = await phone.server.answer(String(url), init);
      if (res) return res;
      strays.push(String(url));
      return assert.fail(`the real network was asked for ${url}`);
    };
  };
  phone.use();
  await import(`${root}test/helpers/rig.mjs`); // the browser's globals, and the scenes' import order
  globalThis.location = { search: '?devuid=u1:Kai', hostname: 'localhost', pathname: '/' };
  const [store, bests, post, reg, trace, progress] = await Promise.all(['src/core/storage.js', 'src/online/bests.js', 'src/online/post.js', 'src/events/registry.js', 'src/online/trace.js', 'src/online/progress.js'].map((f) => import(root + f)));
  phone.store = store;
  const board = (id) => reg.EVENTS.find((e) => e.id === id);
  /** A race just finished: saved on the phone and posted, as the results screen does. Resolves to the last line it shows. */
  phone.finish = async (id, mark) => {
    phone.use();
    const ev = board(id);
    const ghost = { v: 1, kind: 'trace', ev: id, mark, athlete: null, props: ev.traceProps, f: Array(trace.HEAD + ev.traceProps).fill(1) };
    store.submitBest(id, mark, ev.lowerIsBetter);
    bests.recordTopMark(ev, mark);
    store.saveGhostIfBetter(ev, ghost);
    let said = null;
    const n = phone.posts.length;
    await new Promise((done) => {
      post.postMark(ev, mark, ghost, (text) => {
        said = text;
        if (!/^Posting/.test(text)) done();
      });
    });
    assert.equal(phone.posts.length, n + 1, 'it posted');
    return said;
  };
  /** Back at the menu. */
  phone.menu = () => (phone.use(), bests.syncBests());
  phone.syncProgress = () => (phone.use(), progress.syncProgress());
  return phone;
}
