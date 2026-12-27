// Small dependency-free SVG charts. Each mark carries data-tip for the shared hover/tap tooltip.
import { formatCents } from "./parser.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export const SERIES = Array.from({ length: 8 }, (_, i) => `var(--series-${i + 1})`);
export const OTHER = "var(--series-other)";

function arc(cx, cy, r0, r1, a0, a1) {
  const p = (r, a) => [cx + r * Math.sin(a), cy - r * Math.cos(a)];
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = p(r1, a0), [x1, y1] = p(r1, a1), [x2, y2] = p(r0, a1), [x3, y3] = p(r0, a0);
  return `M${x0} ${y0}A${r1} ${r1} 0 ${large} 1 ${x1} ${y1}L${x2} ${y2}A${r0} ${r0} 0 ${large} 0 ${x3} ${y3}Z`;
}

/** segments: [{label, value, color}] value in cents */
export function donut(segments, centerTop, centerBottom) {
  const total = segments.reduce((s, x) => s + x.value, 0);
  const size = 150, c = size / 2, r1 = 70, r0 = 48;
  let body = "";
  if (!total) {
    body = `<circle cx="${c}" cy="${c}" r="${(r0 + r1) / 2}" fill="none" stroke="var(--card-2)" stroke-width="${r1 - r0}"/>`;
  } else if (segments.length === 1) {
    const s = segments[0];
    body = `<circle cx="${c}" cy="${c}" r="${(r0 + r1) / 2}" fill="none" stroke="${s.color}" stroke-width="${r1 - r0}" data-tip="${esc(s.label)} · ${fc(s.value)} · 100%"/>`;
  } else {
    let a = 0;
    for (const s of segments) {
      const sweep = (s.value / total) * Math.PI * 2;
      if (sweep <= 0) continue;
      const pct = Math.round((s.value / total) * 1000) / 10;
      body += `<path d="${arc(c, c, r0, r1, a, a + Math.min(sweep, Math.PI * 2 - 1e-4))}" fill="${s.color}" stroke="var(--card)" stroke-width="2" stroke-linejoin="round" data-tip="${esc(s.label)} · ${fc(s.value)} · ${pct}%"/>`;
      a += sweep;
    }
  }
  return `<svg viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" role="img" aria-label="支出分類圓環圖">
    ${body}
    <text x="${c}" y="${c - 3}" text-anchor="middle" font-size="12" fill="var(--text-2)">${esc(centerTop)}</text>
    <text x="${c}" y="${c + 16}" text-anchor="middle" font-size="15" font-weight="700" fill="var(--text)">${esc(centerBottom)}</text>
  </svg>`;
}

function niceMax(v) {
  if (v <= 0) return 100;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}

// Privacy mode: amounts become dots, bar shapes stay.
let hidden = false;
export function setHidden(v) { hidden = !!v; }
const fc = (c) => (hidden ? "RM ••••" : formatCents(c));

function shortMoney(cents) {
  if (hidden) return "••";
  const rm = cents / 100;
  if (rm >= 10000) return `${Math.round(rm / 1000)}k`;
  if (rm >= 1000) return `${(rm / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(Math.round(rm));
}

/** bars: [{label, value, highlight, tip}] — vertical bars, one series */
export function barsV(bars, { height = 170, color = "var(--series-1)", muted = "color-mix(in srgb, var(--series-1) 35%, var(--card))" } = {}) {
  const W = 340, H = height, padL = 34, padB = 22, padT = 18;
  const max = niceMax(Math.max(...bars.map((b) => b.value), 0));
  const plotW = W - padL - 4, plotH = H - padB - padT;
  const step = plotW / bars.length;
  const bw = Math.min(30, step * 0.56);
  let g = "";
  for (const t of [0, 0.5, 1]) {
    const y = padT + plotH * (1 - t);
    g += `<line class="grid" x1="${padL}" x2="${W - 4}" y1="${y}" y2="${y}"/><text x="${padL - 6}" y="${y + 4}" text-anchor="end">${shortMoney(max * t)}</text>`;
  }
  bars.forEach((b, i) => {
    const x = padL + step * i + (step - bw) / 2;
    const h = max ? (b.value / max) * plotH : 0;
    const y = padT + plotH - h;
    const r = Math.min(4, h, bw / 2);
    const fill = b.highlight ? color : muted;
    if (h > 0) {
      g += `<path d="M${x} ${padT + plotH}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + bw - r}Q${x + bw} ${y} ${x + bw} ${y + r}V${padT + plotH}Z" fill="${fill}"/>`;
    }
    // Hit target spans the whole column, bigger than the mark.
    g += `<rect x="${padL + step * i}" y="${padT}" width="${step}" height="${plotH + padB}" fill="transparent" data-tip="${esc(b.tip || `${b.label} · ${fc(b.value)}`)}"/>`;
    g += `<text x="${x + bw / 2}" y="${H - 6}" text-anchor="middle" ${b.highlight ? 'font-weight="700" style="fill:var(--text)"' : ""}>${esc(b.label)}</text>`;
    if (b.highlight && b.value) g += `<text x="${x + bw / 2}" y="${y - 5}" text-anchor="middle" style="fill:var(--text)" font-weight="600">${shortMoney(b.value)}</text>`;
  });
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="每月支出長條圖">${g}</svg>`;
}

