// On-device snapshots in IndexedDB: a daily copy plus a copy before every risky step
// (app upgrade, restore, import, reset). They survive app updates; they do not survive
// deleting the Home Screen app, so exporting a file to iCloud is still the real backup.
import { STORAGE_KEY, PENDING_PREFIX, todayStr, nowLocal } from "./store.js";

const DB = "duit_snapshots";
const STORE = "snaps";
const KEEP_DAILY = 14;
const KEEP_OTHER = 10;

export const REASON_LABEL = {
  daily: "每日自動",
  upgrade: "更新前",
  dropped: "修復前",
  corrupt: "讀取失敗時",
  restore: "還原前",
  import: "匯入前",
  reset: "清除前",
};

function open() {
  return new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) return reject(new Error("這個瀏覽器不支援自動備份"));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(mode, fn) {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const out = fn(t.objectStore(STORE));
      t.oncomplete = () => resolve(out && "result" in out ? out.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error("aborted"));
    });
  } finally {
    db.close();
  }
}

function countOf(raw) {
  try { const s = JSON.parse(raw); return Array.isArray(s.txs) ? s.txs.length : 0; } catch { return 0; }
}

/** Save a snapshot. raw is the JSON string as stored. */
export async function addSnapshot(raw, reason, at = nowLocal()) {
  const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await tx("readwrite", (s) => s.put({ id, at, reason, count: countOf(raw), raw }));
  await prune();
  return id;
}

/** Newest first, without the data itself. */
export async function listSnapshots() {
  const all = await tx("readonly", (s) => s.getAll());
  return (all || []).map(({ raw, ...meta }) => meta).sort((a, b) => (a.id < b.id ? 1 : -1));
}

export async function getSnapshot(id) {
  return tx("readonly", (s) => s.get(id));
}

async function prune() {
  const list = await listSnapshots();
  const daily = list.filter((x) => x.reason === "daily").slice(KEEP_DAILY);
  const other = list.filter((x) => x.reason !== "daily").slice(KEEP_OTHER);
  const drop = [...daily, ...other];
  if (drop.length) await tx("readwrite", (s) => drop.forEach((x) => s.delete(x.id)));
}

/**
 * Run at start-up: move copies that load() parked in localStorage into IndexedDB,
 * then take today's daily snapshot if there is none yet.
 */
export async function runStartupBackup(storage = globalThis.localStorage) {
  const parked = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k && (k.startsWith(PENDING_PREFIX) || k.startsWith(`${STORAGE_KEY}_corrupt_`))) parked.push(k);
  }
  for (const k of parked) {
    const raw = storage.getItem(k);
    const reason = k.startsWith(PENDING_PREFIX) ? k.slice(PENDING_PREFIX.length).split("_")[0] : "corrupt";
    if (raw) await addSnapshot(raw, REASON_LABEL[reason] ? reason : "corrupt");
    storage.removeItem(k); // only after the copy is safely in IndexedDB
  }
  await dailySnapshot(storage);
}

let dailyRun = null;
export function dailySnapshot(storage = globalThis.localStorage) {
  // One check at a time, so start-up and "app came back" cannot both add today's copy.
  dailyRun = (dailyRun || Promise.resolve()).catch(() => {}).then(() => takeDaily(storage));
  return dailyRun;
}

async function takeDaily(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (!raw) return;
  const list = await listSnapshots();
  if (list.some((x) => x.reason === "daily" && x.at.slice(0, 10) === todayStr())) return;
  await addSnapshot(raw, "daily");
}
