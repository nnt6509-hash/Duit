import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReceipt, toCents, formatCents } from "../public/parser.js";
import { defaultState } from "../public/store.js";

const s = defaultState();
const ctx = { wallets: s.wallets, categories: s.categories, merchantMap: {} };

test("toCents", () => {
  assert.equal(toCents("12.5"), 1250);
  assert.equal(toCents("1,234.56"), 123456);
  assert.equal(toCents("7"), 700);
  assert.equal(toCents("abc"), null);
});

test("formatCents", () => {
  assert.equal(formatCents(123456), "RM1,234.56");
  assert.equal(formatCents(-5), "-RM0.05");
});

test("TNG payment ignores wallet balance", () => {
  const r = parseReceipt(`Transaction Details
-RM12.50
Payment Successful
Merchant
MCDONALD'S SS2
Date/Time
26 Dec 2026, 1:32 PM
Payment Method
Touch ’n Go eWallet
Wallet Balance
RM 88.00
Reference No.
2026122612345`, ctx);
  assert.equal(r.amount, 1250);
  assert.equal(r.type, "expense");
  assert.equal(r.walletId, "tng");
  assert.equal(r.merchant, "MCDONALD'S SS2");
  assert.equal(r.categoryId, "food");
  assert.equal(r.date, "2026-12-26T13:32");
});

test("ShopeePay with balance before amount", () => {
  const r = parseReceipt(`ShopeePay Balance RM40.10
Payment Successful
RM25.90
Paid to
Tealive Sunway Pyramid
Payment Method ShopeePay
Transaction Time 26-12-2026 18:05`, ctx);
  assert.equal(r.amount, 2590);
  assert.equal(r.walletId, "shopeepay");
  assert.equal(r.merchant, "Tealive Sunway Pyramid");
  assert.equal(r.categoryId, "drinks");
  assert.equal(r.date, "2026-12-26T18:05");
});

test("Maybank DuitNow transfer to a person", () => {
  const r = parseReceipt(`Successful
Transfer to
ALI BIN ABU
Amount
RM 1,150.00
Date
26 Dec 2026
Maybank2u`, ctx);
  assert.equal(r.amount, 115000);
  assert.equal(r.walletId, "bank");
  assert.equal(r.merchant, "ALI BIN ABU");
  assert.equal(r.type, "expense");
});

test("money received is income", () => {
  const r = parseReceipt(`You've received
+RM30.00
from TAN AH KOW
Touch 'n Go eWallet`, ctx);
  assert.equal(r.amount, 3000);
  assert.equal(r.type, "income");
  assert.equal(r.walletId, "tng");
});

test("reload is a transfer", () => {
  const r = parseReceipt(`Reload Successful
RM50.00
Touch 'n Go eWallet
Wallet balance RM 138.00`, ctx);
  assert.equal(r.amount, 5000);
  assert.equal(r.type, "transfer");
  assert.equal(r.categoryId, null);
});

test("SPayLater beats ShopeePay keyword", () => {
  const r = parseReceipt(`Order paid with SPayLater
Shopee
Total Payment RM89.00`, ctx);
  assert.equal(r.amount, 8900);
  assert.equal(r.walletId, "spaylater");
  assert.equal(r.categoryId, "shopping");
});

test("GrabFood is food, not transport", () => {
  const r = parseReceipt(`GrabFood
Total RM 23.40
Paid by GrabPay`, ctx);
  assert.equal(r.categoryId, "food");
  assert.equal(r.walletId, "grabpay");
});

test("learned merchant mapping wins", () => {
  const r = parseReceipt(`Merchant: Kedai Ah Seng\nRM8.00`, { ...ctx, merchantMap: { "kedai ah seng": "grocery" } });
  assert.equal(r.categoryId, "grocery");
});

test("no amount -> null, low confidence", () => {
  const r = parseReceipt("hello world", ctx);
  assert.equal(r.amount, null);
  assert.ok(r.confidence < 0.3);
});

test("short keyword needs word boundary", () => {
  const r = parseReceipt("something RM5.00", ctx);
  assert.equal(r.walletId, null);
});

test("merchant icons fit the shop", async () => {
  const { merchantIcon } = await import("../public/parser.js");
  assert.equal(merchantIcon("ZUS Coffee Sunway"), "☕");
  assert.equal(merchantIcon("Tealive Pyramid"), "🧋");
  assert.equal(merchantIcon("GrabFood"), "🛵");
  assert.equal(merchantIcon("Grab"), "🚕");
  assert.equal(merchantIcon("Petronas Jalan Ipoh"), "⛽");
  assert.equal(merchantIcon("KFC"), "🍗");
  assert.equal(merchantIcon("Kedai Ah Seng"), "");
});

