/* Apply the saved surface before the first paint. The renderer stores only
   this display preference; account data never enters localStorage. */
(function () {
  var keys = ["system", "white", "paper", "mist", "dark"];
  var dayKeys = ["white", "paper", "mist"];
  var normalize = function (value, allowed, fallback) {
    var mapped = value === "apricot" ? "paper" : value;
    return allowed.indexOf(mapped) >= 0 ? mapped : fallback;
  };
  var theme = "system";
  var dayTheme = "white";
  try {
    theme = normalize(window.localStorage.getItem("bilioshi.theme"), keys, "system");
    dayTheme = normalize(window.localStorage.getItem("bilioshi.dayTheme"), dayKeys, "white");
  } catch (error) {}
  var root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.dayTheme = dayTheme;
  var meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) {
    meta.content = theme === "dark" ? "dark" : theme === "system" ? "light dark" : "light";
  }
  var bgColors = {
    white: "#fcfcfb",
    paper: "#f6f3ec",
    mist: "#f2f6f5",
    dark: "#141716"
  };
  var syncThemeHint = function (currentTheme, currentDayTheme) {
    try {
      var api = window.pywebview && window.pywebview.api;
      if (api && typeof api.set_theme_hint === "function") {
        var prefersDark = Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
        var resolved = currentTheme === "system" ? (prefersDark ? "dark" : currentDayTheme) : currentTheme;
        var color = bgColors[resolved] || bgColors.white;
        var result = api.set_theme_hint(color);
        if (result && typeof result.catch === "function") {
          result.catch(function () {});
        }
      }
    } catch (error) {}
  };
  window.__syncThemeHint = syncThemeHint;
  syncThemeHint(theme, dayTheme);
})();
