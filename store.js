// Data layer. All money is integer cents. Dates are local "YYYY-MM-DDTHH:mm".
import { DEFAULT_WALLET_KEYWORDS, DEFAULT_CATEGORY_KEYWORDS } from "./parser.js";

// NEVER change STORAGE_KEY: existing phones keep their data under it.
export const STORAGE_KEY = "duit_v1";
// Bump SCHEMA only together with a migration step in migrate() and a fixture test (test/fixtures).
export const SCHEMA = 1;
// Copies kept before anything risky happens; app.js moves them into the snapshot store (IndexedDB).
export const PENDING_PREFIX = `${STORAGE_KEY}_snap_`;

export const WALLET_TYPES = {
  ewallet: "電子錢包",
  bank: "銀行",
  cash: "現金",
  credit: "信用 / PayLater",
  other: "其他",
};

export const COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647", "#0f4a96", "#555555"];

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function pad(n) { return String(n).padStart(2, "0"); }

export function nowLocal(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function todayStr(d = new Date()) { return nowLocal(d).slice(0, 10); }

export function monthKey(d = new Date()) { return nowLocal(d).slice(0, 7); }

export function shiftMonth(key, delta) {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

// Same day-of-month `n` months later, clamped to the month's last day (31 Jan + 1 = 28/29 Feb).
export function addMonths(dateStr, n) {
  const [y, m, d] = dateStr.slice(0, 10).split("-").map(Number);
  const first = new Date(y, m - 1 + n, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return `${first.getFullYear()}-${pad(first.getMonth() + 1)}-${pad(Math.min(d, last))}`;
}

export function defaultState() {
  const w = (id, name, type, color, keywords) => ({ id, name, type, color, opening: 0, keywords, archived: false });
  const c = (id, name, emoji, kind = "expense") => ({ id, name, emoji, kind, keywords: DEFAULT_CATEGORY_KEYWORDS[id] || [] });
  return {
    version: SCHEMA,
    wallets: [
      w("tng", "TNG eWallet", "ewallet", COLORS[0], DEFAULT_WALLET_KEYWORDS.tng),
      w("shopeepay", "ShopeePay", "ewallet", COLORS[1], DEFAULT_WALLET_KEYWORDS.shopeepay),
      w("spaylater", "SPayLater", "credit", COLORS[7], DEFAULT_WALLET_KEYWORDS.spaylater),
      w("grabpay", "GrabPay", "ewallet", COLORS[5], DEFAULT_WALLET_KEYWORDS.grabpay),
      w("bank", "銀行戶口", "bank", COLORS[8], DEFAULT_WALLET_KEYWORDS.bank),
      w("card", "信用卡", "credit", COLORS[6], DEFAULT_WALLET_KEYWORDS.card),
      w("cash", "現金", "cash", COLORS[2], []),
    ],
    categories: [
      c("food", "餐飲", "🍽️"),
      c("drinks", "飲料", "🧋"),
      c("grocery", "日用雜貨", "🛒"),
      c("transport", "交通", "🚗"),
      c("shopping", "購物", "🛍️"),
      c("bills", "帳單", "💡"),
      c("fun", "娛樂", "🎮"),
      c("health", "醫療", "💊"),
      c("installment", "分期還款", "📆"),
      c("people", "轉給別人", "👤"),
      c("other", "其他", "📦"),
      c("salary", "薪水", "💼", "income"),
      c("received", "收款", "💰", "income"),
      c("refund", "退款", "↩️", "income"),
      c("other_in", "其他收入", "✨", "income"),
    ],
    // tx: {id, type:'expense'|'income'|'transfer'|'repay'|'adjust', amount(cents, >0 except adjust),
    //      walletId, toWalletId, categoryId, debtId, merchant, note, date, source:'manual'|'scan'}
    txs: [],
    // debt: {id, name, lender, total, periods, perPeriod, firstDue, paidBefore, countAs:'repayment'|'purchase',
    //        categoryId, note, createdAt}
    debts: [],
    merchantMap: {},
    settings: { token: "", apiBase: "", autoAccept: false },
  };
}

export let lastLoadError = null;
// Data written by a newer app version than this one: show it, never save over it.
export let readOnly = false;
// What load() had to protect: null | "upgrade" | "dropped" | "corrupt" | "newer"
export let loadEvent = null;

function keepCopy(storage, reason, raw) {
  try { storage.setItem(`${PENDING_PREFIX}${reason}_${Date.now()}`, raw); return true; } catch { return false; /* storage full */ }
}

export function load(storage = globalThis.localStorage) {
  let raw = null;
  lastLoadError = null; readOnly = false; loadEvent = null;
  try {
    raw = storage && storage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    const stored = Number(parsed && parsed.version) || 0;
    if (stored > SCHEMA) {
      // An older cached copy of the app opened newer data (e.g. offline right after an update).
      readOnly = true; loadEvent = "newer";
      return migrate(parsed);
    }
    const state = migrate(parsed);
    if (stored < SCHEMA) {
      loadEvent = "upgrade";
      // Write the upgraded format only once the old copy is safely kept.
      if (keepCopy(storage, "upgrade", raw)) { try { storage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* keep old */ } }
    }
    else if (state.dropped) { loadEvent = "dropped"; keepCopy(storage, "dropped", raw); }
    return state;
  } catch (e) {
    console.error("load failed", e);
    lastLoadError = String(e.message || e);
    loadEvent = "corrupt";
    // Keep the unreadable copy so the next save does not destroy it.
    if (raw) keepCopy(storage, "corrupt", raw);
    return defaultState();
  }
}

const ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const TX_TYPES = ["expense", "income", "transfer", "repay", "adjust"];
const isId = (x) => typeof x === "string" && ID_RE.test(x);
const optId = (x) => (isId(x) ? x : null);
const int = (x) => Number.isSafeInteger(x);
const str = (x, max) => (typeof x === "string" ? x.slice(0, max) : "");
const words = (a) => (Array.isArray(a) ? a.filter((k) => typeof k === "string" && k.trim()).slice(0, 100).map((k) => k.slice(0, 40).toLowerCase()) : []);

function cleanWallet(w) {
  if (!w || !isId(w.id) || !str(w.name, 60).trim()) return null;
  return {
    id: w.id, name: str(w.name, 60).trim(),
    type: Object.hasOwn(WALLET_TYPES, w.type) ? w.type : "other",
    color: /^#[0-9a-f]{6}$/i.test(w.color) ? w.color : COLORS[0],
    opening: int(w.opening) ? w.opening : 0, keywords: words(w.keywords), archived: !!w.archived,
  };
}
function cleanCategory(c) {
  if (!c || !isId(c.id) || !str(c.name, 30).trim()) return null;
  return { id: c.id, name: str(c.name, 30).trim(), emoji: str(c.emoji, 8) || "🏷️", kind: c.kind === "income" ? "income" : "expense", keywords: words(c.keywords) };
}
function cleanTx(t) {
  if (!t || !isId(t.id) || !TX_TYPES.includes(t.type) || !int(t.amount) || typeof t.date !== "string" || !DATE_RE.test(t.date)) return null;
  if (t.type === "adjust" ? t.amount === 0 : t.amount <= 0) return null;
  const out = {
    id: t.id, type: t.type, amount: t.amount, walletId: optId(t.walletId), toWalletId: optId(t.toWalletId),
    categoryId: optId(t.categoryId), debtId: optId(t.debtId), merchant: str(t.merchant, 80), note: str(t.note, 200),
    date: t.date, source: t.source === "scan" ? "scan" : "manual",
  };
  if (isId(t.inboxId)) out.inboxId = t.inboxId;
  // Repayment beyond the current instalment: "spread" lowers every later instalment; absent = goes to the next one.
  if (t.type === "repay" && t.extra === "spread") out.extra = "spread";
  if (t.type === "transfer" && (!out.walletId || !out.toWalletId)) return null;
  if (t.type === "repay" && !out.debtId) return null;
  return out;
}
// What was paid for each instalment before tracking started: [{i, amount, extra?}].
function cleanHistory(h, periods) {
  if (!Array.isArray(h)) return null;
  const n = periods || 1;
  const seen = new Set();
  const out = [];
  for (const e of h.slice(0, 120)) {
    if (!e || !int(e.i) || e.i < 0 || e.i >= n || seen.has(e.i) || !int(e.amount) || e.amount <= 0) continue;
    seen.add(e.i);
    out.push(e.extra === "spread" ? { i: e.i, amount: e.amount, extra: "spread" } : { i: e.i, amount: e.amount });
  }
  return out.length ? out.sort((a, b) => a.i - b.i) : null;
}

function cleanDebt(d) {
  if (!d || !isId(d.id) || !str(d.name, 60).trim() || !int(d.total) || d.total <= 0) return null;
  const periods = int(d.periods) && d.periods >= 0 && d.periods <= 120 ? d.periods : 0;
  const perPeriod = int(d.perPeriod) && d.perPeriod > 0 ? d.perPeriod : periods ? Math.ceil(d.total / periods) : d.total;
  const history = cleanHistory(d.history, periods);
  const out = {
    id: d.id, name: str(d.name, 60).trim(), lender: str(d.lender, 40), total: d.total, periods,
    perPeriod: periods && perPeriod * (periods - 1) >= d.total ? Math.ceil(d.total / periods) : perPeriod,
    firstDue: typeof d.firstDue === "string" && DAY_RE.test(d.firstDue) ? d.firstDue : "",
    paidBefore: int(d.paidBefore) && d.paidBefore > 0 ? Math.min(d.paidBefore, d.total) : 0,
    countAs: d.countAs === "purchase" ? "purchase" : "repayment",
    categoryId: optId(d.categoryId) || "installment", note: str(d.note, 200), createdAt: str(d.createdAt, 20),
  };
  if (history) {
    out.history = history;
    out.paidBefore = Math.min(d.total, history.reduce((a, e) => a + e.amount, 0)); // keep the total in step
  }
  return out;
}
const cleanList = (a, fn) => {
  if (!Array.isArray(a)) return { list: [], dropped: 0 };
  const seen = new Set(), list = [];
  for (const x of a) {
    const c = fn(x);
    if (c && !seen.has(c.id)) { seen.add(c.id); list.push(c); }
  }
  return { list, dropped: a.length - list.length };
};

/** Validates and repairs stored or imported data. Invalid records are dropped, never rendered. */
export function migrate(s) {
  const base = defaultState();
  if (!s || typeof s !== "object") return base;
  const wallets = cleanList(s.wallets, cleanWallet);
  const categories = cleanList(s.categories, cleanCategory);
  const txs = cleanList(s.txs, cleanTx);
  const debts = cleanList(s.debts, cleanDebt);
  const merchantMap = {};
  if (s.merchantMap && typeof s.merchantMap === "object") {
    for (const [k, v] of Object.entries(s.merchantMap)) if (isId(v) && k.length <= 80) merchantMap[k] = v;
  }
  const st = s.settings || {};
  const state = {
    version: SCHEMA,
    wallets: wallets.list.length ? wallets.list : base.wallets,
    categories: categories.list.some((c) => c.kind === "expense") && categories.list.some((c) => c.kind === "income") ? categories.list : base.categories,
    txs: txs.list,
    debts: debts.list,
    merchantMap,
    settings: { token: str(st.token, 100), apiBase: /^https:\/\/[^\s<>"']+$/.test(st.apiBase || "") ? str(st.apiBase, 200) : "", autoAccept: !!st.autoAccept, lastBackup: str(st.lastBackup, 20), hideAmounts: !!st.hideAmounts },
  };
  Object.defineProperty(state, "dropped", { value: wallets.dropped + categories.dropped + txs.dropped + debts.dropped, enumerable: false });
  return state;
}

export function save(state, storage = globalThis.localStorage) {
  if (readOnly) throw new Error("這份資料是新版 app 存的，請連上網路重新打開 Duit 更新後再改");
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}

// Lets the user leave read-only mode on purpose (after an update failed to load).
export function clearReadOnly() { readOnly = false; }

/** Short summary for snapshot lists. */
export function summarize(state) {
  return { txs: state.txs.length, wallets: state.wallets.length, debts: state.debts.length };
}

// ---------- wallets ----------

export function walletBalance(state, walletId) {
  const w = state.wallets.find((x) => x.id === walletId);
  let bal = w ? w.opening || 0 : 0;
  for (const t of state.txs) {
    if (t.type === "income" && t.walletId === walletId) bal += t.amount;
    else if ((t.type === "expense" || t.type === "repay") && t.walletId === walletId) bal -= t.amount;
    else if (t.type === "transfer") {
      if (t.walletId === walletId) bal -= t.amount;
      if (t.toWalletId === walletId) bal += t.amount;
    } else if (t.type === "adjust" && t.walletId === walletId) bal += t.amount;
  }
  return bal;
}

export function totals(state) {
  let assets = 0, creditOwed = 0;
  // Hidden wallets still count: hiding a card does not make its debt go away.
  for (const w of state.wallets) {
    const b = walletBalance(state, w.id);
    if (b >= 0) assets += b; else creditOwed += -b;
  }
  const debtOwed = state.debts.reduce((s, d) => s + debtRemaining(state, d), 0);
  return { assets, creditOwed, debtOwed, owed: creditOwed + debtOwed, net: assets - creditOwed - debtOwed };
}

// ---------- debts / installments ----------

export function debtPaid(state, d) {
  return (d.paidBefore || 0) + state.txs.filter((t) => t.type === "repay" && t.debtId === d.id).reduce((s, t) => s + t.amount, 0);
}

export function debtRemaining(state, d) {
  return Math.max(0, d.total - debtPaid(state, d));
}

// Amount due for period i (0-based). The last period absorbs rounding.
export function periodAmount(d, i) {
  if (!d.periods) return d.total;
  if (i === d.periods - 1) return d.total - d.perPeriod * (d.periods - 1);
  return d.perPeriod;
}

// Fill instalments in order with `a` cents; returns what is left over.
function fillInOrder(rows, a) {
  for (const r of rows) {
    if (a <= 0) break;
    const take = Math.min(r.amount - r.paid, a);
    r.paid += take; a -= take;
  }
  return a;
}

// Share `a` cents evenly over the open instalments; odd cents go to the last ones.
function spreadEvenly(rows, a) {
  for (;;) {
    const open = rows.filter((r) => r.paid < r.amount);
    if (a <= 0 || !open.length) return a;
    const share = Math.floor(a / open.length);
    if (!share) {
      for (let k = open.length - 1; k >= 0 && a > 0; k--) { open[k].paid += 1; a--; }
      return a;
    }
    for (const r of open) { const take = Math.min(share, r.amount - r.paid); r.paid += take; a -= take; }
  }
}

// A payment made for instalment i: fill i, then the extra goes to the next ones in order,
// or ("spread") lowers every later one evenly. Anything left fills whatever is still open.
function payInstalment(rows, i, a, extra, spreadFrom = i + 1) {
  rows[i].actual += a;
  a = fillInOrder([rows[i]], a);
  if (a > 0 && extra === "spread") a = spreadEvenly(rows.slice(Math.max(i + 1, spreadFrom)), a);
  a = fillInOrder(rows.slice(i + 1), a);
  return fillInOrder(rows, a);
}

/** Rows: amount due, paid (covered so far), actual (money paid for that instalment), source. */
export function schedule(state, d) {
  if (!d.firstDue) return [];
  // No periods but a due date = one lump-sum payment.
  const n = d.periods || 1;
  const rows = [];
  for (let i = 0; i < n; i++) rows.push({ index: i, due: addMonths(d.firstDue, i), amount: periodAmount(d, i), paid: 0, actual: 0, txIds: [], fromHistory: false });
  if (d.history) {
    // A spread lowers only instalments after the recorded history: the ones in it were paid as recorded.
    const after = Math.max(...d.history.map((h) => h.i)) + 1;
    for (const h of d.history) if (rows[h.i]) { rows[h.i].fromHistory = true; payInstalment(rows, h.i, h.amount, h.extra, after); }
  } else {
    // Lump "paid before tracking": counts as whole instalments in order.
    let a = d.paidBefore || 0;
    for (const r of rows) {
      if (a <= 0) break;
      const take = Math.min(r.amount, a);
      r.paid = take; r.actual = take; r.fromHistory = true; a -= take;
    }
  }
  const repays = state.txs.filter((t) => t.type === "repay" && t.debtId === d.id)
    .sort((x, y) => x.date.localeCompare(y.date) || String(x.id).localeCompare(String(y.id)));
  for (const t of repays) {
    const cur = rows.findIndex((r) => r.paid < r.amount);
    if (cur < 0) { fillInOrder(rows, t.amount); continue; }
    rows[cur].txIds.push(t.id);
    payInstalment(rows, cur, t.amount, t.extra);
  }
  return rows.map((r) => ({ ...r, done: r.paid >= r.amount }));
}

/**
 * Set what was actually paid for instalment i before tracking started (0 = nothing).
 * Turns the lump "paid before" into per-instalment history the first time.
 */
export function setHistoryPayment(state, d, i, amount, extra = "next") {
  let hist = d.history ? d.history.slice() : null;
  if (!hist) {
    hist = schedule({ ...state, txs: [] }, d).filter((r) => r.actual > 0).map((r) => ({ i: r.index, amount: r.actual }));
  }
  hist = hist.filter((e) => e.i !== i);
  if (amount > 0) hist.push(extra === "spread" ? { i, amount, extra: "spread" } : { i, amount });
  hist.sort((a, b) => a.i - b.i);
  if (hist.length) d.history = hist; else delete d.history;
  d.paidBefore = Math.min(d.total, hist.reduce((a, e) => a + e.amount, 0));
}

// Next unpaid period, or null if done / no schedule.
export function nextDue(state, d, today = todayStr()) {
  if (debtRemaining(state, d) <= 0) return null;
  const sch = schedule(state, d);
  if (!sch.length) return null;
  const p = sch.find((x) => !x.done);
  if (!p) return null;
  return { ...p, owing: p.amount - p.paid, overdue: p.due < today };
}

/**
 * What the debt looks like if `amount` (cents) is repaid now. Extra money carries forward:
 * it fills the next periods, so the next instalment gets smaller or is skipped.
 * excludeTxId: the repayment being edited (its old amount is replaced, not added).
 */
export function previewRepay(state, d, amount, excludeTxId = null, today = todayStr(), extra = "next") {
  const base = { ...state, txs: state.txs.filter((t) => t.id !== excludeTxId) };
  const before = nextDue(base, d, today);
  const remainingBefore = debtRemaining(base, d);
  const after = { ...base, txs: base.txs.concat([{ id: "\uffff", type: "repay", debtId: d.id, amount: Math.max(0, amount || 0), date: "9999-12-31T23:59", extra }]) };
  const next = nextDue(after, d, today);
  const owingNow = before ? before.owing : remainingBefore;
  return {
    owingNow,                                     // what this period needs
    remainingBefore,
    remainingAfter: debtRemaining(after, d),
    extra: Math.max(0, (amount || 0) - owingNow), // paid beyond this period
    over: Math.max(0, (amount || 0) - remainingBefore), // more than the whole debt
    beforeIndex: before ? before.index : null,
    // owingBefore: what that instalment needed before this payment (may already be lowered by earlier ones)
    next: next ? { index: next.index, due: next.due, owing: next.owing, full: next.amount, owingBefore: (() => { const r = schedule(base, d)[next.index]; return r ? r.amount - r.paid : next.amount; })() } : null,
    laterOpen: before ? schedule(base, d).filter((r) => r.index > before.index && !r.done).length : 0, // instalments a spread is shared over
  };
}

// What must be paid by the end of month `key` (includes anything overdue).
export function dueByMonthEnd(state, d, key) {
  const end = `${key}-31`;
  return schedule(state, d).filter((p) => !p.done && p.due <= end).reduce((s, p) => s + p.amount - p.paid, 0);
}

// ---------- analysis ----------

// Spending rows for analysis: expenses, plus repayments of debts that count as spending when repaid.
export function spendingTxs(state) {
  const debtById = Object.fromEntries(state.debts.map((d) => [d.id, d]));
  const out = [];
  for (const t of state.txs) {
    if (t.type === "expense") out.push(t);
    else if (t.type === "repay") {
      const d = debtById[t.debtId];
      if (!d || d.countAs !== "purchase") out.push({ ...t, categoryId: t.categoryId || (d && d.categoryId) || "installment", merchant: t.merchant || (d && d.name) || "" });
    }
  }
  return out;
}

export function monthStats(state, key) {
  const spend = spendingTxs(state).filter((t) => t.date.startsWith(key));
  const income = state.txs.filter((t) => t.type === "income" && t.date.startsWith(key));
  const sum = (a) => a.reduce((s, t) => s + t.amount, 0);
  const group = (rows, keyFn) => {
    const m = new Map();
    for (const t of rows) {
      const k = keyFn(t) || "";
      m.set(k, (m.get(k) || 0) + t.amount);
    }
    return [...m.entries()].map(([k, v]) => ({ key: k, amount: v })).sort((a, b) => b.amount - a.amount);
  };
  return {
    spent: sum(spend),
    income: sum(income),
    count: spend.length,
    byCategory: group(spend, (t) => t.categoryId || "other"),
    byWallet: group(spend, (t) => t.walletId || "_none"),
    byMerchant: group(spend.filter((t) => t.merchant), (t) => t.merchant.trim()),
    byDay: group(spend, (t) => t.date.slice(0, 10)),
  };
}

// ---------- learning ----------

export function learnMerchant(state, merchant, categoryId) {
  const k = (merchant || "").toLowerCase().trim();
  if (k && categoryId) state.merchantMap[k] = categoryId;
}

// Same rule as spendingTxs, for one record (list totals, filters).
export function countsAsSpending(state, t) {
  if (t.type === "expense") return true;
  if (t.type !== "repay") return false;
  const d = state.debts.find((x) => x.id === t.debtId);
  return !d || d.countAs !== "purchase";
}