test("ZUS is a drink", () => {
  assert.equal(parseReceipt("Merchant: ZUS Coffee\nRM9.90", ctx).categoryId, "drinks");
});

// ---- regressions from tester report ----

test("failed payment is flagged and low confidence", () => {
  for (const t of ["Payment Failed\nRM59.90\nMerchant: Uniqlo\nTouch 'n Go eWallet", "Transaction Unsuccessful\nRM59.90\nMerchant: Uniqlo", "交易失败\nRM10.00"]) {
    const r = parseReceipt(t, ctx);
    assert.equal(r.failed, true, t);
    assert.ok(r.confidence <= 0.3, t);
  }
  assert.equal(parseReceipt("Payment Successful\nRM5.00", ctx).failed, false);
});

test("expense wording beats stray refund / credited words", () => {
  assert.equal(parseReceipt("Payment Successful\nRM20.00\nIKEA\nNo refund or exchange", ctx).type, "expense");
  assert.equal(parseReceipt("Transfer to Ali\nRM50.00\nRecipient will be credited within 1 day", ctx).type, "expense");
  assert.equal(parseReceipt("Refund successful\nRM20.00\nShopee", ctx).type, "income");
});

test("reload only from the headline, not promos or prepaid", () => {
  assert.equal(parseReceipt("Payment Successful\nRM12.00\nMerchant: Tealive\nReload now to earn rewards", ctx).type, "expense");
  assert.equal(parseReceipt("Maxis Prepaid Reload\nRM30.00\nTouch 'n Go eWallet", ctx).type, "expense");
  assert.equal(parseReceipt("Top Up\nRM100.00\nTouch 'n Go eWallet", ctx).type, "transfer");
});

test("reload picks source wallet from text", () => {
  const r = parseReceipt("Reload Successful\nRM50.00\nTouch 'n Go eWallet\nPayment Method Maybank", ctx);
  assert.equal(r.walletId, "tng");
  assert.equal(r.fromWalletId, "bank");
});

test("Chinese and dotted am/pm times", () => {
  assert.equal(parseReceipt("2026年12月26日 下午1:30\nRM5.00", ctx).date, "2026-12-26T13:30");
  assert.equal(parseReceipt("26 Dec 2026 9:05 p.m.\nRM5.00", ctx).date, "2026-12-26T21:05");
  assert.equal(parseReceipt("26 Dec 2026 12:10 AM\nRM5.00", ctx).date, "2026-12-26T00:10");
});

test("bad dates rejected", () => {
  assert.equal(parseReceipt("12 Market 2026\nRM5.00", ctx).date, null);
  assert.equal(parseReceipt("31/02/2026\nRM5.00", ctx).date, null);
  assert.equal(parseReceipt("Version 1.2.26\nRM5.00", ctx).date, null);
  assert.equal(parseReceipt("26 December 2026\nRM5.00", ctx).date, "2026-12-26T12:00");
});

test("integer totals and comma decimals", () => {
  assert.equal(parseReceipt("Total: 45", ctx).amount, 4500);
  assert.equal(parseReceipt("RM12,50", ctx).amount, 1250);
  assert.equal(toCents("1,2345"), null);
});

test("TNG screenshots: OCR slips around the amount", () => {
  const st = defaultState();
  const amt = (t) => parseReceipt(t, st).amount;
  // "RM" and the number land on separate lines
  assert.equal(amt("Payment Successful\nRM\n12.50\nPaid to\nTEALIVE SUNWAY"), 1250);
  // space inside the number must not drop the cents
  assert.equal(amt("Payment Successful\nRM12. 50\nPaid to\nZUS COFFEE"), 1250);
  assert.equal(amt("Payment Successful\nRM 1, 234.00\nPaid to\nHARVEY NORMAN"), 123400);
  // letters read in place of digits
  assert.equal(amt("Payment Successful\nRM I2.5O\nPaid to\nZUS COFFEE"), 1250);
  // no "RM" at all, number right under the headline
  assert.equal(amt("Payment Successful\n12.50\nPaid to\nZUS COFFEE"), 1250);
  // wallet balance shown above the payment must not win
  assert.equal(amt("Touch 'n Go eWallet\nBalance\nRM 89.50\nPayment Successful\nRM\n12.50\nMerchant\nZUS COFFEE"), 1250);
  assert.equal(amt("Transaction Details\n-RM 12.50\nSuccessful\nMerchant\nZUS COFFEE\nWallet Balance\nRM 89.50"), 1250);
  assert.equal(amt("Payment Successful\nRM 12.50\nYou've earned 12 points\nGO+ Balance RM 1,050.30"), 1250);
});
