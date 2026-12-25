// Cloudflare Worker: serves the PWA (static assets) and a tiny inbox API that the
// iPhone Shortcut posts OCR text to. Entries wait in KV until the app imports them.
//
//   POST   /api/inbox        body: OCR text (text/plain or JSON {text}) -> plain-text summary for the notification
//   GET    /api/inbox        -> [{id, text, receivedAt}]
//   DELETE /api/inbox/:id    -> 204
//
// Auth: "Authorization: Bearer <INBOX_TOKEN>" (secret set with `wrangler secret put INBOX_TOKEN`).
import { parseReceipt, formatCents } from "../public/parser.js";
import { defaultState } from "../public/store.js";

const MAX_BODY = 16 * 1024;
const TTL_SECONDS = 60 * 60 * 24 * 30;
const MAX_ITEMS = 200;

// The app may be hosted elsewhere (GitHub Pages). Auth is a bearer token, not cookies, so any origin is fine.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-max-age": "86400",
};
function text(body, status = 200) {
  return new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...CORS } });
}
function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...CORS } });
}

async function authorized(request, env) {
  const expected = env.INBOX_TOKEN;
  if (!expected || expected.length < 16) return false;
  const header = request.headers.get("authorization") || "";
  const given = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  // Constant-time compare via SHA-256 digests (equal length).
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(given)), crypto.subtle.digest("SHA-256", enc.encode(expected))]);
  const x = new Uint8Array(a), y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function readText(request) {
  const len = Number(request.headers.get("content-length") || 0);
  if (len > MAX_BODY) return null;
  const raw = await request.text();
  if (raw.length > MAX_BODY) return null;
  const type = request.headers.get("content-type") || "";
  if (type.includes("application/json")) {
    try {
      const body = JSON.parse(raw);
      return typeof body.text === "string" ? body.text : null;
    } catch {
      return null;
    }
  }
  return raw;
}

function summarize(ocr) {
  const s = defaultState();
  const p = parseReceipt(ocr, { wallets: s.wallets, categories: s.categories });
  if (!p.amount) return "📸 已收到截圖，但找不到金額。打開 Duit 手動確認。";
  if (p.failed) return `⚠ 截圖寫著付款失敗或處理中（${formatCents(p.amount)}）。打開 Duit 確認。`;
  const wallet = s.wallets.find((w) => w.id === p.walletId)?.name;
  const cat = s.categories.find((c) => c.id === p.categoryId);
  const verb = p.type === "income" ? "收入" : p.type === "transfer" ? "轉帳" : "支出";
  return [`✅ ${verb} ${formatCents(p.amount)}`, p.merchant, wallet, cat ? `${cat.emoji}${cat.name}` : ""].filter(Boolean).join(" · ") + "\n打開 Duit 確認";
}

async function handleApi(request, env, url) {
  if (!env.INBOX) return json({ error: "KV binding INBOX missing" }, 500);
  if (!(await authorized(request, env))) return json({ error: "unauthorized" }, 401);

  const parts = url.pathname.split("/").filter(Boolean); // ["api","inbox",id?]
  if (parts[1] !== "inbox" || parts.length > 3) return json({ error: "not found" }, 404);

  if (request.method === "POST" && parts.length === 2) {
    const ocr = await readText(request);
    if (ocr === null) return text("❌ 內容太大或格式不對", 400);
    if (!ocr.trim()) return text("❌ 截圖裡沒有讀到文字", 400);
    const list = await env.INBOX.list({ prefix: "inbox:", limit: MAX_ITEMS + 1 });
    if (list.keys.length > MAX_ITEMS) return text("❌ 待確認太多筆了，先打開 Duit 處理", 429);
    const receivedAt = new Date().toISOString();
    const id = `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
    await env.INBOX.put(`inbox:${id}`, JSON.stringify({ id, text: ocr.slice(0, MAX_BODY), receivedAt }), { expirationTtl: TTL_SECONDS });
    return text(summarize(ocr));
  }

  if (request.method === "GET" && parts.length === 2) {
    const list = await env.INBOX.list({ prefix: "inbox:", limit: MAX_ITEMS });
    const items = (await Promise.all(list.keys.map((k) => env.INBOX.get(k.name, "json")))).filter(Boolean);
    items.sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
    return json(items);
  }

  if (request.method === "DELETE" && parts.length === 3) {
    let id;
    try { id = decodeURIComponent(parts[2]); } catch { return json({ error: "bad id" }, 400); }
    if (!/^[a-z0-9-]{1,40}$/i.test(id)) return json({ error: "bad id" }, 400);
    await env.INBOX.delete(`inbox:${id}`);
    return new Response(null, { status: 204, headers: CORS });
  }

  return json({ error: "method not allowed" }, 405);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
      try {
        return await handleApi(request, env, url);
      } catch (err) {
        console.error(err);
        return json({ error: "internal error" }, 500);
      }
    }
    return env.ASSETS.fetch(request);
  },
};
