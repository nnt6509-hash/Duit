# Frontend Rules (duit)

Overrides the workspace "no frontend" rule: this project is a vanilla-JS PWA.

- No framework, no build step for `public/`. ES modules loaded directly by the browser.
- Money is always integer cents. Convert only at input (`toCents`) and display (`formatCents`).
- Every user- or OCR-supplied string rendered into HTML goes through `esc()`.
- `public/parser.js` and `public/store.js` must stay DOM-free: the Worker and `node --test` import them.
- UI text is Traditional Chinese.
- Run `npm test` after changing parser or store logic.

## Keeping the user's data across updates (must follow)

The user's records live only in their phone's `localStorage` (+ IndexedDB snapshots). An update must never lose them.

- Never change `STORAGE_KEY` (`duit_v1`), the GitHub account, or the Pages domain: localStorage is per origin, so a new origin starts empty. Renaming the repo only changes the path and is safe.
- New fields: add them to the sanitizers in `store.js` with a default, so old data still loads. Never remove or rename a field without a migration.
- Format change: bump `SCHEMA`, add the step in `migrate()` that converts old data, add a new fixture (`test/fixtures/v<N>-state.json`), and keep the old fixture test passing. Never edit an old fixture to make a test pass.
- `load()` copies the old data aside before upgrading, and refuses to save data written by a newer `SCHEMA` (read-only). Keep both.
- Anything that replaces data (import, restore, reset) takes a snapshot first (`snapshotNow`).
- Bump `CACHE` in `public/sw.js` and add new files to its list on every release.
- Publish: `git push origin main` then `git subtree push --prefix public origin gh-pages`.
