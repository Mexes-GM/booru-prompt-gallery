/**
 * Blocking inline script that applies next-themes' stored theme before the first paint:
 * the ThemeProvider mounts only after hydration, so dark setups would flash light.
 */
export const themeBootstrapScript = `(function () {
  try {
    var root = document.documentElement;
    var stored = localStorage.getItem("theme") || "system";
    var prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    var isDark = stored === "dark" || (stored !== "light" && prefersDark);
    if (isDark) root.classList.add("dark");
    else root.classList.remove("dark");
    root.style.colorScheme = isDark ? "dark" : "light";
  } catch (e) {}
})();`
