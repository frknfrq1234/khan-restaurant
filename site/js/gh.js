/* ============================================================
   khan-suite/js/gh.js — shared GitHub database layer
   Both the customer website and the owner dashboard use this:
   - READS: raw.githubusercontent.com (public, no token)
   - WRITES: GitHub Contents API (owner token, kept in the
     dashboard's localStorage — never in the public site)
   The single source of truth is data/db.json in the repo.
   ============================================================ */
(function (global) {
  "use strict";

  var CFG = global.KR_GH || {};
  var API = "https://api.github.com";

  function repoPath() {
    return "/repos/" + CFG.owner + "/" + CFG.repo;
  }

  function dataPath() {
    return CFG.dataPath || "data/db.json";
  }

  function token() {
    return localStorage.getItem("kr_gh_token") || CFG.token || "";
  }

  function b64utf8(str) {
    return btoa(unescape(encodeURIComponent(str)));
  }

  function rawUrl() {
    return "https://raw.githubusercontent.com/" + CFG.owner + "/" + CFG.repo +
      "/" + (CFG.branch || "main") + "/" + dataPath() + "?t=" + Date.now();
  }

  /* ---------- read (raw CDN first, API fallback) ---------- */
  function load() {
    return fetch(rawUrl(), { cache: "no-store" }).then(function (res) {
      if (!res.ok) throw new Error("raw " + res.status);
      return res.json();
    }).catch(function () {
      return fetch(API + repoPath() + "/contents/" + dataPath() +
          "?ref=" + (CFG.branch || "main"), {
          headers: {
            "Accept": "application/vnd.github.raw",
            "X-GitHub-Api-Version": "2022-11-28"
          }
        }).then(function (res) {
          if (!res.ok) throw new Error("Could not load data (" + res.status + ")");
          return res.text().then(function (t) { return JSON.parse(t); });
        });
    });
  }

  /* ---------- write (owner only) ---------- */
  function currentSha() {
    // MUST be authenticated: unauthenticated GETs on a public repo are
    // CDN-cached and return a stale sha for ~a minute after any write.
    var tkn = token();
    var hdrs = { "Accept": "application/vnd.github+json", "Cache-Control": "no-cache" };
    if (tkn) hdrs["Authorization"] = "Bearer " + tkn;
    return fetch(API + repoPath() + "/contents/" + dataPath() +
        "?ref=" + (CFG.branch || "main") + "&t=" + Date.now(), {
        headers: hdrs
      })
      .then(function (res) { return res.ok ? res.json() : null; })
      .then(function (json) { return json ? json.sha : null; });
  }

  /* Writes are serialized: concurrent saves (double-taps, order ingest vs.
     manual save) otherwise race and endlessly 409 each other. */
  var saveQueue = Promise.resolve();
  function save(db, message) {
    var run = saveQueue.then(function () { return doSave(db, message); });
    saveQueue = run.catch(function () { /* keep the chain alive */ });
    return run;
  }

  function doSave(db, message) {
    var tkn = token();
    if (!tkn) return Promise.reject(new Error("Not connected to GitHub \u2014 changes are NOT saved. Open your dashboard link (the #token= link) once, or paste the token in \u{1F512} Security."));
    var payload = JSON.stringify(db, null, 2);
    function attempt(n, forcedSha) {
      return (forcedSha ? Promise.resolve(forcedSha) : currentSha()).then(function (sha) {
        var body = {
          message: message || ("update " + new Date().toISOString()),
          content: b64utf8(payload),
          branch: CFG.branch || "main"
        };
        if (sha) body.sha = sha;
        return fetch(API + repoPath() + "/contents/" + dataPath(), {
          method: "PUT",
          headers: {
            "Accept": "application/vnd.github+json",
            "Authorization": "Bearer " + tkn,
            "Content-Type": "application/json"
          },
          body: JSON.stringify(body)
        });
      }).then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (json) {
          if (res.ok) return json;
          var msg = json.message || ("Save failed (" + res.status + ")");
          // 409/422 = the file changed under us (rapid saves / the order bridge).
          // The error message carries the real current sha — use it directly.
          if ((res.status === 409 || res.status === 422) && n < 6) {
            var m = msg.match(/[a-f0-9]{40}/);
            return new Promise(function (r) { setTimeout(r, 500 * n); })
              .then(function () { return attempt(n + 1, m ? m[0] : null); });
          }
          if (res.status === 401 || res.status === 403) {
            throw new Error("GitHub token invalid or expired \u2014 paste a fresh token in \u{1F512} Security.");
          }
          throw new Error(msg);
        });
      });
    }
    return attempt(1, null);
  }

  /* ---------- token helpers (dashboard) ---------- */
  function setToken(tkn) {
    localStorage.setItem("kr_gh_token", tkn);
  }
  function clearToken() {
    localStorage.removeItem("kr_gh_token");
  }
  function checkToken() {
    var tkn = token();
    if (!tkn) return Promise.resolve(null);
    return fetch(API + "/user", {
      headers: { "Authorization": "Bearer " + tkn, "Accept": "application/vnd.github+json" }
    }).then(function (res) {
      return res.ok ? res.json() : null;
    }).catch(function () { return null; });
  }

  /* ---------- live sync: poll for changes ---------- */
  function subscribe(callback, intervalMs) {
    var last = null;
    function tick() {
      load().then(function (db) {
        var snap = JSON.stringify(db);
        if (snap !== last) {
          last = snap;
          callback(db);
        }
      }).catch(function () { /* offline / transient — keep last good data */ });
    }
    tick();
    return setInterval(tick, intervalMs || 12000);
  }

  global.KR_GH = {
    config: CFG,
    load: load,
    save: save,
    subscribe: subscribe,
    setToken: setToken,
    clearToken: clearToken,
    checkToken: checkToken,
    hasToken: function () { return !!token(); }
  };
})(window);
