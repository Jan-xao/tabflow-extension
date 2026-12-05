(() => {
  try {
    const mode = localStorage.getItem("tabflowThemeMode");
    const palette = localStorage.getItem("tabflowThemePalette");
    const m = mode === "light" || mode === "dark" ? mode : "auto";
    const p = ["green", "blue", "purple", "warm", "sakura", "mono"].includes(palette) ? palette : "mono";
    const dark = m === "dark" || (m === "auto" && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.themeMode = m;
    document.documentElement.dataset.themePalette = p;
    document.documentElement.dataset.resolvedTheme = dark ? "dark" : "light";
  } catch {
    // ignore storage errors
  }
})();
