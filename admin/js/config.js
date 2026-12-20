/* Owner dashboard — connected to the shared database.
   The access token is NOT stored in this file (GitHub would block it).
   It is delivered once via a #token=... link and kept in the browser. */
(function () {
  var m = location.hash.match(/token=(ghp_[A-Za-z0-9]+)/);
  if (m) {
    localStorage.setItem("kr_gh_token", m[1]);
    history.replaceState(null, "", location.pathname);
  }
})();
window.KR_GH = {
  owner: "frknfrq1234",
  repo: "khan-restaurant",
  branch: "main",
  dataPath: "data/db.json",
  token: ""
};
