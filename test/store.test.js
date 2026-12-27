import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultState, walletBalance, totals, schedule, nextDue, debtRemaining, dueByMonthEnd, monthStats, addMonths, shiftMonth, previewRepay, setHistoryPayment } from "../public/store.js";

test("addMonths clamps month end", () => {
  assert.equal(addMonths("2026-01-31", 1), "2026-02-28");
  assert.equal(addMonths("2026-11-15", 2), "2027-01-15");
  assert.equal(shiftMonth("2026-01", -1), "2025-12");
});

test("wallet balances and totals", () => {
  const s = defaultState();
  s.wallets.find((w) => w.id === "tng").opening = 10000;
  s.txs.push(
    { id: "1", type: "expense", amount: 1250, walletId: "tng", date: "2026-12-01T10:00" },
    { id: "2", type: "transfer", amount: 5000, walletId: "bank", toWalletId: "tng", date: "2026-12-02T10:00" },
    { id: "3", type: "expense", amount: 8900, walletId: "spaylater", date: "2026-12-03T10:00" },
    { id: "4", type: "adjust", amount: -50, walletId: "tng", date: "2026-12-04T10:00" },
  );
  assert.equal(walletBalance(s, "tng"), 10000 - 1250 + 5000 - 50);
  assert.equal(walletBalance(s, "bank"), -5000);
  assert.equal(walletBalance(s, "spaylater"), -8900);
  const t = totals(s);
  assert.equal(t.assets, 13700);
  assert.equal(t.creditOwed, 13900);
});

test("installment schedule, rounding and partial payments", () => {
  const s = defaultState();
  const d = { id: "d1", name: "iPhone", total: 100000, periods: 3, perPeriod: 33333, firstDue: "2026-12-10", paidBefore: 0, countAs: "repayment", categoryId: "installment" };
  s.debts.push(d);
  let sch = schedule(s, d);
  assert.deepEqual(sch.map((p) => p.amount), [33333, 33333, 33334]);
  assert.equal(sch[2].due, "2027-02-10");

  s.txs.push({ id: "r1", type: "repay", amount: 40000, walletId: "bank", debtId: "d1", date: "2026-12-09T09:00" });
  sch = schedule(s, d);
  assert.equal(sch[0].done, true);
  assert.equal(sch[1].paid, 6667);
  const nd = nextDue(s, d, "2026-12-20");
  assert.equal(nd.index, 1);
  assert.equal(nd.owing, 33333 - 6667);
  assert.equal(nd.overdue, false);
  assert.equal(debtRemaining(s, d), 60000);
  assert.equal(dueByMonthEnd(s, d, "2026-12"), 0);
  assert.equal(dueByMonthEnd(s, d, "2027-01"), 26666);
});

test("paidBefore counts for existing debts", () => {
  const s = defaultState();
  const d = { id: "d2", name: "Atome", total: 60000, periods: 6, perPeriod: 10000, firstDue: "2026-08-01", paidBefore: 30000, countAs: "repayment" };
  s.debts.push(d);
  const nd = nextDue(s, d, "2026-12-26");
  assert.equal(nd.index, 3);
  assert.equal(nd.due, "2026-11-01");
  assert.equal(nd.overdue, true);
});

test("repayments count as spending only when countAs=repayment", () => {
  const s = defaultState();
  s.debts.push({ id: "a", name: "A", total: 1000, countAs: "repayment", categoryId: "installment" });
  s.debts.push({ id: "b", name: "B", total: 1000, countAs: "purchase" });
  s.txs.push(
    { id: "1", type: "repay", amount: 300, debtId: "a", walletId: "bank", date: "2026-12-05T10:00" },
    { id: "2", type: "repay", amount: 400, debtId: "b", walletId: "bank", date: "2026-12-05T10:00" },
    { id: "3", type: "expense", amount: 1000, categoryId: "shopping", walletId: null, debtId: "b", date: "2026-12-01T10:00" },
    { id: "4", type: "income", amount: 5000, walletId: "bank", date: "2026-12-01T10:00" },
  );
  const m = monthStats(s, "2026-12");
  assert.equal(m.spent, 1300);
  assert.equal(m.income, 5000);
  assert.deepEqual(m.byCategory.map((c) => c.key), ["shopping", "installment"]);
});

// ---- regressions from tester report ----
import { migrate, countsAsSpending } from "../public/store.js";

test("hidden wallet still counts toward debt", () => {
  const s = defaultState();
  s.txs.push({ id: "c", type: "expense", amount: 50000, walletId: "card", date: "2026-12-01T10:00" });
  s.wallets.find((w) => w.id === "card").archived = true;
  assert.equal(totals(s).creditOwed, 50000);
});

