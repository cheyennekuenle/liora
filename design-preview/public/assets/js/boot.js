// Runs before first paint so the chosen sky never flashes. Classic script, no modules.
(function () {
  var root = document.documentElement, look = {};
  try { look = JSON.parse(localStorage.getItem("liora.preview.look")) || {}; } catch (e) { look = {}; }
  var known = ["elysian", "midnight", "rosewater", "grove", "pearl", "crimson"];
  root.dataset.theme = known.indexOf(look.theme) > -1 ? look.theme : "elysian";
  var still = look.motion === "still" || (look.motion !== "gentle" && matchMedia("(prefers-reduced-motion: reduce)").matches);
  root.dataset.motion = still ? "still" : "gentle";
  root.dataset.text = look.text === "large" ? "large" : "standard";
})();