/** Daily spend for one month as thin bars, with an average line. */
export function dailyBars(days, avg) {
  const W = 340, H = 110, padL = 4, padB = 16, padT = 8;
  const max = niceMax(Math.max(...days.map((d) => d.value), avg, 0));
  const plotW = W - padL * 2, plotH = H - padB - padT;
  const step = plotW / days.length;
  const bw = Math.max(2, step - 2);
  let g = `<line class="grid" x1="${padL}" x2="${W - padL}" y1="${padT + plotH}" y2="${padT + plotH}"/>`;
  days.forEach((d, i) => {
    const h = max ? (d.value / max) * plotH : 0;
    const x = padL + step * i + (step - bw) / 2, y = padT + plotH - h;
    const r = Math.min(2, h, bw / 2);
    if (h > 0) g += `<path d="M${x} ${padT + plotH}V${y + r}Q${x} ${y} ${x + r} ${y}H${x + bw - r}Q${x + bw} ${y} ${x + bw} ${y + r}V${padT + plotH}Z" fill="${d.future ? "var(--card-2)" : "var(--series-1)"}"/>`;
    g += `<rect x="${padL + step * i}" y="${padT}" width="${step}" height="${plotH + padB}" fill="transparent" data-tip="${esc(d.label)} 日 · ${fc(d.value)}"/>`;
    if (d.tick) g += `<text x="${x + bw / 2}" y="${H - 3}" text-anchor="middle">${esc(d.tick)}</text>`;
  });
  if (avg > 0) {
    const y = padT + plotH * (1 - avg / max);
    g += `<line x1="${padL}" x2="${W - padL}" y1="${y}" y2="${y}" stroke="var(--text-2)" stroke-width="1" stroke-dasharray="3 3"/>`;
    g += `<text x="${W - padL}" y="${y - 4}" text-anchor="end">日均 ${shortMoney(avg)}</text>`;
  }
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="每日支出">${g}</svg>`;
}

// Shared tooltip: hover on desktop, tap on touch.
export function installTooltips(root, tip) {
  let pinned = null;
  const show = (el, x, y) => {
    tip.textContent = el.getAttribute("data-tip");
    tip.style.left = `${Math.max(70, Math.min(window.innerWidth - 70, x))}px`;
    tip.style.top = `${y}px`;
    tip.hidden = false;
  };
  root.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const el = e.target.closest("[data-tip]");
    if (el) show(el, e.clientX, e.clientY); else if (!pinned) tip.hidden = true;
  });
  root.addEventListener("pointerleave", () => { if (!pinned) tip.hidden = true; });
  root.addEventListener("click", (e) => {
    const el = e.target.closest("[data-tip]");
    if (el) { pinned = el; show(el, e.clientX, e.clientY); }
    else { pinned = null; tip.hidden = true; }
  });
  window.addEventListener("scroll", () => { pinned = null; tip.hidden = true; }, { passive: true });
}
