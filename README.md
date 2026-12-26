# Duit 記帳

自己用的記帳 PWA：電子錢包分開放、分期／欠款追蹤、支出分析、iPhone 雙擊背面截圖自動記帳。

## 功能

- **錢包**：TNG、ShopeePay、SPayLater、GrabPay、銀行、信用卡、現金，可以一直加。每個錢包有自己的餘額，信用卡和 PayLater 會顯示欠多少。
- **欠款 / 分期**：總共欠多少、本月要還多少、每期到期日、逾期提醒、還款時間表。舊的分期可以填「已經還了幾期」。
  - 「每期還款才算支出」：每還一期算一次支出（適合舊的分期）
  - 「現在記成一筆購物」：整筆金額現在算支出，還款不會重複算
- **分析**：分類圓環圖、每日支出、近 6 個月、用哪個錢包付、花最多的商家、自動觀察（哪類變多、本月預估）。
- **雙擊截圖記帳**：付完錢雙擊手機背面 → 捷徑截圖 → iOS 內建文字辨識 → 送到你的 Worker → 彈通知「✅ 支出 RM12.50 · Tealive · ShopeePay」→ 打開 app 確認。
- 商家分類會記住：改過一次，下次同一家自動用你選的分類。
- 同金額同錢包 10 分鐘內會提醒可能重複。
- 資料只存在手機（localStorage）。每天自動在手機上留一份備份，更新、匯入、還原、清除前也會先留一份，設定裡可以一鍵還原。
- 「備份到檔案」用 iPhone 分享選單存到 iCloud 雲碟，換手機或刪掉 app 時用它匯入。
- 更新 app 不會動到資料；舊版 app 打開新版資料時只能看不能改，避免把資料蓋掉。

## 線上版（GitHub Pages）

https://nnt6509-hash.github.io/Duit/ —— iPhone Safari 打開 → 分享 →「加入主畫面」。

GitHub Pages 只放網頁，雙擊記帳用「剪貼簿模式」：捷徑截圖 → 擷取文字 → 拷貝 → 打開 Duit 按「貼上截圖記帳」。教學在 app 的設定裡。想要雙擊後不用開 app 就入帳，再照下面部署 Worker，在設定填伺服器網址。

更新網站：

```powershell
git push origin main
git subtree push --prefix public origin gh-pages
```

## 本機開發

```powershell
cd C:\CodingBug\duit
npm install
npm test
npx wrangler dev
```

開 http://127.0.0.1:8787 。本機的密鑰在 `.dev.vars`（不會上傳）。

## 部署到 Cloudflare（免費）

1. 註冊 Cloudflare 帳號，然後登入：
   ```powershell
   npx wrangler login
   ```
2. 建立存放截圖文字的 KV：
   ```powershell
   npx wrangler kv namespace create INBOX
   ```
   把輸出的 `id` 貼到 `wrangler.toml` 的 `PASTE_KV_NAMESPACE_ID_HERE`。
3. 部署：
   ```powershell
   npx wrangler deploy
   ```
   會得到網址，例如 `https://duit.<你的名字>.workers.dev`。
4. 用 iPhone Safari 打開網址 → 分享 →「加入主畫面」。**一定要從主畫面開**，iOS 才不會清掉資料。
5. 在 app 的 ⚙️ 設定按「產生」密鑰 → 複製，然後在電腦設定同一個密鑰：
   ```powershell
   npx wrangler secret put INBOX_TOKEN
   ```
   貼上密鑰。回到 app 按「測試連線」。

## iPhone 捷徑（雙擊背面）

在 app 設定 →「設定教學」有一樣的步驟，網址和密鑰會自動帶入：

1. 捷徑 App → ＋ → 命名「Duit 記帳」
2. 動作「截取螢幕快照」
3. 動作「從影像中擷取文字」
4. 動作「取得 URL 內容」
   - 網址：`https://你的網址/api/inbox`
   - 方法：POST
   - 標頭：`Authorization` = `Bearer 你的密鑰`
   - 要求本文：檔案 → 選上一步的文字
5. 動作「顯示通知」→ 內容選「URL 內容」
6. 設定 → 輔助使用 → 觸控 → 背面輕點 → 點兩下 → Duit 記帳

## 隱私

- 帳本資料只在手機裡，Worker 不保存帳本。
- 截圖文字會傳到你自己的 Cloudflare Worker，存在 KV 等你確認，確認後刪除，沒確認的 30 天後自動過期。
- 所有 API 都要密鑰。密鑰外洩的話在 app 重新產生，再跑一次 `wrangler secret put INBOX_TOKEN`。

## 檔案

| 檔案 | 用途 |
|---|---|
| `public/parser.js` | 截圖文字 → 金額、錢包、商家、分類、時間 |
| `public/store.js` | 資料、餘額、分期時間表、分析計算（金額都用「分」整數） |
| `public/app.js` | 介面 |
| `public/charts.js` | SVG 圖表 |
| `worker/index.js` | Cloudflare Worker：網頁 + `/api/inbox` |
| `test/` | `npm test` |
