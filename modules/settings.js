import {
  state,
  settingsModal,
  appActions
} from "./state.js";
import {
  isSidePanelMode,
  getDomain,
  setStatus,
  openAccessibleModal,
  closeAccessibleModal
} from "./utils.js";
import {
  hasTabPreviewPermission,
  requestTabPreviewPermission,
  loadThumbnails,
  persistSettings
} from "./storage.js";

export function updateWhitelistDimState() {
  const autoMin = Number(document.getElementById("autoDiscardSelect").value) || 0;
  const field = document.getElementById("whitelistField");
  const hint = document.getElementById("whitelistHint");
  if (field && hint) {
    field.classList.toggle("is-dimmed", autoMin === 0);
    hint.textContent =
      autoMin === 0
        ? "当前未开启自动休眠；开启后白名单内网站将不会被休眠"
        : `超过 ${autoMin} 分钟自动休眠时，将跳过白名单内的网站`;
  }
}


export function parseWhitelistInput() {
  const rawWhitelist = document.getElementById("whitelistInput").value;
  return rawWhitelist
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}


const systemDarkMedia = window.matchMedia("(prefers-color-scheme: dark)");

export function applyTheme(mode, palette) {
  const m = mode === "light" || mode === "dark" ? mode : "auto";
  const p = ["green", "blue", "purple", "warm", "sakura", "mono"].includes(palette) ? palette : "mono";
  const isDark = m === "dark" || (m === "auto" && systemDarkMedia.matches);
  document.documentElement.dataset.themeMode = m;
  document.documentElement.dataset.themePalette = p;
  document.documentElement.dataset.resolvedTheme = isDark ? "dark" : "light";
  try {
    localStorage.setItem("tabflowThemeMode", m);
    localStorage.setItem("tabflowThemePalette", p);
  } catch {
    // ignore storage errors
  }
}

export function syncThemeControls(mode, palette) {
  const m = mode === "light" || mode === "dark" ? mode : "auto";
  const p = ["green", "blue", "purple", "warm", "sakura", "mono"].includes(palette) ? palette : "mono";
  document.querySelectorAll("#themeModeSwitch .view-tab").forEach((btn) => {
    const active = btn.dataset.themeMode === m;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-checked", active ? "true" : "false");
  });
  document.querySelectorAll("#themePaletteGrid .palette-swatch").forEach((btn) => {
    const active = btn.dataset.palette === p;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-checked", active ? "true" : "false");
  });
}

export function syncAnimationSetting() {
  document.body.classList.toggle("no-animations", state.settings.enableAnimations === false);
}


export function updateTabPreviewPermissionUI() {
  const hint = document.getElementById("tabPreviewPermHint");
  if (!hint) return;
  if (state.settings.enableTabPreview === false) {
    hint.textContent = "浏览网页时自动缓存轻量截图，卡片与闪电归类可直接查看页面画面";
  } else if (state.hasTabPreviewPermission) {
    hint.textContent = "已授权网页截图权限，浏览网页时自动缓存轻量缩略图";
  } else {
    hint.textContent = "需要网页截图可选权限，勾选开启后将弹出授权提示";
  }
}


export function closeSettings() {
  closeAccessibleModal(settingsModal);
}


