// Guards the user's data across app updates. If a change makes one of these fail,
// write a migration in store.js migrate() instead of editing the fixture.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as S from "../public/store.js";

const FIXTURE = fs.readFileSync(new URL("./fixtures/v1-state.json", import.meta.url), "utf8");

// Everything in the old data is still there unchanged. New fields added with defaults are fine.
function assertKeeps(actual, original) {
  for (const k of ["version", "wallets", "categories", "txs", "debts", "merchantMap"]) assert.deepEqual(actual[k], original[k], k);
  for (const [k, v] of Object.entries(original.settings)) assert.deepEqual(actual.settings[k], v, "settings." + k);
}

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    key: (i) => [...m.keys()][i] ?? null,
    get length() { return m.size; },
    keys: () => [...m.keys()],
  };
}

test("data saved by v1 loads back with nothing lost", () => {
  const st = memStorage({ [S.STORAGE_KEY]: FIXTURE });
  const state = S.load(st);
  const original = JSON.parse(FIXTURE);
  assert.equal(state.dropped, 0);
  assert.equal(S.loadEvent, null);
  assert.equal(S.readOnly, false);
  assertKeeps(JSON.parse(JSON.stringify(state)), original);
  // balances and debt maths read the same as before
  assert.equal(S.walletBalance(state, "tng"), 15000 - 1250 + 5000);
  assert.equal(S.debtRemaining(state, state.debts.find((d) => d.id === "d1")), 540000 - 135000 - 45000);
});

test("load + save round trip is stable", () => {
  const st = memStorage({ [S.STORAGE_KEY]: FIXTURE });
  S.save(S.load(st), st);
  assertKeeps(JSON.parse(st.getItem(S.STORAGE_KEY)), JSON.parse(FIXTURE));
});

test("older data is copied aside before it is upgraded", () => {
  const old = JSON.parse(FIXTURE);
  delete old.version; // data from before versions existed
  const raw = JSON.stringify(old);
  const st = memStorage({ [S.STORAGE_KEY]: raw });
  const state = S.load(st);
  assert.equal(S.loadEvent, "upgrade");
  assert.equal(state.txs.length, old.txs.length);
  const parked = st.keys().filter((k) => k.startsWith(S.PENDING_PREFIX + "upgrade_"));
  assert.equal(parked.length, 1);
  assert.equal(st.getItem(parked[0]), raw);
});

test("data from a newer app version is read-only, never overwritten", () => {
  const newer = { ...JSON.parse(FIXTURE), version: S.SCHEMA + 1, futureField: { keep: true } };
  const raw = JSON.stringify(newer);
  const st = memStorage({ [S.STORAGE_KEY]: raw });
  const state = S.load(st);
  assert.equal(S.readOnly, true);
  assert.equal(S.loadEvent, "newer");
  assert.equal(state.txs.length, newer.txs.length);
  assert.throws(() => S.save(state, st));
  assert.equal(st.getItem(S.STORAGE_KEY), raw);
  S.clearReadOnly();
});

test("records the app can no longer read are kept in a copy", () => {
  const bad = JSON.parse(FIXTURE);
  bad.txs.push({ id: "bad one!", type: "expense", amount: 100, date: "2026-12-01T10:00" });
  const raw = JSON.stringify(bad);
  const st = memStorage({ [S.STORAGE_KEY]: raw });
  const state = S.load(st);
  assert.equal(state.dropped, 1);
  assert.equal(S.loadEvent, "dropped");
  assert.equal(st.getItem(st.keys().find((k) => k.startsWith(S.PENDING_PREFIX + "dropped_"))), raw);
});

test("unreadable storage is copied aside, not overwritten", () => {
  const st = memStorage({ [S.STORAGE_KEY]: "{not json" });
  const state = S.load(st);
  assert.equal(S.loadEvent, "corrupt");
  assert.equal(state.txs.length, 0);
  assert.equal(st.getItem(st.keys().find((k) => k.startsWith(S.PENDING_PREFIX + "corrupt_"))), "{not json");
});

test("upgrade is written back once, so the next start does not copy again", () => {
  const old = JSON.parse(FIXTURE);
  delete old.version;
  const st = memStorage({ [S.STORAGE_KEY]: JSON.stringify(old) });
  S.load(st);
  assert.equal(JSON.parse(st.getItem(S.STORAGE_KEY)).version, S.SCHEMA);
  S.load(st);
  assert.equal(S.loadEvent, null);
  assert.equal(st.keys().filter((k) => k.startsWith(S.PENDING_PREFIX)).length, 1);
});
