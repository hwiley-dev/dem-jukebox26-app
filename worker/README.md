# Cloudflare Worker Backend (D1)

This backend implements:

- `GET /queue`
- `POST /submit`
- `POST /vote`
- `POST /advance`

for the Neocities static frontend.

## 1) Create the D1 database

From `worker/`:

```bash
wrangler d1 create democracy-jukebox
```

Copy the returned `database_id` into `worker/wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "democracy-jukebox"
database_id = "your-real-id"
migrations_dir = "migrations"
```

## 2) Apply migrations

```bash
wrangler d1 migrations apply DB --local
wrangler d1 migrations apply DB --remote
```

## 3) Deploy worker

```bash
wrangler deploy
```

You will get a URL like:

`https://democracy-jukebox-api.<subdomain>.workers.dev`

## 4) Point frontend at the API

Edit `js/config.js`:

- `apiMode: "remote"`
- `apiBaseUrl: "https://democracy-jukebox-api.<subdomain>.workers.dev"`

## 5) CORS setup

By default, `CORS_ALLOW_ORIGIN="*"`.

For production, set your Neocities origin:

```bash
wrangler secret put CORS_ALLOW_ORIGIN
```

Value example:

`https://your-site.neocities.org`

If you keep wildcard CORS, any site can call your endpoints.

## 6) Protect advance control (recommended for bars/public venues)

Set an operator key so only trusted clients can call `POST /advance`:

```bash
wrangler secret put ADVANCE_SECRET
```

When set, callers must include:

`X-Advance-Key: <your-secret>`

Frontend mapping:

- In `js/config.js`, set `advanceKey` on operator devices.
- Leave `advanceKey` blank for public clients.

## Runtime behavior notes

- One vote per session per track (`sessionId` + `trackId`).
- Re-voting overwrites previous value.
- Submit cooldown by session (`SUBMIT_COOLDOWN_MS`).
- Duplicate active URL submissions are rejected.
- `POST /advance` dequeues the current now-playing track (marks inactive), then picks the next top-voted active track.
- Queue ordering:
  1. current now-playing track first
  2. remaining tracks by vote score desc
  3. tie-break by oldest submission first
