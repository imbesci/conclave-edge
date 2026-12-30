(() => {
  // conclave.store: what people save on this page. The app around the frame does the work (usePageStore.ts).
  const LOOK_AGAIN_MS = 3000;
  const waiting = new Map();
  const watching = new Set();
  let asked = 0, rev, items = [], me, timer, looking, looks = 0;

  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data || !waiting.has(e.data.conclave)) return;
    const { resolve, reject } = waiting.get(e.data.conclave);
    waiting.delete(e.data.conclave);
    if ("error" in e.data) reject(new Error(e.data.error));
    else resolve(e.data.ok);
  });
  const ask = (what) =>
    new Promise((resolve, reject) => {
      const conclave = ++asked;
      waiting.set(conclave, { resolve, reject });
      // The frame is only ever shown by the app, and what it posts goes nowhere else.
      parent.postMessage({ ...what, conclave }, "*");
    });

  const pick = (mine) => structuredClone(items.filter((i) => i.mine === mine));
  const tell = (w) => {
    try {
      w.fn(pick(w.mine));
    } catch (err) {
      console.error(err);
    }
  };
  // One look at a time. One asked for meanwhile comes after it, so that it sees what was just saved.
  const look = () => (looks++, looking = (looking || Promise.resolve()).catch(() => {}).then(async () => {
    const got = await ask({ op: "list", since: rev });
    me = got.me;
    if (!got.items) return;
    rev = got.rev;
    items = got.items;
    watching.forEach(tell);
  }).finally(() => looks--));
  const keepLooking = () => {
    clearInterval(timer);
    if (watching.size) timer = setInterval(() => document.hidden || looks || look().catch(() => {}), LOOK_AGAIN_MS);
  };
  addEventListener("visibilitychange", () => document.hidden || !watching.size || look().catch(() => {}));

  const store = (mine) => ({
    list: () => look().then(() => pick(mine)),
    save: (key, value) => ask({ op: "save", key, value: value === undefined ? null : JSON.parse(JSON.stringify(value)), mine }).then(look).then(() => {}),
    remove: (key) => ask({ op: "save", key, value: null, mine }).then(look).then(() => {}),
    watch: (fn) => {
      const w = { fn, mine };
      const known = rev !== undefined;
      watching.add(w);
      if (known) tell(w);
      look().catch((err) => console.error(err));
      keepLooking();
      return () => (watching.delete(w), keepLooking());
    },
  });
  window.conclave = Object.freeze({
    store: Object.freeze({ ...store(false), mine: Object.freeze(store(true)) }),
    me: () => (me ? Promise.resolve(me) : look().then(() => me)),
  });
})();
