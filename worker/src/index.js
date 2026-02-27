const DEFAULT_MAX_QUEUE_LENGTH = 40;
const DEFAULT_MAX_TITLE_LENGTH = 80;
const DEFAULT_MAX_URL_LENGTH = 300;
const DEFAULT_SUBMIT_COOLDOWN_MS = 20_000;

export default {
  async fetch(request, env) {
    try {
      if (!env.DB) {
        return error("D1 binding `DB` is missing.", 500, env);
      }

      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, "") || "/";

      if (request.method === "OPTIONS") {
        return corsPreflight(env);
      }

      if (request.method === "GET" && path === "/health") {
        return json({ ok: true, service: "democracy-jukebox-api" }, 200, env);
      }

      if (request.method === "GET" && path === "/queue") {
        return json(await buildQueuePayload(env), 200, env);
      }

      if (request.method === "POST" && path === "/submit") {
        const payload = await readJson(request);
        await handleSubmit(payload, env);
        return json(await buildQueuePayload(env), 200, env);
      }

      if (request.method === "POST" && path === "/vote") {
        const payload = await readJson(request);
        await handleVote(payload, env);
        return json(await buildQueuePayload(env), 200, env);
      }

      if (request.method === "POST" && path === "/advance") {
        await handleAdvance(request, env);
        return json(await buildQueuePayload(env), 200, env);
      }

      return error("Route not found.", 404, env);
    } catch (err) {
      if (err && err.statusCode) {
        return error(err.message, err.statusCode, env);
      }
      return error("Unexpected server error.", 500, env);
    }
  }
};

async function handleSubmit(payload, env) {
  if (!payload || typeof payload !== "object") {
    fail("Invalid JSON payload.", 400);
  }

  const title = cleanString(payload.title, envInt(env.MAX_TITLE_LENGTH, DEFAULT_MAX_TITLE_LENGTH), "Title");
  const rawUrl = cleanString(payload.url, envInt(env.MAX_URL_LENGTH, DEFAULT_MAX_URL_LENGTH), "Track URL");
  const url = normalizeUrl(rawUrl);
  const submitter = cleanAlias(payload.submitter);
  const sessionId = coerceSessionId(payload.sessionId);
  const nowMs = Date.now();
  const cooldownMs = envInt(env.SUBMIT_COOLDOWN_MS, DEFAULT_SUBMIT_COOLDOWN_MS);
  const maxQueueLength = envInt(env.MAX_QUEUE_LENGTH, DEFAULT_MAX_QUEUE_LENGTH);

  const activeCountRow = await env.DB.prepare(
    "SELECT COUNT(*) AS count FROM tracks WHERE is_active = 1"
  ).first();
  if (Number(activeCountRow?.count || 0) >= maxQueueLength) {
    fail("Queue is full. Try again after tracks advance.", 409);
  }

  const duplicate = await env.DB.prepare(
    "SELECT id FROM tracks WHERE is_active = 1 AND LOWER(url) = LOWER(?) LIMIT 1"
  )
    .bind(url)
    .first();
  if (duplicate) {
    fail("Track already exists in queue.", 409);
  }

  const existingSession = await env.DB.prepare(
    "SELECT last_submit_at_ms FROM sessions WHERE session_id = ? LIMIT 1"
  )
    .bind(sessionId)
    .first();
  if (existingSession) {
    const lastSubmit = Number(existingSession.last_submit_at_ms || 0);
    if (nowMs - lastSubmit < cooldownMs) {
      fail("Slow down: submit cooldown is active.", 429);
    }
  }

  const trackId = makeTrackId();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO tracks (id, title, url, submitter, created_at_ms, is_active) VALUES (?, ?, ?, ?, ?, 1)"
    ).bind(trackId, title, url, submitter, nowMs),
    env.DB.prepare(
      "INSERT INTO sessions (session_id, last_submit_at_ms) VALUES (?, ?) " +
        "ON CONFLICT(session_id) DO UPDATE SET last_submit_at_ms = excluded.last_submit_at_ms"
    ).bind(sessionId, nowMs)
  ]);

  const queueState = await env.DB.prepare(
    "SELECT now_playing_id FROM queue_state WHERE singleton = 1 LIMIT 1"
  ).first();
  if (!queueState || !queueState.now_playing_id) {
    await env.DB.prepare("UPDATE queue_state SET now_playing_id = ?, updated_at_ms = ? WHERE singleton = 1")
      .bind(trackId, nowMs)
      .run();
  }
}

async function handleVote(payload, env) {
  if (!payload || typeof payload !== "object") {
    fail("Invalid JSON payload.", 400);
  }

  const trackId = (payload.trackId || "").trim();
  if (!trackId) {
    fail("trackId required.", 400);
  }

  const value = Number(payload.value);
  if (value !== 1 && value !== -1) {
    fail("vote value must be 1 or -1.", 400);
  }

  const sessionId = coerceSessionId(payload.sessionId);
  const nowMs = Date.now();
  const trackExists = await env.DB.prepare(
    "SELECT id FROM tracks WHERE id = ? AND is_active = 1 LIMIT 1"
  )
    .bind(trackId)
    .first();

  if (!trackExists) {
    fail("Track not found.", 404);
  }

  await env.DB.prepare(
    "INSERT INTO votes (track_id, session_id, value, updated_at_ms) VALUES (?, ?, ?, ?) " +
      "ON CONFLICT(track_id, session_id) DO UPDATE SET value = excluded.value, updated_at_ms = excluded.updated_at_ms"
  )
    .bind(trackId, sessionId, value, nowMs)
    .run();
}

