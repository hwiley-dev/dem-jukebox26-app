(function setupApi(global) {
  var CONFIG = global.JUKEBOX_CONFIG || {};
  var DB_KEY = "dj_local_db_v1";
  var SESSION_KEY = "dj_session_id";
  var submitMemory = {};

  function uuidLike() {
    return "sid-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function getSessionId() {
    var existing = localStorage.getItem(SESSION_KEY);
    if (existing) {
      return existing;
    }
    var created = uuidLike();
    localStorage.setItem(SESSION_KEY, created);
    return created;
  }

  function nowIso() {
    return new Date().toISOString();
  }

  function loadDb() {
    var raw = localStorage.getItem(DB_KEY);
    if (!raw) {
      return {
        nowPlayingId: null,
        tracks: [],
        votesByTrack: {}
      };
    }
    try {
      var parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.tracks)) {
        throw new Error("bad-shape");
      }
      if (!parsed.votesByTrack) {
        parsed.votesByTrack = {};
      }
      return parsed;
    } catch (error) {
      return {
        nowPlayingId: null,
        tracks: [],
        votesByTrack: {}
      };
    }
  }

  function saveDb(db) {
    localStorage.setItem(DB_KEY, JSON.stringify(db));
  }

  function deriveVotes(db, trackId) {
    var bucket = db.votesByTrack[trackId] || {};
    return Object.keys(bucket).reduce(function (total, sid) {
      var val = Number(bucket[sid]) || 0;
      return total + val;
    }, 0);
  }

  function normalizeTrack(raw) {
    return {
      id: raw.id,
      title: raw.title,
      url: raw.url,
      submitter: raw.submitter || "anon",
      createdAt: raw.createdAt
    };
  }

  function queueSorted(db) {
    var enriched = db.tracks.map(function (track) {
      var votes = deriveVotes(db, track.id);
      return {
        id: track.id,
        title: track.title,
        url: track.url,
        submitter: track.submitter || "anon",
        createdAt: track.createdAt,
        votes: votes,
        isNowPlaying: db.nowPlayingId === track.id
      };
    });
    return enriched.sort(function (a, b) {
      if (a.isNowPlaying && !b.isNowPlaying) {
        return -1;
      }
      if (!a.isNowPlaying && b.isNowPlaying) {
        return 1;
      }
      if (b.votes !== a.votes) {
        return b.votes - a.votes;
      }
      if (a.createdAt < b.createdAt) {
        return -1;
      }
      if (a.createdAt > b.createdAt) {
        return 1;
      }
      return 0;
    });
  }

  function localGetQueue() {
    var db = loadDb();
    var queue = queueSorted(db);
    var nowPlaying = queue.find(function (track) {
      return track.id === db.nowPlayingId;
    }) || null;
    return Promise.resolve({
      nowPlaying: nowPlaying,
      queue: queue
    });
  }

  function validateSubmit(payload) {
    var title = (payload.title || "").trim();
    var url = (payload.url || "").trim();
    var submitter = (payload.submitter || "").trim() || "anon";
    var maxTitle = CONFIG.maxTitleLength || 80;
    var maxUrl = CONFIG.maxUrlLength || 300;
    if (!title) {
      throw new Error("Title is required.");
    }
    if (!url) {
      throw new Error("Track URL is required.");
    }
    if (title.length > maxTitle) {
      throw new Error("Title is too long.");
    }
    if (url.length > maxUrl) {
      throw new Error("URL is too long.");
    }
    var sid = payload.sessionId || getSessionId();
    var minSubmitSeconds = CONFIG.minSubmitSeconds || 20;
    var last = submitMemory[sid] || 0;
    var now = Date.now();
    if (now - last < minSubmitSeconds * 1000) {
      throw new Error("Slow down: submit cooldown is active.");
    }
    submitMemory[sid] = now;
    return {
      title: title,
      url: url,
      submitter: submitter
    };
  }

  function localSubmit(payload) {
    var clean = validateSubmit(payload);
    var db = loadDb();
    var maxQueueLength = CONFIG.maxQueueLength || 40;
    if (db.tracks.length >= maxQueueLength) {
      throw new Error("Queue is full. Try again after tracks advance.");
    }
    var duplicate = db.tracks.some(function (track) {
      return track.url === clean.url;
    });
    if (duplicate) {
      throw new Error("Track already exists in queue.");
    }
    var track = {
      id: "trk-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
      title: clean.title,
      url: clean.url,
      submitter: clean.submitter,
      createdAt: nowIso()
    };
    db.tracks.push(track);
    if (!db.nowPlayingId) {
      db.nowPlayingId = track.id;
    }
    saveDb(db);
    return localGetQueue();
  }

  function localVote(payload) {
    var trackId = payload.trackId;
    var value = Number(payload.value);
    var sessionId = payload.sessionId || getSessionId();
    if (!trackId) {
      throw new Error("trackId required.");
    }
    if (value !== 1 && value !== -1) {
      throw new Error("vote value must be 1 or -1.");
    }
    var db = loadDb();
    var exists = db.tracks.some(function (track) {
      return track.id === trackId;
    });
    if (!exists) {
      throw new Error("Track not found.");
    }
    if (!db.votesByTrack[trackId]) {
      db.votesByTrack[trackId] = {};
    }
    db.votesByTrack[trackId][sessionId] = value;
    saveDb(db);
    return localGetQueue();
  }

  function localAdvance() {
    var db = loadDb();
    if (!db.tracks.length) {
      return Promise.resolve({
        nowPlaying: null,
        queue: []
      });
    }
    var currentId = db.nowPlayingId;
    if (!currentId) {
      var firstQueue = queueSorted(db);
      db.nowPlayingId = firstQueue.length ? firstQueue[0].id : null;
      saveDb(db);
      return localGetQueue();
    }
    db.tracks = db.tracks.filter(function (track) {
      return track.id !== currentId;
    });
    delete db.votesByTrack[currentId];
    if (!db.tracks.length) {
      db.nowPlayingId = null;
      saveDb(db);
      return localGetQueue();
    }
    var nextQueue = queueSorted(db);
    db.nowPlayingId = nextQueue[0].id;
    saveDb(db);
    return localGetQueue();
  }

  function normalizeQueueResponse(payload) {
    return {
      nowPlaying: payload.nowPlaying ? normalizeTrack(payload.nowPlaying) : null,
      queue: Array.isArray(payload.queue)
        ? payload.queue.map(function (track) {
            return {
              id: track.id,
              title: track.title,
              url: track.url,
              submitter: track.submitter || "anon",
              createdAt: track.createdAt || nowIso(),
              votes: Number(track.votes) || 0,
              isNowPlaying: Boolean(track.isNowPlaying)
            };
          })
        : []
    };
  }

  function apiUrl(path) {
    return (CONFIG.apiBaseUrl || "").replace(/\/$/, "") + path;
  }

  function parseApiResponse(res, fallbackMessage) {
    return res.json().catch(function () {
      return null;
    }).then(function (payload) {
      if (!res.ok) {
        var message = payload && payload.error ? payload.error : fallbackMessage;
        throw new Error(message);
      }
      return payload || {};
    });
  }

  function remoteFetchQueue() {
    return fetch(apiUrl("/queue")).then(function (res) {
      return parseApiResponse(res, "Failed to fetch queue.");
    }).then(normalizeQueueResponse);
  }

  function remotePost(path, body, extraHeaders) {
    var headers = {
      "Content-Type": "application/json"
    };
    if (extraHeaders) {
      Object.keys(extraHeaders).forEach(function (key) {
        headers[key] = extraHeaders[key];
      });
    }
    return fetch(apiUrl(path), {
      method: "POST",
      headers: headers,
      body: JSON.stringify(body)
    }).then(function (res) {
      return parseApiResponse(res, "API request failed.");
    }).then(normalizeQueueResponse);
  }

  function getQueue() {
    if (CONFIG.apiMode === "remote") {
      return remoteFetchQueue();
    }
    return localGetQueue();
  }

  function submitTrack(payload) {
    var body = {
      title: payload.title,
      url: payload.url,
      submitter: payload.submitter,
      sessionId: payload.sessionId || getSessionId()
    };
    if (CONFIG.apiMode === "remote") {
      return remotePost("/submit", body);
    }
    return localSubmit(body);
  }

  function voteTrack(payload) {
    var body = {
      trackId: payload.trackId,
      value: payload.value,
      sessionId: payload.sessionId || getSessionId()
    };
    if (CONFIG.apiMode === "remote") {
      return remotePost("/vote", body);
    }
    return localVote(body);
  }

  function advanceTrack() {
    if (CONFIG.apiMode === "remote") {
      var extraHeaders = {};
      if (CONFIG.advanceKey) {
        extraHeaders["X-Advance-Key"] = String(CONFIG.advanceKey);
      }
      return remotePost("/advance", {
        sessionId: getSessionId()
      }, extraHeaders);
    }
    return localAdvance();
  }

  global.JukeBoxApi = {
    getSessionId: getSessionId,
    getQueue: getQueue,
    submitTrack: submitTrack,
    voteTrack: voteTrack,
    advanceTrack: advanceTrack
  };
})(window);
