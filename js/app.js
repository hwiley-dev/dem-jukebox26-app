(function bootApp(global) {
  var CONFIG = global.JUKEBOX_CONFIG;
  var api = global.JukeBoxApi;

  var els = {
    body: document.body,
    statusLine: document.getElementById("statusLine"),
    queueCount: document.getElementById("queueCount"),
    queueList: document.getElementById("queueList"),
    submitForm: document.getElementById("submitForm"),
    nowPlayingMeta: document.getElementById("nowPlayingMeta"),
    playerHost: document.getElementById("playerHost"),
    advanceBtn: document.getElementById("advanceBtn"),
    themeButtons: Array.prototype.slice.call(document.querySelectorAll(".theme-btn"))
  };

  var state = {
    loading: false,
    lastQueue: [],
    nowPlaying: null,
    currentTheme: localStorage.getItem("dj_theme") || "eightbit"
  };

  function setStatus(message, isError) {
    els.statusLine.textContent = message;
    els.statusLine.style.color = isError ? "var(--danger)" : "var(--muted)";
  }

  function canAdvance() {
    if (CONFIG.apiMode !== "remote") {
      return true;
    }
    return Boolean(CONFIG.advanceKey);
  }

  function formatDate(isoValue) {
    if (!isoValue) {
      return "unknown time";
    }
    var date = new Date(isoValue);
    return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function escapeHtml(raw) {
    return raw
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function parseYouTubeId(urlString) {
    try {
      var url = new URL(urlString);
      if (url.hostname === "youtu.be") {
        return url.pathname.slice(1);
      }
      if (url.hostname.includes("youtube.com")) {
        return url.searchParams.get("v");
      }
      return "";
    } catch (_error) {
      return "";
    }
  }

  function renderPlayer(track) {
    els.playerHost.innerHTML = "";
    if (!track || !track.url) {
      els.playerHost.innerHTML = "<p class='placeholder-copy'>Track embeds appear here when available.</p>";
      return;
    }
    var youtubeId = parseYouTubeId(track.url);
    if (youtubeId) {
      var iframe = document.createElement("iframe");
      iframe.src = "https://www.youtube-nocookie.com/embed/" + encodeURIComponent(youtubeId);
      iframe.title = "Now playing: " + track.title;
      iframe.allow = "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture";
      iframe.allowFullscreen = true;
      els.playerHost.appendChild(iframe);
      return;
    }
    if (track.url.indexOf("soundcloud.com") > -1) {
      var scFrame = document.createElement("iframe");
      scFrame.src =
        "https://w.soundcloud.com/player/?url=" + encodeURIComponent(track.url) + "&show_comments=false";
      scFrame.title = "SoundCloud: " + track.title;
      scFrame.allow = "autoplay";
      els.playerHost.appendChild(scFrame);
      return;
    }
    var link = document.createElement("a");
    link.href = track.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.className = "embed-link";
    link.textContent = "Open source track in new tab";
    els.playerHost.appendChild(link);
  }

  function renderNowPlaying(track) {
    if (!track) {
      els.nowPlayingMeta.innerHTML =
        "<p class='track-title'>No track is active.</p><p class='track-meta'>Submit a song to start the queue.</p>";
      renderPlayer(null);
      return;
    }
    els.nowPlayingMeta.innerHTML =
      "<p class='track-title'>" +
      escapeHtml(track.title) +
      "</p>" +
      "<p class='track-meta'>@" +
      escapeHtml(track.submitter || "anon") +
      " | " +
      formatDate(track.createdAt) +
      "</p>";
    renderPlayer(track);
  }

  function queueItemTemplate(track) {
    var nowClass = track.isNowPlaying ? " is-now-playing" : "";
    var nowBadge = track.isNowPlaying ? " | LIVE" : "";
    return (
      "<li class='queue-item" +
      nowClass +
      "' data-track-id='" +
      escapeHtml(track.id) +
      "'>" +
      "<div class='queue-item-main'>" +
      "<p class='song-title'>" +
      escapeHtml(track.title) +
      "</p>" +
      "<p class='song-meta'>@" +
      escapeHtml(track.submitter || "anon") +
      " | " +
      formatDate(track.createdAt) +
      nowBadge +
      "</p>" +
      "</div>" +
      "<div class='queue-actions'>" +
      "<button class='btn btn-ghost js-vote' data-v='1' aria-label='Upvote'>+</button>" +
      "<p class='vote-count'>" +
      String(track.votes) +
      "</p>" +
      "<button class='btn btn-ghost btn-danger js-vote' data-v='-1' aria-label='Downvote'>-</button>" +
      "</div>" +
      "</li>"
    );
  }

  function renderQueue(queue) {
    els.queueCount.textContent = String(queue.length) + " tracks";
    if (!queue.length) {
      els.queueList.innerHTML = "<li class='empty-state'>Queue is empty. Add the first track.</li>";
      return;
    }
    els.queueList.innerHTML = queue.map(queueItemTemplate).join("");
  }

  function setLoading(loading) {
    state.loading = loading;
    els.advanceBtn.disabled = loading || !canAdvance();
    var submitButton = els.submitForm.querySelector("button[type='submit']");
    submitButton.disabled = loading;
  }

  function refreshQueue(options) {
    var silent = options && options.silent;
    if (!silent) {
      setLoading(true);
    }
    return api.getQueue().then(function (payload) {
      state.lastQueue = payload.queue || [];
      state.nowPlaying = payload.nowPlaying || null;
      renderNowPlaying(state.nowPlaying);
      renderQueue(state.lastQueue);
      if (!silent) {
        var modeText = CONFIG.apiMode === "remote" ? "Remote queue mode" : "Local queue mode";
        if (CONFIG.apiMode === "remote" && !canAdvance()) {
          modeText += " (listener client)";
        }
        setStatus(modeText + " active. Session: " + api.getSessionId(), false);
      }
    }).catch(function (error) {
      setStatus(error.message || "Failed to refresh queue.", true);
    }).finally(function () {
      if (!silent) {
        setLoading(false);
      }
    });
  }

  function onSubmit(event) {
    event.preventDefault();
    if (state.loading) {
      return;
    }
    var formData = new FormData(els.submitForm);
    var payload = {
      title: formData.get("title"),
      url: formData.get("url"),
      submitter: formData.get("submitter")
    };
    setLoading(true);
    api.submitTrack(payload).then(function (result) {
      state.lastQueue = result.queue || [];
      state.nowPlaying = result.nowPlaying || null;
      renderNowPlaying(state.nowPlaying);
      renderQueue(state.lastQueue);
      els.submitForm.reset();
      setStatus("Track submitted.", false);
    }).catch(function (error) {
      setStatus(error.message || "Submit failed.", true);
    }).finally(function () {
      setLoading(false);
    });
  }

  function onVoteClick(event) {
    var btn = event.target.closest(".js-vote");
    if (!btn || state.loading) {
      return;
    }
    var trackItem = btn.closest(".queue-item");
    if (!trackItem) {
      return;
    }
    var trackId = trackItem.getAttribute("data-track-id");
    var value = Number(btn.getAttribute("data-v"));
    setLoading(true);
    api.voteTrack({
      trackId: trackId,
      value: value
    }).then(function (result) {
      state.lastQueue = result.queue || [];
      state.nowPlaying = result.nowPlaying || null;
      renderNowPlaying(state.nowPlaying);
      renderQueue(state.lastQueue);
      setStatus(value > 0 ? "Upvoted." : "Downvoted.", false);
    }).catch(function (error) {
      setStatus(error.message || "Vote failed.", true);
    }).finally(function () {
      setLoading(false);
    });
  }

  function onAdvance() {
    if (state.loading) {
      return;
    }
    setLoading(true);
    api.advanceTrack().then(function (result) {
      state.lastQueue = result.queue || [];
      state.nowPlaying = result.nowPlaying || null;
      renderNowPlaying(state.nowPlaying);
      renderQueue(state.lastQueue);
      setStatus("Advanced to next track.", false);
    }).catch(function (error) {
      setStatus(error.message || "Advance failed.", true);
    }).finally(function () {
      setLoading(false);
    });
  }

  function applyTheme(themeName) {
    state.currentTheme = themeName;
    localStorage.setItem("dj_theme", themeName);
    els.body.setAttribute("data-theme", themeName);
    els.themeButtons.forEach(function (btn) {
      btn.classList.toggle("is-active", btn.getAttribute("data-set-theme") === themeName);
    });
  }

  function onThemeClick(event) {
    var btn = event.target.closest("[data-set-theme]");
    if (!btn) {
      return;
    }
    applyTheme(btn.getAttribute("data-set-theme"));
  }

  function startPolling() {
    var pollMs = CONFIG.pollMs || 15000;
    setInterval(function () {
      refreshQueue({ silent: true });
    }, pollMs);
  }

  function init() {
    applyTheme(state.currentTheme);
    if (!canAdvance()) {
      els.advanceBtn.title = "Advance is restricted to host clients.";
    }
    els.submitForm.addEventListener("submit", onSubmit);
    els.queueList.addEventListener("click", onVoteClick);
    els.advanceBtn.addEventListener("click", onAdvance);
    els.themeButtons.forEach(function (btn) {
      btn.addEventListener("click", onThemeClick);
    });
    refreshQueue();
    startPolling();
  }

  init();
})(window);
