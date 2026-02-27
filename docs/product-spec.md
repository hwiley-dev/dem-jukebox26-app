# Democracy Jukebox Product Spec

## Vision

Create a minimalist, crowd-driven music queue that runs as a static Neocities site and keeps the interface identical across two skins:

- Stage 1: 8-bit
- Stage 2: cyberpunk with nature overgrowth

## Product constraints

- Frontend must work from static hosting only.
- No framework/build required.
- Audio sourcing should use embeds/links instead of self-hosted streaming.
- Core behavior should remain theme-agnostic.

## Current visual direction note

- Primary UI choice: retro 8-bit.
- Synthwave styling is a future phase and not required for current MVP operation.

## Stage plan

## Stage 1 (current): complete 8-bit product

- Queue viewing
- Song submission
- Upvote/downvote (one vote per session per track)
- Now-playing area with embedded media when available
- Manual advance to next top-voted track (dequeues the current track)
- Local storage mode for standalone demos
- Optional remote API mode for shared live queue

Success criteria:

- A new visitor can submit and vote without account creation.
- Queue is stable across reloads in local mode.
- All behavior is available in 8-bit UI.

## Stage 2: cybergrowth skin

- Keep all Stage 1 functionality unchanged.
- Apply alternate theme tokens and visual treatment.
- Introduce "nature overgrowth" motif:
  - organic corner growth marks
  - moss-green glows
  - bio-grid background haze
  - vine-like panel accents

Success criteria:

- Switching themes does not change behavior.
- Layout and interactions stay minimalist and readable.

## UX structure

Single-page interface with three modules:

- Now Playing
- Queue
- Add Song

Minimalism rules:

- No hidden side menus.
- No nested controls.
- One primary action per module.
- Keep text short and functional.

## Data model

Track:

```json
{
  "id": "trk_xxx",
  "title": "string",
  "url": "string",
  "submitter": "string",
  "createdAt": "ISO timestamp"
}
```

Queue response shape:

```json
{
  "nowPlaying": {
    "id": "trk_xxx",
    "title": "string",
    "url": "string",
    "submitter": "string",
    "createdAt": "ISO timestamp",
    "votes": 3,
    "isNowPlaying": true
  },
  "queue": [
    {
      "id": "trk_xxx",
      "title": "string",
      "url": "string",
      "submitter": "string",
      "createdAt": "ISO timestamp",
      "votes": 3,
      "isNowPlaying": false
    }
  ]
}
```

## Vote and anti-spam policy

- One vote per session per track.
- New vote overwrites previous vote for that session on that track.
- Submit cooldown per session (`minSubmitSeconds`) to reduce spam.
- Reject duplicate URLs already in queue.

For production shared mode, enforce these rules server-side.

## API contract (remote mode)

Base URL configured in `js/config.js` as `apiBaseUrl`.

### GET `/queue`

Response: queue response shape above.

### POST `/submit`

Request:

```json
{
  "title": "string",
  "url": "string",
  "submitter": "string",
  "sessionId": "sid_xxx"
}
```

Response: queue response shape.

### POST `/vote`

Request:

```json
{
  "trackId": "trk_xxx",
  "value": 1,
  "sessionId": "sid_xxx"
}
```

`value` must be `1` or `-1`.

Response: queue response shape.

### POST `/advance`

Request:

```json
{
  "sessionId": "sid_xxx"
}
```

Response: queue response shape.

Behavior: current now-playing track is removed from the active queue, then the next top-voted active track becomes now playing.

## Backend options compatible with Neocities frontend

Option A: Cloudflare Worker + D1/KV

- Best for scalability and stronger anti-spam enforcement.
- Easy CORS control.
- Implemented in this repo under `worker/` using D1.

Option B: Google Apps Script + Google Sheet

- Fastest low-ops path for first shared prototype.
- Simpler setup, less robust abuse control.

## Recommended decision

Build Stage 1 frontend now in local mode, then attach Option A once UX feels right.

Deployment and migration instructions are in `worker/README.md`.

## Technical notes

- Theme system uses `data-theme` + CSS variables.
- Poll queue every 10-20 seconds in remote mode.
- Embed strategy:
  - YouTube: iframe embed
  - SoundCloud: iframe embed
  - Others: open source link
