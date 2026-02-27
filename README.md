# Democracy Jukebox

Neocities-first music democracy app with:

- Stage 1: Complete 8-bit interface and behavior
- Stage 2: Cyberpunk + nature-overgrowth skin on the same logic

Current design priority:

- Retro 8-bit UI is the primary/default presentation.
- Synthwave direction is planned as a later visual phase.

This repo is static-site compatible (no build tools required).

## File layout

- `index.html` main UI
- `styles/base.css` shared layout and component styles
- `styles/theme-8bit.css` retro 8-bit skin
- `styles/theme-cyberpunk-overgrowth.css` neon + organic overgrowth skin
- `js/config.js` runtime settings
- `js/api.js` local adapter + remote API adapter
- `js/app.js` UI behavior
- `docs/product-spec.md` product, API, and roadmap spec
- `worker/` Cloudflare Worker + D1 backend

## Quick start

1. Open `index.html` directly in a browser, or serve the folder with any static server.
2. Default mode is local storage (`apiMode: "local"` in `js/config.js`).
3. Submit songs, vote, and advance tracks (`Advance` dequeues the current now-playing track).

## Neocities deployment

1. Upload all files as-is.
2. Keep `apiMode` set to `"local"` for a standalone demo.
3. For shared live queue, set `apiMode` to `"remote"` and configure `apiBaseUrl`.
4. For public deployments, set a Worker `ADVANCE_SECRET` and set `advanceKey` only on trusted host/operator clients.

## Remote API expectation

When `apiMode` is `"remote"`, these endpoints are used:

- `GET /queue`
- `POST /submit`
- `POST /vote`
- `POST /advance`

If Worker `ADVANCE_SECRET` is set, `/advance` requires header `X-Advance-Key: <secret>`.

See `docs/product-spec.md` for full request/response schema.

## Cloudflare Worker backend

A ready Worker backend is included under `worker/`.

Setup instructions:

- `worker/README.md`
