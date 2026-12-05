import {
  state,
  statusMsg,
  undoBtn,
  appActions
} from "./state.js";
import {
  extractDomain,
  formatDisplayUrl as sharedFormatDisplayUrl,
  normalizeUrlForDedupe as sharedNormalizeUrlForDedupe,
  getDuplicateGroupsFromTabs,
  getDateBucket,
  getStatusBucket,
  normalizeSnapshotTabOrder
} from "./shared.js";

export { getDateBucket, getStatusBucket, normalizeSnapshotTabOrder };

export function isSidePanelMode() {
  return new URLSearchParams(window.location.search).get("mode") === "sidepanel";
}

export function formatRelativeTime(ts) {
  if (!ts) return "";
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return "刚刚";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}分钟前`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}小时前`;
  const days = Math.floor(hours / 24);
  return `${days}天前`;
}

export function formatDisplayUrl(urlStr) {
  return sharedFormatDisplayUrl(urlStr);
}

export function getDomain(urlStr) {
  return extractDomain(urlStr, Boolean(state.settings.mergeSubdomains));
}

export function normalizeUrlForDedupe(urlStr) {
  return sharedNormalizeUrlForDedupe(urlStr, Boolean(state.settings.stripTrackingParams));
}

export function getDuplicateGroups(tabs) {
  return getDuplicateGroupsFromTabs(tabs, {
    stripTrackingParams: Boolean(state.settings.stripTrackingParams),
    mergeSubdomains: Boolean(state.settings.mergeSubdomains)
  });
}

export function getDuplicateIds(tabs) {
  return [...getDuplicateGroups(tabs).dupeIds];
}


export function getStaleTabs(hours) {
  const cutoff = Date.now() - hours * 3600 * 1000;
  return state.tabs.filter(
    (t) => !t.active && !t.pinned && !t.audible && t.lastAccessed && t.lastAccessed < cutoff
  );
}


const UNDO_EXPIRE_MS = 20000;
let undoExpireTimer = null;

export function setUndoableClose(tabsToClose, message) {
  if (undoExpireTimer) {
    clearTimeout(undoExpireTimer);
    undoExpireTimer = null;
  }
  const closedMeta = tabsToClose
    .filter((t) => t && t.url && !t.url.startsWith("chrome://"))
    .map((t) => ({
      url: t.url,
      windowId: t.windowId,
      index: Number.isFinite(t.index) ? t.index : undefined,
      pinned: Boolean(t.pinned)
    }))
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
  state.lastClosedTabs = closedMeta;
  undoBtn.classList.toggle("hidden", closedMeta.length === 0);
  setStatus(message);
  if (closedMeta.length > 0) {
    undoExpireTimer = setTimeout(() => {
      undoExpireTimer = null;
      clearUndo();
    }, UNDO_EXPIRE_MS);
  }
}

export function clearUndo() {
  if (undoExpireTimer) {
    clearTimeout(undoExpireTimer);
    undoExpireTimer = null;
  }
  state.lastClosedTabs = [];
  undoBtn.classList.add("hidden");
}

export function setStatus(msg) {
  statusMsg.textContent = msg;
}

export function appendHighlightedText(parent, text, terms) {
  if (!terms || terms.length === 0 || !text) {
    parent.textContent = text;
    return;
  }
  const escaped = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");
  let lastIndex = 0;
  let match;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parent.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
    }
    const mark = document.createElement("mark");
    mark.className = "hl";
    mark.textContent = match[0];
    parent.appendChild(mark);
    lastIndex = regex.lastIndex;
    if (match[0].length === 0) break;
  }
  if (lastIndex < text.length) {
    parent.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}


export function applySort(list) {
  if (state.sortBy === "recent") {
    return [...list].sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
  }
  if (state.sortBy === "oldest") {
    return [...list].sort((a, b) => (a.lastAccessed || 0) - (b.lastAccessed || 0));
  }
  if (state.sortBy === "title") {
    return [...list].sort((a, b) => (a.title || "").localeCompare(b.title || "", "zh-CN"));
  }
  return list;
}


export async function switchToTab(tab) {
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
  if (!isSidePanelMode()) {
    window.close();
  }
}

export async function closeTabsByIds(tabsToClose, label) {
  const ids = tabsToClose.map((t) => t.id);
  if (ids.length === 0) return;
  await chrome.tabs.remove(ids);
  setUndoableClose(tabsToClose, label || `已关闭 ${ids.length} 个标签页`);
  await appActions.loadTabs();
}


