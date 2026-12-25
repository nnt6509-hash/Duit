# Frontend Rules (duit)

Overrides the workspace "no frontend" rule: this project is a vanilla-JS PWA.

- No framework, no build step for `public/`. ES modules loaded directly by the browser.
- Money is always integer cents. Convert only at input (`toCents`) and display (`formatCents`).
- Every user- or OCR-supplied string rendered into HTML goes through `esc()`.
- `public/parser.js` and `public/store.js` must stay DOM-free: the Worker and `node --test` import them.
- UI text is Traditional Chinese.
- Run `npm test` after changing parser or store logic.