test("migrate drops broken / hostile records", () => {
  const m = migrate({
    wallets: [],
    txs: [{ id: "x", type: "expense", amount: 1 }, { id: "ok", type: "expense", amount: 100, date: "2026-12-01T10:00", walletId: "tng" }, { id: "<img src=x>", type: "expense", amount: 1, date: "2026-12-01T10:00" }],
    categories: [{ id: "a", name: "A", emoji: "<img src=x onerror=alert(1)>", kind: "expense" }],
    debts: [{ id: "d", name: "D", total: -5 }],
  });
  assert.equal(m.txs.length, 1);
  assert.equal(m.wallets.length, defaultState().wallets.length);
  assert.equal(m.debts.length, 0);
  assert.equal(m.dropped, 3); // 2 txs + 1 debt; the odd emoji is truncated and escaped at render
  assert.ok(m.categories.length > 1); // no income category -> defaults restored
});

test("countsAsSpending matches analysis rule", () => {
  const s = defaultState();
  s.debts.push({ id: "p", name: "P", total: 100, countAs: "purchase" }, { id: "r", name: "R", total: 100, countAs: "repayment" });
  assert.equal(countsAsSpending(s, { type: "repay", debtId: "p" }), false);
  assert.equal(countsAsSpending(s, { type: "repay", debtId: "r" }), true);
  assert.equal(countsAsSpending(s, { type: "transfer" }), false);
});

test("repaying more this month makes the next instalment smaller", () => {
  const st = defaultState();
  st.debts = [{ id: "d1", name: "iPhone", lender: "", total: 300000, periods: 6, perPeriod: 50000, firstDue: "2026-12-05", paidBefore: 0, countAs: "repayment", categoryId: "installment", note: "", createdAt: "2026-11-01T10:00" }];
  const d = st.debts[0];
  // pay exactly this period
  let p = previewRepay(st, d, 50000, null, "2026-12-01");
  assert.equal(p.owingNow, 50000);
  assert.equal(p.extra, 0);
  assert.equal(p.next.due, "2027-01-05");
  assert.equal(p.next.owing, 50000);
  // pay 80,000: 30,000 goes to January
  p = previewRepay(st, d, 80000, null, "2026-12-01");
  assert.equal(p.extra, 30000);
  assert.equal(p.next.due, "2027-01-05");
  assert.equal(p.next.owing, 20000);
  // pay two full periods: January is skipped
  p = previewRepay(st, d, 100000, null, "2026-12-01");
  assert.equal(p.next.due, "2027-02-05");
  assert.equal(p.next.owing, 50000);
  // pay everything
  p = previewRepay(st, d, 300000, null, "2026-12-01");
  assert.equal(p.next, null);
  assert.equal(p.remainingAfter, 0);
  assert.equal(previewRepay(st, d, 310000, null, "2026-12-01").over, 10000);
  // after saving, the real schedule matches the preview
  st.txs.push({ id: "r1", type: "repay", amount: 80000, walletId: "bank", toWalletId: null, categoryId: null, debtId: "d1", merchant: "", note: "", date: "2026-12-01T10:00", source: "manual" });
  const n = nextDue(st, d, "2026-12-02");
  assert.equal(n.due, "2027-01-05");
  assert.equal(n.owing, 20000);
  // editing that repayment replaces its amount instead of adding to it
  assert.equal(previewRepay(st, d, 50000, "r1", "2026-12-02").next.owing, 50000);
});

test("spreading extra repayment lowers every later instalment", () => {
  const st = defaultState();
  st.debts = [{ id: "d1", name: "iPhone", lender: "", total: 300000, periods: 6, perPeriod: 50000, firstDue: "2026-12-05", paidBefore: 0, countAs: "repayment", categoryId: "installment", note: "", createdAt: "2026-11-01T10:00" }];
  const d = st.debts[0];
  // 80,000 now: 50,000 for December, 30,000 shared by the 5 later months = 6,000 less each
  const p = previewRepay(st, d, 80000, null, "2026-12-01", "spread");
  assert.equal(p.extra, 30000);
  assert.equal(p.laterOpen, 5);
  assert.equal(p.next.due, "2027-01-05");
  assert.equal(p.next.owing, 44000);
  // saved for real, every later month owes 44,000 and the total still adds up
  st.txs.push({ id: "r1", type: "repay", amount: 80000, walletId: "bank", toWalletId: null, categoryId: null, debtId: "d1", merchant: "", note: "", date: "2026-12-01T10:00", source: "manual", extra: "spread" });
  const sch = schedule(st, d);
  assert.deepEqual(sch.map((r) => r.amount - r.paid), [0, 44000, 44000, 44000, 44000, 44000]);
  assert.equal(debtRemaining(st, d), 220000);
  // odd cents: 10,001 over 5 months never loses a cent
  st.txs[0].amount = 60001;
  const owing = schedule(st, d).map((r) => r.amount - r.paid);
  assert.equal(owing.reduce((a, b) => a + b, 0), 300000 - 60001);
  assert.ok(Math.max(...owing.slice(1)) - Math.min(...owing.slice(1)) <= 1);
  // a later "next" repayment still fills in order on top of the spread
  st.txs[0].amount = 80000;
  st.txs.push({ id: "r2", type: "repay", amount: 44000, walletId: "bank", toWalletId: null, categoryId: null, debtId: "d1", merchant: "", note: "", date: "2027-01-04T10:00", source: "manual" });
  assert.equal(nextDue(st, d, "2027-01-04").due, "2027-02-05");
  assert.equal(nextDue(st, d, "2027-01-04").owing, 44000);
});