async function handleAdvance(request, env) {
  assertAdvanceAuthorized(request, env);

  const nowMs = Date.now();
  const current = await env.DB.prepare(
    "SELECT now_playing_id FROM queue_state WHERE singleton = 1 LIMIT 1"
  ).first();
  const currentId = current?.now_playing_id || null;
  if (currentId) {
    await env.DB.batch([
      env.DB.prepare("UPDATE tracks SET is_active = 0 WHERE id = ?").bind(currentId),
      env.DB.prepare("DELETE FROM votes WHERE track_id = ?").bind(currentId)
    ]);
  }
  const next = await selectTopTrack(env);
  const nextId = next?.id || null;

  await env.DB.prepare("UPDATE queue_state SET now_playing_id = ?, updated_at_ms = ? WHERE singleton = 1")
    .bind(nextId, nowMs)
    .run();
}

async function selectTopTrack(env) {
  return env.DB.prepare(
    "SELECT t.id, COALESCE(SUM(v.value), 0) AS votes, t.created_at_ms AS createdAtMs " +
      "FROM tracks t " +
      "LEFT JOIN votes v ON v.track_id = t.id " +
      "WHERE t.is_active = 1 " +
      "GROUP BY t.id " +
      "ORDER BY votes DESC, createdAtMs ASC " +
      "LIMIT 1"
  ).first();
}

function assertAdvanceAuthorized(request, env) {
  const required = (env.ADVANCE_SECRET || "").trim();
  if (!required) {
    return;
  }
  const provided = (request.headers.get("X-Advance-Key") || "").trim();
  if (!provided || provided !== required) {
    fail("Host key required to advance queue.", 403);
  }
}

async function buildQueuePayload(env) {
  const rows = await env.DB.prepare(
    "SELECT " +
      "t.id AS id, " +
      "t.title AS title, " +
      "t.url AS url, " +
      "t.submitter AS submitter, " +
      "t.created_at_ms AS createdAtMs, " +
      "COALESCE(SUM(v.value), 0) AS votes, " +
      "CASE WHEN t.id = qs.now_playing_id THEN 1 ELSE 0 END AS isNowPlaying " +
      "FROM tracks t " +
      "LEFT JOIN votes v ON v.track_id = t.id " +
      "JOIN queue_state qs ON qs.singleton = 1 " +
      "WHERE t.is_active = 1 " +
      "GROUP BY t.id, t.title, t.url, t.submitter, t.created_at_ms, qs.now_playing_id " +
      "ORDER BY CASE WHEN t.id = qs.now_playing_id THEN 0 ELSE 1 END ASC, votes DESC, t.created_at_ms ASC"
  ).all();

  const queue = (rows?.results || []).map((row) => ({
    id: row.id,
    title: row.title,
    url: row.url,
    submitter: row.submitter || "anon",
    createdAt: msToIso(row.createdAtMs),
    votes: Number(row.votes || 0),
    isNowPlaying: Boolean(row.isNowPlaying)
  }));

  let nowPlaying = queue.find((track) => track.isNowPlaying) || null;
  if (!nowPlaying && queue.length > 0) {
    nowPlaying = { ...queue[0], isNowPlaying: true };
    queue[0].isNowPlaying = true;
    await env.DB.prepare("UPDATE queue_state SET now_playing_id = ?, updated_at_ms = ? WHERE singleton = 1")
      .bind(nowPlaying.id, Date.now())
      .run();
  }
  return { nowPlaying, queue };
}

function cleanString(input, maxLen, label) {
  const out = (input || "").trim();
  if (!out) {
    fail(`${label} is required.`, 400);
  }
  if (out.length > maxLen) {
    fail(`${label} is too long.`, 400);
  }
  return out;
}

function cleanAlias(input) {
  const out = (input || "").trim();
  if (!out) {
    return "anon";
  }
  return out.slice(0, 32);
}

function normalizeUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    fail("Track URL must be valid.", 400);
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    fail("Track URL must use http or https.", 400);
  }
  parsed.hash = "";
  return parsed.toString();
}

function coerceSessionId(value) {
  const raw = (value || "").trim();
  if (raw) {
    return raw.slice(0, 120);
  }
  return `sid-${crypto.randomUUID()}`;
}

function makeTrackId() {
  return `trk-${crypto.randomUUID().replace(/-/g, "").slice(0, 18)}`;
}

function msToIso(ms) {
  const n = Number(ms);
  if (!Number.isFinite(n) || n <= 0) {
    return new Date().toISOString();
  }
  return new Date(n).toISOString();
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    fail("Invalid JSON payload.", 400);
  }
}

function envInt(value, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    return fallback;
  }
  return n;
}

function fail(message, statusCode) {
  const err = new Error(message);
  err.statusCode = statusCode;
  throw err;
}

function json(payload, status, env) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...corsHeaders(env)
    }
  });
}

function error(message, status, env) {
  return json({ error: message }, status, env);
}

function corsPreflight(env) {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(env)
  });
}

function corsHeaders(env) {
  return {
    "Access-Control-Allow-Origin": env.CORS_ALLOW_ORIGIN || "*",
    "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400"
  };
}
