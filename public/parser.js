// Receipt / payment-screenshot text parser.
// Input: text that iOS "Extract Text from Image" (or a paste) produced from a
// TNG / ShopeePay / bank / card screenshot. Output: a best-guess transaction.
// Shared by the web app and the Cloudflare Worker, so keep it dependency-free.

export const DEFAULT_WALLET_KEYWORDS = {
  tng: ["touch 'n go", "touch n go", "touchngo", "tng ewallet", "tng", "go+", "goplus"],
  shopeepay: ["shopeepay", "shopee pay"],
  spaylater: ["spaylater", "shopee paylater", "s paylater"],
  grabpay: ["grabpay", "grab pay"],
  bank: ["maybank", "mae", "cimb", "public bank", "pbe", "rhb", "hong leong", "ambank", "bank islam", "bsn", "uob", "ocbc", "hsbc", "alliance bank", "affin", "gxbank", "aeon bank", "boost bank"],
  card: ["credit card", "visa", "mastercard", "amex"],
  cash: [],
};

// Category keywords. The longest matching keyword wins, so "grabfood" beats "grab".
export const DEFAULT_CATEGORY_KEYWORDS = {
  food: ["mcdonald", "kfc", "restoran", "restaurant", "grabfood", "grab food", "foodpanda", "shopeefood", "shopee food", "nasi", "mamak", "bakery", "sushi", "pizza", "domino", "burger", "subway", "secret recipe", "oldtown", "texas chicken", "marrybrown", "sushi king", "pak li", "food", "餐", "饭", "飯", "面", "麵"],
  drinks: ["zus coffee", "zus", "starbucks", "tealive", "chagee", "mixue", "kopi", "coffee", "cafe", "café", "bubble tea", "boost juice", "chatime", "gong cha", "tiger sugar", "llaollao", "luckin", "kenangan", "inside scoop", "coolblog", "茶", "咖啡", "奶茶"],
  transport: ["grab", "grabcar", "petronas", "shell", "petron", "caltex", "bhpetrol", "bhp", "toll", "plus", "rapidkl", "mrt", "lrt", "ktm", "ets", "parking", "smart tag", "bolt", "maxim", "airasia ride", "indrive", "汽油", "油站", "停车", "停車"],
  shopping: ["shopee", "lazada", "tiktok shop", "uniqlo", "mr diy", "mr. diy", "watsons", "guardian", "ikea", "zara", "h&m", "daiso", "ecoshop", "popular", "sephora", "taobao", "apple store", "senheng", "harvey norman"],
  grocery: ["99 speedmart", "speedmart", "mydin", "lotus", "lotus's", "giant", "jaya grocer", "village grocer", "7-eleven", "7 eleven", "7eleven", "familymart", "family mart", "kk mart", "kk super mart", "econsave", "aeon big", "aeon", "nsk", "hero market", "pasar", "超市"],
  bills: ["tnb", "tenaga", "unifi", "maxis", "celcom", "digi", "celcomdigi", "u mobile", "umobile", "yes 5g", "astro", "air selangor", "indah water", "netflix", "spotify", "youtube premium", "icloud", "apple.com", "google one", "disney", "bill", "bil ", "postpaid", "prepaid", "reload pin", "电费", "電費", "水费", "水費"],
  fun: ["gsc", "tgv", "mbo", "cinema", "steam", "playstation", "nintendo", "karaoke", "red box", "genting", "bowling", "game"],
  health: ["clinic", "klinik", "pharmacy", "farmasi", "hospital", "caring", "alpro", "big pharmacy", "dental", "医院", "醫院", "药", "藥"],
};