export function createStateSprite(tab) {
  const wrap = document.createElement("span");
  if (tab.audible) {
    wrap.className = "state-sprite sprite-audible";
    wrap.title = "正在播放音频";
    wrap.innerHTML =
      '<svg viewBox="0 0 16 16" width="14" height="14" fill="none">' +
      '<rect class="eq-b1" x="1.5" y="6" width="2" height="7" rx="1" fill="currentColor"/>' +
      '<rect class="eq-b2" x="4.5" y="4" width="2" height="9" rx="1" fill="currentColor"/>' +
      '<g class="note-head">' +
      '<path d="M10 11.2V4.5l4-1v6.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<circle cx="8.8" cy="11.5" r="1.6" fill="currentColor"/>' +
      '<circle cx="12.8" cy="10.2" r="1.5" fill="currentColor"/>' +
      "</g></svg>";
    return wrap;
  }
  if (tab.discarded) {
    wrap.className = "state-sprite sprite-sleep";
    wrap.title = "已休眠（已释放内存）";
    wrap.innerHTML =
      '<svg viewBox="0 0 16 16" width="14" height="14" fill="none">' +
      '<path class="sleep-moon" d="M8.8 3.2a4.8 4.8 0 1 0 4.5 6.4 3.8 3.8 0 0 1-4.5-6.4z" fill="currentColor" opacity="0.85"/>' +
      '<text class="zzz-1" x="9.5" y="6.2" font-size="4.8" font-weight="700" fill="currentColor">z</text>' +
      '<text class="zzz-2" x="11.8" y="4.2" font-size="5.5" font-weight="700" fill="currentColor">Z</text>' +
      "</svg>";
    return wrap;
  }
  if (tab.pinned) {
    wrap.className = "state-sprite sprite-pin";
    wrap.title = "已固定标签页";
    wrap.innerHTML =
      '<svg viewBox="0 0 16 16" width="13" height="13" fill="none">' +
      '<path d="M5.5 2.5h5l-.8 3.6 1.8 1.9v1.2H8.6v3.8l-.6 1-.6-1V9.2H4.5V8l1.8-1.9-.8-3.6z" fill="currentColor"/>' +
      "</svg>";
    return wrap;
  }
  if (tab.active && tab.windowId === state.currentWindowId) {
    wrap.className = "state-sprite sprite-sprout";
    wrap.title = "当前正在查看";
    wrap.innerHTML =
      '<svg viewBox="0 0 16 16" width="14" height="14" fill="none">' +
      '<path d="M8 13.5V7.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
      '<path d="M8 8.2C8 5.4 10.2 3.8 13 4c-.2 2.8-2 4.4-5 4.2z" fill="currentColor"/>' +
      '<path d="M8 9.2C8 6.8 6 5.4 3.4 5.6c.2 2.4 1.8 3.8 4.6 3.6z" fill="currentColor" opacity="0.75"/>' +
      "</svg>";
    return wrap;
  }
  return null;
}


export function getSearchTerms() {
  const q = state.query.trim();
  return q ? q.split(/\s+/) : [];
}

const modalFocusState = new WeakMap();

function getModalFocusableElements(modalEl) {
  const selector =
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return [...modalEl.querySelectorAll(selector)].filter(
    (el) => !el.closest(".hidden") && el.offsetParent !== null
  );
}

export function openAccessibleModal(modalEl, initialFocusEl = null) {
  if (!modalEl) return;
  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  let entry = modalFocusState.get(modalEl);
  if (!entry) {
    const trapHandler = (e) => {
      if (e.key !== "Tab") return;
      const focusables = getModalFocusableElements(modalEl);
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey) {
        if (document.activeElement === first || !modalEl.contains(document.activeElement)) {
          e.preventDefault();
          last.focus();
        }
      } else if (document.activeElement === last || !modalEl.contains(document.activeElement)) {
        e.preventDefault();
        first.focus();
      }
    };
    modalEl.addEventListener("keydown", trapHandler);
    entry = { previousFocus: null, trapHandler };
    modalFocusState.set(modalEl, entry);
  }
  entry.previousFocus = previousFocus;
  modalEl.classList.remove("hidden");
  requestAnimationFrame(() => {
    const target =
      initialFocusEl && !initialFocusEl.disabled && !initialFocusEl.closest(".hidden")
        ? initialFocusEl
        : getModalFocusableElements(modalEl)[0];
    if (target) target.focus();
  });
}

export function closeAccessibleModal(modalEl) {
  if (!modalEl) return;
  modalEl.classList.add("hidden");
  const entry = modalFocusState.get(modalEl);
  const prev = entry && entry.previousFocus;
  if (entry) entry.previousFocus = null;
  if (prev && prev.isConnected && typeof prev.focus === "function") {
    prev.focus();
  }
}