test("old repayments without a choice keep going to the next instalment", () => {
  const st = defaultState();
  st.debts = [{ id: "d1", name: "x", lender: "", total: 300000, periods: 6, perPeriod: 50000, firstDue: "2026-12-05", paidBefore: 0, countAs: "repayment", categoryId: "installment", note: "", createdAt: "2026-11-01T10:00" }];
  st.txs = [{ id: "r1", type: "repay", amount: 80000, walletId: "bank", toWalletId: null, categoryId: null, debtId: "d1", merchant: "", note: "", date: "2026-12-01T10:00", source: "manual" }];
  assert.deepEqual(schedule(st, st.debts[0]).map((r) => r.amount - r.paid), [0, 20000, 50000, 50000, 50000, 50000]);
});

test("changing what was paid for one instalment moves the rest", () => {
  const st = defaultState();
  st.debts = [{ id: "d1", name: "iPhone", lender: "", total: 540000, periods: 12, perPeriod: 45000, firstDue: "2026-08-05", paidBefore: 180000, countAs: "repayment", categoryId: "installment", note: "", createdAt: "2026-08-01T10:00" }];
  const d = st.debts[0];
  // 4 instalments paid before tracking
  assert.deepEqual(schedule(st, d).slice(0, 5).map((r) => r.actual), [45000, 45000, 45000, 45000, 0]);
  // instalment 2 (index 1) was really RM500: the extra RM50 makes instalment 5 smaller
  setHistoryPayment(st, d, 1, 50000);
  assert.equal(d.paidBefore, 185000);
  let sch = schedule(st, d);
  assert.equal(sch[1].actual, 50000);
  assert.ok(sch.slice(0, 4).every((r) => r.done));
  assert.equal(sch[4].amount - sch[4].paid, 40000);
  assert.equal(nextDue(st, d, "2026-12-01").owing, 40000);
  assert.equal(debtRemaining(st, d), 540000 - 185000);
  // same extra spread over every later instalment instead (8 left: 5,000 cents / 8)
  setHistoryPayment(st, d, 1, 50000, "spread");
  sch = schedule(st, d);
  const owing = sch.slice(4).map((r) => r.amount - r.paid);
  assert.equal(owing.reduce((a, b) => a + b, 0), 540000 - 185000);
  assert.ok(Math.max(...owing) - Math.min(...owing) <= 1);
  assert.ok(owing[0] < 45000 && owing[0] >= 44375);
  // set it back to 0: that instalment becomes unpaid again
  setHistoryPayment(st, d, 1, 0);
  assert.equal(d.paidBefore, 135000);
  assert.equal(nextDue(st, d, "2026-12-01").index, 1); // instalment 2 is unpaid again
  // history survives save / load
  setHistoryPayment(st, d, 1, 50000);
  const back = migrate(JSON.parse(JSON.stringify(st)));
  assert.deepEqual(back.debts[0].history, d.history);
  assert.equal(back.debts[0].paidBefore, d.paidBefore);
});

test("repayments are shown on the instalment they paid", () => {
  const st = defaultState();
  st.debts = [{ id: "d1", name: "x", lender: "", total: 135000, periods: 3, perPeriod: 45000, firstDue: "2026-12-05", paidBefore: 0, countAs: "repayment", categoryId: "installment", note: "", createdAt: "2026-11-01T10:00" }];
  st.txs = [{ id: "r1", type: "repay", amount: 50000, walletId: "bank", toWalletId: null, categoryId: null, debtId: "d1", merchant: "", note: "", date: "2026-12-01T10:00", source: "manual" }];
  const sch = schedule(st, st.debts[0]);
  assert.deepEqual(sch[0].txIds, ["r1"]);
  assert.equal(sch[0].actual, 50000);
  assert.equal(sch[1].amount - sch[1].paid, 40000);
});