const AMOUNT_GOOD = /(total|amount|jumlah|paid|payment|you paid|you've paid|transaction amount|grand total|subtotal|harga|bayar|charged|金额|金額|总额|總額|合计|合計|实付|實付|支付|付款)/i;
const AMOUNT_BAD = /(balance|baki|available|wallet balance|cashback|cash back|discount|diskaun|voucher|coins|saved|you save|rebate|limit|points|余额|餘額|折扣|回扣|积分|積分|限额|限額|fee waived)/i;
const INCOME_RE = /(you('ve| have)? received|received from|receive money|money received|incoming (transfer|payment)|refund (successful|completed|processed)|refunded to|credited to your|salary|gaji|wang diterima|terima wang|收到|已收款|收款成功|退款成功)/i;
// Wording that only appears when *you* paid someone; beats income words found elsewhere on the screen.
const EXPENSE_STRONG = /(payment successful|paid successfully|you paid|you've paid|paid to|pay to|transfer to|transferred to|sent to|pembayaran berjaya|支付成功|付款成功|转账给|轉賬給|转账成功|轉帳成功)/i;
// Reload headline only: "Reload Successful", "Top Up", not "Reload now to earn rewards".
const RELOAD_LINE = /^(reload|top[\s-]?up|add money|cash in|充值|增值|tambah nilai)(\s*(successful|success|completed|berjaya|成功|amount))?\s*$/i;
const RELOAD_SUCCESS = /(reload|top[\s-]?up|add money|充值|增值)\s*(successful|success|completed|berjaya|成功)/i;
const PREPAID_RE = /(prepaid|reload pin|mobile reload|hotlink|maxis|celcom|digi|u mobile|umobile|yes 5g|xox|tune talk)/i;
const FAILED_RE = /(payment failed|transaction failed|failed|unsuccessful|not successful|declined|rejected|cancelled|canceled|pending|tidak berjaya|gagal|dibatalkan|失败|失敗|未成功|处理中|處理中|已取消)/i;
const MERCHANT_LABEL = /^(merchant name|merchant|pay to|paid to|payee|recipient name|recipient|receiver name|receiver|transfer to|transferred to|send to|sent to|to|shop|store|seller|penerima|nama penerima|kepada|商家|收款方|收款人|商户|商戶)(?=[\s:：]|$)\s*[:：]?\s*(.*)$/i;

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12 };
const MONTH_FULL = { january: 1, february: 2, march: 3, april: 4, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12,
  januari: 1, februari: 2, mac: 3, mei: 5, julai: 7, ogos: 8, okt: 10, disember: 12, dis: 12 };

export function normalizeText(text) {
  return String(text || "")
    .replace(/[\u2018\u2019\u02bc`´]/g, "'")
    .replace(/[\uff10-\uff19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/\uff0e/g, ".")
    .replace(/\uff0c/g, ",")
    .replace(/\r/g, "")
    .replace(/[ \t\u00a0]+/g, " ");
}

// "1,234.50" -> 123450 (cents). Returns null if not a number.
export function toCents(s) {
  let clean = String(s).trim();
  if (/^\d+,\d{2}$/.test(clean)) clean = clean.replace(",", "."); // "12,50" written with a decimal comma
  else if (/,/.test(clean)) {
    if (!/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(clean)) return null; // reject "1,2345"
    clean = clean.replace(/,/g, "");
  }
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  return parseInt(whole, 10) * 100 + parseInt((frac + "00").slice(0, 2), 10);
}

const SUCCESS_RE = /(successful|success|berjaya|completed|成功|已付款|已支付)/i;
const BARE_AMOUNT = /^([-+−])?\s*(\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})$/;

// Undo common iOS text-recognition slips before looking for the amount:
// "RM" and the number on separate lines, "12. 50", "1, 234.00", "RM I2.5O".
export function cleanAmountLines(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    const next = lines[i + 1];
    if (/^[-+−]?\s*(RM|MYR)\s*[-+−]?$/i.test(line) && next && /^[-+−]?\s*[\dIl|O][\dIl|O.,\s]*$/.test(next) && /\d/.test(next)) {
      line = line + " " + next;
      i++;
    }
    line = line
      .replace(/((?:RM|MYR)\s*[-+−]?\s*)([\dIl|O][\dIl|O.,]*)(?![A-Za-z])/gi, (m, pre, num) =>
        /\d/.test(num) ? pre + num.replace(/[Il|]/g, "1").replace(/O/g, "0") : m)
      .replace(/(\d) ?([.,]) (\d)/g, "$1$2$3")
      .replace(/(\d) ([.,])(\d)/g, "$1$2$3");
    out.push(line);
  }
  return out;
}

export function findAmount(rawLines) {
  const lines = cleanAmountLines(rawLines);
  const money = /([-+−])?\s*(?:RM|MYR)\s*([-+−])?\s*(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+,\d{2}(?![\d,])|\d+(?:\.\d{1,2})?)/gi;
  const candidates = [];
  const score = (line, i, signed, alone) => {
    const prev = lines[i - 1] || "";
    let sc = 0;
    if (AMOUNT_GOOD.test(line)) sc += 5;
    else if (AMOUNT_GOOD.test(prev)) sc += 3;
    if (AMOUNT_BAD.test(line)) sc -= 8;
    else if (AMOUNT_BAD.test(prev) && !AMOUNT_GOOD.test(line)) sc -= 4;
    if (!AMOUNT_BAD.test(line) && [prev, lines[i - 2] || ""].some((l) => SUCCESS_RE.test(l) && !AMOUNT_BAD.test(l))) sc += 2;
    if (signed) sc += 2; // "-RM12.50" is the headline on most wallet receipts
    if (alone) sc += 1;
    return sc;
  };
  lines.forEach((line, i) => {
    let m;
    money.lastIndex = 0;
    while ((m = money.exec(line))) {
      const cents = toCents(m[3]);
      if (cents === null || cents === 0) continue;
      const sign = m[1] || m[2] || "";
      const sc = score(line, i, !!sign, line.trim().length === m[0].trim().length) + 3; // +3: has a currency mark
      candidates.push({ cents, score: sc, index: i, sign });
    }
    const bare = line.match(BARE_AMOUNT);
    if (bare) {
      const cents = toCents(bare[2]);
      if (cents) candidates.push({ cents, score: score(line, i, !!bare[1], true), index: i, sign: bare[1] || "" });
    }
  });
  // No currency mark at all: "Total 12.50" / "Amount: 12.50" / "Total: 45"
  lines.forEach((line, i) => {
    if (!AMOUNT_GOOD.test(line) || AMOUNT_BAD.test(line) || /RM|MYR/i.test(line) || BARE_AMOUNT.test(line)) return;
    const m = line.match(/(\d{1,3}(?:,\d{3})+\.\d{2}|\d+\.\d{2})/) || line.match(/[:：]\s*(\d{1,7})\s*$/);
    const cents = m && toCents(m[1]);
    if (cents) candidates.push({ cents, score: 4, index: i, sign: "" });
  });
  if (!candidates.length) return null;
  candidates.sort((x, y) => y.score - x.score || x.index - y.index);
  const best = candidates[0];
  return { ...best, score: Math.max(0, best.score - 3) }; // keep old scale: >=3 means confident
}

function matchKeywords(haystack, keywords) {
  let best = "";
  for (const k of keywords || []) {
    const kw = String(k).toLowerCase().trim();
    if (!kw) continue;
    // Short ASCII keywords must match on word boundaries ("tng" must not hit "something").
    const ascii = /^[a-z0-9 .&'-]+$/.test(kw);
    const hit = ascii && kw.length <= 4
      ? new RegExp(`(^|[^a-z0-9])${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^a-z0-9]|$)`).test(haystack)
      : haystack.includes(kw);
    if (hit && kw.length > best.length) best = kw;
  }
  return best;
}

// All wallets mentioned in the text, best match first.
export function findWallets(lowerText, wallets) {
  return (wallets || [])
    .map((w) => ({ w, len: matchKeywords(lowerText, w.keywords).length }))
    .filter((x) => x.len > 0)
    .sort((a, b) => b.len - a.len)
    .map((x) => x.w);
}

export function findWallet(lowerText, wallets) {
  return findWallets(lowerText, wallets)[0]?.id || null;
}

export function findMerchant(lines) {
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(MERCHANT_LABEL);
    if (!m) continue;
    let value = (m[2] || "").trim();
    if (!value) {
      const next = lines.slice(i + 1).find((l) => l.trim() && !/(RM|MYR)\s*\d/i.test(l));
      value = (next || "").trim();
    }
    // "To" also appears as a stray word; require something name-like.
    if (value && !/^(RM|MYR)\s*\d/i.test(value) && value.length <= 60 && /[a-z\u4e00-\u9fff]/i.test(value)) {
      return value.replace(/\s{2,}/g, " ");
    }
  }
  return "";
}

export function findDate(text, now = new Date()) {
  const pad = (n) => String(n).padStart(2, "0");
  const time = (str) => {
    const t = str.match(/(上午|下午|晚上|中午|凌晨|早上)?\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?/i);
    if (!t) return null;
    let h = parseInt(t[2], 10);
    if (h > 23 || +t[3] > 59) return null;
    const ap = (t[4] || "").toLowerCase().replace(/[.\s]/g, "");
    const pm = ap === "pm" || t[1] === "下午" || t[1] === "晚上" || (t[1] === "中午" && h < 11);
    const am = ap === "am" || t[1] === "上午" || t[1] === "凌晨" || t[1] === "早上";
    if (pm && h < 12) h += 12;
    if (am && h === 12) h = 0;
    return `${pad(h)}:${t[3]}`;
  };
  const build = (y, mo, d, rest) => {
    if (y < 100) y += 2000;
    if (!mo || mo < 1 || mo > 12 || d < 1) return null;
    const real = new Date(y, mo - 1, d);
    if (real.getMonth() !== mo - 1 || real.getDate() !== d) return null; // rejects 31/02
    return `${y}-${pad(mo)}-${pad(d)}T${time(rest || "") || "12:00"}`;
  };
  const month = (name) => MONTHS[name.toLowerCase()] || MONTH_FULL[name.toLowerCase()];
  const tries = [
    // 26 Dec 2026, 1:30 PM  |  26 December 2026 13:30
    [/(\d{1,2})\s+([A-Za-z]{3,9})\.?,?\s+(\d{4})([^\n]{0,24})/g, (m) => build(+m[3], month(m[2]), +m[1], m[4])],
    // Dec 26, 2026 1:30 PM
    [/([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})([^\n]{0,24})/g, (m) => build(+m[3], month(m[1]), +m[2], m[4])],
    // 2026-12-26 13:30  |  2026/12/26
    [/(?<![\d.])(\d{4})([-/.])(\d{1,2})\2(\d{1,2})(?!\d)([^\n]{0,24})/g, (m) => build(+m[1], +m[3], +m[4], m[5])],
    // 2026年12月26日 下午1:30
    [/(\d{4})年(\d{1,2})月(\d{1,2})日([^\n]{0,24})/g, (m) => build(+m[1], +m[2], +m[3], m[4])],
    // 26/12/2026 (Malaysia writes day first). Dots excluded: "Version 1.2.26" is not a date.
    [/(?<![\d.])(\d{1,2})([/-])(\d{1,2})\2(\d{4}|\d{2})(?![\d.])([^\n]{0,24})/g, (m) => build(+m[4], +m[3], +m[1], m[5])],
  ];
  for (const [re, fn] of tries) {
    for (const m of text.matchAll(re)) {
      const r = fn(m);
      if (r) return r;
    }
  }
  return null;
}

export function findCategory(merchant, lowerText, categories, merchantMap) {
  const key = (merchant || "").toLowerCase().trim();
  if (key && merchantMap && merchantMap[key]) return merchantMap[key];
  let bestId = null, bestLen = 0;
  // Merchant name is the strongest signal; fall back to the whole text.
  for (const hay of [key, lowerText]) {
    if (!hay) continue;
    for (const c of categories || []) {
      const hit = matchKeywords(hay, c.keywords);
      if (hit.length > bestLen) { bestLen = hit.length; bestId = c.id; }
    }
    if (bestId) break;
  }
  return bestId;
}

/**
 * @param {string} text  OCR text
 * @param {{wallets?:Array, categories?:Array, merchantMap?:Object, now?:Date}} ctx
 */
export function parseReceipt(text, ctx = {}) {
  const norm = normalizeText(text);
  const lines = norm.split("\n").map((l) => l.trim()).filter(Boolean);
  const lower = norm.toLowerCase();
  const amt = findAmount(lines);

  const isReload = !PREPAID_RE.test(norm) && (lines.slice(0, 5).some((l) => RELOAD_LINE.test(l)) || RELOAD_SUCCESS.test(norm));
  let type = "expense";
  if (isReload) type = "transfer";
  else if (amt && amt.sign === "+") type = "income";
  else if (amt && /[-−]/.test(amt.sign)) type = "expense";
  else if (INCOME_RE.test(norm) && !EXPENSE_STRONG.test(norm)) type = "income";
  const failed = FAILED_RE.test(norm);

  const merchant = findMerchant(lines);
  const found = findWallets(lower, ctx.wallets);
  let walletId = found[0]?.id || null;
  let fromWalletId = null;
  if (type === "transfer" && found.length) {
    // Reload: money goes into the e-wallet, comes from the bank / card that is also named.
    const to = found.find((w) => w.type === "ewallet") || found[0];
    walletId = to.id;
    fromWalletId = found.find((w) => w.id !== to.id)?.id || null;
  }
  const pool = (ctx.categories || []).filter((c) => (type === "income" ? c.kind === "income" : c.kind !== "income"));
  const categoryId = type === "transfer" ? null : findCategory(merchant, lower, pool, ctx.merchantMap);
  const date = findDate(norm, ctx.now);

  let confidence = 0;
  if (amt) confidence += amt.score >= 3 ? 0.5 : 0.35;
  if (walletId) confidence += 0.2;
  if (merchant) confidence += 0.15;
  if (categoryId) confidence += 0.1;
  if (date) confidence += 0.05;
  if (failed) confidence = Math.min(confidence, 0.3); // never auto-accept a failed / pending payment

  return {
    amount: amt ? amt.cents : null,
    type,
    walletId,
    fromWalletId,
    merchant,
    categoryId,
    date,
    failed,
    confidence: Math.round(confidence * 100) / 100,
  };
}

// Icon for a record, picked from the shop name: ZUS gets a coffee, not a noodle bowl.
// Longest keyword wins. Generic item icons only: no brand logos.
const MERCHANT_ICONS = [
  ["☕", ["zus", "starbucks", "coffee", "kopi", "cafe", "café", "luckin", "kenangan", "oldtown", "咖啡"]],
  ["🧋", ["tealive", "chagee", "chatime", "gong cha", "tiger sugar", "bubble tea", "coolblog", "mixue", "奶茶", "茶"]],
  ["🥤", ["boost juice", "juice", "jus"]],
  ["🍦", ["llaollao", "inside scoop", "baskin", "ice cream", "aiskrim"]],
  ["🍔", ["mcdonald", "burger", "a&w", "carl's jr", "shake shack"]],
  ["🍗", ["kfc", "texas chicken", "marrybrown", "4fingers", "jollibee", "chicken"]],
  ["🍕", ["pizza", "domino"]],
  ["🥪", ["subway", "sandwich"]],
  ["🍣", ["sushi", "sushi king", "sukiya", "japanese"]],
  ["🥐", ["bakery", "tous les jours", "bread", "roti", "family bakery"]],
  ["🍰", ["secret recipe", "cake", "kek"]],
  ["🍛", ["mamak", "nasi", "restoran", "restaurant", "kedai makan", "pak li", "饭", "飯"]],
  ["🍜", ["mee", "noodle", "ramen", "pho", "面", "麵"]],
  ["🛵", ["grabfood", "grab food", "foodpanda", "shopeefood", "shopee food"]],
  ["⛽", ["petronas", "shell", "petron", "caltex", "bhpetrol", "bhp"]],
  ["🚕", ["grabcar", "grab", "bolt", "maxim", "indrive", "airasia ride", "taxi"]],
  ["🛣️", ["toll", "plus", "smart tag", "smarttag"]],
  ["🅿️", ["parking", "park"]],
  ["🚇", ["mrt", "lrt", "ktm", "rapidkl", "ets", "monorail"]],
  ["📦", ["shopee", "lazada", "tiktok shop", "taobao", "temu"]],
  ["👕", ["uniqlo", "zara", "h&m", "padini", "cotton on"]],
  ["🧴", ["watsons", "guardian", "sephora", "sasa"]],
  ["🔧", ["mr diy", "mr. diy", "ace hardware"]],
  ["🛋️", ["ikea", "harvey norman"]],
  ["📱", ["senheng", "apple store", "machines", "switch"]],
  ["🛒", ["99 speedmart", "speedmart", "mydin", "lotus", "giant", "jaya grocer", "village grocer", "econsave", "aeon big", "aeon", "nsk", "hero market", "pasar", "超市"]],
  ["🏪", ["7-eleven", "7 eleven", "7eleven", "familymart", "family mart", "kk mart", "kk super mart", "myNEWS", "mynews"]],
  ["⚡", ["tnb", "tenaga"]],
  ["📶", ["unifi", "maxis", "celcom", "digi", "celcomdigi", "u mobile", "umobile", "yes 5g", "hotlink", "time internet"]],
  ["💧", ["air selangor", "indah water", "syabas"]],
  ["📺", ["netflix", "disney", "youtube", "astro", "viu", "iqiyi"]],
  ["🎵", ["spotify", "apple music"]],
  ["☁️", ["icloud", "google one", "apple.com"]],
  ["🎬", ["gsc", "tgv", "mbo", "cinema"]],
  ["🎮", ["steam", "playstation", "nintendo", "game"]],
  ["🎤", ["karaoke", "red box", "neway"]],
  ["🏥", ["clinic", "klinik", "hospital", "dental", "医院", "醫院"]],
  ["💊", ["pharmacy", "farmasi", "caring", "alpro", "big pharmacy", "药", "藥"]],
];

export function merchantIcon(name) {
  const hay = String(name || "").toLowerCase();
  if (!hay.trim()) return "";
  let best = "", bestLen = 0;
  for (const [icon, kws] of MERCHANT_ICONS) {
    const hit = matchKeywords(hay, kws);
    if (hit.length > bestLen) { bestLen = hit.length; best = icon; }
  }
  return best;
}

export function formatCents(cents, symbol = "RM") {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${symbol}${whole}.${String(abs % 100).padStart(2, "0")}`;
}