export function bindSettingsEvents() {
  systemDarkMedia.addEventListener("change", () => {
    if (!state.settings.themeMode || state.settings.themeMode === "auto") {
      applyTheme("auto", state.settings.themePalette);
    }
  });

  document.getElementById("autoDiscardSelect").addEventListener("change", async (e) => {
    state.settings.autoDiscardMinutes = Number(e.target.value) || 0;
    updateWhitelistDimState();
    await persistSettings("自动休眠设置已生效");
  });

  let whitelistSaveTimer = null;
  document.getElementById("whitelistInput").addEventListener("input", () => {
    if (whitelistSaveTimer) clearTimeout(whitelistSaveTimer);
    whitelistSaveTimer = setTimeout(async () => {
      state.settings.discardWhitelist = parseWhitelistInput();
      await persistSettings();
    }, 250);
  });

  document.getElementById("whitelistInput").addEventListener("change", async () => {
    if (whitelistSaveTimer) clearTimeout(whitelistSaveTimer);
    state.settings.discardWhitelist = parseWhitelistInput();
    await persistSettings("域名白名单已更新");
  });

  document.getElementById("addCurrentDomainBtn").addEventListener("click", async () => {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!activeTab || !activeTab.url || activeTab.url.startsWith("chrome://")) {
      setStatus("当前标签页不支持添加到域名白名单");
      return;
    }
    const domain = getDomain(activeTab.url);
    const input = document.getElementById("whitelistInput");
    const existing = parseWhitelistInput();
    if (!existing.includes(domain)) {
      existing.push(domain);
      input.value = existing.join(", ");
      state.settings.discardWhitelist = existing;
      await persistSettings(`已将 ${domain} 加入白名单`);
    } else {
      setStatus(`${domain} 已在白名单中`);
    }
  });


  document.querySelectorAll("#themeModeSwitch .view-tab").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.settings.themeMode = btn.dataset.themeMode;
      syncThemeControls(state.settings.themeMode, state.settings.themePalette);
      applyTheme(state.settings.themeMode, state.settings.themePalette);
      await persistSettings();
    });
  });

  document.querySelectorAll("#themePaletteGrid .palette-swatch").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.settings.themePalette = btn.dataset.palette;
      syncThemeControls(state.settings.themeMode, state.settings.themePalette);
      applyTheme(state.settings.themeMode, state.settings.themePalette);
      await persistSettings();
    });
  });

  document.getElementById("stripTrackingCheckbox").addEventListener("change", async (e) => {
    state.settings.stripTrackingParams = e.target.checked;
    await persistSettings();
    await appActions.loadTabs();
  });

  document.getElementById("mergeSubdomainsCheckbox").addEventListener("change", async (e) => {
    state.settings.mergeSubdomains = e.target.checked;
    await persistSettings();
    await appActions.loadTabs();
  });

  const animCheckbox = document.getElementById("enableAnimationsCheckbox");
  if (animCheckbox) {
    animCheckbox.addEventListener("change", async (e) => {
      state.settings.enableAnimations = e.target.checked;
      syncAnimationSetting();
      await persistSettings();
    });
  }


  const previewCheckbox = document.getElementById("enableTabPreviewCheckbox");
  if (previewCheckbox) {
    previewCheckbox.addEventListener("change", async (e) => {
      if (e.target.checked && !state.hasTabPreviewPermission) {
        const granted = await requestTabPreviewPermission();
        if (!granted) {
          e.target.checked = false;
          state.settings.enableTabPreview = false;
          updateTabPreviewPermissionUI();
          appActions.syncLayoutButtons();
          setStatus("未授予截图权限，已保持关闭页面缩略图预览");
          return;
        }
      }
      state.settings.enableTabPreview = e.target.checked;
      if (e.target.checked && state.hasTabPreviewPermission && Object.keys(state.thumbnails).length === 0) {
        await loadThumbnails();
      }
      updateTabPreviewPermissionUI();
      appActions.syncLayoutButtons();
      await persistSettings();
      appActions.render();
    });
  }

  document.getElementById("settingsBtn").addEventListener("click", async () => {
    state.hasTabPreviewPermission = await hasTabPreviewPermission();
    document.getElementById("autoDiscardSelect").value = String(state.settings.autoDiscardMinutes || 0);
    document.getElementById("whitelistInput").value = (state.settings.discardWhitelist || []).join(", ");
    document.getElementById("stripTrackingCheckbox").checked = Boolean(state.settings.stripTrackingParams);
    document.getElementById("mergeSubdomainsCheckbox").checked = Boolean(state.settings.mergeSubdomains);
    if (animCheckbox) animCheckbox.checked = state.settings.enableAnimations !== false;
    if (previewCheckbox) {
      previewCheckbox.checked = state.settings.enableTabPreview !== false && state.hasTabPreviewPermission;
    }
    updateTabPreviewPermissionUI();
    syncThemeControls(state.settings.themeMode, state.settings.themePalette);
    updateWhitelistDimState();
    openAccessibleModal(settingsModal, document.getElementById("closeSettingsBtn"));
  });


  document.getElementById("closeSettingsBtn").addEventListener("click", closeSettings);
  settingsModal.addEventListener("click", (e) => {
    if (e.target === settingsModal) closeSettings();
  });

  document.getElementById("openShortcutUrlBtn").addEventListener("click", async () => {
    try {
      await chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
      if (!isSidePanelMode()) window.close();
    } catch {
      try {
        await navigator.clipboard.writeText("chrome://extensions/shortcuts");
        setStatus("已复制 chrome://extensions/shortcuts，请在地址栏粘贴打开");
      } catch {
        setStatus("请在地址栏输入 chrome://extensions/shortcuts 修改快捷键");
      }
    }
  });

  document.getElementById("openSidePanelBtn").addEventListener("click", async () => {
    try {
      const win = await chrome.windows.getCurrent();
      await chrome.sidePanel.open({ windowId: win.id });
      if (!isSidePanelMode()) window.close();
    } catch {
      setStatus("当前浏览器版本不支持侧边栏 API");
    }
  });

}
