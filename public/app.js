import * as S from "./store.js";
import { parseReceipt, formatCents, toCents, merchantIcon } from "./parser.js";
import { donut, barsV, dailyBars, installTooltips, setHidden, SERIES, OTHER } from "./charts.js";
import * as B from "./backup.js";

let state = S.load();
const ui = { tab: "home", sub: null, statsMonth: S.monthKey(), inbox: [], showArchived: false, showTable: false, q: "" };

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const HIDDEN = "RM ••••";
// Every amount shown in the views goes through here, so "hide amounts" covers them all.
const money = (c) => (state.settings.hideAmounts ? HIDDEN : formatCents(c));
const rmInput = (c) => (c ? (c / 100).toFixed(2).replace(/\.00$/, "") : "");
const parseRM = (s) => {
  const t = String(s || "").trim().replace(/^RM/i, "").trim();
  const neg = /^[-−]/.test(t);
  const c = toCents(t.replace(/^[-−]\s*/, ""));
  return c === null ? null : neg ? -c : c;
};
const W = (id) => state.wallets.find((w) => w.id === id);
const C = (id) => state.categories.find((c) => c.id === id);
const D = (id) => state.debts.find((d) => d.id === id);
const WEEK = ["日", "一", "二", "三", "四", "五", "六"];
// Line icons (stroke uses currentColor).
const svg = (d, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  scan: svg('<path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2"/><path d="M8 10h8M8 14h5"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  up: svg('<path d="M7 17L17 7M9 7h8v8"/>', 13),
  down: svg('<path d="M7 7l10 10M17 9v8H9"/>', 13),
  chev: svg('<path d="M9 6l6 6-6 6"/>', 16),
  eye: svg('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: svg('<path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-2.6 3.5M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/>'),
};
const TYPE_LABEL = { expense: "支出", income: "收入", transfer: "轉帳", repay: "還款", adjust: "校正" };

function persist() {
  try { S.save(state); return true; } catch (err) {
    toast(S.readOnly ? "現在只能看不能改：請連網、完全關掉 Duit 再打開來更新" : "儲存失敗：" + (err.message || err) + "，請先匯出備份");
    return false;
  }
}
// Copy of what is saved right now, taken before a step that replaces it.
async function snapshotNow(reason) {
  const raw = localStorage.getItem(S.STORAGE_KEY);
  if (!raw) return true;
  try { await B.addSnapshot(raw, reason); return true; } catch (err) {
    return confirm("沒辦法先自動備份（" + (err.message || err) + "）。仍要繼續嗎？");
  }
}
function commit(msg, undo) { const ok = persist(); render(); if (ok && msg) toast(msg, undo); }

// ---------- formatting ----------

function dayLabel(dateStr) {
  const d = new Date(dateStr.slice(0, 10) + "T00:00");
  const today = S.todayStr();
  const yest = S.todayStr(new Date(Date.now() - 864e5));
  const ds = dateStr.slice(0, 10);
  if (ds === today) return "今天";
  if (ds === yest) return "昨天";
  return `${d.getMonth() + 1}月${d.getDate()}日 週${WEEK[d.getDay()]}`;
}
function monthLabel(key) { const [y, m] = key.split("-"); return `${y}年${+m}月`; }
function daysBetween(a, b) { return Math.round((new Date(b + "T00:00") - new Date(a + "T00:00")) / 864e5); }

// Expense categories 1..8 keep a fixed series slot so a category's color never changes between months.
function catColor(id) {
  const exp = state.categories.filter((c) => c.kind !== "income");
  const i = exp.findIndex((c) => c.id === id);
  return i >= 0 && i < SERIES.length ? SERIES[i] : OTHER;
}

function txTitle(t) {
  if (t.type === "transfer") return `${W(t.walletId)?.name || "?"} → ${W(t.toWalletId)?.name || "?"}`;
  if (t.type === "repay") return `還款 · ${D(t.debtId)?.name || "已刪除的欠款"}`;
  if (t.type === "adjust") return `校正餘額`;
  return t.merchant || C(t.categoryId)?.name || TYPE_LABEL[t.type];
}
function txIcon(t) {
  if (t.type === "transfer") return "↔";
  if (t.type === "repay") return "📅";
  if (t.type === "adjust") return "±";
  return esc(merchantIcon(t.merchant) || C(t.categoryId)?.emoji || (t.type === "income" ? "💰" : "📦"));
}
function txAmount(t) {
  if (t.type === "income") return `<span class="amt in num">+${money(t.amount)}</span>`;
  if (t.type === "transfer") return `<span class="amt num muted">${money(t.amount)}</span>`;
  if (t.type === "adjust") return `<span class="amt num muted">${t.amount > 0 ? "+" : ""}${money(t.amount)}</span>`;
  return `<span class="amt out num">-${money(t.amount)}</span>`;
}
function wtag(w) {
  return w ? `<span class="wtag"><i style="background:${esc(w.color)}"></i>${esc(w.name)}</span>` : "";
}
function txRow(t) {
  const cat = t.type === "expense" || t.type === "income" ? C(t.categoryId)?.name : TYPE_LABEL[t.type];
  const sub = [t.merchant && cat !== t.merchant ? cat : "", t.note].filter(Boolean).join(" · ");
  const tags = t.type === "transfer"
    ? `${wtag(W(t.walletId))}<span class="arrow">→</span>${wtag(W(t.toWalletId))}`
    : wtag(W(t.walletId)) || (t.walletId ? "" : `<span class="wtag">不經錢包</span>`);
  return `<button class="item tx" data-act="edit-tx" data-id="${esc(t.id)}">
    <span class="ico">${txIcon(t)}</span>
    <span class="grow">
      <div class="t1 ellipsis">${esc(txTitle(t))}</div>
      ${sub ? `<div class="t2 ellipsis">${esc(sub)}</div>` : ""}
      <div class="tags">${tags}${t.source === "scan" ? '<span class="wtag plain">截圖</span>' : ""}${t.extra === "spread" ? '<span class="wtag plain">多還平均分攤</span>' : ""}</div>
    </span>
    <span class="right">${txAmount(t)}<div class="t3 num">${t.date.slice(11, 16)}</div></span>
  </button>`;
}
function txList(txs, { limit } = {}) {
  const rows = [...txs].sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)).slice(0, limit || Infinity);
  if (!rows.length) return `<div class="empty">還沒有紀錄</div>`;
  let html = "", day = "";
  const dayTotal = {}, dayIn = {};
  for (const t of rows) {
    const d = t.date.slice(0, 10);
    if (S.countsAsSpending(state, t)) dayTotal[d] = (dayTotal[d] || 0) + t.amount;
    if (t.type === "income") dayIn[d] = (dayIn[d] || 0) + t.amount;
  }
  for (const t of rows) {
    const d = t.date.slice(0, 10);
    if (d !== day) {
      day = d;
      html += `<div class="day-head"><span>${dayLabel(d)}</span><span class="row" style="gap:6px">${dayIn[d] ? `<span class="pill-in num">+${money(dayIn[d])}</span>` : ""}${dayTotal[d] ? `<span class="out num">-${money(dayTotal[d])}</span>` : ""}</span></div>`;
    }
    html += txRow(t);
  }
  return html;
}

// ---------- views ----------

function render() {
  try { renderInner(); } catch (err) {
    console.error(err);
    $("#view").innerHTML = `<div class="card"><h2>顯示出錯</h2><p class="small muted">${esc(err.message)}</p>
      <div class="btn-row"><button class="btn" data-act="s-export">匯出資料</button><button class="btn" data-act="settings">設定 / 還原備份</button></div></div>`;
  }
}

function hideBtn() {
  const h = state.settings.hideAmounts;
  return `<button class="icon-btn" data-act="toggle-hide" aria-label="${h ? "顯示金額" : "隱藏金額"}" aria-pressed="${h}">${h ? ICON.eyeOff : ICON.eye}</button>`;
}

