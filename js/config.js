(function setupConfig(global) {
  global.JUKEBOX_CONFIG = {
    appName: "Democracy Jukebox",
    apiMode: "local",
    apiBaseUrl: "",
    advanceKey: "",
    pollMs: 15000,
    minSubmitSeconds: 20,
    maxQueueLength: 40,
    maxTitleLength: 80,
    maxUrlLength: 300
  };
})(window);
