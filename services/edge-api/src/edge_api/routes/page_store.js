(() => {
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
  const look = () => (looks++, looking = (looking || Promise.resolve()).catch(() => {}).then(async () => {
    let got = await ask({ op: "list", since: rev });
    if (me && me.id !== got.me.id) {
      rev = undefined;
      items = [];
      got = await ask({ op: "list" });
    }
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

  const save = async (key, value, mine) => {
    const json = JSON.stringify(value);
    if (value !== null && value !== undefined && (json === undefined || json === "null")) throw new Error("This value can't be saved.");
    await ask({ op: "save", key, value: json === undefined ? null : JSON.parse(json), mine });
    await look().catch(() => {});
  };
  const store = (mine) => ({
    list: () => look().then(() => pick(mine)),
    save: (key, value) => save(key, value, mine),
    remove: (key) => save(key, null, mine),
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