function renderInner() {
  setHidden(state.settings.hideAmounts);
  document.body.classList.toggle("hide-amounts", !!state.settings.hideAmounts);
  const view = $("#view");
  let html;
  if (ui.sub?.kind === "wallet") html = viewWallet(ui.sub.id);
  else if (ui.sub?.kind === "debt") html = viewDebt(ui.sub.id);
  else if (ui.sub?.kind === "txs") html = viewTxs(ui.sub);
  else html = { home: viewHome, wallets: viewWallets, debts: viewDebts, stats: viewStats }[ui.tab]();
  view.innerHTML = html;
  document.querySelectorAll("#tabbar [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === ui.tab));
  const search = $("#tx-search");
  if (search) search.addEventListener("input", () => { ui.q = search.value; const box = $("#tx-results"); box.innerHTML = txResults(ui.sub); });
}

function dueSoon() {
  const today = S.todayStr();
  const out = [];
  for (const d of state.debts) {
    const n = S.nextDue(state, d, today);
    if (!n) continue;
    const days = daysBetween(today, n.due);
    if (days <= 14) out.push({ d, n, days });
  }
  return out.sort((a, b) => a.n.due.localeCompare(b.n.due));
}

function dueBadge(n, days) {
  if (n.overdue) return `<span class="badge red">逾期 ${-days} 天</span>`;
  if (days === 0) return `<span class="badge red">今天到期</span>`;
  if (days <= 7) return `<span class="badge amber">${days} 天後</span>`;
  return `<span class="badge">${n.due.slice(5).replace("-", "/")}</span>`;
}

function viewHome() {
  const t = S.totals(state);
  const key = S.monthKey();
  const m = S.monthStats(state, key);
  const soon = dueSoon();
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
  const noBackupDays = state.settings.lastBackup ? daysBetween(state.settings.lastBackup.slice(0, 10), S.todayStr()) : 999;
  const fresh = !state.txs.length && state.wallets.every((w) => !w.opening);
  const wallets = state.wallets.filter((w) => !w.archived);
  return `
  <div class="topbar"><h1>Duit</h1><div class="row" style="gap:8px">${hideBtn()}<button class="icon-btn" data-act="paste-scan" aria-label="貼上截圖記帳">${ICON.scan}</button><button class="icon-btn" data-act="settings" aria-label="設定">${ICON.gear}</button></div></div>
  ${S.readOnly ? `<div class="notice warn"><span class="grow">這份資料是較新版本的 Duit 存的，現在只能看。請連上網路，把 Duit 完全關掉再打開，就會更新。</span></div>` : ""}
  ${ui.inbox.length ? `<button class="notice" data-act="review-inbox"><b>${ui.inbox.length}</b><span class="grow">筆雙擊截圖待確認</span>${ICON.chev}</button>` : ""}
  ${isIOS && !standalone ? `<div class="notice warn"><span class="grow">按 Safari「分享」→「加入主畫面」，資料才不會被系統清掉</span></div>` : ""}
  ${fresh ? `<button class="notice" data-act="tab" data-tab="wallets"><span class="grow">先填每個錢包現在有多少錢</span>${ICON.chev}</button>` : ""}
  <div class="sum2">
    <button class="sumbox" data-act="tab" data-tab="stats"><div class="k">本月收入</div><div class="v in num">${money(m.income)}</div></button>
    <button class="sumbox" data-act="tab" data-tab="stats"><div class="k">本月支出</div><div class="v out num">${money(m.spent)}</div></button>
  </div>
  <div class="card">
    <div class="k">淨資產</div>
    <div class="big num ${t.net < 0 ? "out" : ""}">${money(t.net)}</div>
    <div class="two">
      <div><div class="k in">${ICON.up} 資產</div><div class="v num">${money(t.assets)}</div></div>
      <button data-act="tab" data-tab="debts" style="text-align:left"><div class="k out">${ICON.down} 欠款</div><div class="v num">${money(t.owed)}</div></button>
    </div>
  </div>
  <div class="btn-row" style="margin:0 0 14px">
    <button class="btn" data-act="paste-scan">${ICON.scan} 貼上截圖記帳</button>
    <button class="btn primary" data-act="tab" data-tab="add">${ICON.plus} 記一筆</button>
  </div>
  ${soon.length ? `<div class="section-title"><span>近期要還</span></div><div class="list-card">${soon.map(({ d, n, days }) => `
    <div class="item">
      <span class="ico letter">${esc(d.name.slice(0, 1))}</span>
      <button class="grow" style="text-align:left" data-act="open-debt" data-id="${esc(d.id)}"><div class="t1 ellipsis">${esc(d.name)}</div><div class="t2">第 ${n.index + 1}/${d.periods || 1} 期 · ${money(n.owing)}</div></button>
      ${dueBadge(n, days)}
      <button class="btn small primary" data-act="repay" data-id="${esc(d.id)}">還款</button>
    </div>`).join("")}</div>` : ""}
  <div class="section-title"><span>錢包</span><button class="link" data-act="tab" data-tab="wallets">全部</button></div>
  <div class="list-card">${wallets.map(walletRow).join("")}<button class="item add-row" data-act="new-wallet">${ICON.plus}<span>新增錢包</span></button></div>
  <div class="section-title"><span>最近紀錄</span><button class="link" data-act="all-txs">全部</button></div>
  <div class="list-card">${txList(state.txs, { limit: 12 })}</div>
  ${state.txs.length >= 10 && noBackupDays > 14 ? `<button class="notice warn" data-act="settings"><span class="grow">${noBackupDays > 900 ? "還沒備份過" : noBackupDays + " 天沒備份了"}，點這裡備份到 iCloud 檔案</span>${ICON.chev}</button>` : ""}
  `;
}

function walletRow(w) {
  const b = S.walletBalance(state, w.id);
  const label = w.type === "credit" ? (b < 0 ? "欠款" : "無欠款") : S.WALLET_TYPES[w.type] || "";
  return `<button class="item wrow" style="--wc:${esc(w.color)}" data-act="open-wallet" data-id="${esc(w.id)}">
    <span class="ico letter" style="background:${esc(w.color)};color:#fff">${esc(w.name.slice(0, 1))}</span>
    <span class="grow"><div class="t1 ellipsis">${esc(w.name)}${w.archived ? ' <span class="badge">已隱藏</span>' : ""}</div><div class="t2">${label}</div></span>
    <span class="amt num ${b < 0 ? "out" : ""}">${w.type === "credit" && b < 0 ? money(-b) : money(b)}</span>
  </button>`;
}

function viewWallets() {
  const t = S.totals(state);
  const groups = Object.keys(S.WALLET_TYPES);
  const visible = state.wallets.filter((w) => ui.showArchived || !w.archived);
  const archivedCount = state.wallets.filter((w) => w.archived).length;
  return `
  <div class="topbar"><h1>錢包</h1><div class="row" style="gap:8px">${hideBtn()}<button class="icon-btn" data-act="new-wallet" aria-label="新增錢包">${ICON.plus}</button></div></div>
  <div class="card">
    <div class="hero-label">所有錢包合計</div>
    <div class="hero-num num">${money(t.assets)}</div>
    ${t.creditOwed ? `<div class="small muted">信用卡 / PayLater 欠 <b class="neg num">${money(t.creditOwed)}</b></div>` : ""}
  </div>
  ${groups.map((g) => {
    const ws = visible.filter((w) => w.type === g);
    if (!ws.length) return "";
    return `<div class="section-title"><span>${S.WALLET_TYPES[g]}</span></div><div class="list-card">${ws.map(walletRow).join("")}</div>`;
  }).join("")}
  ${archivedCount ? `<button class="btn block" data-act="toggle-archived">${ui.showArchived ? "收起已隱藏的錢包" : `顯示已隱藏的錢包 (${archivedCount})`}</button>` : ""}
  <p class="tiny faint" style="margin:14px 4px">付信用卡或 SPayLater 帳單 = 從銀行「轉帳」到那個錢包，不會重複算成支出。</p>`;
}

function viewWallet(id) {
  const w = W(id);
  if (!w) { ui.sub = null; return viewWallets(); }
  const b = S.walletBalance(state, id);
  const txs = state.txs.filter((t) => t.walletId === id || t.toWalletId === id);
  const key = S.monthKey();
  let mIn = 0, mOut = 0;
  for (const t of txs) {
    if (!t.date.startsWith(key) || t.type === "adjust") continue;
    if (t.type === "income" || (t.type === "transfer" && t.toWalletId === id)) mIn += t.amount; else mOut += t.amount;
  }
  return `
  <div class="topbar"><button class="back" data-act="back">‹ 返回</button><button class="btn small" data-act="edit-wallet" data-id="${id}">編輯</button></div>
  <div class="card" style="background:${esc(w.color)};color:#fff">
    <div class="small" style="opacity:.9">${esc(w.name)} · ${S.WALLET_TYPES[w.type]}</div>
    <div class="hero-num num">${w.type === "credit" && b < 0 ? "欠 " + money(-b) : money(b)}</div>
    <div class="small" style="opacity:.9">本月 進 ${money(mIn)} · 出 ${money(mOut)}</div>
  </div>
  <div class="btn-row" style="margin:0 0 12px">
    <button class="btn" data-act="adjust" data-id="${id}">校正餘額</button>
    <button class="btn" data-act="transfer-to" data-id="${id}">${w.type === "credit" ? "還款" : "轉入"}</button>
  </div>
  <div class="card">${txList(txs)}</div>`;
}

function debtStatus(d) {
  const rem = S.debtRemaining(state, d);
  const paid = S.debtPaid(state, d);
  const n = S.nextDue(state, d);
  const paidPeriods = d.periods ? S.schedule(state, d).filter((p) => p.done).length : 0;
  return { rem, paid, n, paidPeriods, pct: d.total ? Math.min(100, Math.round((paid / d.total) * 100)) : 0 };
}

function viewDebts() {
  const t = S.totals(state);
  const key = S.monthKey();
  const active = state.debts.filter((d) => S.debtRemaining(state, d) > 0);
  const done = state.debts.filter((d) => S.debtRemaining(state, d) <= 0);
  const dueThisMonth = active.reduce((s, d) => s + S.dueByMonthEnd(state, d, key), 0);
  const credit = state.wallets.filter((w) => w.type === "credit" && !w.archived).map((w) => ({ w, b: S.walletBalance(state, w.id) })).filter((x) => x.b < 0);
  const today = S.todayStr();
  return `
  <div class="topbar"><h1>欠款 · 分期</h1><button class="icon-btn" data-act="new-debt" aria-label="新增">＋</button></div>
  <div class="card">
    <div class="hero-label">我總共還欠</div>
    <div class="hero-num num ${t.owed ? "neg" : ""}">${money(t.owed)}</div>
    <div class="kpis">
      <div class="kpi"><div class="k">本月要還</div><div class="v num">${money(dueThisMonth)}</div></div>
      <div class="kpi"><div class="k">分期 / 借款</div><div class="v num">${money(t.debtOwed)}</div></div>
      <div class="kpi"><div class="k">信用 / PayLater</div><div class="v num">${money(t.creditOwed)}</div></div>
    </div>
  </div>
  ${active.length ? `<div class="section-title">分期 / 借款</div>` : ""}
  ${active.map((d) => {
    const s = debtStatus(d);
    const days = s.n ? daysBetween(today, s.n.due) : null;
    return `<div class="card">
      <button class="row between" style="width:100%;text-align:left" data-act="open-debt" data-id="${d.id}">
        <span class="grow"><div class="ellipsis" style="font-weight:600">${esc(d.name)}</div><div class="tiny muted">${esc(d.lender || "")}${d.periods ? ` · ${s.paidPeriods}/${d.periods} 期 · 每期 ${money(d.perPeriod)}` : ""}</div></span>
        ${s.n ? dueBadge(s.n, days) : ""}
      </button>
      <div class="progress" style="margin:10px 0 8px"><i style="width:${s.pct}%"></i></div>
      <div class="row between">
        <span class="small muted">還欠 <b class="num" style="color:var(--text)">${money(s.rem)}</b> / ${money(d.total)}</span>
        <button class="btn small primary" data-act="repay" data-id="${d.id}">還款</button>
      </div>
    </div>`;
  }).join("")}
  ${credit.length ? `<div class="section-title">信用卡 / PayLater 帳單</div><div class="card" style="padding:4px 16px">${credit.map(({ w, b }) => `
    <div class="item">
      <span class="emoji" style="background:${esc(w.color)};color:#fff">${esc(w.name.slice(0, 1))}</span>
      <button class="grow" style="text-align:left" data-act="open-wallet" data-id="${w.id}"><div>${esc(w.name)}</div><div class="tiny muted">未還帳單</div></button>
      <span class="amt num neg">${money(-b)}</span>
      <button class="btn small" data-act="transfer-to" data-id="${w.id}">還款</button>
    </div>`).join("")}</div>` : ""}
  ${!active.length && !credit.length ? `<div class="card empty">目前沒有欠款<br><button class="btn primary" style="margin-top:12px" data-act="new-debt">＋ 新增分期或欠款</button></div>` : ""}
  ${done.length ? `<div class="section-title">已還清</div><div class="card" style="padding:4px 16px">${done.map((d) => `
    <button class="item" data-act="open-debt" data-id="${d.id}"><span class="ico">✓</span><span class="grow ellipsis">${esc(d.name)}</span><span class="amt num muted">${money(d.total)}</span></button>`).join("")}</div>` : ""}`;
}

function viewDebt(id) {
  const d = D(id);
  if (!d) { ui.sub = null; return viewDebts(); }
  const s = debtStatus(d);
  const sch = S.schedule(state, d);
  const today = S.todayStr();
  const repays = state.txs.filter((t) => t.type === "repay" && t.debtId === id);
  return `
  <div class="topbar"><button class="back" data-act="back">‹ 返回</button><button class="btn small" data-act="edit-debt" data-id="${id}">編輯</button></div>
  <div class="card">
    <div class="hero-label">${esc(d.name)}${d.lender ? " · " + esc(d.lender) : ""}</div>
    <div class="hero-num num ${s.rem ? "neg" : "pos"}">${s.rem ? "還欠 " + money(s.rem) : "已還清"}</div>
    <div class="progress" style="margin-bottom:8px"><i style="width:${s.pct}%"></i></div>
    <div class="small muted">已還 ${money(s.paid)} / ${money(d.total)} (${s.pct}%)${d.periods ? ` · ${s.paidPeriods}/${d.periods} 期` : ""}</div>
    ${s.rem ? `<div class="btn-row"><button class="btn primary" data-act="repay" data-id="${id}">還款</button></div>` : ""}
  </div>
  ${sch.length ? `<div class="card"><h2>還款時間表</h2><p class="tiny faint" style="margin:-6px 0 4px">點一期可以改那期實際還了多少</p>${sch.map((p) => {
    const status = p.done ? `<span class="badge green">已還</span>` : p.due < today ? `<span class="badge red">逾期</span>` : p.paid ? `<span class="badge amber">已預還 ${money(p.paid)}</span>` : `<span class="badge">未還</span>`;
    let owe;
    if (p.done && p.actual && p.actual !== p.amount) owe = `<span class="right"><div class="num small">${money(p.actual)}</div><div class="t3 num">應還 ${money(p.amount)}</div></span>`;
    else if (!p.done && p.paid) owe = `<span class="right"><div class="num small">${money(p.amount - p.paid)}</div><div class="t3 num" style="text-decoration:line-through">${money(p.amount)}</div></span>`;
    else owe = `<span class="num small">${money(p.amount)}</span>`;
    return `<button class="item" data-act="edit-period" data-id="${esc(id)}" data-i="${p.index}"><span class="grow"><div>第 ${p.index + 1} 期</div><div class="tiny muted">${p.due}</div></span>${owe}${status}<span class="faint">${ICON.chev}</span></button>`;
  }).join("")}</div>` : ""}
  <div class="card"><h2>還款紀錄</h2>${d.paidBefore ? `<div class="item"><span class="ico">✓</span><span class="grow">開始記帳前已還</span><span class="amt num">${money(d.paidBefore)}</span></div>` : ""}${repays.length || d.paidBefore ? txList(repays) : `<div class="empty">還沒有還款紀錄</div>`}</div>
  <p class="tiny faint" style="margin:0 4px 12px">${d.countAs === "purchase" ? "購買時已記為支出，還款不會再算進支出分析。" : "每次還款會算進「支出分析」的「" + esc(C(d.categoryId)?.name || "分期還款") + "」。"}</p>`;
}

function txFilter(f) {
  const q = (ui.q || "").toLowerCase().trim();
  return state.txs.filter((t) => {
    if (f.month && !t.date.startsWith(f.month)) return false;
    if (f.walletId && t.walletId !== f.walletId) return false;
    if (f.categoryId) {
      const cat = t.type === "repay" ? (t.categoryId || D(t.debtId)?.categoryId || "installment") : t.categoryId;
      if (cat !== f.categoryId || !(t.type === "expense" || (t.type === "repay" && D(t.debtId)?.countAs !== "purchase"))) return false;
    }
    if (q) {
      const hay = [t.merchant, t.note, C(t.categoryId)?.name, W(t.walletId)?.name, W(t.toWalletId)?.name, D(t.debtId)?.name, (t.amount / 100).toFixed(2)].join(" ").toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}
function txResults(f) {
  const rows = txFilter(f);
  const spent = rows.reduce((s, t) => s + (S.countsAsSpending(state, t) ? t.amount : 0), 0);
  return `<div class="small muted" style="margin:0 4px 6px">${rows.length} 筆 · 支出 ${money(spent)}</div><div class="card">${txList(rows)}</div>`;
}
function viewTxs(f) {
  const title = [f.month ? monthLabel(f.month) : "", f.categoryId ? C(f.categoryId)?.name : "", f.walletId ? W(f.walletId)?.name : ""].filter(Boolean).join(" · ") || "全部紀錄";
  return `
  <div class="topbar"><button class="back" data-act="back">‹ 返回</button><b>${esc(title)}</b><span style="width:50px"></span></div>
  <input id="tx-search" class="search" type="search" placeholder="搜尋商家、備註、金額" value="${esc(ui.q)}">
  <div id="tx-results">${txResults(f)}</div>`;
}

// ---------- analysis ----------

function viewStats() {
  const key = ui.statsMonth;
  const m = S.monthStats(state, key);
  const prevKey = S.shiftMonth(key, -1);
  const prev = S.monthStats(state, prevKey);
  const [y, mo] = key.split("-").map(Number);
  const daysInMonth = new Date(y, mo, 0).getDate();
  const isCurrent = key === S.monthKey();
  const isFuture = key > S.monthKey();
  const elapsed = isCurrent ? new Date().getDate() : isFuture ? 0 : daysInMonth;
  const avg = elapsed ? Math.round(m.spent / elapsed) : 0;
  const diff = m.spent - prev.spent;
  const diffPct = prev.spent ? Math.round((diff / prev.spent) * 100) : null;

  // Category segments: entities with a fixed slot keep their color; the rest fold into 其他.
  const segs = [];
  let otherVal = 0;
  for (const c of m.byCategory) {
    const color = catColor(c.key);
    if (color === OTHER) otherVal += c.amount;
    else segs.push({ key: c.key, label: C(c.key)?.name || "未分類", emoji: C(c.key)?.emoji || "📦", value: c.amount, color });
  }
  if (otherVal) segs.push({ key: "_other", label: "其他", emoji: "📦", value: otherVal, color: OTHER });

  const days = Array.from({ length: daysInMonth }, (_, i) => {
    const ds = `${key}-${S.pad(i + 1)}`;
    return { label: `${mo}/${i + 1}`, value: m.byDay.find((d) => d.key === ds)?.amount || 0, tick: [1, 10, 20, daysInMonth].includes(i + 1) ? String(i + 1) : "", future: isCurrent && i + 1 > elapsed };
  });
  const trend = Array.from({ length: 6 }, (_, i) => {
    const k = S.shiftMonth(key, i - 5);
    const v = S.monthStats(state, k).spent;
    return { label: `${+k.slice(5)}月`, value: v, highlight: k === key, tip: `${monthLabel(k)} · 支出 ${money(v)}` };
  });
  const maxWallet = Math.max(...m.byWallet.map((w) => w.amount), 1);

  return `
  <div class="topbar"><h1>分析</h1></div>
  <div class="month-nav"><button data-act="month" data-d="-1" aria-label="上個月">‹</button><b>${monthLabel(key)}</b><button data-act="month" data-d="1" aria-label="下個月">›</button></div>
  <div class="card">
    <div class="hero-label">本月支出</div>
    <div class="hero-num num">${money(m.spent)}</div>
    ${diffPct !== null ? `<div class="small" style="margin:-4px 0 10px">${diff > 0 ? `<span class="badge red">▲ ${diffPct}%</span>` : `<span class="badge green">▼ ${Math.abs(diffPct)}%</span>`} <span class="muted">比上月${diff > 0 ? "多" : "少"} ${money(Math.abs(diff))}</span></div>` : ""}
    <div class="kpis">
      <div class="kpi"><div class="k">日均</div><div class="v num">${money(avg)}</div></div>
      <div class="kpi"><div class="k">收入</div><div class="v num">${money(m.income)}</div></div>
      <div class="kpi"><div class="k">結餘</div><div class="v num ${m.income - m.spent < 0 ? "neg" : ""}">${money(m.income - m.spent)}</div></div>
    </div>
  </div>
  ${m.spent ? `
  <div class="card"><h2>錢花在哪裡</h2>
    <div class="donut-wrap">${donut(segs, "共 " + m.count + " 筆", money(m.spent))}
      <div class="legend">${segs.map((s) => `<button class="lg" ${s.key === "_other" ? "" : `data-act="cat-txs" data-id="${esc(s.key)}"`}><span class="dot" style="background:${s.color}"></span><span class="ellipsis">${esc(s.emoji)} ${esc(s.label)}</span><span class="num muted">${Math.round((s.value / m.spent) * 100)}%</span></button>`).join("")}</div>
    </div>
    <button class="toggle-table" data-act="toggle-table">${ui.showTable ? "隱藏表格" : "以表格顯示"}</button>
    ${ui.showTable ? `<table class="data"><tr><th>分類</th><th>金額</th></tr>${m.byCategory.map((c) => `<tr><td>${esc(C(c.key)?.name || "未分類")}</td><td class="num">${money(c.amount)}</td></tr>`).join("")}</table>` : ""}
  </div>
  <div class="card"><h2>每日支出</h2>${dailyBars(days, avg)}</div>
  <div class="card"><h2>近 6 個月</h2>${barsV(trend)}</div>
  <div class="card"><h2>用哪個錢包付</h2><div class="bars-h">${m.byWallet.map((x) => {
    const w = W(x.key);
    return `<div class="bh"><div class="row between"><span>${esc(w?.name || "不經錢包（分期購買）")}</span><span class="num muted">${money(x.amount)}</span></div><div class="track" data-tip="${esc(w?.name || "不經錢包")} · ${money(x.amount)}"><i style="width:${(x.amount / maxWallet) * 100}%;background:${esc(w?.color || "var(--series-other)")}"></i></div></div>`;
  }).join("")}</div></div>
  ${m.byMerchant.length ? `<div class="card"><h2>花最多的商家</h2>${m.byMerchant.slice(0, 6).map((x, i) => {
    const count = S.spendingTxs(state).filter((t) => t.date.startsWith(key) && (t.merchant || "").trim() === x.key).length;
    return `<div class="item"><span class="emoji">${i + 1}</span><span class="grow ellipsis">${esc(x.key)}</span><span class="tiny muted">${count} 次</span><span class="amt num">${money(x.amount)}</span></div>`;
  }).join("")}</div>` : ""}
  <div class="card"><h2>觀察</h2>${insights(m, prev, { isCurrent, elapsed, daysInMonth }).map((s) => `<div class="insight">${s}</div>`).join("")}</div>
  ` : `<div class="card empty">${monthLabel(key)}還沒有支出紀錄</div>`}`;
}

function insights(m, prev, { isCurrent, elapsed, daysInMonth }) {
  const out = [];
  const top = m.byCategory[0];
  if (top) out.push(`<i class="idot"></i><span>最大筆的是 <b>${esc(C(top.key)?.name || "未分類")}</b>，佔 ${Math.round((top.amount / m.spent) * 100)}%（${money(top.amount)}）</span>`);
  if (isCurrent && elapsed >= 3 && elapsed < daysInMonth) {
    const proj = Math.round((m.spent / elapsed) * daysInMonth);
    out.push(`<i class="idot"></i><span>照這個速度，這個月大約會花 <b>${money(proj)}</b>${prev.spent ? `（上月 ${money(prev.spent)}）` : ""}</span>`);
  }
  const prevBy = Object.fromEntries(prev.byCategory.map((c) => [c.key, c.amount]));
  const ups = m.byCategory
    .map((c) => ({ ...c, before: prevBy[c.key] || 0 }))
    .filter((c) => c.before > 0 && c.amount - c.before >= 5000 && c.amount / c.before >= 1.2)
    .sort((a, b) => b.amount - b.before - (a.amount - a.before));
  for (const c of ups.slice(0, 2)) {
    out.push(`<i class="idot warn"></i><span><b>${esc(C(c.key)?.name || "未分類")}</b> 比上月多 ${money(c.amount - c.before)}（+${Math.round((c.amount / c.before - 1) * 100)}%）</span>`);
  }
  const inst = m.byCategory.find((c) => c.key === "installment");
  if (inst && inst.amount / m.spent >= 0.15) out.push(`<i class="idot warn"></i><span>分期還款佔支出 ${Math.round((inst.amount / m.spent) * 100)}%，新的分期要小心</span>`);
  if (m.income) {
    const rate = Math.round(((m.income - m.spent) / m.income) * 100);
    out.push(rate >= 0 ? `<i class="idot good"></i><span>收入存下了 ${rate}%</span>` : `<i class="idot warn"></i><span>花的比賺的多 ${money(m.spent - m.income)}</span>`);
  }
  if (!out.length) out.push(`<i class="idot"></i><span>多記幾筆就會有分析</span>`);
  return out;
}

// ---------- sheets ----------

function openSheet(html) {
  const sheet = $("#sheet");
  const reopening = !sheet.hidden;
  sheet.innerHTML = `<div class="grab"></div>${html}`;
  // Re-render of the same sheet keeps its scroll; a new sheet starts at the top.
  if (!reopening) sheet.scrollTop = 0;
  sheet.hidden = false;
  $("#sheet-backdrop").hidden = false;
  document.body.style.overflow = "hidden";
}
function closeSheet() {
  $("#sheet").hidden = true;
  $("#sheet-backdrop").hidden = true;
  document.body.style.overflow = "";
  draft = null;
}

let draft = null;

function newDraft(over = {}) {
  const lastWallet = [...state.txs].reverse().find((t) => t.type === "expense")?.walletId;
  return { type: "expense", amount: "", walletId: lastWallet || state.wallets.find((w) => !w.archived)?.id, toWalletId: null, categoryId: null, debtId: null, merchant: "", note: "", date: S.nowLocal(), source: "manual", scan: "", ...over };
}

function readDraftInputs() {
  if (!draft) return;
  const g = (id) => $("#" + id)?.value;
  if ($("#f-amount")) draft.amount = g("f-amount");
  if ($("#f-merchant")) draft.merchant = g("f-merchant");
  if ($("#f-note")) draft.note = g("f-note");
  if ($("#f-date")) draft.date = g("f-date");
  if ($("#f-scan")) draft.scan = g("f-scan");
}

function walletChips(field, selected, exclude) {
  return `<div class="chips">${state.wallets.filter((w) => (!w.archived || w.id === selected) && w.id !== exclude).map((w) =>
    `<button class="chip ${w.id === selected ? "on" : ""}" data-act="d-set" data-k="${field}" data-v="${w.id}"><span class="dot" style="background:${esc(w.color)}"></span>${esc(w.name)}</button>`).join("")}</div>`;
}

function possibleDuplicate() {
  const cents = parseRM(draft.amount);
  if (!cents || draft.id) return null;
  const t0 = new Date(draft.date).getTime();
  return state.txs.find((t) => t.amount === cents && t.walletId === draft.walletId && Math.abs(new Date(t.date).getTime() - t0) < 10 * 60e3);
}

function renderTxSheet() {
  const d = draft;
  const types = ["expense", "income", "transfer"].concat(state.debts.some((x) => S.debtRemaining(state, x) > 0) || d.type === "repay" ? ["repay"] : []);
  const cats = state.categories.filter((c) => (d.type === "income" ? c.kind === "income" : c.kind !== "income"));
  const dup = possibleDuplicate();
  const activeDebts = state.debts.filter((x) => S.debtRemaining(state, x) > 0 || x.id === d.debtId);
  let body = "";
  if (d.type === "repay") {
    body = `<div class="label">還哪一筆</div><div class="chips">${activeDebts.map((x) => `<button class="chip ${x.id === d.debtId ? "on" : ""}" data-act="d-debt" data-v="${esc(x.id)}">${esc(x.name)}</button>`).join("")}</div>
      ${d.debtId && D(d.debtId) ? repayHelper(D(d.debtId), d.id) : ""}
      <div class="label">從哪個錢包付</div>${walletChips("walletId", d.walletId)}`;
  } else if (d.type === "transfer") {
    body = `<div class="label">從</div>${walletChips("walletId", d.walletId)}<div class="label">到</div>${walletChips("toWalletId", d.toWalletId, d.walletId)}
      <p class="tiny faint" style="margin:-4px 4px 10px">充值 TNG、還信用卡 / SPayLater 帳單都用轉帳。</p>`;
  } else {
    body = `<div class="label">${d.type === "income" ? "進哪個錢包" : "用哪個錢包付"}</div>${walletChips("walletId", d.walletId)}
      <div class="label">分類</div><div class="chips">${cats.map((c) => `<button class="chip ${c.id === d.categoryId ? "on" : ""}" data-act="d-set" data-k="categoryId" data-v="${esc(c.id)}">${esc(c.emoji)} ${esc(c.name)}</button>`).join("")}</div>
      <label class="field"><span>${d.type === "income" ? "來源" : "商家 / 項目"}</span><input id="f-merchant" value="${esc(d.merchant)}" placeholder="${d.type === "income" ? "例如：公司、朋友名字" : "例如：Tealive"}" autocomplete="off"></label>`;
  }
  openSheet(`
    <h3>${d.id ? "編輯紀錄" : d.inboxId ? "確認雙擊紀錄" : d.type === "repay" ? "還款" : "記一筆"}<button data-act="close">取消</button></h3>
    ${d.inboxId ? `<div class="small muted" style="margin:-6px 0 10px">${ui.inbox.length > 1 ? `還有 ${ui.inbox.length - 1} 筆待確認 · ` : ""}辨識把握 ${Math.round((d.confidence || 0) * 100)}%，請檢查金額</div>` : ""}
    ${d.type !== "adjust" ? `<div class="seg">${types.map((t) => `<button class="${t === d.type ? "on" : ""}" data-act="d-type" data-v="${t}">${TYPE_LABEL[t]}</button>`).join("")}</div>` : ""}
    <div class="amount-input"><span>RM</span><input id="f-amount" inputmode="decimal" placeholder="0.00" value="${esc(d.amount)}" autocomplete="off"></div>
    ${d.failed ? `<div class="notice warn small">截圖寫著付款失敗 / 處理中，確定真的有扣錢再儲存</div>` : ""}
    ${d.walletGuessed && d.source === "scan" && d.type !== "repay" ? `<div class="notice warn small">沒認出是哪個錢包，請在下面選</div>` : ""}
    ${dup ? `<div class="notice warn small">10 分鐘內已有一筆同金額、同錢包的紀錄（${esc(txTitle(dup))}），會不會重複？</div>` : ""}
    ${body}
    <label class="field"><span>備註</span><input id="f-note" value="${esc(d.note)}" autocomplete="off"></label>
    <label class="field"><span>時間</span><input id="f-date" type="datetime-local" value="${esc(d.date)}"></label>
    ${d.type !== "repay" && !d.id ? `<details class="scan-box" ${d.scan ? "open" : ""}><summary>貼上截圖文字自動填</summary>
      <textarea id="f-scan" placeholder="在相簿長按截圖文字 →「拷貝」，貼在這裡">${esc(d.scan)}</textarea>
      <div class="btn-row" style="margin-top:8px"><button class="btn small" data-act="d-paste">讀取剪貼簿</button><button class="btn small primary" data-act="d-parse">辨識</button></div>
    </details>` : ""}
    <div class="btn-row">
      ${d.id ? `<button class="btn danger" data-act="d-delete">刪除</button>` : ""}
      ${d.inboxId ? `<button class="btn danger" data-act="d-discard">丟掉</button>` : ""}
      <button class="btn primary" data-act="d-save" style="flex:2">儲存</button>
    </div>`);
  if (d.type === "repay") { $("#f-amount").addEventListener("input", updateRepayPreview); updateRepayPreview(); }
  if (!d.amount && !d.id) setTimeout(() => $("#f-amount")?.focus(), 250);
}

// Quick amounts + a live line saying what next month looks like after this repayment.
function repayHelper(debt, editingId) {
  const p = S.previewRepay(state, debt, 0, editingId);
  const opts = [];
  if (p.owingNow > 0) opts.push(["還這期", p.owingNow]);
  const two = S.previewRepay(state, debt, p.owingNow, editingId);
  if (two.next && p.owingNow + two.next.owing < p.remainingBefore) opts.push(["多還一期", p.owingNow + two.next.owing]);
  if (p.remainingBefore > 0) opts.push(["全部還清", p.remainingBefore]);
  return `<div class="chips">${opts.map(([label, c]) => `<button class="chip" data-act="d-amt" data-v="${c}">${label} <span class="muted num">${formatCents(c)}</span></button>`).join("")}</div>
    <div id="repay-preview" class="repay-preview"></div>`;
}

function shortDate(day) { const [, m, dd] = day.split("-"); return `${+m}月${+dd}日`; }

function updateRepayPreview() {
  const el = $("#repay-preview");
  const debt = draft && D(draft.debtId);
  if (!el || !debt) return;
  const amount = toCents($("#f-amount").value.replace(/[^\d.,]/g, "")) || 0;
  const mode = draft.extra === "spread" ? "spread" : "next";
  const p = S.previewRepay(state, debt, amount, draft.id, S.todayStr(), mode);
  const f = formatCents;
  const canSpread = p.extra > 0 && !p.over && !!p.next && p.laterOpen > 1;
  const choice = canSpread ? `<div class="label" style="margin:0 0 6px">多還的 ${f(p.extra)} 要怎麼算？</div>
    <div class="seg" style="margin-bottom:8px"><button class="${mode === "next" ? "on" : ""}" data-act="d-extra" data-v="next">先抵下一期</button><button class="${mode === "spread" ? "on" : ""}" data-act="d-extra" data-v="spread">平均分到之後每期</button></div>` : "";
  let html;
  if (!amount) html = `這期要還 <b class="num">${f(p.owingNow)}</b>，多還的會自動算進下一期。`;
  else if (p.over > 0) html = `<span class="out">比剩下的欠款多 ${f(p.over)}</span>，最多只要還 <b class="num">${f(p.remainingBefore)}</b>。`;
  else if (!p.next) html = `這筆會<b>全部還清</b>。`;
  else if (amount < p.owingNow) html = `這期還差 <b class="num">${f(p.owingNow - amount)}</b>。`;
  else if (p.next.index === p.beforeIndex) html = `這期還差 <b class="num">${f(p.next.owing)}</b>。`;
  else if (mode === "spread" && canSpread) {
    const less = p.next.owingBefore - p.next.owing;
    html = `多還 <b class="num">${f(p.extra)}</b> 平均分到之後 ${p.laterOpen} 期，每期再少還約 <b class="num in">${f(less)}</b>。下一期 ${shortDate(p.next.due)} 要還 <b class="num">${f(p.next.owing)}</b> <span class="faint">（現在是 ${f(p.next.owingBefore)}）</span>，還剩 ${f(p.remainingAfter)}。`;
  } else {
    const skipped = p.next.index - (p.beforeIndex ?? 0) - 1;
    const line = p.next.owing < p.next.owingBefore
      ? `下一期 ${shortDate(p.next.due)} 只要還 <b class="num in">${f(p.next.owing)}</b> <span class="faint">（現在是 ${f(p.next.owingBefore)}）</span>`
      : `下一期 ${shortDate(p.next.due)} 要還 <b class="num">${f(p.next.owing)}</b>`;
    html = (p.extra ? `多還 <b class="num">${f(p.extra)}</b>${skipped > 0 ? `，之後 ${skipped} 期已經付好` : ""}。` : "這期還清。") + line + `，還剩 ${f(p.remainingAfter)}。`;
  }
  el.innerHTML = choice + html;
}

function openTxSheet(over) { draft = newDraft(over); renderTxSheet(); }

function applyParsed(p) {
  if (p.amount) draft.amount = rmInput(p.amount);
  if (p.type && p.type !== draft.type) draft.type = p.type;
  if (p.walletId) {
    if (p.type === "transfer") {
      draft.toWalletId = p.walletId;
      draft.walletId = p.fromWalletId || (draft.walletId !== p.walletId ? draft.walletId : state.wallets.find((w) => w.type === "bank")?.id || null);
    } else draft.walletId = p.walletId;
  }
  draft.walletGuessed = !p.walletId;
  draft.failed = !!p.failed;
  if (p.merchant) draft.merchant = p.merchant;
  if (p.categoryId) draft.categoryId = p.categoryId;
  if (p.date) draft.date = p.date;
  draft.confidence = p.confidence;
  draft.source = "scan";
}

function parseCtx() { return { wallets: state.wallets.filter((w) => !w.archived), categories: state.categories, merchantMap: state.merchantMap }; }

function saveDraft() {
  readDraftInputs();
  const d = draft;
  const cents = parseRM(d.amount);
  if (!cents || cents <= 0) return toast("請輸入金額");
  if (!d.date) return toast("請選時間");
  if (d.type === "repay" && !d.debtId) return toast("請選要還哪一筆");
  if (d.type !== "adjust" && !d.walletId && !(d.id && d.type === "expense")) return toast("請選錢包");
  if (d.type === "transfer" && (!d.toWalletId || d.toWalletId === d.walletId)) return toast("請選要轉到哪個錢包");
  const tx = {
    id: d.id || S.uid(),
    type: d.type,
    amount: d.type === "adjust" ? d.adjustSign * cents : cents,
    walletId: d.walletId || null,
    toWalletId: d.type === "transfer" ? d.toWalletId : null,
    categoryId: d.type === "expense" || d.type === "income" ? d.categoryId || (d.type === "income" ? "other_in" : "other") : null,
    debtId: d.type === "repay" ? d.debtId : d.type === "expense" ? d.purchaseDebtId || null : null,
    merchant: d.type === "expense" || d.type === "income" ? (d.merchant || "").trim() : "",
    note: (d.note || "").trim(),
    date: d.date,
    source: d.source || "manual",
  };
  if (d.inboxId || d.keepInboxId) tx.inboxId = d.inboxId || d.keepInboxId;
  if (tx.type === "repay" && d.extra === "spread") tx.extra = "spread";
  if (tx.type === "repay") {
    const debt = D(tx.debtId);
    const rem = S.debtRemaining(state, debt) + (d.id ? state.txs.find((t) => t.id === d.id)?.amount || 0 : 0);
    if (cents > rem && !confirm(`還款金額比剩下的欠款 ${money(rem)} 多，確定嗎？`)) return;
  }
  if (tx.type === "expense" && tx.merchant && d.categoryId) S.learnMerchant(state, tx.merchant, tx.categoryId);
  const i = state.txs.findIndex((t) => t.id === tx.id);
  if (i >= 0) state.txs[i] = tx; else state.txs.push(tx);
  const inboxId = d.inboxId;
  closeSheet();
  commit(i >= 0 ? "已更新" : `已記錄 ${money(cents)}`);
  if (inboxId) finishInboxItem(inboxId);
}

// ---------- wallet / debt / adjust sheets ----------

let wdraft = null;
function openWalletSheet(id) {
  const w = id ? W(id) : null;
  wdraft = w ? { ...w, keywords: (w.keywords || []).join(", ") } : { name: "", type: "ewallet", color: S.COLORS[state.wallets.length % S.COLORS.length], keywords: "", balance: "" };
  renderWalletSheet();
}
function renderWalletSheet() {
  const w = wdraft;
  const hasTx = w.id && state.txs.some((t) => t.walletId === w.id || t.toWalletId === w.id);
  openSheet(`
    <h3>${w.id ? "編輯錢包" : "新增錢包"}<button data-act="close">取消</button></h3>
    <label class="field"><span>名稱</span><input id="w-name" value="${esc(w.name)}" placeholder="例如：Boost、Maybank、Atome" autocomplete="off"></label>
    <div class="label">類型</div>
    <div class="chips">${Object.entries(S.WALLET_TYPES).map(([k, v]) => `<button class="chip ${k === w.type ? "on" : ""}" data-act="w-type" data-v="${k}">${v}</button>`).join("")}</div>
    ${w.id ? "" : `<label class="field"><span>${w.type === "credit" ? "目前欠款（沒有就留空）" : "目前餘額"}</span><input id="w-balance" inputmode="decimal" placeholder="0.00" value="${esc(w.balance)}"></label>`}
    <div class="label">顏色</div>
    <div class="swatches">${S.COLORS.map((c) => `<button class="swatch ${c === w.color ? "on" : ""}" style="background:${c}" data-act="w-color" data-v="${c}" aria-label="顏色"></button>`).join("")}</div>
    <label class="field"><span>截圖辨識關鍵字（用逗號分開）</span><input id="w-keywords" value="${esc(w.keywords)}" placeholder="例如：boost, boost wallet" autocomplete="off"></label>
    ${w.id ? `<p class="tiny faint" style="margin:0 4px 10px">要改餘額請用錢包頁的「校正餘額」，歷史紀錄才會對得上。</p>` : ""}
    <div class="btn-row">
      ${w.id ? hasTx ? `<button class="btn" data-act="w-archive">${w.archived ? "取消隱藏" : "隱藏"}</button>` : `<button class="btn danger" data-act="w-delete">刪除</button>` : ""}
      <button class="btn primary" data-act="w-save" style="flex:2">儲存</button>
    </div>`);
}
function readWalletInputs() {
  wdraft.name = $("#w-name")?.value ?? wdraft.name;
  wdraft.keywords = $("#w-keywords")?.value ?? wdraft.keywords;
  if ($("#w-balance")) wdraft.balance = $("#w-balance").value;
}
function saveWallet() {
  readWalletInputs();
  const w = wdraft;
  if (!w.name.trim()) return toast("請輸入名稱");
  const keywords = w.keywords.split(/[,，]/).map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (w.id) {
    Object.assign(W(w.id), { name: w.name.trim(), type: w.type, color: w.color, keywords, archived: !!w.archived });
  } else {
    const bal = parseRM(w.balance) || 0;
    state.wallets.push({ id: S.uid(), name: w.name.trim(), type: w.type, color: w.color, keywords, archived: false, opening: w.type === "credit" ? -bal : bal });
  }
  closeSheet();
  commit("已儲存錢包");
}

let ddraft = null;
const LENDERS = ["SPayLater", "Atome", "Grab PayLater", "Boost PayFlex", "信用卡分期", "銀行貸款", "朋友 / 家人"];
function openDebtSheet(id) {
  const d = id ? D(id) : null;
  ddraft = d
    ? { ...d, totalRM: rmInput(d.total), perRM: rmInput(d.perPeriod), paidPeriods: d.periods && d.perPeriod ? Math.round((d.paidBefore || 0) / d.perPeriod) : 0, paidPeriods0: d.periods && d.perPeriod ? Math.round((d.paidBefore || 0) / d.perPeriod) : 0, paidBeforeRM: rmInput(d.paidBefore), perTouched: !!d.periods && d.perPeriod !== Math.ceil(d.total / d.periods) }
    : { name: "", lender: "", totalRM: "", periods: 3, perRM: "", firstDue: S.addMonths(S.todayStr(), 1), paidPeriods: 0, paidBeforeRM: "", countAs: "repayment", categoryId: "installment", purchaseCat: "shopping", perTouched: false };
  renderDebtSheet();
}
function renderDebtSheet() {
  const d = ddraft;
  const cats = state.categories.filter((c) => c.kind !== "income");
  openSheet(`
    <h3>${d.id ? "編輯欠款" : "新增分期 / 欠款"}<button data-act="close">取消</button></h3>
    <label class="field"><span>名稱</span><input id="d-name" value="${esc(d.name)}" placeholder="例如：iPhone 17、借 Ali" autocomplete="off"></label>
    <div class="label">跟誰欠</div>
    <div class="chips">${LENDERS.map((l) => `<button class="chip ${l === d.lender ? "on" : ""}" data-act="dd-lender" data-v="${esc(l)}">${esc(l)}</button>`).join("")}</div>
    ${/paylater|spaylater|atome|payflex/i.test(d.lender || "") && !d.id ? `<p class="tiny faint" style="margin:-4px 4px 10px">如果這筆已經用「${esc(d.lender)}」錢包記成支出，就不要再加分期，否則欠款會算兩次。</p>` : ""}
    <div class="field-row">
      <label class="field"><span>總共要還 (RM)</span><input id="d-total" inputmode="decimal" value="${esc(d.totalRM)}" placeholder="0.00"></label>
      <label class="field"><span>分幾期（0 = 不分期）</span><input id="d-periods" inputmode="numeric" value="${esc(d.periods)}"></label>
    </div>
    <div class="field-row">
      <label class="field"><span>每期 (RM)</span><input id="d-per" inputmode="decimal" value="${esc(d.perRM)}" placeholder="自動計算"></label>
      <label class="field"><span>${+d.periods ? "第一期到期日" : "到期日（可留空）"}</span><input id="d-first" type="date" value="${esc(d.firstDue || "")}"></label>
    </div>
    ${+d.periods ? `<label class="field"><span>開始記帳前已經還了幾期</span><input id="d-paidp" inputmode="numeric" value="${esc(d.paidPeriods)}"></label>`
      : `<label class="field"><span>開始記帳前已經還了 (RM)</span><input id="d-paidrm" inputmode="decimal" value="${esc(d.paidBeforeRM)}" placeholder="0.00"></label>`}
    ${d.id ? "" : `
    <div class="label">怎樣算進支出分析</div>
    <div class="seg">
      <button class="${d.countAs === "repayment" ? "on" : ""}" data-act="dd-count" data-v="repayment">每期還款才算</button>
      <button class="${d.countAs === "purchase" ? "on" : ""}" data-act="dd-count" data-v="purchase">現在記成一筆購物</button>
    </div>
    <p class="tiny faint" style="margin:-4px 4px 10px">${d.countAs === "repayment" ? "適合舊的分期：每還一期，那期的錢算一次支出。" : "適合剛買的東西：整筆金額現在算支出（不扣錢包），之後還款不會重複算。"}</p>`}
    <div class="label">${d.countAs === "purchase" && !d.id ? "購物分類" : "還款算哪一類"}</div>
    <div class="chips">${cats.map((c) => {
      const field = d.countAs === "purchase" && !d.id ? "purchaseCat" : "categoryId";
      return `<button class="chip ${c.id === d[field] ? "on" : ""}" data-act="dd-cat" data-k="${field}" data-v="${esc(c.id)}">${esc(c.emoji)} ${esc(c.name)}</button>`;
    }).join("")}</div>
    <div class="btn-row">
      ${d.id ? `<button class="btn danger" data-act="dd-delete">刪除</button>` : ""}
      <button class="btn primary" data-act="dd-save" style="flex:2">儲存</button>
    </div>`);
  const recalc = () => {
    if (ddraft.perTouched) return;
    const total = parseRM($("#d-total").value), n = parseInt($("#d-periods").value, 10);
    $("#d-per").value = total && n > 0 ? rmInput(Math.ceil(total / n)) : "";
  };
  $("#d-total").addEventListener("input", recalc);
  $("#d-periods").addEventListener("input", recalc);
  $("#d-periods").addEventListener("change", () => { readDebtInputs(); renderDebtSheet(); });
  $("#d-per").addEventListener("input", () => { ddraft.perTouched = !!$("#d-per").value; });
}
function readDebtInputs() {
  const d = ddraft, g = (id) => $("#" + id)?.value;
  d.name = g("d-name") ?? d.name;
  d.totalRM = g("d-total") ?? d.totalRM;
  d.periods = g("d-periods") ?? d.periods;
  d.perRM = g("d-per") ?? d.perRM;
  d.firstDue = g("d-first") ?? d.firstDue;
  if ($("#d-paidp")) d.paidPeriods = g("d-paidp");
  if ($("#d-paidrm")) d.paidBeforeRM = g("d-paidrm");
}
function saveDebt() {
  readDebtInputs();
  const d = ddraft;
  const total = parseRM(d.totalRM);
  const periods = Math.max(0, parseInt(d.periods, 10) || 0);
  if (!d.name.trim()) return toast("請輸入名稱");
  if (!total) return toast("請輸入總額");
  if (periods > 120) return toast("期數太多了");
  const perPeriod = periods ? parseRM(d.perRM) || Math.ceil(total / periods) : total;
  if (periods && perPeriod * (periods - 1) >= total) return toast("每期金額 × 期數 超過總額，請檢查");
  if (periods && !d.firstDue) return toast("請選第一期到期日");
  const paidP = Math.min(periods, Math.max(0, parseInt(d.paidPeriods, 10) || 0));
  let paidBefore = 0;
  // Paid-periods field untouched: keep exactly what was recorded (incl. per-instalment amounts).
  const keepHistory = d.id && periods && paidP === d.paidPeriods0 && D(d.id).periods === periods;
  if (keepHistory) paidBefore = Math.min(total, D(d.id).paidBefore || 0);
  else if (periods) for (let i = 0; i < paidP; i++) paidBefore += S.periodAmount({ periods, perPeriod, total }, i);
  else paidBefore = Math.min(total, parseRM(d.paidBeforeRM) || 0);
  const rec = { name: d.name.trim(), lender: d.lender || "", total, periods, perPeriod, firstDue: d.firstDue || "", paidBefore, categoryId: d.categoryId || "installment" };
  if (d.id) {
    const debt = D(d.id);
    Object.assign(debt, rec);
    if (!keepHistory) delete debt.history;
    const buy = debt.countAs === "purchase" && state.txs.find((t) => t.type === "expense" && t.debtId === debt.id);
    if (buy) Object.assign(buy, { amount: total, merchant: debt.name });
  } else {
    const debt = { id: S.uid(), ...rec, countAs: d.countAs, createdAt: S.nowLocal() };
    state.debts.push(debt);
    if (d.countAs === "purchase") {
      state.txs.push({ id: S.uid(), type: "expense", amount: total, walletId: null, toWalletId: null, categoryId: d.purchaseCat || "shopping", debtId: debt.id, merchant: debt.name, note: `分期 · ${debt.lender || ""}`.trim(), date: S.nowLocal(), source: "manual" });
    }
  }
  closeSheet();
  commit("已儲存");
}

// ---------- one instalment ----------
let pdraft = null;

function canEditHistory(sch, i) {
  // History is what was paid before tracking, so only instalments before the first tracked repayment.
  const firstTx = sch.findIndex((r) => r.txIds.length);
  return !sch[i].txIds.length && (firstTx < 0 || i < firstTx);
}

function openPeriodSheet(debtId, i) {
  const d = D(debtId);
  const sch = S.schedule(state, d);
  const row = sch[i];
  if (!row) return;
  const hist = d.history?.find((e) => e.i === i);
  pdraft = { debtId, i, amount: rmInput(row.fromHistory ? row.actual : 0), extra: hist?.extra === "spread" ? "spread" : "next" };
  const head = `<h3>第 ${i + 1} 期 · ${row.due}<button data-act="close">取消</button></h3>
    <p class="small muted" style="margin:-6px 0 12px">應還 ${formatCents(row.amount)}${row.paid && !row.done ? `，已付 ${formatCents(row.paid)}，還差 ${formatCents(row.amount - row.paid)}` : ""}</p>`;
  if (row.txIds.length) {
    const txs = row.txIds.map((id) => state.txs.find((t) => t.id === id)).filter(Boolean);
    openSheet(`${head}
      <p class="small" style="margin:0 2px 8px">這期是用下面的還款紀錄付的，點紀錄就能改金額或多還的算法。</p>
      <div class="list-card">${txs.map(txRow).join("")}</div>
      ${!row.done ? `<button class="btn block primary" data-act="repay" data-id="${esc(debtId)}">還這期剩下的</button>` : ""}`);
    return;
  }
  if (!canEditHistory(sch, i)) {
    openSheet(`${head}<p class="small" style="margin:0 2px 12px">${row.paid ? "這期還沒付清，多還的部分已經先抵了一些。" : "這期還沒付。"}</p><button class="btn block primary" data-act="repay" data-id="${esc(debtId)}">還款</button>`);
    return;
  }
  openSheet(`${head}
    <div class="label">這期實際還了多少</div>
    <div class="amount-input"><span>RM</span><input id="p-amount" inputmode="decimal" placeholder="0.00" value="${esc(pdraft.amount)}" autocomplete="off"></div>
    <div id="period-preview" class="repay-preview"></div>
    <p class="tiny faint" style="margin:0 4px 12px">這是開始用 Duit 之前的還款，只改欠款，不會動到錢包餘額。之後的還款請用「還款」記錄。</p>
    <div class="btn-row">
      ${row.fromHistory ? `<button class="btn danger" data-act="p-clear">這期沒還</button>` : ""}
      <button class="btn primary" data-act="p-save" style="flex:2">儲存</button>
    </div>`);
  $("#p-amount").addEventListener("input", updatePeriodPreview);
  updatePeriodPreview();
}

// Preview on a copy of the debt, so nothing changes until Save.
function periodResult(cents) {
  const d = D(pdraft.debtId);
  const copy = JSON.parse(JSON.stringify(d));
  S.setHistoryPayment(state, copy, pdraft.i, cents, pdraft.extra);
  const st = { ...state, debts: state.debts.map((x) => (x.id === d.id ? copy : x)) };
  return { before: S.nextDue(state, d), after: S.nextDue(st, copy), remaining: S.debtRemaining(st, copy), row: S.schedule(state, d)[pdraft.i], laterOpen: S.schedule(st, copy).filter((r) => r.index > pdraft.i && !r.done).length };
}

function updatePeriodPreview() {
  const el = $("#period-preview");
  if (!el || !pdraft) return;
  pdraft.amount = $("#p-amount").value;
  const cents = toCents(pdraft.amount.replace(/[^\d.,]/g, "")) || 0;
  const r = periodResult(cents);
  const f = formatCents;
  const extra = cents - r.row.amount;
  const choice = extra > 0 && r.laterOpen > 1 ? `<div class="label" style="margin:0 0 6px">多還的 ${f(extra)} 要怎麼算？</div>
    <div class="seg" style="margin-bottom:8px"><button class="${pdraft.extra === "next" ? "on" : ""}" data-act="p-extra" data-v="next">先抵下一期</button><button class="${pdraft.extra === "spread" ? "on" : ""}" data-act="p-extra" data-v="spread">平均分到之後每期</button></div>` : "";
  let line;
  if (!r.after) line = "改完這筆就全部還清了。";
  else {
    const changed = !r.before || r.before.index !== r.after.index || r.before.owing !== r.after.owing;
    line = `下一期 ${shortDate(r.after.due)} 要還 <b class="num">${f(r.after.owing)}</b>${changed && r.before ? ` <span class="faint">（現在是 ${shortDate(r.before.due)} ${f(r.before.owing)}）</span>` : ""}，還剩 ${f(r.remaining)}。`;
  }
  const lead = !cents ? "這期算作沒還。" : extra > 0 ? `比應還多 <b class="num">${f(extra)}</b>。` : extra < 0 ? `比應還少 ${f(-extra)}，這期會算還沒還清。` : "";
  el.innerHTML = choice + lead + line;
}

function savePeriod(cents) {
  const d = D(pdraft.debtId);
  S.setHistoryPayment(state, d, pdraft.i, cents, pdraft.extra);
  closeSheet();
  commit(cents ? `第 ${pdraft.i + 1} 期已改成 ${formatCents(cents)}` : `第 ${pdraft.i + 1} 期已改成沒還`);
}

function openAdjustSheet(id, txId) {
  const w = W(id);
  const b = S.walletBalance(state, id);
  const credit = w.type === "credit";
  openSheet(`
    <h3>校正 ${esc(w.name)}<button data-act="close">取消</button></h3>
    <p class="small muted">App 現在算的是 <b class="num">${credit && b < 0 ? "欠 " + money(-b) : money(b)}</b>。打開 ${esc(w.name)} 看實際數字，填在下面，差額會記一筆「校正」（不算進支出）。</p>
    <label class="field"><span>${credit ? "實際欠款" : "實際餘額"} (RM)</span><input id="a-bal" inputmode="decimal" value="${rmInput(credit ? Math.max(0, -b) : b)}"></label>
    <div class="btn-row">${txId ? `<button class="btn danger" data-act="a-delete" data-id="${esc(txId)}">刪除這筆校正</button>` : ""}<button class="btn primary" data-act="a-save" data-id="${id}">儲存</button></div>`);
  setTimeout(() => $("#a-bal")?.select(), 250);
}

// ---------- settings ----------

function openSettings() {
  const st = state.settings;
  const base = apiBase();
  const serverUrl = base === null ? "https://你的-worker.workers.dev" : base || location.origin;
  openSheet(`
    <h3>設定<button data-act="close">完成</button></h3>
    <div class="card">
      <h2>雙擊手機背面記帳</h2>
      <p class="small muted" style="margin-top:0">付完錢 → 雙擊手機背面 → 自動截圖、辨識文字、拷貝 → 打開 Duit 按「貼上截圖記帳」→ 確認儲存。不用伺服器，文字只在你手機裡。</p>
      <details><summary class="small" style="font-weight:600">設定教學（iPhone 捷徑，做一次就好）</summary>
        <ol class="steps" style="margin-top:12px">
          <li>打開「捷徑」App → 右上角 ＋ 新增捷徑，命名「Duit 截圖」。</li>
          <li>加入動作「<b>截取螢幕快照</b>」。</li>
          <li>加入動作「<b>從影像中擷取文字</b>」（輸入選上一步的截圖）。</li>
          <li>加入動作「<b>拷貝到剪貼板</b>」（選上一步的文字）。</li>
          <li>加入動作「<b>顯示通知</b>」，內容打：已拷貝，打開 Duit 按「貼上截圖記帳」。</li>
          <li>到「設定」→「輔助使用」→「觸控」→「<b>背面輕點</b>」→「點兩下」→ 選「Duit 截圖」。</li>
          <li>付完錢停在付款成功畫面，雙擊手機背面，再打開 Duit 按「貼上截圖記帳」→ iPhone 跳出「貼上」就按它。</li>
        </ol>
      </details>
    </div>
    <div class="card">
      <details ${st.token || st.apiBase ? "open" : ""}><summary style="font-weight:600">進階：伺服器模式（不用打開 app 就入帳）</summary>
        <p class="small muted">要另外部署 Cloudflare Worker（見 README）。雙擊後直接送到伺服器、彈出「已記 RM12.50」，之後打開 app 確認。</p>
        <label class="field" style="background:var(--card-2)"><span>伺服器網址</span><input id="s-api" value="${esc(st.apiBase)}" placeholder="https://duit.xxx.workers.dev" autocomplete="off" inputmode="url"></label>
        <label class="field" style="background:var(--card-2)"><span>密鑰（捷徑和伺服器都要填同一個）</span><input id="s-token" value="${esc(st.token)}" placeholder="按「產生」" autocomplete="off"></label>
        <div class="btn-row" style="margin-top:0"><button class="btn small" data-act="s-gen">產生</button><button class="btn small" data-act="s-copy">複製</button><button class="btn small primary" data-act="s-test">測試連線</button></div>
        <label class="row" style="margin-top:12px"><input type="checkbox" id="s-auto" ${st.autoAccept ? "checked" : ""}><span class="small">把握高的紀錄自動入帳，不用再確認</span></label>
        <ol class="steps" style="margin-top:12px">
          <li>捷徑：「截取螢幕快照」→「從影像中擷取文字」。</li>
          <li>「取得 URL 內容」：網址 <span class="code">${esc(serverUrl)}/api/inbox</span>，方法 <b>POST</b>，標頭 <span class="code">Authorization</span> = <span class="code">Bearer ${esc(st.token || "你的密鑰")}</span>，要求本文選「<b>檔案</b>」→ 上一步的文字。</li>
          <li>「顯示通知」→ 內容選「URL 內容」。背面輕點設定同上。</li>
        </ol>
      </details>
    </div>
    <div class="card">
      <h2>分類</h2>
      <div class="chips">${state.categories.map((c) => `<button class="chip" data-act="s-delcat" data-id="${esc(c.id)}" title="刪除">${esc(c.emoji)} ${esc(c.name)}${c.kind === "income" ? " (收入)" : ""} <span class="faint">✕</span></button>`).join("")}</div>
      <div class="row"><input id="s-cemoji" class="search" style="width:56px;flex:0 0 56px;margin:0;text-align:center;background:var(--card-2)" value="🏷️" aria-label="圖示"><input id="s-cname" class="search grow" style="margin:0;background:var(--card-2)" placeholder="新分類名稱"></div>
      <div class="btn-row" style="margin-top:8px"><button class="btn small" data-act="s-addcat" data-kind="expense">＋ 支出分類</button><button class="btn small" data-act="s-addcat" data-kind="income">＋ 收入分類</button></div>
    </div>
    <div class="card">
      <h2>資料與備份</h2>
      <p class="small muted" style="margin-top:0">資料存在這部手機。更新 Duit 不會清掉資料，每次更新前也會自動留一份。${st.lastBackup ? `上次備份到檔案：${esc(st.lastBackup.slice(0, 10))}` : "還沒備份到檔案過。"}</p>
      <div class="btn-row" style="margin-top:0"><button class="btn primary" data-act="s-export">備份到檔案</button><label class="btn">匯入備份<input type="file" id="s-import" accept="application/json,.json" hidden></label></div>
      <p class="tiny faint" style="margin:8px 2px 0">「備份到檔案」→ 選「儲存到檔案」→ iCloud 雲碟。換手機或刪掉 app 時，只有這份救得回來。</p>
      <div class="label" style="margin-top:14px">手機上的自動備份</div>
      <div id="snaps" class="small muted">讀取中…</div>
      <p class="tiny faint" id="persist-state" style="margin:8px 2px 0"></p>
      <button class="btn block danger" style="margin-top:12px" data-act="s-reset">清除全部資料</button>
    </div>
    <p class="tiny faint" style="text-align:center">Duit v0.1 · ${state.txs.length} 筆紀錄</p>`);
  $("#s-api").addEventListener("change", (e) => {
    const v = e.target.value.trim();
    if (v && !/^https:\/\/[^\s/]+/.test(v)) { toast("網址要用 https:// 開頭"); return; }
    state.settings.apiBase = v; persist(); syncInbox();
  });
  $("#s-token").addEventListener("change", (e) => { state.settings.token = e.target.value.trim(); persist(); syncInbox(); });
  $("#s-auto").addEventListener("change", (e) => { state.settings.autoAccept = e.target.checked; persist(); });
  $("#s-import").addEventListener("change", importBackup);
  fillSnapshots();
  navigator.storage?.persisted?.().then((p) => {
    const el = $("#persist-state");
    if (el) el.textContent = p ? "系統已允許長期保存資料。" : "記得從主畫面圖示打開 Duit，系統才不會清掉資料。";
  }).catch(() => {});
}

async function exportBackup() {
  const name = `duit-backup-${S.todayStr()}.json`;
  const json = JSON.stringify({ ...state, settings: { ...state.settings, token: "" } }, null, 1);
  const file = new File([json], name, { type: "application/json" });
  const done = () => { state.settings.lastBackup = S.nowLocal(); if (!S.readOnly) persist(); render(); };
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      done(); toast("已備份");
    } catch (err) {
      if (err.name !== "AbortError") toast("分享失敗：" + err.message);
    }
    return;
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  done(); toast("已匯出");
}

async function fillSnapshots() {
  const el = $("#snaps");
  if (!el) return;
  try {
    const list = await B.listSnapshots();
    if (!$("#snaps")) return;
    $("#snaps").innerHTML = list.length ? `<div class="list-card" style="margin:0">${list.map((x) => `
      <div class="item">
        <span class="grow"><div class="t1 num" style="font-size:14px">${esc(x.at.replace("T", " "))}</div><div class="t2">${esc(B.REASON_LABEL[x.reason] || x.reason)} · ${x.count} 筆紀錄</div></span>
        <button class="btn small" data-act="s-restore" data-id="${esc(x.id)}">還原</button>
      </div>`).join("")}</div>` : "還沒有，打開 app 後會自動每天留一份。";
  } catch (err) {
    $("#snaps").textContent = "自動備份不能用：" + (err.message || err);
  }
}

async function restoreSnapshot(id) {
  const snap = await B.getSnapshot(id).catch(() => null);
  if (!snap) return toast("找不到這份備份");
  let data;
  try { data = JSON.parse(snap.raw); } catch { return toast("這份備份壞掉了"); }
  if (Number(data.version) > S.SCHEMA) return toast("這份備份是較新版本存的，請先更新 Duit");
  if (!confirm(`還原到 ${snap.at.replace("T", " ")}（${snap.count} 筆紀錄）？現在的資料會先自動備份一份。`)) return;
  if (!(await snapshotNow("restore"))) return;
  const token = state.settings.token;
  state = S.migrate(data);
  if (!state.settings.token) state.settings.token = token;
  S.clearReadOnly();
  closeSheet(); ui.sub = null; ui.tab = "home";
  commit("已還原");
}

async function importBackup(e) {
  const file = e.target.files[0];
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!data || !Array.isArray(data.txs) || !Array.isArray(data.wallets)) throw new Error("格式不對");
    if (Number(data.version) > S.SCHEMA) throw new Error("這份備份是較新版本存的，請先更新 Duit");
    if (!confirm(`匯入會取代現在的資料（備份裡有 ${data.txs.length} 筆紀錄）。現在的資料會先自動備份一份。確定？`)) return;
    if (!(await snapshotNow("import"))) return;
    const token = state.settings.token;
    const next = S.migrate(data);
    if (!next.settings.token) next.settings.token = token;
    state = next;
    S.clearReadOnly();
    closeSheet();
    commit(next.dropped ? `已匯入，略過 ${next.dropped} 筆無效資料` : "已匯入");
  } catch (err) {
    toast("匯入失敗：" + err.message);
  }
}

// ---------- inbox (Back Tap capture via Worker) ----------

// Where the inbox API lives: the configured Worker URL, the page's own origin when the
// Worker serves the page, or null on static hosting (GitHub Pages) with nothing configured.
function apiBase() {
  const b = (state.settings.apiBase || "").trim().replace(/\/+$/, "");
  if (b) return b;
  if (!location.protocol.startsWith("http") || location.hostname.endsWith("github.io")) return null;
  return "";
}

async function api(path, opts = {}) {
  const base = apiBase();
  if (base === null) throw new Error("還沒設定伺服器網址");
  const res = await fetch(base + path, { ...opts, headers: { Authorization: `Bearer ${state.settings.token}`, ...(opts.headers || {}) } });
  if (!res.ok) throw new Error(res.status === 401 ? "密鑰不對" : `伺服器錯誤 ${res.status}`);
  return res;
}

async function syncInbox() {
  if (!state.settings.token || apiBase() === null) return;
  try {
    const items = await (await api("/api/inbox")).json();
    const ctx = parseCtx();
    const pending = [];
    let auto = 0;
    for (const it of items) {
      const p = parseReceipt(it.text, { ...ctx, now: new Date(it.receivedAt) });
      if (!p.date) p.date = S.nowLocal(new Date(it.receivedAt));
      if (state.txs.some((t) => t.inboxId === it.id)) { api(`/api/inbox/${encodeURIComponent(it.id)}`, { method: "DELETE" }).catch(() => {}); continue; }
      if (state.settings.autoAccept && p.amount && p.walletId && p.type !== "transfer" && p.confidence >= 0.8) {
        state.txs.push({ id: S.uid(), type: p.type, amount: p.amount, walletId: p.walletId, toWalletId: null, categoryId: p.categoryId || (p.type === "income" ? "other_in" : "other"), debtId: null, merchant: p.merchant, note: "", date: p.date, source: "scan", inboxId: it.id });
        api(`/api/inbox/${encodeURIComponent(it.id)}`, { method: "DELETE" }).catch(() => {});
        auto++;
      } else pending.push({ ...it, parsed: p });
    }
    ui.inbox = pending;
    if (auto) commit(`已自動記錄 ${auto} 筆`); else render();
  } catch (err) {
    console.warn("inbox sync failed", err);
  }
}

function reviewNextInbox() {
  const it = ui.inbox[0];
  if (!it) return;
  draft = newDraft({ inboxId: it.id, scan: it.text });
  applyParsed(it.parsed);
  renderTxSheet();
}

async function finishInboxItem(id) {
  ui.inbox = ui.inbox.filter((x) => x.id !== id);
  try { await api(`/api/inbox/${encodeURIComponent(id)}`, { method: "DELETE" }); } catch (e) { console.warn(e); }
  render();
  if (ui.inbox.length) setTimeout(reviewNextInbox, 300);
}

// ---------- toast ----------

let toastTimer;
function toast(msg, undo) {
  const el = $("#toast");
  el.innerHTML = esc(msg) + (undo ? ` <button id="toast-undo">復原</button>` : "");
  el.hidden = false;
  clearTimeout(toastTimer);
  if (undo) $("#toast-undo").onclick = () => { undo(); el.hidden = true; };
  toastTimer = setTimeout(() => (el.hidden = true), undo ? 5000 : 2200);
}

// ---------- actions ----------

const actions = {
  tab: ({ tab }) => {
    if (tab === "add") return openTxSheet();
    ui.tab = tab; ui.sub = null; ui.q = ""; render(); window.scrollTo(0, 0);
  },
  back: () => { ui.sub = null; ui.q = ""; render(); },
  settings: openSettings,
  close: closeSheet,
  "open-wallet": ({ id }) => { ui.sub = { kind: "wallet", id }; render(); window.scrollTo(0, 0); },
  "open-debt": ({ id }) => { ui.sub = { kind: "debt", id }; render(); window.scrollTo(0, 0); },
  "all-txs": () => { ui.sub = { kind: "txs" }; render(); window.scrollTo(0, 0); },
  "cat-txs": ({ id }) => { ui.sub = { kind: "txs", month: ui.statsMonth, categoryId: id }; render(); window.scrollTo(0, 0); },
  "toggle-archived": () => { ui.showArchived = !ui.showArchived; render(); },
  "toggle-table": () => { ui.showTable = !ui.showTable; render(); },
  month: ({ d }) => { ui.statsMonth = S.shiftMonth(ui.statsMonth, +d); render(); },
  "review-inbox": reviewNextInbox,
  "paste-scan": async () => {
    let text = "";
    try { text = await navigator.clipboard.readText(); } catch { /* denied or unsupported */ }
    if (!text.trim()) {
      openTxSheet({ scan: " " });
      return toast("讀不到剪貼簿，請在下面手動貼上");
    }
    draft = newDraft({ scan: text });
    const p = parseReceipt(text, parseCtx());
    applyParsed(p);
    renderTxSheet();
    if (!p.amount) toast("找不到金額，請手動填");
  },

  "edit-tx": ({ id }) => {
    const t = state.txs.find((x) => x.id === id);
    if (!t) return;
    if (t.type === "adjust") return openAdjustSheet(t.walletId, t.id);
    draft = { ...newDraft(), ...t, amount: rmInput(t.amount), inboxId: undefined, keepInboxId: t.inboxId, purchaseDebtId: t.type === "expense" ? t.debtId || null : null };
    renderTxSheet();
  },
  repay: ({ id }) => {
    const d = D(id), n = S.nextDue(state, d);
    const last = state.txs.filter((t) => t.type === "repay" && t.debtId === id).sort((a, b) => b.date.localeCompare(a.date))[0];
    const bank = state.wallets.find((w) => w.type === "bank" && !w.archived);
    openTxSheet({ type: "repay", debtId: id, extra: last?.extra === "spread" ? "spread" : "next", amount: rmInput(n ? n.owing : S.debtRemaining(state, d)), walletId: bank?.id || state.wallets[0]?.id });
  },
  "transfer-to": ({ id }) => {
    const w = W(id), b = S.walletBalance(state, id);
    const from = state.wallets.find((x) => x.type === "bank" && x.id !== id && !x.archived) || state.wallets.find((x) => x.id !== id);
    openTxSheet({ type: "transfer", toWalletId: id, walletId: from?.id, amount: w.type === "credit" && b < 0 ? rmInput(-b) : "" });
  },
  adjust: ({ id }) => openAdjustSheet(id),
  "a-delete": ({ id }) => {
    const i = state.txs.findIndex((t) => t.id === id);
    if (i < 0) return;
    const [removed] = state.txs.splice(i, 1);
    closeSheet();
    commit("已刪除", () => { state.txs.splice(i, 0, removed); commit("已復原"); });
  },
  "a-save": ({ id }) => {
    const w = W(id);
    const cents = parseRM($("#a-bal").value);
    if (cents === null) return toast("請輸入數字");
    const target = w.type === "credit" ? -cents : cents;
    const diff = target - S.walletBalance(state, id);
    closeSheet();
    if (!diff) return toast("數字一樣，不用校正");
    state.txs.push({ id: S.uid(), type: "adjust", amount: diff, walletId: id, toWalletId: null, categoryId: null, debtId: null, merchant: "", note: "", date: S.nowLocal(), source: "manual" });
    commit("已校正");
  },

  "d-type": ({ v }) => {
    readDraftInputs();
    draft.type = v;
    if (v === "transfer" && draft.toWalletId === draft.walletId) draft.toWalletId = null;
    if (v === "repay" && !draft.debtId) draft.debtId = state.debts.find((x) => S.debtRemaining(state, x) > 0)?.id || null;
    if ((v === "income") !== (C(draft.categoryId)?.kind === "income")) draft.categoryId = null;
    renderTxSheet();
  },
  "d-set": ({ k, v }) => { readDraftInputs(); if (k === "walletId") draft.walletGuessed = false; draft[k] = draft[k] === v && k === "categoryId" ? null : v; renderTxSheet(); },
  "edit-period": ({ id, i }) => openPeriodSheet(id, +i),
  "p-extra": ({ v }) => { pdraft.extra = v === "spread" ? "spread" : "next"; updatePeriodPreview(); },
  "p-save": () => {
    const raw = ($("#p-amount")?.value || "").trim();
    const cents = raw ? toCents(raw.replace(/[^\d.,]/g, "")) : 0;
    if (cents === null) return toast("金額格式不對");
    const d = D(pdraft.debtId);
    const others = (d.history ? d.history.filter((e) => e.i !== pdraft.i).reduce((a, e) => a + e.amount, 0) : d.paidBefore - (S.schedule(state, d)[pdraft.i]?.actual || 0));
    const txPaid = S.debtPaid(state, d) - (d.paidBefore || 0);
    if (others + cents + txPaid > d.total) return toast(`超過總額了，最多 ${formatCents(Math.max(0, d.total - others - txPaid))}`);
    savePeriod(cents);
  },
  "p-clear": () => savePeriod(0),
  "d-extra": ({ v }) => {
    draft.extra = v === "spread" ? "spread" : "next";
    updateRepayPreview();
  },
  "d-amt": ({ v }) => {
    const input = $("#f-amount");
    if (!input) return;
    input.value = rmInput(+v);
    draft.amount = input.value;
    updateRepayPreview();
  },
  "toggle-hide": () => {
    state.settings.hideAmounts = !state.settings.hideAmounts;
    commit(state.settings.hideAmounts ? "已隱藏金額" : "已顯示金額");
  },
  "d-debt": ({ v }) => {
    readDraftInputs();
    draft.debtId = v;
    const n = S.nextDue(state, D(v));
    if (!draft.id) draft.amount = rmInput(n ? n.owing : S.debtRemaining(state, D(v)));
    renderTxSheet();
  },
  "d-paste": async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return toast("剪貼簿是空的");
      readDraftInputs();
      draft.scan = text;
      applyParsed(parseReceipt(text, parseCtx()));
      renderTxSheet();
    } catch { toast("讀不到剪貼簿，請手動貼上"); }
  },
  "d-parse": () => {
    readDraftInputs();
    const p = parseReceipt(draft.scan, parseCtx());
    if (!p.amount) toast("找不到金額，請手動填");
    applyParsed(p);
    renderTxSheet();
  },
  "d-save": saveDraft,
  "d-delete": () => {
    const i = state.txs.findIndex((t) => t.id === draft.id);
    if (i < 0) return;
    const [removed] = state.txs.splice(i, 1);
    closeSheet();
    commit("已刪除", () => { state.txs.splice(i, 0, removed); commit("已復原"); });
  },
  "d-discard": () => { const id = draft.inboxId; closeSheet(); finishInboxItem(id); toast("已丟掉"); },

  "new-wallet": () => openWalletSheet(),
  "edit-wallet": ({ id }) => openWalletSheet(id),
  "w-type": ({ v }) => { readWalletInputs(); wdraft.type = v; renderWalletSheet(); },
  "w-color": ({ v }) => { readWalletInputs(); wdraft.color = v; renderWalletSheet(); },
  "w-save": saveWallet,
  "w-archive": () => { readWalletInputs(); wdraft.archived = !wdraft.archived; saveWallet(); },
  "w-delete": () => {
    if (!confirm(`刪除「${wdraft.name}」？`)) return;
    state.wallets = state.wallets.filter((w) => w.id !== wdraft.id);
    closeSheet(); ui.sub = null; commit("已刪除錢包");
  },

  "new-debt": () => openDebtSheet(),
  "edit-debt": ({ id }) => openDebtSheet(id),
  "dd-lender": ({ v }) => { readDebtInputs(); ddraft.lender = ddraft.lender === v ? "" : v; renderDebtSheet(); },
  "dd-count": ({ v }) => { readDebtInputs(); ddraft.countAs = v; renderDebtSheet(); },
  "dd-cat": ({ k, v }) => { readDebtInputs(); ddraft[k] = v; renderDebtSheet(); },
  "dd-save": saveDebt,
  "dd-delete": () => {
    const id = ddraft.id;
    const n = state.txs.filter((t) => t.debtId === id).length;
    if (!confirm(`刪除「${ddraft.name}」${n ? `和它的 ${n} 筆還款 / 購物紀錄` : ""}？錢包餘額會跟著改回來。`)) return;
    state.debts = state.debts.filter((d) => d.id !== id);
    state.txs = state.txs.filter((t) => t.debtId !== id);
    closeSheet(); ui.sub = null; commit("已刪除");
  },

  "s-gen": () => {
    const bytes = crypto.getRandomValues(new Uint8Array(18));
    const token = btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" }[c]));
    state.settings.token = token; persist();
    openSettings();
    toast("已產生，記得也設定到伺服器");
  },
  "s-copy": async () => {
    try { await navigator.clipboard.writeText(state.settings.token); toast("已複製"); } catch { toast("複製失敗，請長按選取"); }
  },
  "s-test": async () => {
    state.settings.token = $("#s-token").value.trim();
    const api0 = $("#s-api").value.trim();
    if (api0 && !/^https:\/\/[^\s/]+/.test(api0)) return toast("網址要用 https:// 開頭");
    state.settings.apiBase = api0;
    persist();
    if (!state.settings.token) return toast("先產生密鑰");
    try {
      const items = await (await api("/api/inbox")).json();
      toast(`連線成功，待確認 ${items.length} 筆`);
      syncInbox();
    } catch (e) { toast("連線失敗：" + e.message); }
  },
  "s-addcat": ({ kind }) => {
    const name = $("#s-cname").value.trim();
    if (!name) return toast("請輸入分類名稱");
    state.categories.push({ id: S.uid(), name, emoji: $("#s-cemoji").value.trim() || "🏷️", kind, keywords: [] });
    persist(); openSettings(); render();
  },
  "s-delcat": ({ id }) => {
    const c = C(id);
    const used = state.txs.some((t) => t.categoryId === id) || state.debts.some((d) => d.categoryId === id);
    if (used) return toast(`「${c.name}」有紀錄在用，不能刪`);
    if (state.categories.filter((x) => x.kind === c.kind).length <= 1) return toast("至少要留一個分類");
    if (!confirm(`刪除分類「${c.name}」？`)) return;
    state.categories = state.categories.filter((x) => x.id !== id);
    persist(); openSettings(); render();
  },
  "s-export": exportBackup,
  "s-restore": (d) => restoreSnapshot(d.id),
  "s-reset": async () => {
    if (!confirm("清除全部資料？手機上會先自動留一份，可以在「自動備份」還原。")) return;
    if (prompt("輸入「清除」確認") !== "清除") return;
    if (!(await snapshotNow("reset"))) return;
    state = S.defaultState();
    S.clearReadOnly();
    closeSheet(); ui.sub = null; ui.tab = "home"; commit("已清除");
  },
};

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act], #tabbar [data-tab]");
  if (!el) return;
  const act = el.dataset.act || "tab";
  const fn = actions[act];
  if (!fn) return;
  e.preventDefault();
  fn(el.dataset, el);
});
$("#sheet-backdrop").addEventListener("click", closeSheet);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#sheet").hidden) closeSheet();
  if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229 && draft && e.target.matches("#sheet input:not([type=file])")) { e.preventDefault(); saveDraft(); }
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  syncInbox();
  B.dailySnapshot().catch(() => {});
});
installTooltips($("#view"), $("#tooltip"));

render();
if (S.lastLoadError) toast("上次的資料讀不到，已另外保存一份，可在設定的自動備份還原");
else if (S.loadEvent === "upgrade") toast("Duit 已更新，更新前的資料已自動備份");
else if (S.loadEvent === "dropped") toast("有幾筆資料格式不對被略過，原本的資料已自動備份");
B.runStartupBackup().catch((err) => console.warn("auto backup", err));
syncInbox();
if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
