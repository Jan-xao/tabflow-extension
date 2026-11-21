const FALLBACK_ICON =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="%235b6e64" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a14.5 14.5 0 0 0 0 18M12 3a14.5 14.5 0 0 1 0 18"/></svg>'
  );

const GROUP_COLORS = ["green", "blue", "purple", "cyan", "orange", "pink", "yellow"];
const GROUP_COLOR_HEX = {
  grey: "#64748b",
  blue: "#3b82f6",
  red: "#ef4444",
  yellow: "#eab308",
  green: "#22c55e",
  pink: "#ec4899",
  purple: "#a855f7",
  cyan: "#06b6d4",
  orange: "#f97316"
};

const TRACKING_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "utm_id",
  "fbclid",
  "gclid",
  "yclid",
  "mc_cid",
  "mc_eid",
  "spm",
  "ref",
  "from"
]);
const TWO_PART_TLDS = new Set([
  "co.uk",
  "org.uk",
  "ac.uk",
  "com.cn",
  "net.cn",
  "org.cn",
  "gov.cn",
  "co.jp",
  "ne.jp",
  "or.jp",
  "com.hk",
  "com.tw",
  "com.au"
]);

const DEFAULT_SETTINGS = {
  autoDiscardMinutes: 0,
  discardWhitelist: [],
  stripTrackingParams: true,
  mergeSubdomains: false,
  layoutMode: "card",
  groupBy: "none",
  enableAnimations: true,
  themeMode: "auto",
  themePalette: "green"
};

const state = {
  tabs: [],
  filteredTabs: [],
  tabGroupColorMap: new Map(),
  view: "tabs", // "tabs" | "groups" | "overview" | "snapshots"
  sortBy: "default", // "default" | "recent" | "oldest" | "title"
  query: "",
  selectedIndex: 0,
  allWindows: true,
  currentWindowId: null,
  windowIndexMap: new Map(),
  collapsedDomains: new Set(),
  selectedDomains: new Set(),
  expandedPopoverDomains: new Set(),
  expandedSnapshots: new Set(),
  editingSnapshotId: null,
  renamingSnapshotId: null,
  manualAddSnapshotId: null,
  pendingDeleteSnapshotId: null,
  pendingConfirmAction: null,
  snapshotModalMode: "new",
  snapshots: [],
  settings: { ...DEFAULT_SETTINGS },
  multiSelect: false,
  selectedTabIds: new Set(),
  lastCheckedTabId: null,
  lastClosedUrls: [],
  staleMode: false,
  dedupeMode: false,
  editingNativeGroupId: null,
  colorPickerNativeGroupId: null,
  collapsedPreviewGroups: new Set(),
  addingToGroupId: null,
  addingToGroupSearch: "",
  addingToGroupSelected: new Set(),
  selectedUngroupedTabIds: new Set(),
  lastUngroupedCheckedId: null,
  basketPreviewOpen: false,
  expandedUngroupedDomains: new Set(),
  draggedGroupTab: null,
  groupModalMode: "new",
  groupModalSource: "batch",
  batchGroupColor: "blue",
  statusFilter: null,
  activeGroupId: null,
  dockCreatingGroup: false,
  feedModeGroupId: null,
  openGroupMenuId: null,
  flashSortMode: false,
  flashSkippedIds: new Set(),
  flashCreatingGroup: false
};

const searchInput = document.getElementById("searchInput");
const clearSearchBtn = document.getElementById("clearSearchBtn");
const contentList = document.getElementById("contentList");
const tabStats = document.getElementById("tabStats");
const statusMsg = document.getElementById("statusMsg");
const undoBtn = document.getElementById("undoBtn");
const dupeBadge = document.getElementById("dupeBadge");
const sortSelect = document.getElementById("sortSelect");
const snapshotBar = document.getElementById("snapshotBar");
const snapshotNameInput = document.getElementById("snapshotNameInput");
const allWindowsToggle = document.getElementById("allWindowsToggle");
const groupsToolbar = document.getElementById("groupsToolbar");
const groupsDockWrap = document.getElementById("groupsDockWrap");
const groupsFlashBtn = document.getElementById("groupsFlashBtn");
const groupSelectionBasket = document.getElementById("groupSelectionBasket");
const dedupeBar = document.getElementById("dedupeBar");
const dedupeCountText = document.getElementById("dedupeCountText");
const cleanDedupeConfirmBtn = document.getElementById("cleanDedupeConfirmBtn");
const dedupeBtn = document.getElementById("dedupeBtn");
const staleBar = document.getElementById("staleBar");
const staleHoursSelect = document.getElementById("staleHoursSelect");
const staleCountText = document.getElementById("staleCountText");
const batchBar = document.getElementById("batchBar");
const batchCountText = document.getElementById("batchCountText");
const batchGroupBtn = document.getElementById("batchGroupBtn");
const multiSelectBtn = document.getElementById("multiSelectBtn");
const settingsModal = document.getElementById("settingsModal");
const snapshotModal = document.getElementById("snapshotModal");
const groupModal = document.getElementById("groupModal");
const batchGroupTitleInput = document.getElementById("batchGroupTitleInput");
const groupModalHint = document.getElementById("groupModalHint");
const confirmDeleteModal = document.getElementById("confirmDeleteModal");
const batchSnapshotBtn = document.getElementById("batchSnapshotBtn");
const batchSnapshotNameInput = document.getElementById("batchSnapshotNameInput");
const snapshotModalHint = document.getElementById("snapshotModalHint");

function isSidePanelMode() {
  return new URLSearchParams(window.location.search).get("mode") === "sidepanel";
}

function formatRelativeTime(ts) {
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

function formatDisplayUrl(urlStr) {
  if (!urlStr) return "";
  try {
    const u = new URL(urlStr);
    if (u.protocol === "chrome:" || u.protocol === "chrome-extension:") {
      return urlStr;
    }
    const host = u.hostname.replace(/^www\./, "");
    const path = (u.pathname === "/" ? "" : u.pathname) + u.search;
    return host + path;
  } catch {
    return urlStr;
  }
}

function getDomain(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol === "chrome:" || u.protocol === "chrome-extension:") {
      return u.protocol.replace(":", "") + "://" + (u.hostname || "系统页面");
    }
    const host = u.hostname.replace(/^www\./, "") || "其他页面";
    if (!state.settings.mergeSubdomains) return host;
    const parts = host.split(".");
    if (parts.length <= 2) return host;
    const lastTwo = parts.slice(-2).join(".");
    if (TWO_PART_TLDS.has(lastTwo) && parts.length >= 3) {
      return parts.slice(-3).join(".");
    }
    return lastTwo;
  } catch {
    return "其他页面";
  }
}

function normalizeUrlForDedupe(urlStr) {
  if (!urlStr) return "";
  try {
    const u = new URL(urlStr);
    u.hash = "";
    if (state.settings.stripTrackingParams) {
      for (const key of [...u.searchParams.keys()]) {
        if (TRACKING_PARAMS.has(key.toLowerCase())) {
          u.searchParams.delete(key);
        }
      }
      u.searchParams.sort();
    }
    return u.toString();
  } catch {
    return urlStr.split("#")[0];
  }
}

function getDuplicateGroups(tabs) {
  const buckets = new Map();
  for (const t of tabs) {
    const key = normalizeUrlForDedupe(t.url);
    if (!key) continue;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(t);
  }

  const groups = [];
  const keepIds = new Set();
  const dupeIds = new Set();

  for (const [key, list] of buckets.entries()) {
    if (list.length < 2) continue;
    const sorted = [...list].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.active !== b.active) return a.active ? -1 : 1;
      return (b.lastAccessed || 0) - (a.lastAccessed || 0);
    });
    const keepTab = sorted[0];
    const dupeTabs = sorted.slice(1).filter((t) => !t.pinned);
    if (dupeTabs.length === 0) continue;

    keepIds.add(keepTab.id);
    for (const d of dupeTabs) dupeIds.add(d.id);

    groups.push({
      key,
      title: keepTab.title || formatDisplayUrl(keepTab.url),
      url: keepTab.url,
      domain: getDomain(keepTab.url),
      favIconUrl: sorted.find((t) => t.favIconUrl && t.favIconUrl.startsWith("http"))?.favIconUrl || null,
      keepTab,
      dupeTabs,
      allTabs: [keepTab, ...dupeTabs]
    });
  }

  return { groups, keepIds, dupeIds };
}

function getDuplicateIds(tabs) {
  return [...getDuplicateGroups(tabs).dupeIds];
}

function updateDedupeBar() {
  const { groups, dupeIds } = getDuplicateGroups(state.tabs);
  if (state.dedupeMode && dupeIds.size === 0) {
    state.dedupeMode = false;
  }
  if (dedupeBar) dedupeBar.classList.toggle("hidden", !state.dedupeMode);
  if (dedupeBtn) dedupeBtn.classList.toggle("active", state.dedupeMode);
  if (dedupeCountText) {
    dedupeCountText.textContent = `发现 ${groups.length} 组 · ${dupeIds.size} 个重复`;
  }
  if (cleanDedupeConfirmBtn) {
    cleanDedupeConfirmBtn.textContent = `清理 (${dupeIds.size})`;
    cleanDedupeConfirmBtn.disabled = dupeIds.size === 0;
  }
}

function getStaleTabs(hours) {
  const cutoff = Date.now() - hours * 3600 * 1000;
  return state.tabs.filter(
    (t) => !t.active && !t.pinned && !t.audible && t.lastAccessed && t.lastAccessed < cutoff
  );
}

function updateStaleCount() {
  const hours = Number(staleHoursSelect.value) || 72;
  const count = getStaleTabs(hours).length;
  staleCountText.textContent = `${count} 个`;
}

function setUndoableClose(tabsToClose, message) {
  const urls = tabsToClose
    .map((t) => t.url)
    .filter((u) => u && !u.startsWith("chrome://"));
  state.lastClosedUrls = urls;
  undoBtn.classList.toggle("hidden", urls.length === 0);
  setStatus(message);
}

function clearUndo() {
  state.lastClosedUrls = [];
  undoBtn.classList.add("hidden");
}

function setStatus(msg) {
  statusMsg.textContent = msg;
}

function appendHighlightedText(parent, text, terms) {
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

async function loadSettings() {
  const data = await chrome.storage.local.get({ tabflowSettings: DEFAULT_SETTINGS });
  const saved = data.tabflowSettings || {};
  state.settings = { ...DEFAULT_SETTINGS, ...saved };
  if (!saved.groupBy && saved.groupByDomain) {
    state.settings.groupBy = "domain";
  }
}

async function loadSnapshots() {
  const data = await chrome.storage.local.get({ tabflowSnapshots: [] });
  state.snapshots = data.tabflowSnapshots || [];
}

async function loadTabs() {
  const win = await chrome.windows.getCurrent();
  state.currentWindowId = win.id;
  const queryObj = state.allWindows ? {} : { currentWindow: true };
  state.tabs = await chrome.tabs.query(queryObj);

  state.tabGroupColorMap.clear();
  try {
    const groups = await chrome.tabGroups.query(state.allWindows ? {} : { windowId: win.id });
    for (const g of groups) {
      state.tabGroupColorMap.set(g.id, {
        color: GROUP_COLOR_HEX[g.color] || GROUP_COLOR_HEX.blue,
        colorName: g.color || "blue",
        title: g.title || "",
        windowId: g.windowId,
        collapsed: Boolean(g.collapsed)
      });
    }
  } catch {
    // ignore if tabGroups unavailable
  }

  const validIds = new Set(state.tabs.map((t) => t.id));
  for (const id of [...state.selectedTabIds]) {
    if (!validIds.has(id)) state.selectedTabIds.delete(id);
  }

  state.windowIndexMap.clear();
  state.windowIndexMap.set(state.currentWindowId, 1);
  let nextIdx = 2;
  for (const t of state.tabs) {
    if (!state.windowIndexMap.has(t.windowId)) {
      state.windowIndexMap.set(t.windowId, nextIdx++);
    }
  }

  const dupes = getDuplicateIds(state.tabs);
  if (dupes.length > 0) {
    dupeBadge.textContent = String(dupes.length);
    dupeBadge.classList.remove("hidden");
  } else {
    dupeBadge.classList.add("hidden");
  }

  const winIds = new Set(state.tabs.map((t) => t.windowId));
  const discardedCount = state.tabs.filter((t) => t.discarded).length;
  tabStats.textContent = `${state.tabs.length} 个标签 · ${winIds.size} 个窗口${
    discardedCount ? ` · ${discardedCount} 已休眠` : ""
  }`;


  const existingDomains = new Set(state.tabs.map((t) => getDomain(t.url)));
  for (const d of [...state.selectedDomains]) {
    if (!existingDomains.has(d)) state.selectedDomains.delete(d);
  }
  updateDomainFilterUI();

  const ungroupedIds = new Set(
    state.tabs
      .filter((t) => t.windowId === state.currentWindowId && !t.pinned && (!t.groupId || t.groupId === -1))
      .map((t) => t.id)
  );
  for (const id of [...state.selectedUngroupedTabIds]) {
    if (!ungroupedIds.has(id)) state.selectedUngroupedTabIds.delete(id);
  }

  if (state.staleMode) updateStaleCount();
  if (state.dedupeMode) updateDedupeBar();
  updateStateLegendCounts();
  updateBatchBar();
  applyFilter();
}

function updateStateLegendCounts() {
  const counts = { active: 0, audible: 0, pinned: 0, discarded: 0 };
  for (const t of state.tabs) {
    const k = getStatusBucket(t).key;
    if (counts[k] !== undefined) counts[k]++;
  }
  const map = {
    active: "legendCountActive",
    audible: "legendCountAudible",
    pinned: "legendCountPinned",
    discarded: "legendCountDiscarded"
  };
  for (const [key, id] of Object.entries(map)) {
    const el = document.getElementById(id);
    if (el) el.textContent = String(counts[key]);
  }
  document.querySelectorAll("#stateLegendBar .legend-chip").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.status === state.statusFilter);
  });
}

function applySort(list) {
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

function applyFilter() {
  const q = state.query.trim().toLowerCase();
  let result = [...state.tabs];
  if (state.statusFilter) {
    result = result.filter((t) => getStatusBucket(t).key === state.statusFilter);
  }
  if (state.selectedDomains.size > 0) {
    result = result.filter((t) => state.selectedDomains.has(getDomain(t.url)));
  }
  if (q) {
    const terms = q.split(/\s+/);
    result = result.filter((t) => {
      const hay = `${t.title || ""} ${t.url || ""}`.toLowerCase();
      return terms.every((term) => hay.includes(term));
    });
  }
  state.filteredTabs = applySort(result);
  if (state.selectedIndex >= state.filteredTabs.length) {
    state.selectedIndex = Math.max(0, state.filteredTabs.length - 1);
  }
  if (state.lastClosedUrls.length === 0) {
    const isFiltered = Boolean(q || state.selectedDomains.size > 0 || state.statusFilter);
    setStatus(
      isFiltered
        ? `显示 ${state.filteredTabs.length} / ${state.tabs.length} 个标签`
        : `共 ${state.tabs.length} 个标签 · Alt+Shift+T 唤起`
    );
  }
  render();
}

async function switchToTab(tab) {
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
  if (!isSidePanelMode()) {
    window.close();
  }
}

async function closeTabsByIds(tabsToClose, label) {
  const ids = tabsToClose.map((t) => t.id);
  if (ids.length === 0) return;
  await chrome.tabs.remove(ids);
  setUndoableClose(tabsToClose, label || `已关闭 ${ids.length} 个标签页`);
  await loadTabs();
}

function updateBatchBar() {
  batchBar.classList.toggle("hidden", !state.multiSelect);
  multiSelectBtn.classList.toggle("active", state.multiSelect);
  const count = state.selectedTabIds.size;
  batchCountText.textContent = `已选 ${count} 项`;
  if (batchSnapshotBtn) {
    batchSnapshotBtn.disabled = count < 2;
  }
  const hasSelection = count > 0;
  if (batchGroupBtn) batchGroupBtn.disabled = !hasSelection;
  const discardBtn = document.getElementById("batchDiscardBtn");
  const moveBtn = document.getElementById("batchMoveBtn");
  const closeBtn = document.getElementById("batchCloseBtn");
  if (discardBtn) discardBtn.disabled = !hasSelection;
  if (moveBtn) moveBtn.disabled = !hasSelection;
  if (closeBtn) closeBtn.disabled = !hasSelection;
}

function toggleTabSelection(tabId, shiftKey) {
  if (shiftKey && state.lastCheckedTabId !== null) {
    const visible = state.filteredTabs.map((t) => t.id);
    const start = visible.indexOf(state.lastCheckedTabId);
    const end = visible.indexOf(tabId);
    if (start !== -1 && end !== -1) {
      const [lo, hi] = start < end ? [start, end] : [end, start];
      for (let i = lo; i <= hi; i++) {
        state.selectedTabIds.add(visible[i]);
      }
      state.lastCheckedTabId = tabId;
      updateBatchBar();
      render();
      return;
    }
  }
  if (state.selectedTabIds.has(tabId)) {
    state.selectedTabIds.delete(tabId);
  } else {
    state.selectedTabIds.add(tabId);
  }
  state.lastCheckedTabId = tabId;
  updateBatchBar();
}

function createStateSprite(tab) {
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

function createTabRow(tab, isSelected, terms, dedupeRole = null) {
  const statusKey = getStatusBucket(tab).key;
  const row = document.createElement("div");
  row.className = `tab-item state-${statusKey}`;
  row.setAttribute("role", "option");
  row.setAttribute("aria-selected", isSelected ? "true" : "false");
  if (isSelected) row.classList.add("selected");
  if (tab.active && tab.windowId === state.currentWindowId) row.classList.add("current-tab");
  if (tab.discarded) row.classList.add("is-discarded");
  if (dedupeRole === "dupe") row.classList.add("is-dupe-target");
  row.dataset.tabId = String(tab.id);
  row.title = tab.url || "";

  // Top meta row: favicon + domain + relative time / hover actions
  const topRow = document.createElement("div");
  topRow.className = "tab-card-top";

  const sourceWrap = document.createElement("div");
  sourceWrap.className = "tab-card-source";

  if (state.multiSelect) {
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "tab-checkbox";
    cb.checked = state.selectedTabIds.has(tab.id);
    cb.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleTabSelection(tab.id, e.shiftKey);
    });
    sourceWrap.appendChild(cb);
  }

  const img = document.createElement("img");
  img.className = "tab-favicon";
  img.src = tab.favIconUrl && tab.favIconUrl.startsWith("http") ? tab.favIconUrl : FALLBACK_ICON;
  img.addEventListener("error", () => {
    img.src = FALLBACK_ICON;
  });
  sourceWrap.appendChild(img);

  if (tab.groupId && tab.groupId !== -1 && state.tabGroupColorMap.has(tab.groupId)) {
    const groupInfo = state.tabGroupColorMap.get(tab.groupId);
    const dot = document.createElement("span");
    dot.className = "group-dot";
    dot.style.background = groupInfo.color;
    dot.title = groupInfo.title ? `标签组: ${groupInfo.title}` : "已加入原生标签组";
    sourceWrap.appendChild(dot);
  }

  const domainEl = document.createElement("span");
  domainEl.className = "tab-domain-label";
  domainEl.textContent = getDomain(tab.url);
  sourceWrap.appendChild(domainEl);

  const cardSprite = createStateSprite(tab);
  if (cardSprite) {
    sourceWrap.appendChild(cardSprite);
  }

  const rightWrap = document.createElement("div");
  rightWrap.className = "tab-card-right";

  const relTime = formatRelativeTime(tab.lastAccessed);
  if (relTime) {
    const timeEl = document.createElement("span");
    timeEl.className = "tab-time";
    timeEl.textContent = relTime;
    rightWrap.appendChild(timeEl);
  }

  const rowActions = document.createElement("div");
  rowActions.className = "tab-row-actions";

  const pinBtn = document.createElement("button");
  pinBtn.className = `tab-mini-btn${tab.pinned ? " pinned-active" : ""}`;
  pinBtn.title = tab.pinned ? "取消固定" : "固定标签页";
  pinBtn.setAttribute("aria-label", pinBtn.title);
  pinBtn.textContent = "📌";
  pinBtn.addEventListener("click", async (e) => {
    e.stopPropagation();
    await chrome.tabs.update(tab.id, { pinned: !tab.pinned });
    await loadTabs();
  });

  const closeBtn = document.createElement("button");
  closeBtn.className = "tab-mini-btn close-btn";
  closeBtn.title = "关闭此标签页";
  closeBtn.setAttribute("aria-label", "关闭此标签页");
  closeBtn.textContent = "×";
  closeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    closeTabsByIds([tab], `已关闭「${(tab.title || "标签页").slice(0, 16)}」`);
  });

  rowActions.appendChild(pinBtn);
  rowActions.appendChild(closeBtn);
  rightWrap.appendChild(rowActions);

  if (state.settings.layoutMode === "list") {
    row.classList.add("is-list-row");

    if (state.multiSelect) {
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "tab-checkbox";
      cb.checked = state.selectedTabIds.has(tab.id);
      cb.addEventListener("click", (e) => {
        e.stopPropagation();
        toggleTabSelection(tab.id, e.shiftKey);
      });
      row.appendChild(cb);
    }

    row.appendChild(img);

    const listMain = document.createElement("div");
    listMain.className = "tab-list-main";

    const listTitleRow = document.createElement("div");
    listTitleRow.className = "tab-list-title-row";

    if (tab.groupId && tab.groupId !== -1 && state.tabGroupColorMap.has(tab.groupId)) {
      const groupInfo = state.tabGroupColorMap.get(tab.groupId);
      const dot = document.createElement("span");
      dot.className = "group-dot";
      dot.style.background = groupInfo.color;
      dot.title = groupInfo.title ? `标签组: ${groupInfo.title}` : "已加入原生标签组";
      listTitleRow.appendChild(dot);
    }

    const titleEl = document.createElement("span");
    titleEl.className = "tab-title";
    appendHighlightedText(titleEl, tab.title || "无标题标签页", terms);
    listTitleRow.appendChild(titleEl);

    const listSprite = createStateSprite(tab);
    if (listSprite) {
      listTitleRow.appendChild(listSprite);
    }

    if (dedupeRole === "keep" || dedupeRole === "dupe") {
      const roleTag = document.createElement("span");
      roleTag.className = `tab-tag ${dedupeRole === "keep" ? "keep-tag" : "dupe-tag"}`;
      roleTag.textContent = dedupeRole === "keep" ? "保留" : "重复";
      listTitleRow.appendChild(roleTag);
    }

    if (tab.groupId && tab.groupId !== -1 && state.tabGroupColorMap.has(tab.groupId)) {
      const gTitle = state.tabGroupColorMap.get(tab.groupId).title;
      if (gTitle) {
        const gTag = document.createElement("span");
        gTag.className = "tab-tag native-group-tag";
        gTag.textContent = gTitle;
        gTag.title = `Chrome 分组: ${gTitle}`;
        listTitleRow.appendChild(gTag);
      }
    }

    if (state.allWindows && state.windowIndexMap.size > 1) {
      const winTag = document.createElement("span");
      winTag.className = "tab-tag win-tag";
      const wNum = state.windowIndexMap.get(tab.windowId);
      winTag.textContent = tab.windowId === state.currentWindowId ? "当前" : `W${wNum}`;
      listTitleRow.appendChild(winTag);
    }


    const urlEl = document.createElement("div");
    urlEl.className = "tab-url";
    appendHighlightedText(urlEl, formatDisplayUrl(tab.url || ""), terms);

    listMain.appendChild(listTitleRow);
    listMain.appendChild(urlEl);

    row.appendChild(listMain);
    row.appendChild(rightWrap);
  } else {
    topRow.appendChild(sourceWrap);
    topRow.appendChild(rightWrap);

    // Middle headline: 2-line clamped title
    const titleEl = document.createElement("div");
    titleEl.className = "tab-title";
    appendHighlightedText(titleEl, tab.title || "无标题标签页", terms);

    // Bottom footer: url path + status tags + hairline bar
    const footerWrap = document.createElement("div");
    footerWrap.className = "tab-card-footer";

    const subRow = document.createElement("div");
    subRow.className = "tab-sub-row";

    const urlEl = document.createElement("div");
    urlEl.className = "tab-url";
    appendHighlightedText(urlEl, formatDisplayUrl(tab.url || ""), terms);
    subRow.appendChild(urlEl);

    const tagsWrap = document.createElement("div");
    tagsWrap.className = "tab-tags-row";

    if (dedupeRole === "keep" || dedupeRole === "dupe") {
      const roleTag = document.createElement("span");
      roleTag.className = `tab-tag ${dedupeRole === "keep" ? "keep-tag" : "dupe-tag"}`;
      roleTag.textContent = dedupeRole === "keep" ? "保留" : "重复";
      tagsWrap.appendChild(roleTag);
    }

    if (tab.groupId && tab.groupId !== -1 && state.tabGroupColorMap.has(tab.groupId)) {
      const gTitle = state.tabGroupColorMap.get(tab.groupId).title;
      if (gTitle) {
        const gTag = document.createElement("span");
        gTag.className = "tab-tag native-group-tag";
        gTag.textContent = gTitle;
        gTag.title = `Chrome 分组: ${gTitle}`;
        tagsWrap.appendChild(gTag);
      }
    }

    if (state.allWindows && state.windowIndexMap.size > 1) {
      const winTag = document.createElement("span");
      winTag.className = "tab-tag win-tag";
      const wNum = state.windowIndexMap.get(tab.windowId);
      winTag.textContent = tab.windowId === state.currentWindowId ? "当前" : `W${wNum}`;
      tagsWrap.appendChild(winTag);
    }


    if (tagsWrap.childNodes.length > 0) {
      subRow.appendChild(tagsWrap);
    }

    const cardBar = document.createElement("div");
    cardBar.className = "tab-card-bar";

    footerWrap.appendChild(subRow);
    footerWrap.appendChild(cardBar);

    row.appendChild(topRow);
    row.appendChild(titleEl);
    row.appendChild(footerWrap);
  }

  row.addEventListener("click", (e) => {
    if (state.multiSelect) {
      toggleTabSelection(tab.id, e.shiftKey);
      const cb = row.querySelector(".tab-checkbox");
      if (cb) cb.checked = state.selectedTabIds.has(tab.id);
      return;
    }
    switchToTab(tab);
  });

  return row;
}

function getSearchTerms() {
  const q = state.query.trim();
  return q ? q.split(/\s+/) : [];
}

function renderAllView() {
  if (state.filteredTabs.length === 0) {
    contentList.innerHTML = '<div class="empty-state">没有找到匹配的标签页</div>';
    return;
  }
  const terms = getSearchTerms();
  const grid = document.createElement("div");
  grid.className = state.settings.layoutMode === "list" ? "tab-grid is-list" : "tab-grid";
  state.filteredTabs.forEach((tab, idx) => {
    grid.appendChild(createTabRow(tab, idx === state.selectedIndex, terms));
  });
  contentList.innerHTML = "";
  contentList.appendChild(grid);

  const selectedEl = contentList.querySelector(".tab-item.selected");
  if (selectedEl) {
    selectedEl.scrollIntoView({ block: "nearest" });
  }
}

function getDateBucket(ts) {
  if (!ts) return { key: "older", label: "更早" };
  const now = new Date();
  const diff = now.getTime() - ts;
  if (diff < 3600 * 1000) return { key: "recent1h", label: "1 小时内" };
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (ts >= startOfToday) return { key: "today", label: "今天" };
  const startOfYesterday = startOfToday - 24 * 3600 * 1000;
  if (ts >= startOfYesterday) return { key: "yesterday", label: "昨天" };
  if (diff < 7 * 24 * 3600 * 1000) return { key: "week", label: "近 7 天" };
  return { key: "older", label: "更早" };
}

function getStatusBucket(tab) {
  if (tab.audible) return { key: "audible", label: "播放中" };
  if (tab.pinned) return { key: "pinned", label: "已固定" };
  if (tab.discarded) return { key: "discarded", label: "已休眠" };
  return { key: "active", label: "活跃" };
}

function renderGroupedView() {
  if (state.filteredTabs.length === 0) {
    contentList.innerHTML = '<div class="empty-state">没有找到匹配的标签页</div>';
    return;
  }
  const mode = state.settings.groupBy || "domain";
  const terms = getSearchTerms();
  const groups = new Map();

  if (mode === "date") {
    const order = [
      ["recent1h", "1 小时内"],
      ["today", "今天"],
      ["yesterday", "昨天"],
      ["week", "近 7 天"],
      ["older", "更早"]
    ];
    for (const [k, label] of order) groups.set(k, { key: k, label, tabs: [] });
    for (const tab of state.filteredTabs) {
      const b = getDateBucket(tab.lastAccessed);
      groups.get(b.key).tabs.push(tab);
    }
  } else if (mode === "status") {
    const order = [
      ["audible", "播放中"],
      ["pinned", "已固定"],
      ["active", "活跃"],
      ["discarded", "已休眠"]
    ];
    for (const [k, label] of order) groups.set(k, { key: k, label, tabs: [] });
    for (const tab of state.filteredTabs) {
      const b = getStatusBucket(tab);
      groups.get(b.key).tabs.push(tab);
    }
  } else {
    for (const tab of state.filteredTabs) {
      const domain = getDomain(tab.url);
      if (!groups.has(domain)) groups.set(domain, { key: domain, label: domain, tabs: [] });
      groups.get(domain).tabs.push(tab);
    }
  }

  let entries = [...groups.values()].filter((g) => g.tabs.length > 0);
  if (mode === "domain") {
    entries.sort((a, b) => b.tabs.length - a.tabs.length);
  }

  const frag = document.createDocumentFragment();
  let flatIdx = 0;

  for (const group of entries) {
    const { key, label, tabs } = group;
    const collapseKey = `${mode}:${key}`;
    const card = document.createElement("div");
    card.className = "domain-group";
    const isCollapsed = state.collapsedDomains.has(collapseKey) && !state.query;
    if (isCollapsed) {
      card.classList.add("collapsed");
    }

    const header = document.createElement("div");
    header.className = "domain-header";

    const left = document.createElement("div");
    left.className = "domain-left";

    const chevron = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    chevron.setAttribute("viewBox", "0 0 24 24");
    chevron.setAttribute("width", "12");
    chevron.setAttribute("height", "12");
    chevron.setAttribute("fill", "none");
    chevron.setAttribute("stroke", "currentColor");
    chevron.setAttribute("stroke-width", "2.5");
    chevron.setAttribute("class", "chevron-icon");
    const poly = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
    poly.setAttribute("points", "9 6 15 12 9 18");
    chevron.appendChild(poly);
    left.appendChild(chevron);

    if (mode === "domain") {
      const icon = document.createElement("img");
      icon.className = "tab-favicon";
      const firstFav = tabs.find((t) => t.favIconUrl && t.favIconUrl.startsWith("http"))?.favIconUrl;
      icon.src = firstFav || FALLBACK_ICON;
      icon.addEventListener("error", () => {
        icon.src = FALLBACK_ICON;
      });
      left.appendChild(icon);
    } else if (mode === "status") {
      const dot = document.createElement("span");
      dot.className = `group-status-dot status-${key}`;
      left.appendChild(dot);
    } else {
      const clock = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      clock.setAttribute("viewBox", "0 0 24 24");
      clock.setAttribute("width", "13");
      clock.setAttribute("height", "13");
      clock.setAttribute("fill", "none");
      clock.setAttribute("stroke", "currentColor");
      clock.setAttribute("stroke-width", "2");
      clock.setAttribute("class", "group-date-icon");
      const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
      circle.setAttribute("cx", "12");
      circle.setAttribute("cy", "12");
      circle.setAttribute("r", "9");
      const hand = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
      hand.setAttribute("points", "12 7 12 12 15 14");
      clock.appendChild(circle);
      clock.appendChild(hand);
      left.appendChild(clock);
    }

    const name = document.createElement("span");
    name.className = "domain-name";
    name.textContent = label;

    const count = document.createElement("span");
    count.className = "domain-count";
    count.textContent = `${tabs.length}`;

    left.appendChild(name);
    left.appendChild(count);

    const actions = document.createElement("div");
    actions.className = "domain-actions";

    if (mode === "domain") {
      const groupBtn = document.createElement("button");
      groupBtn.className = "mini-action-btn";
      groupBtn.textContent = "分组";
      groupBtn.title = "将当前窗口内该域名的标签合并为原生组";
      groupBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const curWinTabs = tabs.filter((t) => t.windowId === state.currentWindowId && !t.pinned);
        if (curWinTabs.length === 0) {
          setStatus(`「${label}」在当前窗口没有可分组的非固定标签`);
          return;
        }
        const groupId = await chrome.tabs.group({ tabIds: curWinTabs.map((t) => t.id) });
        await chrome.tabGroups.update(groupId, {
          title: label.split(".")[0],
          color: GROUP_COLORS[Math.abs(label.length) % GROUP_COLORS.length]
        });
        setStatus(`已将当前窗口 ${curWinTabs.length} 个 ${label} 标签设为原生组`);
        await loadTabs();
      });
      actions.appendChild(groupBtn);
    } else if (mode === "status" && key === "active") {
      const sleepGroupBtn = document.createElement("button");
      sleepGroupBtn.className = "mini-action-btn";
      sleepGroupBtn.textContent = "休眠";
      sleepGroupBtn.title = "休眠该组内非当前活动的标签";
      sleepGroupBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const candidates = tabs.filter((t) => !t.active && !t.pinned && !t.audible && !t.discarded);
        let discarded = 0;
        for (const t of candidates) {
          try {
            await chrome.tabs.discard(t.id);
            discarded++;
          } catch {}
        }
        setStatus(`已休眠 ${discarded} 个活跃后台标签`);
        await loadTabs();
      });
      actions.appendChild(sleepGroupBtn);
    }

    if (!(mode === "status" && key === "pinned")) {
      const closeAllBtn = document.createElement("button");
      closeAllBtn.className = "mini-action-btn danger";
      closeAllBtn.textContent = "关闭";
      closeAllBtn.title = `关闭「${label}」内所有非固定标签`;
      closeAllBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        const toClose = tabs.filter((t) => !t.pinned);
        if (toClose.length > 0) {
          await closeTabsByIds(toClose, `已关闭 ${toClose.length} 个「${label}」标签`);
        }
      });
      actions.appendChild(closeAllBtn);
    }

    header.appendChild(left);
    header.appendChild(actions);
    header.addEventListener("click", () => {
      if (state.collapsedDomains.has(collapseKey)) {
        state.collapsedDomains.delete(collapseKey);
      } else {
        state.collapsedDomains.add(collapseKey);
      }
      card.classList.toggle("collapsed");
    });

    const itemsWrap = document.createElement("div");
    itemsWrap.className =
      state.settings.layoutMode === "list"
        ? "domain-items tab-grid is-list"
        : "domain-items tab-grid";
    tabs.forEach((t) => {
      const selected = !isCollapsed && flatIdx === state.selectedIndex;
      if (!isCollapsed) flatIdx++;
      itemsWrap.appendChild(createTabRow(t, selected, terms));
    });

    card.appendChild(header);
    card.appendChild(itemsWrap);
    frag.appendChild(card);
  }

  contentList.innerHTML = "";
  contentList.appendChild(frag);
}

function getAutoGroupCandidates() {
  const curTabs = state.tabs.filter(
    (t) => t.windowId === state.currentWindowId && !t.pinned && (!t.groupId || t.groupId === -1)
  );
  const byDomain = new Map();
  for (const t of curTabs) {
    const d = getDomain(t.url);
    if (!byDomain.has(d)) byDomain.set(d, []);
    byDomain.get(d).push(t);
  }
  return [...byDomain.entries()]
    .filter(([, list]) => list.length >= 2)
    .sort((a, b) => b[1].length - a[1].length);
}

async function saveGroupAsSnapshot(gid, gInfo, gTabs) {
  const validTabs = gTabs.filter((t) => t.url && !t.url.startsWith("chrome://"));
  if (validTabs.length === 0) {
    setStatus("该分组内没有可保存的网页标签");
    return;
  }
  await loadSnapshots();
  const groupKey = String(gid);
  const name = (gInfo.title || "未命名分组").slice(0, 15);
  const snapshot = {
    id: String(Date.now()),
    name,
    createdAt: Date.now(),
    groups: {
      [groupKey]: {
        title: gInfo.title || "",
        color: gInfo.colorName || "blue",
        collapsed: Boolean(gInfo.collapsed)
      }
    },
    tabs: validTabs.map((t) => ({
      title: t.title,
      url: t.url,
      pinned: false,
      groupKey
    }))
  };
  state.snapshots.unshift(snapshot);
  await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
  setStatus(`已将分组「${name}」存为快照（${validTabs.length} 个标签）`);
}

function getNextGroupColor(existingGroupsMap) {
  const used = new Set();
  for (const gid of existingGroupsMap.keys()) {
    const info = state.tabGroupColorMap.get(gid);
    if (info && info.colorName) used.add(info.colorName);
  }
  const unused = GROUP_COLORS.find((c) => !used.has(c));
  return unused || GROUP_COLORS[existingGroupsMap.size % GROUP_COLORS.length];
}

async function createNativeGroupWithTabs(tabIds, title, color) {
  if (!tabIds || tabIds.length === 0) return null;
  const gid = await chrome.tabs.group({
    tabIds,
    createProperties: { windowId: state.currentWindowId }
  });
  await chrome.tabGroups.update(gid, {
    title: (title || "新分组").trim().slice(0, 20) || "新分组",
    color: color || "blue"
  });
  state.activeGroupId = gid;
  state.dockCreatingGroup = false;
  state.flashCreatingGroup = false;
  state.selectedUngroupedTabIds.clear();
  state.lastUngroupedCheckedId = null;
  state.basketPreviewOpen = false;
  await loadTabs();
  return gid;
}

function renderGroupSelectionBasket(ungroupedTabs) {
  if (!groupSelectionBasket) return;
  const shouldShow =
    state.view === "groups" &&
    !state.flashSortMode &&
    state.feedModeGroupId === null &&
    state.selectedUngroupedTabIds.size > 0;
  const ungroupedById = new Map((ungroupedTabs || []).map((tab) => [tab.id, tab]));
  const selectedTabs = [];
  for (const id of state.selectedUngroupedTabIds) {
    const tab = ungroupedById.get(id);
    if (tab) selectedTabs.push(tab);
  }

  if (!shouldShow || selectedTabs.length === 0) {
    groupSelectionBasket.classList.add("hidden");
    groupSelectionBasket.innerHTML = "";
    contentList.classList.remove("has-selection-basket");
    state.basketPreviewOpen = false;
    return;
  }

  const len = selectedTabs.length;
  const startWholeStackDrag = (e, dragEl) => {
    state.draggedGroupTab = {
      tabIds: selectedTabs.map((t) => t.id),
      tabId: selectedTabs[0].id,
      sourceGroupId: -1,
      fromBasket: true,
      title: selectedTabs[0].title,
      url: selectedTabs[0].url
    };
    if (dragEl) dragEl.classList.add("is-dragging");
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", selectedTabs.map((t) => t.id).join(","));
      if (len > 1) {
        const ghost = document.createElement("div");
        ghost.className = "ios-basket-drag-ghost";
        const favs = document.createElement("div");
        favs.className = "basket-favicons";
        for (const t of selectedTabs.slice(0, 3)) {
          const gImg = document.createElement("img");
          gImg.src = t.favIconUrl && t.favIconUrl.startsWith("http") ? t.favIconUrl : FALLBACK_ICON;
          favs.appendChild(gImg);
        }
        const gTxt = document.createElement("span");
        gTxt.textContent = `整叠 ${len} 个标签`;
        ghost.appendChild(favs);
        ghost.appendChild(gTxt);
        document.body.appendChild(ghost);
        e.dataTransfer.setDragImage(ghost, 20, 16);
        requestAnimationFrame(() => ghost.remove());
      }
    }
    if (state.basketPreviewOpen) {
      state.basketPreviewOpen = false;
      requestAnimationFrame(() => renderGroupSelectionBasket(ungroupedTabs));
    }
  };

  groupSelectionBasket.classList.remove("hidden");
  contentList.classList.add("has-selection-basket");
  const previousList = groupSelectionBasket.querySelector(".ios-basket-cards-list");
  const previousScroll = previousList?.scrollTop ?? 0;
  groupSelectionBasket.innerHTML = "";

  const stack = document.createElement("div");
  stack.className = "ios-basket-stack";
  const isExpanded = state.basketPreviewOpen;
  let cardsList;

  if (isExpanded) {
    const panel = document.createElement("div");
    panel.id = "groupSelectionDrawer";
    panel.className = "ios-basket-expanded-panel";
    panel.classList.toggle("is-opening", !previousList);
    panel.addEventListener("click", (e) => e.stopPropagation());

    cardsList = document.createElement("div");
    cardsList.className = "ios-basket-cards-list";

    selectedTabs.forEach((t) => {
      const itemCard = document.createElement("div");
      itemCard.className = "ios-basket-item-card";
      itemCard.draggable = true;
      itemCard.title = `${t.title || ""}\n${t.url || ""}`;

      itemCard.addEventListener("dragstart", (e) => {
        e.stopPropagation();
        state.draggedGroupTab = {
          tabId: t.id,
          sourceGroupId: -1,
          fromBasketItem: true,
          title: t.title,
          url: t.url
        };
        itemCard.classList.add("is-dragging");
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", String(t.id));
        }
      });
      itemCard.addEventListener("dragend", () => {
        state.draggedGroupTab = null;
        itemCard.classList.remove("is-dragging");
        document.querySelectorAll(".group-drag-target").forEach((el) => el.classList.remove("group-drag-target"));
      });

      const img = document.createElement("img");
      img.className = "tab-favicon";
      img.src = t.favIconUrl && t.favIconUrl.startsWith("http") ? t.favIconUrl : FALLBACK_ICON;
      img.addEventListener("error", () => {
        img.src = FALLBACK_ICON;
      });

      const meta = document.createElement("div");
      meta.className = "ios-basket-item-meta";

      const title = document.createElement("span");
      title.className = "basket-preview-title";
      title.textContent = t.title || t.url || "无标题标签页";

      const dom = document.createElement("span");
      dom.className = "ios-basket-item-domain";
      dom.textContent = getDomain(t.url);

      meta.appendChild(title);
      meta.appendChild(dom);

      const rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "basket-clear-btn";
      rmBtn.textContent = "×";
      rmBtn.title = "移出已选";
      rmBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        state.selectedUngroupedTabIds.delete(t.id);
        if (state.selectedUngroupedTabIds.size === 0) {
          state.lastUngroupedCheckedId = null;
        }
        renderGroupsView();
      });

      itemCard.appendChild(img);
      itemCard.appendChild(meta);
      itemCard.appendChild(rmBtn);
      cardsList.appendChild(itemCard);
    });

    panel.appendChild(cardsList);
    stack.appendChild(panel);
  }

  const summaryCard = document.createElement("div");
  summaryCard.className = "ios-basket-summary";
  summaryCard.draggable = true;
  summaryCard.addEventListener("dragstart", (e) => startWholeStackDrag(e, summaryCard));
  summaryCard.addEventListener("dragend", () => {
    state.draggedGroupTab = null;
    summaryCard.classList.remove("is-dragging");
    document.querySelectorAll(".group-drag-target").forEach((el) => el.classList.remove("group-drag-target"));
  });
  summaryCard.addEventListener("click", (e) => e.stopPropagation());

  const dragHandle = document.createElement("span");
  dragHandle.className = "group-member-drag";
  dragHandle.textContent = "⋮⋮";
  dragHandle.title = "拖动全部已选标签到分组";

  const toggleBtn = document.createElement("button");
  toggleBtn.type = "button";
  toggleBtn.className = "ios-basket-toggle";
  toggleBtn.setAttribute("aria-expanded", String(isExpanded));
  if (isExpanded) toggleBtn.setAttribute("aria-controls", "groupSelectionDrawer");
  toggleBtn.append(`已选 ${len} 项`);
  const chevron = document.createElement("span");
  chevron.textContent = isExpanded ? "▾" : "▴";
  chevron.setAttribute("aria-hidden", "true");
  toggleBtn.appendChild(chevron);
  toggleBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    state.basketPreviewOpen = !isExpanded;
    renderGroupSelectionBasket(ungroupedTabs);
    groupSelectionBasket.querySelector(".ios-basket-toggle")?.focus({ preventScroll: true });
  });

  const quickGroupBtn = document.createElement("button");
  quickGroupBtn.type = "button";
  quickGroupBtn.className = "ios-basket-new-group-btn";
  quickGroupBtn.textContent = "+ 建组";
  quickGroupBtn.addEventListener("click", () => {
    state.dockCreatingGroup = true;
    state.basketPreviewOpen = false;
    render();
  });

  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "basket-clear-btn";
  clearBtn.textContent = "×";
  clearBtn.title = "清空选择";
  clearBtn.setAttribute("aria-label", "清空选择");
  clearBtn.addEventListener("click", () => {
    state.selectedUngroupedTabIds.clear();
    state.lastUngroupedCheckedId = null;
    state.basketPreviewOpen = false;
    renderGroupsView();
  });

  summaryCard.append(dragHandle, toggleBtn, quickGroupBtn, clearBtn);
  stack.appendChild(summaryCard);
  groupSelectionBasket.appendChild(stack);
  if (cardsList) cardsList.scrollTop = previousScroll;
}

function renderGroupsDock(existingGroupsMap, ungroupedTabs, curWinTabs) {
  if (!groupsDockWrap) return;
  const strip = document.createElement("div");
  strip.className = "groups-dock-strip";

  for (const [gid, gTabs] of existingGroupsMap.entries()) {
    const gInfo = state.tabGroupColorMap.get(gid) || {
      color: GROUP_COLOR_HEX.blue,
      colorName: "blue",
      title: "",
      collapsed: false
    };
    const isActive = state.activeGroupId === gid;
    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = `group-dock-pill${isActive ? " active" : ""}`;
    pill.style.setProperty("--pill-color", gInfo.color);
    pill.title = `${gInfo.title || "未命名分组"}（${gTabs.length} 个标签）· 支持拖入标签`;

    const dot = document.createElement("span");
    dot.className = "group-dock-dot";
    dot.style.background = gInfo.color;

    const label = document.createElement("span");
    label.textContent = gInfo.title || "未命名";

    const cnt = document.createElement("span");
    cnt.className = "group-dock-count";
    cnt.textContent = String(gTabs.length);

    pill.appendChild(dot);
    pill.appendChild(label);
    pill.appendChild(cnt);

    pill.addEventListener("click", () => {
      state.activeGroupId = gid;
      state.openGroupMenuId = null;
      state.colorPickerNativeGroupId = null;
      state.editingNativeGroupId = null;
      render();
    });

    pill.addEventListener("dragover", (e) => {
      if (!state.draggedGroupTab || state.draggedGroupTab.sourceGroupId === gid) return;
      e.preventDefault();
      pill.classList.add("group-drag-target");
    });
    pill.addEventListener("dragleave", () => {
      pill.classList.remove("group-drag-target");
    });
    pill.addEventListener("drop", async (e) => {
      pill.classList.remove("group-drag-target");
      if (!state.draggedGroupTab || state.draggedGroupTab.sourceGroupId === gid) return;
      e.preventDefault();
      const dragged = state.draggedGroupTab;
      state.draggedGroupTab = null;
      const ids = dragged.tabIds && dragged.tabIds.length > 0 ? dragged.tabIds : [dragged.tabId];
      await chrome.tabs.group({ tabIds: ids, groupId: gid });
      state.activeGroupId = gid;
      if (dragged.fromBasket || ids.length > 1) {
        state.selectedUngroupedTabIds.clear();
        state.lastUngroupedCheckedId = null;
        state.basketPreviewOpen = false;
      } else if (dragged.fromBasketItem) {
        state.selectedUngroupedTabIds.delete(dragged.tabId);
      }
      setStatus(
        ids.length > 1
          ? `已将 ${ids.length} 个标签移入「${gInfo.title || "未命名分组"}」`
          : `已将「${(dragged.title || "标签页").slice(0, 14)}」移入「${gInfo.title || "未命名分组"}」`
      );
      await loadTabs();
    });

    strip.appendChild(pill);
  }

  const createPill = document.createElement("button");
  createPill.type = "button";
  createPill.className = `group-dock-create${state.dockCreatingGroup ? " active" : ""}`;
  createPill.textContent = "+ 新建";
  createPill.title = "点击快速建组，或将标签拖到此处直接新建分组";

  createPill.addEventListener("click", () => {
    state.dockCreatingGroup = !state.dockCreatingGroup;
    state.openGroupMenuId = null;
    render();
  });

  createPill.addEventListener("dragover", (e) => {
    if (!state.draggedGroupTab) return;
    e.preventDefault();
    createPill.classList.add("group-drag-target");
  });
  createPill.addEventListener("dragleave", () => {
    createPill.classList.remove("group-drag-target");
  });
  createPill.addEventListener("drop", async (e) => {
    createPill.classList.remove("group-drag-target");
    if (!state.draggedGroupTab) return;
    e.preventDefault();
    const dragged = state.draggedGroupTab;
    state.draggedGroupTab = null;
    const ids = dragged.tabIds && dragged.tabIds.length > 0 ? dragged.tabIds : [dragged.tabId];
    if (ids.length > 1) {
      state.dockCreatingGroup = true;
      render();
      setStatus(`已选中 ${ids.length} 个标签，请输入新分组名称`);
      return;
    }
    const autoName = getDomain(dragged.url || "").split(".")[0] || "新分组";
    const color = getNextGroupColor(existingGroupsMap);
    await createNativeGroupWithTabs(ids, autoName, color);
    setStatus(`已为「${(dragged.title || "标签页").slice(0, 14)}」新建分组「${autoName}」`);
  });

  strip.appendChild(createPill);
  groupsDockWrap.innerHTML = "";
  groupsDockWrap.appendChild(strip);

  if (state.dockCreatingGroup) {
    const form = document.createElement("div");
    form.className = "group-dock-inline-form";

    const selectedCount = state.selectedUngroupedTabIds.size;
    const input = document.createElement("input");
    input.type = "text";
    input.className = "group-dock-inline-input";
    input.maxLength = 20;
    input.placeholder =
      selectedCount > 0
        ? `输入组名，将所选 ${selectedCount} 个标签建组...`
        : "输入组名，默认将当前标签页建组...";

    const confirmBtn = document.createElement("button");
    confirmBtn.type = "button";
    confirmBtn.className = "mini-action-btn primary-outline";
    confirmBtn.textContent = "创建";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "mini-action-btn";
    cancelBtn.textContent = "取消";

    const doCreate = async () => {
      let targetTabs = [];
      if (state.selectedUngroupedTabIds.size > 0) {
        targetTabs = ungroupedTabs.filter((t) => state.selectedUngroupedTabIds.has(t.id));
      } else {
        const activeTab = curWinTabs.find((t) => t.active && !t.pinned);
        if (activeTab) {
          targetTabs = [activeTab];
        } else if (ungroupedTabs.length > 0) {
          targetTabs = [ungroupedTabs[0]];
        }
      }
      if (targetTabs.length === 0) {
        setStatus("当前窗口没有可用于建组的非固定标签页");
        state.dockCreatingGroup = false;
        render();
        return;
      }
      const title = input.value.trim() || getDomain(targetTabs[0].url).split(".")[0] || "新分组";
      const color = getNextGroupColor(existingGroupsMap);
      await createNativeGroupWithTabs(
        targetTabs.map((t) => t.id),
        title,
        color
      );
      setStatus(`已创建分组「${title}」（${targetTabs.length} 个标签）`);
    };

    confirmBtn.addEventListener("click", doCreate);
    cancelBtn.addEventListener("click", () => {
      state.dockCreatingGroup = false;
      render();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        doCreate();
      } else if (e.key === "Escape") {
        e.preventDefault();
        state.dockCreatingGroup = false;
        render();
      }
    });

    form.appendChild(input);
    form.appendChild(confirmBtn);
    form.appendChild(cancelBtn);
    groupsDockWrap.appendChild(form);
    requestAnimationFrame(() => input.focus());
  }
}

function getFlashQueue(ungroupedTabs) {
  return ungroupedTabs.filter((t) => !state.flashSkippedIds.has(t.id));
}

function renderFlashSortView(existingGroupsMap, ungroupedTabs) {
  const wrap = document.createElement("div");
  wrap.className = "flash-sort-wrap";

  const header = document.createElement("div");
  header.className = "flash-sort-header";

  const queue = getFlashQueue(ungroupedTabs);
  const progressText = document.createElement("span");
  progressText.textContent =
    ungroupedTabs.length === 0
      ? "所有未分组标签已处理完毕"
      : `待归类 ${queue.length} / ${ungroupedTabs.length} · 按数字键 1-9 秒速归组`;

  const exitBtn = document.createElement("button");
  exitBtn.type = "button";
  exitBtn.className = "mini-action-btn";
  exitBtn.textContent = "退出闪电归类";
  exitBtn.addEventListener("click", () => {
    state.flashSortMode = false;
    state.flashCreatingGroup = false;
    render();
  });

  header.appendChild(progressText);
  header.appendChild(exitBtn);
  wrap.appendChild(header);

  if (ungroupedTabs.length === 0) {
    const doneEl = document.createElement("div");
    doneEl.className = "empty-state";
    doneEl.textContent = "太棒了！当前窗口所有非固定标签都已归类完成";
    wrap.appendChild(doneEl);
    contentList.innerHTML = "";
    contentList.appendChild(wrap);
    return;
  }

  if (queue.length === 0) {
    const skippedEl = document.createElement("div");
    skippedEl.className = "empty-state";
    skippedEl.innerHTML = `本轮剩余 ${ungroupedTabs.length} 个标签已全部跳过。<br/>`;
    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "mini-action-btn primary-outline";
    resetBtn.style.marginTop = "10px";
    resetBtn.textContent = "重新审视跳过项";
    resetBtn.addEventListener("click", () => {
      state.flashSkippedIds.clear();
      render();
    });
    skippedEl.appendChild(resetBtn);
    wrap.appendChild(skippedEl);
    contentList.innerHTML = "";
    contentList.appendChild(wrap);
    return;
  }

  const currentTab = queue[0];
  const currentDomain = getDomain(currentTab.url);

  const card = document.createElement("div");
  card.className = "flash-sort-card";

  const cardTop = document.createElement("div");
  cardTop.className = "flash-sort-card-top";

  const fav = document.createElement("img");
  fav.className = "flash-sort-favicon";
  fav.src =
    currentTab.favIconUrl && currentTab.favIconUrl.startsWith("http")
      ? currentTab.favIconUrl
      : FALLBACK_ICON;
  fav.addEventListener("error", () => {
    fav.src = FALLBACK_ICON;
  });

  const domEl = document.createElement("span");
  domEl.className = "flash-sort-domain";
  domEl.textContent = currentDomain;

  const timeEl = document.createElement("span");
  timeEl.className = "flash-sort-time";
  timeEl.textContent = formatRelativeTime(currentTab.lastAccessed) || "刚刚";

  cardTop.appendChild(fav);
  cardTop.appendChild(domEl);
  cardTop.appendChild(timeEl);

  const titleEl = document.createElement("div");
  titleEl.className = "flash-sort-title";
  titleEl.textContent = currentTab.title || "无标题标签页";

  const urlEl = document.createElement("div");
  urlEl.className = "flash-sort-url";
  urlEl.textContent = formatDisplayUrl(currentTab.url || "");

  card.appendChild(cardTop);
  card.appendChild(titleEl);
  card.appendChild(urlEl);

  // Check if any existing group already contains tabs from this same domain
  let matchedSameGroup = null;
  for (const [gid, gTabs] of existingGroupsMap.entries()) {
    if (gTabs.some((t) => getDomain(t.url) === currentDomain)) {
      matchedSameGroup = {
        gid,
        title: (state.tabGroupColorMap.get(gid) && state.tabGroupColorMap.get(gid).title) || "未命名分组"
      };
      break;
    }
  }

  if (matchedSameGroup) {
    const hint = document.createElement("div");
    hint.className = "flash-sort-same-hint";
    const hintTxt = document.createElement("span");
    hintTxt.textContent = `发现同站已在分组「${matchedSameGroup.title}」`;
    const quickBtn = document.createElement("button");
    quickBtn.type = "button";
    quickBtn.className = "mini-action-btn primary-outline";
    quickBtn.textContent = "一键归入";
    quickBtn.addEventListener("click", async () => {
      await chrome.tabs.group({ tabIds: [currentTab.id], groupId: matchedSameGroup.gid });
      state.activeGroupId = matchedSameGroup.gid;
      setStatus(`已将「${(currentTab.title || "标签页").slice(0, 14)}」归入「${matchedSameGroup.title}」`);
      await loadTabs();
    });
    hint.appendChild(hintTxt);
    hint.appendChild(quickBtn);
    card.appendChild(hint);
  }

  wrap.appendChild(card);

  const targetsLabel = document.createElement("div");
  targetsLabel.className = "flash-sort-targets-label";
  targetsLabel.textContent = "归入分组";
  wrap.appendChild(targetsLabel);

  const targetsWrap = document.createElement("div");
  targetsWrap.className = "flash-sort-targets";

  const entries = [...existingGroupsMap.entries()];
  entries.forEach(([gid, gTabs], idx) => {
    const gInfo = state.tabGroupColorMap.get(gid) || {
      color: GROUP_COLOR_HEX.blue,
      title: ""
    };
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "flash-target-btn";
    btn.style.setProperty("--pill-color", gInfo.color);

    const dot = document.createElement("span");
    dot.className = "group-dock-dot";
    dot.style.background = gInfo.color;

    const name = document.createElement("span");
    name.textContent = `${gInfo.title || "未命名"} (${gTabs.length})`;

    btn.appendChild(dot);
    btn.appendChild(name);

    if (idx < 9) {
      const kbd = document.createElement("span");
      kbd.className = "flash-shortcut-badge";
      kbd.textContent = String(idx + 1);
      btn.appendChild(kbd);
    }

    btn.addEventListener("click", async () => {
      await chrome.tabs.group({ tabIds: [currentTab.id], groupId: gid });
      state.activeGroupId = gid;
      setStatus(`已归入「${gInfo.title || "未命名分组"}」`);
      await loadTabs();
    });

    targetsWrap.appendChild(btn);
  });

  const newGroupBtn = document.createElement("button");
  newGroupBtn.type = "button";
  newGroupBtn.className = "group-dock-create";
  newGroupBtn.textContent = "+ 新建分组";
  newGroupBtn.addEventListener("click", () => {
    state.flashCreatingGroup = !state.flashCreatingGroup;
    render();
  });
  targetsWrap.appendChild(newGroupBtn);
  wrap.appendChild(targetsWrap);

  if (state.flashCreatingGroup) {
    const inlineForm = document.createElement("div");
    inlineForm.className = "flash-sort-inline-new";

    const input = document.createElement("input");
    input.type = "text";
    input.className = "group-dock-inline-input";
    input.maxLength = 20;
    input.placeholder = `输入新组名（默认: ${currentDomain.split(".")[0]}）`;

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.className = "mini-action-btn primary-outline";
    okBtn.textContent = "建组并归入";

    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.className = "mini-action-btn";
    cancelBtn.textContent = "取消";

    const doFlashCreate = async () => {
      const title = input.value.trim() || currentDomain.split(".")[0] || "新分组";
      const color = getNextGroupColor(existingGroupsMap);
      await createNativeGroupWithTabs([currentTab.id], title, color);
      setStatus(`已新建分组「${title}」并归入当前标签`);
    };

    okBtn.addEventListener("click", doFlashCreate);
    cancelBtn.addEventListener("click", () => {
      state.flashCreatingGroup = false;
      render();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        doFlashCreate();
      } else if (e.key === "Escape") {
        e.preventDefault();
        state.flashCreatingGroup = false;
        render();
      }
    });

    inlineForm.appendChild(input);
    inlineForm.appendChild(okBtn);
    inlineForm.appendChild(cancelBtn);
    wrap.appendChild(inlineForm);
    requestAnimationFrame(() => input.focus());
  }

  const footer = document.createElement("div");
  footer.className = "flash-sort-footer";

  const skipBtn = document.createElement("button");
  skipBtn.type = "button";
  skipBtn.className = "mini-action-btn";
  skipBtn.textContent = "跳过 (Space)";
  skipBtn.addEventListener("click", () => {
    state.flashSkippedIds.add(currentTab.id);
    render();
  });

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "mini-action-btn danger";
  closeBtn.textContent = "关闭标签 (Del)";
  closeBtn.addEventListener("click", async () => {
    await closeTabsByIds([currentTab], `已关闭「${(currentTab.title || "标签页").slice(0, 14)}」`);
  });

  footer.appendChild(skipBtn);
  footer.appendChild(closeBtn);
  wrap.appendChild(footer);

  contentList.innerHTML = "";
  contentList.appendChild(wrap);
}

function renderGroupsView() {
  const prevScroll = contentList.scrollTop;
  const curWinTabs = state.tabs.filter((t) => t.windowId === state.currentWindowId);
  const existingGroupsMap = new Map();
  const ungroupedTabs = [];

  for (const t of curWinTabs) {
    if (t.groupId && t.groupId !== -1) {
      if (!existingGroupsMap.has(t.groupId)) existingGroupsMap.set(t.groupId, []);
      existingGroupsMap.get(t.groupId).push(t);
    } else if (!t.pinned) {
      ungroupedTabs.push(t);
    }
  }

  if (state.feedModeGroupId !== null && !existingGroupsMap.has(state.feedModeGroupId)) {
    state.feedModeGroupId = null;
  }

  if (state.flashSortMode) {
    renderGroupSelectionBasket([]);
    renderFlashSortView(existingGroupsMap, ungroupedTabs);
    return;
  }

  renderGroupsDock(existingGroupsMap, ungroupedTabs, curWinTabs);

  const candidates = getAutoGroupCandidates();
  if (existingGroupsMap.size === 0 && ungroupedTabs.length === 0) {
    renderGroupSelectionBasket([]);
    contentList.innerHTML =
      '<div class="empty-state">当前窗口暂无可分组的标签页。<br/>打开多个网页后，可在此创建、拖拽或按网站智能分组。</div>';
    return;
  }

  if (existingGroupsMap.size > 0 && (state.activeGroupId === null || !existingGroupsMap.has(state.activeGroupId))) {
    state.activeGroupId = existingGroupsMap.keys().next().value;
  } else if (existingGroupsMap.size === 0) {
    state.activeGroupId = null;
  }

  const frag = document.createDocumentFragment();
  const chromeGroupColors = ["blue", "green", "purple", "cyan", "orange", "pink", "yellow", "grey"];

  if (state.activeGroupId !== null && existingGroupsMap.has(state.activeGroupId)) {
    const gid = state.activeGroupId;
    const gTabs = existingGroupsMap.get(gid);
    const gInfo = state.tabGroupColorMap.get(gid) || {
      color: GROUP_COLOR_HEX.blue,
      colorName: "blue",
      title: "",
      collapsed: false
    };
    const isRenaming = state.editingNativeGroupId === gid;
    const isPickingColor = state.colorPickerNativeGroupId === gid;
    const isMenuOpen = state.openGroupMenuId === gid;
    const isFeeding = state.feedModeGroupId === gid;

    const card = document.createElement("div");
    card.className = "domain-group group-card active-group-card";
    card.style.setProperty("--group-color", gInfo.color);

    card.addEventListener("dragover", (e) => {
      if (!state.draggedGroupTab || state.draggedGroupTab.sourceGroupId === gid) return;
      e.preventDefault();
      card.classList.add("group-drag-target");
    });
    card.addEventListener("dragleave", (e) => {
      if (!card.contains(e.relatedTarget)) {
        card.classList.remove("group-drag-target");
      }
    });
    card.addEventListener("drop", async (e) => {
      card.classList.remove("group-drag-target");
      if (!state.draggedGroupTab || state.draggedGroupTab.sourceGroupId === gid) return;
      e.preventDefault();
      const dragged = state.draggedGroupTab;
      state.draggedGroupTab = null;
      const ids = dragged.tabIds && dragged.tabIds.length > 0 ? dragged.tabIds : [dragged.tabId];
      await chrome.tabs.group({ tabIds: ids, groupId: gid });
      if (dragged.fromBasket || ids.length > 1) {
        state.selectedUngroupedTabIds.clear();
        state.lastUngroupedCheckedId = null;
        state.basketPreviewOpen = false;
      } else if (dragged.fromBasketItem) {
        state.selectedUngroupedTabIds.delete(dragged.tabId);
      }
      setStatus(
        ids.length > 1
          ? `已将 ${ids.length} 个标签移入「${gInfo.title || "未命名分组"}」`
          : `已将「${(dragged.title || "标签页").slice(0, 14)}」移入「${gInfo.title || "未命名分组"}」`
      );
      await loadTabs();
    });

    const header = document.createElement("div");
    header.className = "domain-header";

    const left = document.createElement("div");
    left.className = "domain-left";

    const dotBtn = document.createElement("button");
    dotBtn.type = "button";
    dotBtn.className = "group-dot-btn";
    dotBtn.style.background = gInfo.color;
    dotBtn.title = "点击更换分组颜色";
    dotBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.colorPickerNativeGroupId = isPickingColor ? null : gid;
      state.openGroupMenuId = null;
      renderGroupsView();
    });
    left.appendChild(dotBtn);

    if (isRenaming) {
      const input = document.createElement("input");
      input.type = "text";
      input.className = "group-rename-input";
      input.maxLength = 20;
      input.value = gInfo.title || "";
      input.placeholder = "输入组名";
      let handled = false;
      const commitGroupTitle = async () => {
        if (handled) return;
        handled = true;
        const nextTitle = input.value.trim().slice(0, 20);
        state.editingNativeGroupId = null;
        if (nextTitle !== (gInfo.title || "")) {
          await chrome.tabGroups.update(gid, { title: nextTitle });
          setStatus(`分组已重命名为「${nextTitle || "未命名分组"}」`);
          await loadTabs();
        } else {
          renderGroupsView();
        }
      };
      input.addEventListener("click", (e) => e.stopPropagation());
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commitGroupTitle();
        } else if (e.key === "Escape") {
          e.preventDefault();
          handled = true;
          state.editingNativeGroupId = null;
          renderGroupsView();
        }
      });
      input.addEventListener("blur", commitGroupTitle);
      left.appendChild(input);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    } else {
      const name = document.createElement("span");
      name.className = "domain-name";
      name.textContent = gInfo.title || "未命名分组";
      name.title = "双击修改分组名称";
      name.addEventListener("dblclick", (e) => {
        e.stopPropagation();
        state.editingNativeGroupId = gid;
        renderGroupsView();
      });
      left.appendChild(name);
    }

    const count = document.createElement("span");
    count.className = "domain-count";
    count.textContent = `${gTabs.length}`;
    left.appendChild(count);

    const actions = document.createElement("div");
    actions.className = "domain-actions";

    const feedBtn = document.createElement("button");
    feedBtn.type = "button";
    feedBtn.className = `mini-action-btn${isFeeding ? " primary-outline" : ""}`;
    feedBtn.textContent = isFeeding ? "⚡ 投喂中" : "⚡ 投喂";
    feedBtn.title = isFeeding ? "退出投喂模式" : "开启投喂模式：点击下方未分组标签直接收入此组";
    feedBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.openGroupMenuId = null;
      state.feedModeGroupId = isFeeding ? null : gid;
      renderGroupsView();
    });

    const moreWrap = document.createElement("div");
    moreWrap.className = "group-more-wrap";

    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = `mini-action-btn${isMenuOpen ? " primary-outline" : ""}`;
    moreBtn.textContent = "···";
    moreBtn.title = "更多分组操作";
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.openGroupMenuId = isMenuOpen ? null : gid;
      renderGroupsView();
    });
    moreWrap.appendChild(moreBtn);

    if (isMenuOpen) {
      const menu = document.createElement("div");
      menu.className = "group-more-menu";
      menu.addEventListener("click", (e) => e.stopPropagation());

      const createMenuBtn = (svgInner, labelText, isDanger = false) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `group-more-item${isDanger ? " danger" : ""}`;
        btn.innerHTML = `<svg class="group-more-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${svgInner}</svg><span></span>`;
        btn.querySelector("span").textContent = labelText;
        return btn;
      };

      const renameItem = createMenuBtn(
        '<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>',
        "重命名分组"
      );
      renameItem.addEventListener("click", () => {
        state.openGroupMenuId = null;
        state.editingNativeGroupId = gid;
        renderGroupsView();
      });

      const collapseItem = createMenuBtn(
        gInfo.collapsed
          ? '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/>'
          : '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/>',
        gInfo.collapsed ? "在标签栏展开" : "在标签栏折叠"
      );
      collapseItem.addEventListener("click", async () => {
        state.openGroupMenuId = null;
        await chrome.tabGroups.update(gid, { collapsed: !gInfo.collapsed });
        await loadTabs();
      });

      const snapItem = createMenuBtn(
        '<path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/>',
        "存为快照"
      );
      snapItem.addEventListener("click", async () => {
        state.openGroupMenuId = null;
        await saveGroupAsSnapshot(gid, gInfo, gTabs);
        renderGroupsView();
      });

      const ungroupItem = createMenuBtn(
        '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/>',
        "解散此分组"
      );
      ungroupItem.addEventListener("click", async () => {
        state.openGroupMenuId = null;
        await chrome.tabs.ungroup(gTabs.map((t) => t.id));
        if (state.editingNativeGroupId === gid) state.editingNativeGroupId = null;
        if (state.colorPickerNativeGroupId === gid) state.colorPickerNativeGroupId = null;
        if (state.feedModeGroupId === gid) state.feedModeGroupId = null;
        setStatus(`已解散分组「${gInfo.title || "未命名分组"}」`);
        await loadTabs();
      });

      const closeItem = createMenuBtn(
        '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/>',
        "关闭组内全部标签",
        true
      );
      closeItem.addEventListener("click", () => {
        state.openGroupMenuId = null;
        openConfirmModal({
          title: "确认关闭分组",
          message: `确定要关闭分组「${gInfo.title || "未命名分组"}」内的全部 ${gTabs.length} 个标签页吗？`,
          confirmLabel: "确认关闭",
          onConfirm: async () => {
            await closeTabsByIds(gTabs, `已关闭分组「${gInfo.title || "未命名分组"}」的 ${gTabs.length} 个标签`);
          }
        });
      });

      menu.appendChild(renameItem);
      menu.appendChild(collapseItem);
      menu.appendChild(snapItem);
      menu.appendChild(ungroupItem);
      menu.appendChild(closeItem);
      moreWrap.appendChild(menu);
    }

    actions.appendChild(feedBtn);
    actions.appendChild(moreWrap);
    header.appendChild(left);
    header.appendChild(actions);
    card.appendChild(header);

    if (isPickingColor) {
      const colorBar = document.createElement("div");
      colorBar.className = "group-inline-colors";
      const label = document.createElement("span");
      label.className = "group-inline-label";
      label.textContent = "换色：";
      colorBar.appendChild(label);
      for (const cname of chromeGroupColors) {
        const cbtn = document.createElement("button");
        cbtn.type = "button";
        cbtn.className = `group-color-dot${gInfo.colorName === cname ? " active" : ""}`;
        cbtn.style.background = GROUP_COLOR_HEX[cname];
        cbtn.addEventListener("click", async (e) => {
          e.stopPropagation();
          state.colorPickerNativeGroupId = null;
          await chrome.tabGroups.update(gid, { color: cname });
          await loadTabs();
        });
        colorBar.appendChild(cbtn);
      }
      card.appendChild(colorBar);
    }

    // Same-domain Smart Absorb bar
    const groupDomains = new Set(gTabs.map((t) => getDomain(t.url)));
    const sameDomainUngrouped = ungroupedTabs.filter((ut) => groupDomains.has(getDomain(ut.url)));
    if (sameDomainUngrouped.length > 0) {
      const absorbBar = document.createElement("div");
      absorbBar.className = "group-same-domain-bar";
      const infoSpan = document.createElement("span");
      infoSpan.textContent = `发现 ${sameDomainUngrouped.length} 个同站未分组标签`;
      const absorbBtn = document.createElement("button");
      absorbBtn.type = "button";
      absorbBtn.className = "mini-action-btn primary-outline";
      absorbBtn.textContent = "一键吸纳";
      absorbBtn.addEventListener("click", async () => {
        await chrome.tabs.group({
          tabIds: sameDomainUngrouped.map((t) => t.id),
          groupId: gid
        });
        setStatus(`已吸纳 ${sameDomainUngrouped.length} 个同站标签进入「${gInfo.title || "未命名分组"}」`);
        await loadTabs();
      });
      absorbBar.appendChild(infoSpan);
      absorbBar.appendChild(absorbBtn);
      card.appendChild(absorbBar);
    }

    const itemsWrap = document.createElement("div");
    itemsWrap.className = "domain-items group-member-list";

    gTabs.forEach((t) => {
      const mRow = document.createElement("div");
      mRow.className = "group-member-row";
      mRow.title = t.url || "";
      mRow.draggable = true;

      mRow.addEventListener("dragstart", (e) => {
        state.draggedGroupTab = { tabId: t.id, sourceGroupId: gid, index: t.index, title: t.title, url: t.url };
        mRow.classList.add("is-dragging");
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", String(t.id));
        }
      });
      mRow.addEventListener("dragend", () => {
        state.draggedGroupTab = null;
        mRow.classList.remove("is-dragging");
        document.querySelectorAll(".group-drag-target").forEach((el) => el.classList.remove("group-drag-target"));
        itemsWrap.querySelectorAll(".group-member-row").forEach((el) => {
          el.classList.remove("drag-over-top", "drag-over-bottom");
        });
      });
      mRow.addEventListener("dragover", (e) => {
        if (!state.draggedGroupTab || state.draggedGroupTab.sourceGroupId !== gid || state.draggedGroupTab.tabId === t.id) {
          return;
        }
        e.preventDefault();
        const rect = mRow.getBoundingClientRect();
        const placeAfter = e.clientY >= rect.top + rect.height / 2;
        mRow.classList.toggle("drag-over-top", !placeAfter);
        mRow.classList.toggle("drag-over-bottom", placeAfter);
      });
      mRow.addEventListener("dragleave", () => {
        mRow.classList.remove("drag-over-top", "drag-over-bottom");
      });
      mRow.addEventListener("drop", async (e) => {
        mRow.classList.remove("drag-over-top", "drag-over-bottom");
        if (!state.draggedGroupTab || state.draggedGroupTab.sourceGroupId !== gid || state.draggedGroupTab.tabId === t.id) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        const dragged = state.draggedGroupTab;
        state.draggedGroupTab = null;
        const rect = mRow.getBoundingClientRect();
        const placeAfter = e.clientY >= rect.top + rect.height / 2;
        let targetIndex = placeAfter ? t.index + 1 : t.index;
        if (dragged.index < targetIndex) targetIndex--;
        await chrome.tabs.move(dragged.tabId, { index: Math.max(0, targetIndex) });
        await loadTabs();
      });

      const dragHandle = document.createElement("span");
      dragHandle.className = "group-member-drag";
      dragHandle.textContent = "⋮⋮";
      dragHandle.title = "拖动调整顺序，或拖到上方分组胶囊";

      const img = document.createElement("img");
      img.className = "tab-favicon";
      img.src = t.favIconUrl && t.favIconUrl.startsWith("http") ? t.favIconUrl : FALLBACK_ICON;
      img.addEventListener("error", () => {
        img.src = FALLBACK_ICON;
      });

      const titleSpan = document.createElement("span");
      titleSpan.className = "group-member-title";
      titleSpan.textContent = t.title || t.url || "无标题标签页";

      const rowActions = document.createElement("div");
      rowActions.className = "group-member-actions";

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "group-member-remove";
      removeBtn.textContent = "移出";
      removeBtn.title = "将该标签移出此分组";
      removeBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await chrome.tabs.ungroup(t.id);
        setStatus(`已将「${(t.title || "标签页").slice(0, 14)}」移出分组`);
        await loadTabs();
      });

      const closeTabBtn = document.createElement("button");
      closeTabBtn.type = "button";
      closeTabBtn.className = "group-member-close";
      closeTabBtn.textContent = "×";
      closeTabBtn.title = "关闭此标签页";
      closeTabBtn.addEventListener("click", async (e) => {
        e.stopPropagation();
        await closeTabsByIds([t], `已关闭「${(t.title || "标签页").slice(0, 14)}」`);
      });

      rowActions.appendChild(removeBtn);
      rowActions.appendChild(closeTabBtn);

      mRow.addEventListener("click", () => switchToTab(t));
      mRow.appendChild(dragHandle);
      mRow.appendChild(img);
      mRow.appendChild(titleSpan);
      mRow.appendChild(rowActions);
      itemsWrap.appendChild(mRow);
    });

    card.appendChild(itemsWrap);
    frag.appendChild(card);
  } else {
    const hintCard = document.createElement("div");
    hintCard.className = "snapshot-edit-empty";
    hintCard.textContent = "暂无已建分组 — 点击上方「+ 新建」、拖拽标签到「+ 新建」，或点击下方网站快速建组";
    frag.appendChild(hintCard);
  }

  // Feed mode banner if active
  if (state.feedModeGroupId !== null && existingGroupsMap.has(state.feedModeGroupId)) {
    const feedGroup = state.tabGroupColorMap.get(state.feedModeGroupId);
    const feedBanner = document.createElement("div");
    feedBanner.className = "feed-mode-banner";
    const feedTxt = document.createElement("span");
    feedTxt.textContent = `⚡ 投喂模式：点击下方标签直接收入「${(feedGroup && feedGroup.title) || "未命名分组"}」`;
    const exitFeedBtn = document.createElement("button");
    exitFeedBtn.type = "button";
    exitFeedBtn.className = "mini-action-btn";
    exitFeedBtn.textContent = "完成";
    exitFeedBtn.addEventListener("click", () => {
      state.feedModeGroupId = null;
      renderGroupsView();
    });
    feedBanner.appendChild(feedTxt);
    feedBanner.appendChild(exitFeedBtn);
    frag.appendChild(feedBanner);
  }

  // Section B: Ungrouped tabs pool
  const poolTitle = document.createElement("div");
  poolTitle.className = "group-section-title";
  poolTitle.style.marginTop = "8px";

  const poolLabel = document.createElement("span");
  poolLabel.textContent = `未分组标签 (${ungroupedTabs.length})`;
  poolTitle.appendChild(poolLabel);
  frag.appendChild(poolTitle);

  if (candidates.length > 0) {
    const chipsWrap = document.createElement("div");
    chipsWrap.className = "domain-suggest-chips";
    candidates.forEach(([domain, dTabs], idx) => {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "domain-suggest-chip";
      chip.title = `一键将 ${dTabs.length} 个 ${domain} 标签建为分组`;
      const fav = dTabs.find((t) => t.favIconUrl && t.favIconUrl.startsWith("http"))?.favIconUrl;
      const icon = document.createElement("img");
      icon.src = fav || FALLBACK_ICON;
      icon.addEventListener("error", () => {
        icon.src = FALLBACK_ICON;
      });
      const txt = document.createElement("span");
      txt.textContent = `${domain.split(".")[0]} (${dTabs.length}) + 建组`;
      chip.appendChild(icon);
      chip.appendChild(txt);
      chip.addEventListener("click", async () => {
        await createNativeGroupWithTabs(
          dTabs.map((t) => t.id),
          domain.split(".")[0],
          GROUP_COLORS[idx % GROUP_COLORS.length]
        );
        setStatus(`已为 ${dTabs.length} 个 ${domain} 标签创建分组`);
      });
      chipsWrap.appendChild(chip);
    });
    frag.appendChild(chipsWrap);
  }

  if (ungroupedTabs.length === 0) {
    const emptyPool = document.createElement("div");
    emptyPool.className = "snapshot-edit-empty";
    emptyPool.textContent = "当前窗口所有非固定标签都已分组啦";
    frag.appendChild(emptyPool);
  } else {
    const poolList = document.createElement("div");
    poolList.className = "ungrouped-pool-list";
    const isFeedActive = state.feedModeGroupId !== null && existingGroupsMap.has(state.feedModeGroupId);

    const createUngroupedTabRow = (ut) => {
      const row = document.createElement("div");
      row.className = `ungrouped-tab-row${isFeedActive ? " is-feed-target" : ""}`;
      row.title = isFeedActive ? "点击直接收入当前分组" : ut.url || "";
      row.draggable = true;

      row.addEventListener("dragstart", (e) => {
        state.draggedGroupTab = { tabId: ut.id, sourceGroupId: -1, index: ut.index, title: ut.title, url: ut.url };
        row.classList.add("is-dragging");
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", String(ut.id));
        }
      });
      row.addEventListener("dragend", () => {
        state.draggedGroupTab = null;
        row.classList.remove("is-dragging");
        document.querySelectorAll(".group-drag-target").forEach((el) => el.classList.remove("group-drag-target"));
      });

      const dragHandle = document.createElement("span");
      dragHandle.className = "group-member-drag";
      dragHandle.textContent = "⋮⋮";
      dragHandle.title = "拖到上方分组胶囊即可加入";

      const img = document.createElement("img");
      img.className = "tab-favicon";
      img.src = ut.favIconUrl && ut.favIconUrl.startsWith("http") ? ut.favIconUrl : FALLBACK_ICON;
      img.addEventListener("error", () => {
        img.src = FALLBACK_ICON;
      });

      const titleSpan = document.createElement("span");
      titleSpan.className = "group-member-title";
      titleSpan.textContent = ut.title || ut.url || "无标题标签页";

      const domSpan = document.createElement("span");
      domSpan.className = "ungrouped-tab-domain";
      domSpan.textContent = getDomain(ut.url);

      row.addEventListener("click", async () => {
        if (isFeedActive) {
          await chrome.tabs.group({ tabIds: [ut.id], groupId: state.feedModeGroupId });
          const gTitle = (state.tabGroupColorMap.get(state.feedModeGroupId) || {}).title || "未命名分组";
          setStatus(`已将「${(ut.title || "标签页").slice(0, 14)}」收入「${gTitle}」`);
          await loadTabs();
          return;
        }
        switchToTab(ut);
      });

      row.appendChild(dragHandle);
      if (!isFeedActive) {
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = state.selectedUngroupedTabIds.has(ut.id);
        cb.addEventListener("click", (e) => {
          e.stopPropagation();
          if (e.shiftKey && state.lastUngroupedCheckedId !== null) {
            const visibleIds = ungroupedTabs.map((t) => t.id);
            const start = visibleIds.indexOf(state.lastUngroupedCheckedId);
            const end = visibleIds.indexOf(ut.id);
            if (start !== -1 && end !== -1) {
              const [lo, hi] = start < end ? [start, end] : [end, start];
              for (let i = lo; i <= hi; i++) {
                if (cb.checked) {
                  state.selectedUngroupedTabIds.add(visibleIds[i]);
                } else {
                  state.selectedUngroupedTabIds.delete(visibleIds[i]);
                }
              }
              state.lastUngroupedCheckedId = ut.id;
              renderGroupsView();
              return;
            }
          }
          if (cb.checked) {
            state.selectedUngroupedTabIds.add(ut.id);
          } else {
            state.selectedUngroupedTabIds.delete(ut.id);
          }
          state.lastUngroupedCheckedId = ut.id;
          renderGroupsView();
        });
        row.appendChild(cb);
      }
      row.appendChild(img);
      row.appendChild(titleSpan);
      row.appendChild(domSpan);

      if (isFeedActive) {
        const hint = document.createElement("span");
        hint.className = "feed-move-hint";
        hint.textContent = "+ 收入";
        row.appendChild(hint);
      }

      return row;
    };

    for (const ut of ungroupedTabs) {
      poolList.appendChild(createUngroupedTabRow(ut));
    }

    frag.appendChild(poolList);
  }

  contentList.innerHTML = "";
  contentList.appendChild(frag);
  contentList.scrollTop = prevScroll;
  renderGroupSelectionBasket(ungroupedTabs);
}

function renderDedupeView() {
  const { groups, keepIds, dupeIds } = getDuplicateGroups(state.tabs);
  if (groups.length === 0) {
    state.dedupeMode = false;
    updateDedupeBar();
    renderAllView();
    return;
  }

  const terms = getSearchTerms();
  const frag = document.createDocumentFragment();
  let flatIdx = 0;

  for (const g of groups) {
    const card = document.createElement("div");
    card.className = "domain-group";

    const header = document.createElement("div");
    header.className = "domain-header";

    const left = document.createElement("div");
    left.className = "domain-left";

    const icon = document.createElement("img");
    icon.className = "tab-favicon";
    icon.src = g.favIconUrl || FALLBACK_ICON;
    icon.addEventListener("error", () => {
      icon.src = FALLBACK_ICON;
    });

    const name = document.createElement("span");
    name.className = "domain-name";
    name.textContent = g.title;
    name.title = g.url;

    const count = document.createElement("span");
    count.className = "domain-count";
    count.textContent = `保留 1 · 重复 ${g.dupeTabs.length}`;

    left.appendChild(icon);
    left.appendChild(name);
    left.appendChild(count);

    const actions = document.createElement("div");
    actions.className = "domain-actions";

    const cleanGroupBtn = document.createElement("button");
    cleanGroupBtn.className = "mini-action-btn danger";
    cleanGroupBtn.textContent = `清理 (${g.dupeTabs.length})`;
    cleanGroupBtn.addEventListener("click", async (e) => {
      e.stopPropagation();
      await closeTabsByIds(g.dupeTabs, `已清理「${g.title.slice(0, 14)}」的 ${g.dupeTabs.length} 个重复标签`);
    });

    actions.appendChild(cleanGroupBtn);
    header.appendChild(left);
    header.appendChild(actions);

    const itemsWrap = document.createElement("div");
    itemsWrap.className =
      state.settings.layoutMode === "list"
        ? "domain-items tab-grid is-list"
        : "domain-items tab-grid";

    for (const t of g.allTabs) {
      const role = keepIds.has(t.id) ? "keep" : dupeIds.has(t.id) ? "dupe" : null;
      const selected = flatIdx === state.selectedIndex;
      flatIdx++;
      itemsWrap.appendChild(createTabRow(t, selected, terms, role));
    }

    card.appendChild(header);
    card.appendChild(itemsWrap);
    frag.appendChild(card);
  }

  contentList.innerHTML = "";
  contentList.appendChild(frag);
}

function getVisibleTabRows() {
  if (state.view !== "tabs") return [];
  if (state.dedupeMode) {
    return Array.from(contentList.querySelectorAll(".tab-item"));
  }
  if (state.settings.groupBy && state.settings.groupBy !== "none") {
    return Array.from(contentList.querySelectorAll(".domain-group:not(.collapsed) .tab-item"));
  }
  return Array.from(contentList.querySelectorAll(".tab-item"));
}

function updateSelectionHighlight(newIndex) {
  const rows = getVisibleTabRows();
  if (rows.length === 0) return;
  const clamped = ((newIndex % rows.length) + rows.length) % rows.length;
  state.selectedIndex = clamped;
  rows.forEach((el, idx) => {
    const active = idx === clamped;
    el.classList.toggle("selected", active);
    el.setAttribute("aria-selected", active ? "true" : "false");
  });
  rows[clamped].scrollIntoView({ block: "nearest" });
}

async function restoreSnapshot(snap, inCurrentWindow = false) {
  const validTabs = (snap.tabs || []).filter((t) => t.url);
  if (validTabs.length === 0) return;

  let targetWindowId;
  const createdTabs = [];

  if (inCurrentWindow) {
    targetWindowId = state.currentWindowId;
    for (const t of validTabs) {
      const created = await chrome.tabs.create({
        windowId: targetWindowId,
        url: t.url,
        pinned: Boolean(t.pinned),
        active: false
      });
      createdTabs.push({ created, meta: t });
    }
  } else {
    const win = await chrome.windows.create({ url: validTabs[0].url });
    targetWindowId = win.id;
    const firstTab = win.tabs && win.tabs[0];
    if (firstTab) {
      if (validTabs[0].pinned) {
        await chrome.tabs.update(firstTab.id, { pinned: true });
      }
      createdTabs.push({ created: firstTab, meta: validTabs[0] });
    }
    for (let i = 1; i < validTabs.length; i++) {
      const t = validTabs[i];
      const created = await chrome.tabs.create({
        windowId: targetWindowId,
        url: t.url,
        pinned: Boolean(t.pinned),
        active: false
      });
      createdTabs.push({ created, meta: t });
    }
  }

  if (snap.groups && Object.keys(snap.groups).length > 0) {
    const byGroupKey = new Map();
    for (const item of createdTabs) {
      if (item.meta.groupKey && !item.meta.pinned) {
        if (!byGroupKey.has(item.meta.groupKey)) byGroupKey.set(item.meta.groupKey, []);
        byGroupKey.get(item.meta.groupKey).push(item.created.id);
      }
    }
    for (const [groupKey, tabIds] of byGroupKey.entries()) {
      const groupMeta = snap.groups[groupKey];
      if (!groupMeta || tabIds.length === 0) continue;
      try {
        const gid = await chrome.tabs.group({
          tabIds,
          createProperties: { windowId: targetWindowId }
        });
        await chrome.tabGroups.update(gid, {
          title: groupMeta.title || "",
          color: groupMeta.color || "blue",
          collapsed: Boolean(groupMeta.collapsed)
        });
      } catch {
        // Ignore if group update fails
      }
    }
  }

  setStatus(`已恢复工作区「${snap.name}」（${validTabs.length} 个标签）`);
}

function normalizeSnapshotTabOrder(snap) {
  const pinned = snap.tabs.filter((t) => t.pinned);
  const normal = snap.tabs.filter((t) => !t.pinned);
  snap.tabs = [...pinned, ...normal];
}

function openConfirmModal({ title, message, confirmLabel = "确认", onConfirm }) {
  const titleEl = document.getElementById("confirmDeleteTitle");
  const textEl = document.getElementById("confirmDeleteText");
  const btnEl = document.getElementById("confirmDeleteModalBtn");
  if (titleEl) titleEl.textContent = title || "确认操作";
  if (textEl) textEl.textContent = message || "确定要执行此操作吗？";
  if (btnEl) btnEl.textContent = confirmLabel;
  state.pendingConfirmAction = typeof onConfirm === "function" ? onConfirm : null;
  if (confirmDeleteModal) {
    confirmDeleteModal.classList.remove("hidden");
  }
}

function closeConfirmModal() {
  state.pendingDeleteSnapshotId = null;
  state.pendingConfirmAction = null;
  if (confirmDeleteModal) {
    confirmDeleteModal.classList.add("hidden");
  }
}

function openDeleteSnapshotModal(snap) {
  state.pendingDeleteSnapshotId = snap.id;
  openConfirmModal({
    title: "确认删除快照",
    message: `确定要删除快照「${snap.name}」（共 ${snap.tabs.length} 个标签）吗？删除后无法恢复。`,
    confirmLabel: "确认删除",
    onConfirm: async () => {
      const targetId = snap.id;
      state.snapshots = state.snapshots.filter((s) => s.id !== targetId);
      state.expandedSnapshots.delete(targetId);
      if (state.editingSnapshotId === targetId) state.editingSnapshotId = null;
      if (state.renamingSnapshotId === targetId) state.renamingSnapshotId = null;
      if (state.manualAddSnapshotId === targetId) state.manualAddSnapshotId = null;
      await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
      setStatus(`已删除工作区「${snap.name}」`);
      renderSnapshotsView();
    }
  });
}

function renderSnapshotsView() {
  if (state.snapshots.length === 0) {
    contentList.innerHTML =
      '<div class="empty-state">暂无工作区快照。<br/>在下方输入名称并点击“保存当前窗口”，即可暂存标签、固定状态与原生分组。</div>';
    return;
  }

  const prevListScroll = contentList.scrollTop;
  const prevItemScrolls = new Map();
  contentList.querySelectorAll(".snapshot-card[data-snap-id]").forEach((c) => {
    const itemsEl = c.querySelector(".snapshot-items");
    if (itemsEl) prevItemScrolls.set(c.dataset.snapId, itemsEl.scrollTop);
  });

  const frag = document.createDocumentFragment();
  for (const snap of state.snapshots) {
    const isEditing = state.editingSnapshotId === snap.id;
    const isRenaming = state.renamingSnapshotId === snap.id;
    const card = document.createElement("div");
    card.className = "snapshot-card";
    card.dataset.snapId = snap.id;

    const head = document.createElement("div");
    head.className = "snapshot-head";

    const topRow = document.createElement("div");
    topRow.className = "snapshot-top-row";

    const meta = document.createElement("div");
    meta.className = "snapshot-meta";

    if (isRenaming) {
      const input = document.createElement("input");
      input.type = "text";
      input.className = "snapshot-rename-input";
      input.maxLength = 15;
      input.value = snap.name.slice(0, 15);
      let handled = false;
      const commitRename = async () => {
        if (handled) return;
        handled = true;
        const nextName = input.value.trim().slice(0, 15);
        state.renamingSnapshotId = null;
        if (nextName && nextName !== snap.name) {
          snap.name = nextName;
          await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
          setStatus(`快照已重命名为「${nextName}」`);
        }
        renderSnapshotsView();
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commitRename();
        } else if (e.key === "Escape") {
          e.preventDefault();
          handled = true;
          state.renamingSnapshotId = null;
          renderSnapshotsView();
        }
      });
      input.addEventListener("blur", commitRename);
      meta.appendChild(input);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    } else {
      const h3 = document.createElement("h3");
      h3.textContent = snap.name;
      h3.title = "双击修改名称（最多15字）";
      h3.addEventListener("dblclick", () => {
        state.renamingSnapshotId = snap.id;
        renderSnapshotsView();
      });
      meta.appendChild(h3);
    }

    const p = document.createElement("p");
    const groupCount = snap.groups ? Object.keys(snap.groups).length : 0;
    p.textContent = `${snap.tabs.length} 个标签${groupCount ? ` · ${groupCount} 个分组` : ""} · ${new Date(
      snap.createdAt
    ).toLocaleString("zh-CN", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    })}`;
    meta.appendChild(p);

    const isExpanded = isEditing || state.expandedSnapshots.has(snap.id);
    const previewBtn = document.createElement("button");
    previewBtn.className = "mini-action-btn";
    previewBtn.textContent = isExpanded ? "收起明细" : "展开明细";
    previewBtn.disabled = isEditing;
    previewBtn.addEventListener("click", () => {
      if (state.expandedSnapshots.has(snap.id)) {
        state.expandedSnapshots.delete(snap.id);
      } else {
        state.expandedSnapshots.add(snap.id);
      }
      renderSnapshotsView();
    });

    topRow.appendChild(meta);
    topRow.appendChild(previewBtn);

    const actionsRow = document.createElement("div");
    actionsRow.className = "snapshot-actions-row";

    const leftActions = document.createElement("div");
    leftActions.className = "domain-actions";

    const restoreBtn = document.createElement("button");
    restoreBtn.className = "mini-action-btn primary-outline";
    restoreBtn.textContent = "新窗口打开";
    restoreBtn.disabled = snap.tabs.length === 0;
    restoreBtn.addEventListener("click", () => restoreSnapshot(snap, false));

    const appendBtn = document.createElement("button");
    appendBtn.className = "mini-action-btn";
    appendBtn.textContent = "追加到当前窗口";
    appendBtn.disabled = snap.tabs.length === 0;
    appendBtn.addEventListener("click", () => restoreSnapshot(snap, true));

    leftActions.appendChild(restoreBtn);
    leftActions.appendChild(appendBtn);

    const rightActions = document.createElement("div");
    rightActions.className = "domain-actions";

    const editBtn = document.createElement("button");
    editBtn.className = `mini-action-btn snapshot-edit-btn${isEditing ? " primary-outline" : ""}`;
    editBtn.textContent = isEditing ? "完成" : "编辑";
    editBtn.addEventListener("click", () => {
      if (isEditing) {
        state.editingSnapshotId = null;
        state.manualAddSnapshotId = null;
        setStatus(`已保存快照「${snap.name}」`);
      } else {
        state.editingSnapshotId = snap.id;
        state.manualAddSnapshotId = null;
        state.expandedSnapshots.add(snap.id);
      }
      renderSnapshotsView();
    });

    const delBtn = document.createElement("button");
    delBtn.className = "mini-action-btn danger";
    delBtn.textContent = "删除";
    delBtn.addEventListener("click", () => openDeleteSnapshotModal(snap));

    rightActions.appendChild(editBtn);
    rightActions.appendChild(delBtn);

    actionsRow.appendChild(leftActions);
    actionsRow.appendChild(rightActions);

    head.appendChild(topRow);
    head.appendChild(actionsRow);
    card.appendChild(head);

    if (isExpanded) {
      const itemsWrap = document.createElement("div");
      itemsWrap.className = "snapshot-items";

      if (isEditing) {
        normalizeSnapshotTabOrder(snap);
        if (snap.tabs.length === 0) {
          const emptyHint = document.createElement("div");
          emptyHint.className = "snapshot-edit-empty";
          emptyHint.textContent = "当前快照暂无标签，可通过下方按钮添加";
          itemsWrap.appendChild(emptyHint);
        } else {
          let dragSrcIdx = null;
          snap.tabs.forEach((t, idx) => {
            if (idx > 0 && snap.tabs[idx - 1].pinned && !t.pinned) {
              const divider = document.createElement("div");
              divider.className = "snapshot-zone-divider";
              divider.title = "固定区与普通区分隔线";
              itemsWrap.appendChild(divider);
            }

            const row = document.createElement("div");
            row.className = `snapshot-edit-row${t.pinned ? " is-pinned-row" : ""}`;
            row.draggable = true;

            row.addEventListener("dragstart", (e) => {
              dragSrcIdx = idx;
              row.classList.add("is-dragging");
              itemsWrap.classList.add(t.pinned ? "dragging-pinned" : "dragging-normal");
              if (e.dataTransfer) {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", String(idx));
              }
            });
            row.addEventListener("dragend", () => {
              dragSrcIdx = null;
              row.classList.remove("is-dragging");
              itemsWrap.classList.remove("dragging-pinned", "dragging-normal");
              itemsWrap.querySelectorAll(".snapshot-edit-row").forEach((el) => {
                el.classList.remove("drag-over-top", "drag-over-bottom");
              });
            });
            row.addEventListener("dragover", (e) => {
              if (dragSrcIdx === null || dragSrcIdx === idx) return;
              const srcTab = snap.tabs[dragSrcIdx];
              if (!srcTab || Boolean(srcTab.pinned) !== Boolean(t.pinned)) {
                return;
              }
              e.preventDefault();
              const rect = row.getBoundingClientRect();
              const placeAfter = e.clientY >= rect.top + rect.height / 2;
              row.classList.toggle("drag-over-top", !placeAfter);
              row.classList.toggle("drag-over-bottom", placeAfter);
            });
            row.addEventListener("dragleave", () => {
              row.classList.remove("drag-over-top", "drag-over-bottom");
            });
            row.addEventListener("drop", async (e) => {
              row.classList.remove("drag-over-top", "drag-over-bottom");
              if (dragSrcIdx === null || dragSrcIdx === idx) return;
              const srcTab = snap.tabs[dragSrcIdx];
              if (!srcTab || Boolean(srcTab.pinned) !== Boolean(t.pinned)) {
                return;
              }
              e.preventDefault();
              const rect = row.getBoundingClientRect();
              const placeAfter = e.clientY >= rect.top + rect.height / 2;

              let insertIdx = placeAfter ? idx + 1 : idx;
              const [moved] = snap.tabs.splice(dragSrcIdx, 1);
              if (dragSrcIdx < insertIdx) insertIdx--;
              snap.tabs.splice(insertIdx, 0, moved);
              normalizeSnapshotTabOrder(snap);
              dragSrcIdx = null;

              await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
              renderSnapshotsView();
            });

            const handle = document.createElement("span");
            handle.className = "snapshot-drag-handle";
            handle.textContent = "⋮⋮";
            handle.title = "拖动调整同区顺序";

            const titleSpan = document.createElement("span");
            titleSpan.className = "snapshot-edit-title";
            titleSpan.textContent = t.title || t.url;
            titleSpan.title = t.url;

            const itemActions = document.createElement("div");
            itemActions.className = "snapshot-item-actions";

            const pinBtn = document.createElement("button");
            pinBtn.type = "button";
            pinBtn.className = `snapshot-pin-btn${t.pinned ? " is-pinned" : ""}`;
            pinBtn.textContent = t.pinned ? "已固定" : "固定";
            pinBtn.title = t.pinned ? "取消固定" : "恢复时固定此标签";
            pinBtn.addEventListener("click", async () => {
              t.pinned = !t.pinned;
              normalizeSnapshotTabOrder(snap);
              await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
              renderSnapshotsView();
            });

            const removeBtn = document.createElement("button");
            removeBtn.type = "button";
            removeBtn.className = "snapshot-remove-btn";
            removeBtn.textContent = "×";
            removeBtn.title = "从快照中移除";
            removeBtn.addEventListener("click", async () => {
              snap.tabs.splice(idx, 1);
              await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
              renderSnapshotsView();
            });

            itemActions.appendChild(pinBtn);
            itemActions.appendChild(removeBtn);

            row.appendChild(handle);
            row.appendChild(titleSpan);
            row.appendChild(itemActions);
            itemsWrap.appendChild(row);
          });
        }

        const addBar = document.createElement("div");
        addBar.className = "snapshot-add-bar";

        const addCurrentBtn = document.createElement("button");
        addCurrentBtn.type = "button";
        addCurrentBtn.className = "mini-action-btn primary-outline";
        addCurrentBtn.textContent = "+ 加入当前网页";
        addCurrentBtn.addEventListener("click", async () => {
          const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (!activeTab || !activeTab.url || activeTab.url.startsWith("chrome://")) {
            setStatus("当前标签页不支持添加到快照");
            return;
          }
          const exists = snap.tabs.some((item) => item.url === activeTab.url);
          if (exists) {
            setStatus("我已经在啦，不要重复添加喔～");
            return;
          }
          snap.tabs.push({
            title: activeTab.title || activeTab.url,
            url: activeTab.url,
            pinned: Boolean(activeTab.pinned),
            groupKey: null
          });
          normalizeSnapshotTabOrder(snap);
          await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
          setStatus(`已将「${(activeTab.title || activeTab.url).slice(0, 18)}」加入快照`);
          renderSnapshotsView();
        });

        const toggleManualBtn = document.createElement("button");
        toggleManualBtn.type = "button";
        toggleManualBtn.className = "mini-action-btn";
        toggleManualBtn.textContent =
          state.manualAddSnapshotId === snap.id ? "收起手动添加" : "+ 手动添加网址";
        toggleManualBtn.addEventListener("click", () => {
          state.manualAddSnapshotId = state.manualAddSnapshotId === snap.id ? null : snap.id;
          renderSnapshotsView();
        });

        addBar.appendChild(addCurrentBtn);
        addBar.appendChild(toggleManualBtn);
        itemsWrap.appendChild(addBar);

        if (state.manualAddSnapshotId === snap.id) {
          const form = document.createElement("div");
          form.className = "snapshot-manual-form";

          const urlInput = document.createElement("input");
          urlInput.type = "text";
          urlInput.placeholder = "输入网址（如：https://github.com）";

          const nameInput = document.createElement("input");
          nameInput.type = "text";
          nameInput.placeholder = "网页标题（可选，留空自动使用域名）";

          const formActions = document.createElement("div");
          formActions.className = "snapshot-manual-actions";

          const cancelAddBtn = document.createElement("button");
          cancelAddBtn.type = "button";
          cancelAddBtn.className = "mini-action-btn";
          cancelAddBtn.textContent = "取消";
          cancelAddBtn.addEventListener("click", () => {
            state.manualAddSnapshotId = null;
            renderSnapshotsView();
          });

          const confirmAddBtn = document.createElement("button");
          confirmAddBtn.type = "button";
          confirmAddBtn.className = "mini-action-btn primary-outline";
          confirmAddBtn.textContent = "添加";
          const doManualAdd = async () => {
            let rawUrl = urlInput.value.trim();
            if (!rawUrl) {
              urlInput.focus();
              return;
            }
            if (!/^https?:\/\//i.test(rawUrl)) {
              rawUrl = `https://${rawUrl}`;
            }
            let parsed;
            try {
              parsed = new URL(rawUrl);
            } catch {
              setStatus("请输入有效的网址");
              urlInput.focus();
              return;
            }
            if (snap.tabs.some((item) => item.url === parsed.toString())) {
              setStatus("我已经在啦，不要重复添加喔～");
              return;
            }
            const customTitle = nameInput.value.trim() || parsed.hostname.replace(/^www\./, "");
            snap.tabs.push({
              title: customTitle,
              url: parsed.toString(),
              pinned: false,
              groupKey: null
            });
            state.manualAddSnapshotId = null;
            await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
            setStatus(`已添加「${customTitle}」到快照`);
            renderSnapshotsView();
          };
          confirmAddBtn.addEventListener("click", doManualAdd);
          urlInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              doManualAdd();
            }
          });
          nameInput.addEventListener("keydown", (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              doManualAdd();
            }
          });

          formActions.appendChild(cancelAddBtn);
          formActions.appendChild(confirmAddBtn);
          form.appendChild(urlInput);
          form.appendChild(nameInput);
          form.appendChild(formActions);
          itemsWrap.appendChild(form);
          requestAnimationFrame(() => urlInput.focus());
        }
      } else {
        for (const t of snap.tabs) {
          const btn = document.createElement("button");
          btn.className = "snapshot-tab-link";
          btn.title = t.url;

          const titleSpan = document.createElement("span");
          titleSpan.className = "snapshot-tab-title";
          titleSpan.textContent = t.title || t.url;
          btn.appendChild(titleSpan);

          if (t.pinned) {
            const badge = document.createElement("span");
            badge.className = "snapshot-tab-badge";
            badge.textContent = "固定";
            btn.appendChild(badge);
          } else if (t.groupKey && snap.groups && snap.groups[t.groupKey]) {
            const badge = document.createElement("span");
            badge.className = "snapshot-tab-badge";
            badge.textContent = snap.groups[t.groupKey].title || "分组";
            btn.appendChild(badge);
          }

          btn.addEventListener("click", async () => {
            await chrome.tabs.create({ url: t.url, active: true });
          });
          itemsWrap.appendChild(btn);
        }
      }
      card.appendChild(itemsWrap);
    }

    frag.appendChild(card);
  }

  contentList.innerHTML = "";
  contentList.appendChild(frag);
  contentList.scrollTop = prevListScroll;
  contentList.querySelectorAll(".snapshot-card[data-snap-id]").forEach((c) => {
    const savedScroll = prevItemScrolls.get(c.dataset.snapId);
    if (savedScroll !== undefined) {
      const itemsEl = c.querySelector(".snapshot-items");
      if (itemsEl) itemsEl.scrollTop = savedScroll;
    }
  });
}

function renderOverviewView() {
  const tabs = state.tabs;
  if (tabs.length === 0) {
    contentList.innerHTML = '<div class="empty-state">当前没有打开的标签页</div>';
    return;
  }

  const total = tabs.length;
  const dupeIds = getDuplicateIds(tabs);
  const dupeCount = dupeIds.length;
  const discardedCount = tabs.filter((t) => t.discarded).length;
  const pinnedCount = tabs.filter((t) => t.pinned).length;
  const activeCount = Math.max(0, total - discardedCount - dupeCount);

  const wrap = document.createElement("div");
  wrap.className = "overview-wrap";

  // Card 1: Health Donut Chart
  const healthCard = document.createElement("div");
  healthCard.className = "viz-card";

  const hHeader = document.createElement("div");
  hHeader.className = "viz-card-header";
  const hTitle = document.createElement("span");
  hTitle.className = "viz-card-title";
  hTitle.textContent = "标签健康度";
  const hSub = document.createElement("span");
  hSub.className = "viz-card-sub";
  const memSavedPct = Math.round((discardedCount / total) * 100);
  hSub.textContent = `已休眠省内存 ${memSavedPct}%`;
  hHeader.appendChild(hTitle);
  hHeader.appendChild(hSub);

  const donutLayout = document.createElement("div");
  donutLayout.className = "donut-layout";

  const svgWrap = document.createElement("div");
  svgWrap.className = "donut-svg-wrap";

  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("width", "96");
  svg.setAttribute("height", "96");

  const r = 38;
  const circ = 2 * Math.PI * r;
  const segments = [
    { val: activeCount, color: "var(--accent)" },
    { val: discardedCount, color: "#64748b" },
    { val: dupeCount, color: "var(--warn)" }
  ];

  let offset = 0;
  for (const seg of segments) {
    if (seg.val <= 0) continue;
    const circle = document.createElementNS(svgNS, "circle");
    const len = (seg.val / total) * circ;
    circle.setAttribute("cx", "50");
    circle.setAttribute("cy", "50");
    circle.setAttribute("r", String(r));
    circle.setAttribute("fill", "none");
    circle.setAttribute("stroke", seg.color);
    circle.setAttribute("stroke-width", "12");
    circle.setAttribute("stroke-dasharray", `${len} ${circ - len}`);
    circle.setAttribute("stroke-dashoffset", String(-offset));
    circle.setAttribute("transform", "rotate(-90 50 50)");
    svg.appendChild(circle);
    offset += len;
  }

  const centerDiv = document.createElement("div");
  centerDiv.className = "donut-center";
  centerDiv.innerHTML = `<span class="donut-total">${total}</span><span class="donut-label">总标签</span>`;

  svgWrap.appendChild(svg);
  svgWrap.appendChild(centerDiv);

  const legend = document.createElement("div");
  legend.className = "donut-legend";
  const legendItems = [
    { label: "活跃标签", val: activeCount, color: "var(--accent)" },
    { label: "已休眠", val: discardedCount, color: "#64748b" },
    { label: "可去重", val: dupeCount, color: "var(--warn)" },
    { label: "已固定", val: pinnedCount, color: "#3b82f6" }
  ];
  for (const item of legendItems) {
    const row = document.createElement("div");
    row.className = "legend-row";
    row.innerHTML = `<span class="legend-left"><span class="legend-dot" style="background:${item.color}"></span>${item.label}</span><span class="legend-val">${item.val}</span>`;
    legend.appendChild(row);
  }

  donutLayout.appendChild(svgWrap);
  donutLayout.appendChild(legend);

  const vizActions = document.createElement("div");
  vizActions.className = "viz-actions";

  const sleepBtn = document.createElement("button");
  sleepBtn.className = "mini-action-btn primary-outline";
  sleepBtn.textContent = "一键休眠后台";
  sleepBtn.addEventListener("click", () => document.getElementById("discardBtn").click());

  const cleanDupeBtn = document.createElement("button");
  cleanDupeBtn.className = "mini-action-btn";
  cleanDupeBtn.textContent = dupeCount > 0 ? `清理 ${dupeCount} 个重复` : "暂无重复";
  cleanDupeBtn.disabled = dupeCount === 0;
  cleanDupeBtn.addEventListener("click", () => document.getElementById("dedupeBtn").click());

  vizActions.appendChild(sleepBtn);
  vizActions.appendChild(cleanDupeBtn);

  healthCard.appendChild(hHeader);
  healthCard.appendChild(donutLayout);
  healthCard.appendChild(vizActions);
  wrap.appendChild(healthCard);

  // Card 2: Top 6 Domains Bar Chart
  const domainCounts = new Map();
  for (const t of tabs) {
    const d = getDomain(t.url);
    domainCounts.set(d, (domainCounts.get(d) || 0) + 1);
  }
  const topDomains = [...domainCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const maxDomainCount = topDomains[0] ? topDomains[0][1] : 1;

  const domainCard = document.createElement("div");
  domainCard.className = "viz-card";
  domainCard.innerHTML = `<div class="viz-card-header"><span class="viz-card-title">Top 域名占用</span><span class="viz-card-sub">点击条形直接筛选</span></div>`;

  const domainList = document.createElement("div");
  domainList.className = "bar-list";
  for (const [domain, count] of topDomains) {
    const row = document.createElement("div");
    row.className = "bar-row";
    row.title = `点击筛选「${domain}」`;

    const label = document.createElement("span");
    label.className = "bar-label";
    label.textContent = domain;

    const track = document.createElement("div");
    track.className = "bar-track";
    const fill = document.createElement("div");
    fill.className = "bar-fill";
    fill.style.width = `${(count / maxDomainCount) * 100}%`;
    track.appendChild(fill);

    const cnt = document.createElement("span");
    cnt.className = "bar-count";
    cnt.textContent = String(count);

    row.appendChild(label);
    row.appendChild(track);
    row.appendChild(cnt);
    row.addEventListener("click", () => {
      state.selectedDomains = new Set([domain]);
      updateDomainFilterUI();
      searchInput.value = "";
      state.query = "";
      updateClearButtonState();
      switchView("tabs");
      applyFilter();
    });
    domainList.appendChild(row);
  }
  domainCard.appendChild(domainList);
  wrap.appendChild(domainCard);

  // Card 3: Tab Age Distribution
  const now = Date.now();
  const dayMs = 24 * 3600 * 1000;
  let fresh = 0;
  let mid = 0;
  const oldTabs = [];

  for (const t of tabs) {
    const age = t.lastAccessed ? now - t.lastAccessed : 0;
    if (age < dayMs) {
      fresh++;
    } else if (age < 3 * dayMs) {
      mid++;
    } else {
      if (!t.active && !t.pinned && !t.audible) {
        oldTabs.push(t);
      } else {
        mid++;
      }
    }
  }
  const maxAge = Math.max(fresh, mid, oldTabs.length, 1);

  const ageCard = document.createElement("div");
  ageCard.className = "viz-card";
  ageCard.innerHTML = `<div class="viz-card-header"><span class="viz-card-title">标签“年龄”分布</span><span class="viz-card-sub">按最后访问时间</span></div>`;

  const ageList = document.createElement("div");
  ageList.className = "bar-list";

  const ageBuckets = [
    { label: "24 小时内", count: fresh, cls: "", action: null },
    { label: "1 - 3 天未用", count: mid, cls: "age-mid", action: null },
    {
      label: "3 天以上未用",
      count: oldTabs.length,
      cls: "age-old",
      action: oldTabs.length > 0 ? () => closeTabsByIds(oldTabs, `已清理 ${oldTabs.length} 个超过 3 天未用标签`) : null
    }
  ];

  for (const b of ageBuckets) {
    const rowWrap = document.createElement("div");
    rowWrap.className = "age-row-wrap";

    const row = document.createElement("div");
    row.className = "bar-row";
    row.style.cursor = "default";

    const label = document.createElement("span");
    label.className = "bar-label";
    label.textContent = b.label;

    const track = document.createElement("div");
    track.className = "bar-track";
    const fill = document.createElement("div");
    fill.className = `bar-fill ${b.cls}`;
    fill.style.width = `${(b.count / maxAge) * 100}%`;
    track.appendChild(fill);

    const cnt = document.createElement("span");
    cnt.className = "bar-count";
    cnt.textContent = String(b.count);

    row.appendChild(label);
    row.appendChild(track);
    row.appendChild(cnt);
    rowWrap.appendChild(row);

    if (b.action) {
      const cleanBtn = document.createElement("button");
      cleanBtn.className = "mini-action-btn danger";
      cleanBtn.textContent = "清理";
      cleanBtn.addEventListener("click", b.action);
      rowWrap.appendChild(cleanBtn);
    }

    ageList.appendChild(rowWrap);
  }

  ageCard.appendChild(ageList);
  wrap.appendChild(ageCard);

  contentList.innerHTML = "";
  contentList.appendChild(wrap);
}

function syncLayoutButtons() {
  const mode = state.settings.layoutMode === "list" ? "list" : "card";
  document.querySelectorAll(".layout-btn").forEach((btn) => {
    const active = btn.dataset.layout === mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

function syncGroupButtons() {
  const sel = document.getElementById("groupSelect");
  if (sel) sel.value = state.settings.groupBy || "none";
}

function closeDomainPopover() {
  const popover = document.getElementById("domainPopover");
  const btn = document.getElementById("domainFilterBtn");
  const box = document.getElementById("omniFilterBox");
  if (popover) popover.classList.add("hidden");
  if (box) box.classList.remove("is-open");
  if (btn) btn.setAttribute("aria-expanded", "false");
  state.expandedPopoverDomains.clear();
}

function updateClearButtonState() {
  const hasAny = Boolean(state.query.trim()) || state.selectedDomains.size > 0;
  clearSearchBtn.classList.toggle("hidden", !hasAny);
}

function updateDomainFilterUI() {
  const chipsEl = document.getElementById("selectedSiteChips");
  const searchIconEl = document.getElementById("omniSearchIcon");
  updateClearButtonState();
  if (!chipsEl || !searchIconEl) return;

  const selected = [...state.selectedDomains];
  if (selected.length === 0) {
    chipsEl.innerHTML = "";
    chipsEl.classList.add("hidden");
    searchIconEl.classList.remove("hidden");
    searchInput.placeholder = "搜索标签或筛选网站...";
    return;
  }

  searchIconEl.classList.add("hidden");
  chipsEl.classList.remove("hidden");
  searchInput.placeholder = "继续搜索...";

  const maxVisible = 3;
  const visible = selected.slice(0, maxVisible);
  const frag = document.createDocumentFragment();

  for (const domain of visible) {
    const chip = document.createElement("span");
    chip.className = "site-icon-chip";
    chip.title = domain;

    const tabWithIcon = state.tabs.find(
      (t) => getDomain(t.url) === domain && t.favIconUrl && t.favIconUrl.startsWith("http")
    );
    const img = document.createElement("img");
    img.src = tabWithIcon ? tabWithIcon.favIconUrl : FALLBACK_ICON;
    img.addEventListener("error", () => {
      img.src = FALLBACK_ICON;
    });

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "site-chip-close";
    closeBtn.textContent = "×";
    closeBtn.title = `移除 ${domain}`;
    closeBtn.setAttribute("aria-label", `移除 ${domain}`);
    closeBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.selectedDomains.delete(domain);
      updateDomainFilterUI();
      if (!document.getElementById("domainPopover").classList.contains("hidden")) {
        renderDomainPopover();
      }
      state.selectedIndex = 0;
      applyFilter();
    });

    chip.addEventListener("click", (e) => {
      e.stopPropagation();
      openDomainPopover(domain);
    });

    chip.appendChild(img);
    chip.appendChild(closeBtn);
    frag.appendChild(chip);
  }

  if (selected.length > maxVisible) {
    const more = document.createElement("span");
    more.className = "site-more-pill";
    more.textContent = `+${selected.length - maxVisible}`;
    more.title = `点击查看全部已选网站（另含 ${selected.slice(maxVisible).join(", ")}）`;
    more.addEventListener("click", (e) => {
      e.stopPropagation();
      openDomainPopover();
    });
    frag.appendChild(more);
  }

  chipsEl.innerHTML = "";
  chipsEl.appendChild(frag);
}

function updatePopoverMatchCount() {
  const el = document.getElementById("popoverMatchCount");
  if (!el) return;
  if (state.selectedDomains.size === 0) {
    el.textContent = `共 ${state.tabs.length} 个标签`;
  } else {
    const matched = state.tabs.filter((t) => state.selectedDomains.has(getDomain(t.url))).length;
    el.textContent = `已筛 ${matched} 个标签`;
  }
}

function getMatchedDomainEntries() {
  const domainMap = new Map();
  for (const t of state.tabs) {
    const d = getDomain(t.url);
    if (!domainMap.has(d)) {
      domainMap.set(d, { tabs: [], favIconUrl: null });
    }
    const entry = domainMap.get(d);
    entry.tabs.push(t);
    if (!entry.favIconUrl && t.favIconUrl && t.favIconUrl.startsWith("http")) {
      entry.favIconUrl = t.favIconUrl;
    }
  }

  const q = state.query.trim().toLowerCase();
  const terms = q ? q.split(/\s+/) : [];

  return [...domainMap.entries()]
    .filter(([domain, info]) => {
      if (terms.length === 0) return true;
      const hay = `${domain} ${info.tabs.map((t) => `${t.title || ""} ${t.url || ""}`).join(" ")}`.toLowerCase();
      return terms.every((term) => hay.includes(term));
    })
    .sort((a, b) => {
      const aChecked = state.selectedDomains.has(a[0]) ? 1 : 0;
      const bChecked = state.selectedDomains.has(b[0]) ? 1 : 0;
      if (aChecked !== bChecked) return bChecked - aChecked;
      return b[1].tabs.length - a[1].tabs.length;
    });
}

function renderDomainPopover() {
  const listEl = document.getElementById("popoverDomainList");
  const clearBtn = document.getElementById("clearDomainFilterBtn");
  const selectAllBtn = document.getElementById("selectAllMatchedDomainsBtn");
  if (!listEl) return;

  if (clearBtn) {
    clearBtn.disabled = state.selectedDomains.size === 0;
  }
  updatePopoverMatchCount();

  const sorted = getMatchedDomainEntries();
  if (selectAllBtn) {
    selectAllBtn.disabled = sorted.length === 0;
  }

  if (sorted.length === 0) {
    listEl.innerHTML = '<div class="popover-empty">没有匹配的网站或标签</div>';
    return;
  }

  const frag = document.createDocumentFragment();
  for (const [domain, info] of sorted) {
    const isChecked = state.selectedDomains.has(domain);
    const isExpanded = state.expandedPopoverDomains.has(domain);
    const groupWrap = document.createElement("div");
    groupWrap.className = "popover-domain-group";
    groupWrap.dataset.popoverDomain = domain;

    const item = document.createElement("label");
    item.className = `popover-domain-item${isChecked ? " is-checked" : ""}`;

    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.checked = isChecked;
    cb.addEventListener("change", () => {
      if (cb.checked) {
        state.selectedDomains.add(domain);
      } else {
        state.selectedDomains.delete(domain);
      }
      item.classList.toggle("is-checked", cb.checked);
      if (clearBtn) clearBtn.disabled = state.selectedDomains.size === 0;
      updateDomainFilterUI();
      updatePopoverMatchCount();
      state.selectedIndex = 0;
      applyFilter();
    });

    const icon = document.createElement("img");
    icon.className = "tab-favicon";
    icon.src = info.favIconUrl || FALLBACK_ICON;
    icon.addEventListener("error", () => {
      icon.src = FALLBACK_ICON;
    });

    const infoCol = document.createElement("div");
    infoCol.className = "popover-domain-info";

    const name = document.createElement("span");
    name.className = "popover-domain-name";
    name.textContent = domain;

    const preview = document.createElement("span");
    preview.className = "popover-domain-preview";
    const sortedByRecent = [...info.tabs].sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
    const firstTitle = sortedByRecent[0] ? sortedByRecent[0].title || "无标题标签页" : "";
    preview.textContent =
      info.tabs.length > 1 ? `${firstTitle} 等 ${info.tabs.length} 个` : firstTitle;

    infoCol.appendChild(name);
    infoCol.appendChild(preview);

    const right = document.createElement("div");
    right.className = "popover-domain-right";

    const cnt = document.createElement("span");
    cnt.className = "popover-domain-count";
    cnt.textContent = String(info.tabs.length);

    const expandBtn = document.createElement("button");
    expandBtn.type = "button";
    expandBtn.className = `popover-expand-btn${isExpanded ? " expanded" : ""}`;
    expandBtn.title = isExpanded ? "收起标签明细" : "展开查看具体标签";
    expandBtn.innerHTML =
      '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4"><polyline points="9 6 15 12 9 18"/></svg>';
    expandBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (state.expandedPopoverDomains.has(domain)) {
        state.expandedPopoverDomains.delete(domain);
      } else {
        state.expandedPopoverDomains.add(domain);
      }
      renderDomainPopover();
    });

    right.appendChild(cnt);
    right.appendChild(expandBtn);

    item.appendChild(cb);
    item.appendChild(icon);
    item.appendChild(infoCol);
    item.appendChild(right);
    groupWrap.appendChild(item);

    if (isExpanded) {
      const subWrap = document.createElement("div");
      subWrap.className = "popover-subtabs";
      for (const t of sortedByRecent) {
        const subBtn = document.createElement("button");
        subBtn.type = "button";
        subBtn.className = "popover-subtab-btn";
        subBtn.textContent = t.title || t.url || "无标题标签页";
        subBtn.title = t.url || "";
        subBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          switchToTab(t);
        });
        subWrap.appendChild(subBtn);
      }
      groupWrap.appendChild(subWrap);
    }

    frag.appendChild(groupWrap);
  }

  listEl.innerHTML = "";
  listEl.appendChild(frag);
}

function render() {
  const isTabsView = state.view === "tabs";
  const tabViewControls = document.getElementById("tabViewControls");
  if (tabViewControls) tabViewControls.classList.toggle("hidden", !isTabsView);
  if (groupsToolbar) groupsToolbar.classList.toggle("hidden", state.view !== "groups");
  if (groupsDockWrap) groupsDockWrap.classList.toggle("hidden", state.view !== "groups" || state.flashSortMode);
  if (groupsFlashBtn) groupsFlashBtn.classList.toggle("active", state.flashSortMode);
  if (state.view !== "groups" || state.flashSortMode) {
    if (groupSelectionBasket) {
      groupSelectionBasket.classList.add("hidden");
      groupSelectionBasket.classList.remove("has-stack");
    }
    contentList.classList.remove("has-selection-basket");
    state.basketPreviewOpen = false;
  }
  if (!isTabsView) closeDomainPopover();
  snapshotBar.classList.toggle("hidden", state.view !== "snapshots");
  if (!isTabsView) {
    if (dedupeBar) dedupeBar.classList.add("hidden");
    staleBar.classList.add("hidden");
    batchBar.classList.add("hidden");
  } else {
    if (dedupeBar) dedupeBar.classList.toggle("hidden", !state.dedupeMode);
    staleBar.classList.toggle("hidden", !state.staleMode);
    batchBar.classList.toggle("hidden", !state.multiSelect);
  }

  if (state.view === "tabs") {
    if (state.dedupeMode) {
      renderDedupeView();
    } else if (state.settings.groupBy && state.settings.groupBy !== "none") {
      renderGroupedView();
    } else {
      renderAllView();
    }
  } else if (state.view === "groups") {
    renderGroupsView();
  } else if (state.view === "overview") {
    renderOverviewView();
  } else {
    renderSnapshotsView();
  }
}

async function switchView(viewName) {
  state.view = viewName;
  state.selectedIndex = 0;
  document.querySelectorAll(".toolbar .view-tab").forEach((b) => {
    const active = b.dataset.view === viewName;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", active ? "true" : "false");
  });
  if (viewName === "snapshots") {
    await loadSnapshots();
  }
  render();
}

// Event Listeners
searchInput.addEventListener("input", () => {
  state.query = searchInput.value;
  updateClearButtonState();
  if (state.view !== "tabs") {
    switchView("tabs");
    return;
  }
  state.selectedIndex = 0;
  applyFilter();
  if (!document.getElementById("domainPopover").classList.contains("hidden")) {
    renderDomainPopover();
  }
});

clearSearchBtn.addEventListener("click", () => {
  searchInput.value = "";
  state.query = "";
  state.selectedDomains.clear();
  updateDomainFilterUI();
  if (!document.getElementById("domainPopover").classList.contains("hidden")) {
    renderDomainPopover();
  }
  state.selectedIndex = 0;
  applyFilter();
  searchInput.focus();
});

sortSelect.addEventListener("change", () => {
  state.sortBy = sortSelect.value;
  state.selectedIndex = 0;
  applyFilter();
});

document.addEventListener("keydown", (e) => {
  if (!settingsModal.classList.contains("hidden")) {
    if (e.key === "Escape") closeSettings();
    return;
  }

  if (snapshotModal && !snapshotModal.classList.contains("hidden")) {
    if (e.key === "Escape") snapshotModal.classList.add("hidden");
    return;
  }

  if (groupModal && !groupModal.classList.contains("hidden")) {
    if (e.key === "Escape") groupModal.classList.add("hidden");
    return;
  }

  if (confirmDeleteModal && !confirmDeleteModal.classList.contains("hidden")) {
    if (e.key === "Escape") closeConfirmModal();
    return;
  }

  const popover = document.getElementById("domainPopover");
  if (popover && !popover.classList.contains("hidden") && e.key === "Escape") {
    e.preventDefault();
    closeDomainPopover();
    return;
  }

  if (state.renamingSnapshotId !== null || state.editingNativeGroupId !== null) return;

  if (e.key === "Escape" && state.basketPreviewOpen) {
    e.preventDefault();
    state.basketPreviewOpen = false;
    renderGroupsView();
    return;
  }

  if (e.key === "Escape" && state.addingToGroupId !== null) {
    e.preventDefault();
    state.addingToGroupId = null;
    state.addingToGroupSearch = "";
    state.addingToGroupSelected.clear();
    renderGroupsView();
    return;
  }

  if (e.key === "Escape" && state.dedupeMode) {
    e.preventDefault();
    state.dedupeMode = false;
    updateDedupeBar();
    render();
    return;
  }

  if (e.key === "Escape" && (state.query || state.selectedDomains.size > 0)) {
    e.preventDefault();
    searchInput.value = "";
    state.query = "";
    state.selectedDomains.clear();
    updateDomainFilterUI();
    applyFilter();
    return;
  }

  if ((e.metaKey || e.ctrlKey) && ["1", "2", "3", "4"].includes(e.key)) {
    e.preventDefault();
    const views = ["tabs", "groups", "overview", "snapshots"];
    switchView(views[Number(e.key) - 1]);
    return;
  }

  if (state.view === "groups" && state.flashSortMode) {
    if (document.activeElement && (document.activeElement.tagName === "INPUT" || document.activeElement.tagName === "TEXTAREA")) {
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      state.flashSortMode = false;
      state.flashCreatingGroup = false;
      render();
      return;
    }
    const curWinTabs = state.tabs.filter((t) => t.windowId === state.currentWindowId);
    const ungroupedTabs = curWinTabs.filter((t) => (!t.groupId || t.groupId === -1) && !t.pinned);
    const queue = getFlashQueue(ungroupedTabs);
    if (queue.length === 0) return;
    const currentTab = queue[0];
    if (/^[1-9]$/.test(e.key)) {
      const groupIds = [];
      for (const t of curWinTabs) {
        if (t.groupId && t.groupId !== -1 && !groupIds.includes(t.groupId)) {
          groupIds.push(t.groupId);
        }
      }
      const targetGid = groupIds[Number(e.key) - 1];
      if (targetGid !== undefined) {
        e.preventDefault();
        const gInfo = state.tabGroupColorMap.get(targetGid);
        chrome.tabs.group({ tabIds: [currentTab.id], groupId: targetGid }).then(async () => {
          state.activeGroupId = targetGid;
          setStatus(`已归入「${(gInfo && gInfo.title) || "未命名分组"}」`);
          await loadTabs();
        });
      }
      return;
    }
    if (e.key === " ") {
      e.preventDefault();
      state.flashSkippedIds.add(currentTab.id);
      render();
      return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      closeTabsByIds([currentTab], `已关闭「${(currentTab.title || "标签页").slice(0, 14)}」`);
      return;
    }
    return;
  }

  if (state.view !== "tabs") return;
  const rows = getVisibleTabRows();
  if (rows.length === 0) return;

  if (e.key === "ArrowDown") {
    e.preventDefault();
    updateSelectionHighlight(state.selectedIndex + 1);
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    updateSelectionHighlight(state.selectedIndex - 1);
  } else if (e.key === "Enter" && document.activeElement !== snapshotNameInput) {
    e.preventDefault();
    const targetRow = rows[state.selectedIndex];
    const tabId = targetRow ? Number(targetRow.dataset.tabId) : null;
    const target = state.tabs.find((t) => t.id === tabId);
    if (target) switchToTab(target);
  } else if (
    (e.key === "Backspace" && e.altKey) ||
    ((e.key === "Delete" || e.key === "Backspace") &&
      document.activeElement.tagName !== "INPUT" &&
      document.activeElement.tagName !== "TEXTAREA")
  ) {
    e.preventDefault();
    const targetRow = rows[state.selectedIndex];
    const tabId = targetRow ? Number(targetRow.dataset.tabId) : null;
    const target = state.tabs.find((t) => t.id === tabId);
    if (target) {
      closeTabsByIds([target], `已关闭「${(target.title || "标签页").slice(0, 16)}」`);
    }
  }
});

document.querySelectorAll(".toolbar .view-tab").forEach((btn) => {
  btn.addEventListener("click", () => switchView(btn.dataset.view));
});

document.getElementById("dedupeBtn").addEventListener("click", () => {
  if (state.dedupeMode) {
    state.dedupeMode = false;
    updateDedupeBar();
    render();
    return;
  }
  const { dupeIds } = getDuplicateGroups(state.tabs);
  if (dupeIds.size === 0) {
    setStatus("太棒了，当前没有重复的标签页");
    return;
  }
  if (state.staleMode) {
    state.staleMode = false;
    staleBar.classList.add("hidden");
    document.getElementById("staleBtn").classList.remove("active");
  }
  state.dedupeMode = true;
  state.selectedIndex = 0;
  if (state.view !== "tabs") {
    switchView("tabs");
  }
  updateDedupeBar();
  render();
});

document.getElementById("cleanDedupeCancelBtn").addEventListener("click", () => {
  state.dedupeMode = false;
  updateDedupeBar();
  render();
});

document.getElementById("cleanDedupeConfirmBtn").addEventListener("click", async () => {
  const { dupeIds } = getDuplicateGroups(state.tabs);
  if (dupeIds.size === 0) {
    state.dedupeMode = false;
    updateDedupeBar();
    render();
    setStatus("当前没有可清理的重复标签页");
    return;
  }
  const toClose = state.tabs.filter((t) => dupeIds.has(t.id));
  state.dedupeMode = false;
  updateDedupeBar();
  await closeTabsByIds(toClose, `已清理 ${toClose.length} 个重复标签页`);
});

const groupsAutoBtn = document.getElementById("groupsAutoBtn");
if (groupsAutoBtn) {
  groupsAutoBtn.addEventListener("click", async () => {
    const candidates = getAutoGroupCandidates();
    if (candidates.length === 0) {
      setStatus("当前窗口暂无同网站达到 2 个以上的未分组标签");
      return;
    }
    let created = 0;
    for (let i = 0; i < candidates.length; i++) {
      const [domain, list] = candidates[i];
      const gid = await chrome.tabs.group({ tabIds: list.map((t) => t.id) });
      await chrome.tabGroups.update(gid, {
        title: domain.split(".")[0],
        color: GROUP_COLORS[i % GROUP_COLORS.length]
      });
      created++;
    }
    setStatus(`已按网站智能创建 ${created} 个原生标签组`);
    await loadTabs();
  });
}

if (groupsFlashBtn) {
  groupsFlashBtn.addEventListener("click", () => {
    state.flashSortMode = !state.flashSortMode;
    state.flashCreatingGroup = false;
    state.openGroupMenuId = null;
    if (state.flashSortMode) state.flashSkippedIds.clear();
    render();
  });
}

function setGroupModalMode(mode) {
  state.groupModalMode = mode === "append" ? "append" : "new";
  const newFields = document.getElementById("groupNewFields");
  const targetField = document.getElementById("groupTargetField");
  const confirmBtn = document.getElementById("confirmGroupModalBtn");
  document.querySelectorAll(".group-modal-tabs .view-tab").forEach((btn) => {
    const active = btn.dataset.groupMode === state.groupModalMode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  if (newFields) newFields.classList.toggle("hidden", state.groupModalMode !== "new");
  if (targetField) targetField.classList.toggle("hidden", state.groupModalMode !== "append");
  if (confirmBtn) {
    confirmBtn.textContent = state.groupModalMode === "append" ? "加入分组" : "创建分组";
  }
}

function getGroupTargetTabs() {
  if (state.groupModalSource === "current") {
    const active = state.tabs.find((t) => t.active && t.windowId === state.currentWindowId && !t.pinned);
    return active ? [active] : [];
  }
  if (state.groupModalSource === "ungrouped") {
    return state.tabs.filter(
      (t) => state.selectedUngroupedTabIds.has(t.id) && t.windowId === state.currentWindowId && !t.pinned
    );
  }
  return state.tabs.filter(
    (t) => state.selectedTabIds.has(t.id) && t.windowId === state.currentWindowId && !t.pinned
  );
}

async function openBatchGroupModal(source = "batch") {
  state.groupModalSource = source === "current" || source === "ungrouped" ? source : "batch";
  const selectedTabs = getGroupTargetTabs();
  if (selectedTabs.length === 0) {
    setStatus(
      state.groupModalSource === "current"
        ? "当前激活的标签已固定，无法加入分组"
        : "请在当前窗口至少选择 1 个非固定标签后再分组"
    );
    return;
  }

  let curGroups = [];
  try {
    curGroups = await chrome.tabGroups.query({ windowId: state.currentWindowId });
  } catch {
    curGroups = [];
  }

  const targetSelect = document.getElementById("targetGroupSelect");
  const appendTabBtn = document.querySelector('.group-modal-tabs .view-tab[data-group-mode="append"]');
  if (targetSelect) {
    targetSelect.innerHTML = "";
    for (const g of curGroups) {
      const opt = document.createElement("option");
      opt.value = String(g.id);
      const count = state.tabs.filter((t) => t.groupId === g.id).length;
      opt.textContent = `${g.title || "未命名分组"}（${count} 个标签）`;
      targetSelect.appendChild(opt);
    }
  }
  if (appendTabBtn) {
    appendTabBtn.disabled = curGroups.length === 0;
    appendTabBtn.title = curGroups.length === 0 ? "当前窗口暂无已有分组" : "";
  }

  setGroupModalMode("new");
  if (groupModalHint) {
    groupModalHint.textContent =
      state.groupModalSource === "current"
        ? `将当前网页「${(selectedTabs[0].title || "").slice(0, 16)}」加入分组`
        : `已选择当前窗口 ${selectedTabs.length} 个标签页`;
  }
  if (batchGroupTitleInput) {
    batchGroupTitleInput.value = "";
  }
  if (groupModal) {
    groupModal.classList.remove("hidden");
    requestAnimationFrame(() => {
      if (batchGroupTitleInput) batchGroupTitleInput.focus();
    });
  }
}

function closeBatchGroupModal() {
  if (groupModal) groupModal.classList.add("hidden");
}

async function confirmBatchGroup() {
  const selectedTabs = getGroupTargetTabs();
  if (selectedTabs.length === 0) {
    closeBatchGroupModal();
    setStatus("没有可分组的非固定标签");
    return;
  }

  if (state.groupModalMode === "append") {
    const targetSelect = document.getElementById("targetGroupSelect");
    const targetGid = targetSelect ? Number(targetSelect.value) : NaN;
    if (!Number.isFinite(targetGid)) {
      setStatus("请选择要加入的目标分组");
      return;
    }
    await chrome.tabs.group({
      tabIds: selectedTabs.map((t) => t.id),
      groupId: targetGid
    });
    const gInfo = state.tabGroupColorMap.get(targetGid);
    closeBatchGroupModal();
    if (state.groupModalSource === "batch") {
      state.multiSelect = false;
      state.selectedTabIds.clear();
      state.lastCheckedTabId = null;
      updateBatchBar();
    } else if (state.groupModalSource === "ungrouped") {
      state.selectedUngroupedTabIds.clear();
    }
    setStatus(`已将 ${selectedTabs.length} 个标签加入分组「${(gInfo && gInfo.title) || "未命名分组"}」`);
    await loadTabs();
    return;
  }

  const title = (batchGroupTitleInput && batchGroupTitleInput.value.trim()) || "新分组";
  const gid = await chrome.tabs.group({
    tabIds: selectedTabs.map((t) => t.id),
    createProperties: { windowId: state.currentWindowId }
  });
  await chrome.tabGroups.update(gid, {
    title,
    color: state.batchGroupColor || "blue"
  });
  closeBatchGroupModal();
  if (state.groupModalSource === "batch") {
    state.multiSelect = false;
    state.selectedTabIds.clear();
    state.lastCheckedTabId = null;
    updateBatchBar();
  } else if (state.groupModalSource === "ungrouped") {
    state.selectedUngroupedTabIds.clear();
  }
  setStatus(`已将 ${selectedTabs.length} 个标签加入分组「${title}」`);
  await loadTabs();
}

document.querySelectorAll(".group-modal-tabs .view-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.disabled) return;
    setGroupModalMode(btn.dataset.groupMode);
    if (state.groupModalMode === "new" && batchGroupTitleInput) {
      batchGroupTitleInput.focus();
    }
  });
});

if (batchGroupBtn) {
  batchGroupBtn.addEventListener("click", () => openBatchGroupModal("batch"));
}

document.querySelectorAll("#batchGroupColorGrid .group-color-dot").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.batchGroupColor = btn.dataset.groupColor || "blue";
    document.querySelectorAll("#batchGroupColorGrid .group-color-dot").forEach((b) => {
      b.classList.toggle("active", b === btn);
    });
  });
});

const closeGroupModalBtn = document.getElementById("closeGroupModalBtn");
const cancelGroupModalBtn = document.getElementById("cancelGroupModalBtn");
const confirmGroupModalBtn = document.getElementById("confirmGroupModalBtn");

if (closeGroupModalBtn) closeGroupModalBtn.addEventListener("click", closeBatchGroupModal);
if (cancelGroupModalBtn) cancelGroupModalBtn.addEventListener("click", closeBatchGroupModal);
if (confirmGroupModalBtn) confirmGroupModalBtn.addEventListener("click", confirmBatchGroup);
if (groupModal) {
  groupModal.addEventListener("click", (e) => {
    if (e.target === groupModal) closeBatchGroupModal();
  });
}
if (batchGroupTitleInput) {
  batchGroupTitleInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      confirmBatchGroup();
    }
  });
}

document.getElementById("ungroupBtn").addEventListener("click", async () => {
  const curTabs = await chrome.tabs.query({ currentWindow: true });
  const groupedIds = curTabs.filter((t) => t.groupId && t.groupId !== -1).map((t) => t.id);
  if (groupedIds.length === 0) {
    setStatus("当前窗口没有标签组");
    return;
  }
  openConfirmModal({
    title: "确认全部解散",
    message: `确定要解散当前窗口的所有原生标签组（共 ${groupedIds.length} 个标签）吗？标签页本身不会被关闭。`,
    confirmLabel: "全部解散",
    onConfirm: async () => {
      await chrome.tabs.ungroup(groupedIds);
      state.editingNativeGroupId = null;
      state.colorPickerNativeGroupId = null;
      state.addingToGroupId = null;
      setStatus(`已解散 ${groupedIds.length} 个标签的分组`);
      await loadTabs();
    }
  });
});

document.getElementById("discardBtn").addEventListener("click", async () => {
  const candidates = state.tabs.filter((t) => !t.active && !t.pinned && !t.audible && !t.discarded);
  let count = 0;
  for (const t of candidates) {
    try {
      await chrome.tabs.discard(t.id);
      count++;
    } catch {
      // Ignore tabs that cannot be discarded
    }
  }
  setStatus(`已休眠 ${count} 个后台标签页，释放内存`);
  await loadTabs();
});

document.getElementById("staleBtn").addEventListener("click", () => {
  state.staleMode = !state.staleMode;
  staleBar.classList.toggle("hidden", !state.staleMode);
  document.getElementById("staleBtn").classList.toggle("active", state.staleMode);
  if (state.staleMode) updateStaleCount();
});

staleHoursSelect.addEventListener("change", updateStaleCount);

document.getElementById("cleanStaleCancelBtn").addEventListener("click", () => {
  state.staleMode = false;
  staleBar.classList.add("hidden");
  document.getElementById("staleBtn").classList.remove("active");
});

document.getElementById("cleanStaleConfirmBtn").addEventListener("click", async () => {
  const hours = Number(staleHoursSelect.value) || 72;
  const stale = getStaleTabs(hours);
  if (stale.length === 0) {
    setStatus("当前没有符合条件的旧标签页");
    return;
  }
  state.staleMode = false;
  staleBar.classList.add("hidden");
  document.getElementById("staleBtn").classList.remove("active");
  await closeTabsByIds(stale, `已清理 ${stale.length} 个长时间未访问标签`);
});

multiSelectBtn.addEventListener("click", () => {
  state.multiSelect = !state.multiSelect;
  if (!state.multiSelect) {
    state.selectedTabIds.clear();
    state.lastCheckedTabId = null;
  }
  updateBatchBar();
  render();
});

document.getElementById("batchExitBtn").addEventListener("click", () => {
  state.multiSelect = false;
  state.selectedTabIds.clear();
  state.lastCheckedTabId = null;
  updateBatchBar();
  render();
});

document.getElementById("batchSelectAllBtn").addEventListener("click", () => {
  const allSelected =
    state.filteredTabs.length > 0 && state.filteredTabs.every((t) => state.selectedTabIds.has(t.id));
  if (allSelected) {
    state.filteredTabs.forEach((t) => state.selectedTabIds.delete(t.id));
  } else {
    state.filteredTabs.forEach((t) => state.selectedTabIds.add(t.id));
  }
  updateBatchBar();
  render();
});

document.getElementById("batchDiscardBtn").addEventListener("click", async () => {
  const targets = state.tabs.filter(
    (t) => state.selectedTabIds.has(t.id) && !t.active && !t.discarded
  );
  let count = 0;
  for (const t of targets) {
    try {
      await chrome.tabs.discard(t.id);
      count++;
    } catch {
      // ignore
    }
  }
  setStatus(`已休眠 ${count} 个选中标签`);
  await loadTabs();
});

function setSnapshotModalMode(mode) {
  state.snapshotModalMode = mode === "append" ? "append" : "new";
  const newField = document.getElementById("snapshotNewNameField");
  const targetField = document.getElementById("snapshotTargetField");
  const confirmBtn = document.getElementById("confirmSnapshotModalBtn");
  document.querySelectorAll(".snapshot-modal-tabs .view-tab").forEach((btn) => {
    const active = btn.dataset.snapMode === state.snapshotModalMode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-selected", active ? "true" : "false");
  });
  if (newField) newField.classList.toggle("hidden", state.snapshotModalMode !== "new");
  if (targetField) targetField.classList.toggle("hidden", state.snapshotModalMode !== "append");
  if (confirmBtn) {
    confirmBtn.textContent = state.snapshotModalMode === "append" ? "追加到快照" : "保存快照";
  }
}

async function openBatchSnapshotModal() {
  const selectedTabs = state.tabs.filter(
    (t) => state.selectedTabIds.has(t.id) && t.url && !t.url.startsWith("chrome://")
  );
  if (selectedTabs.length < 2) {
    setStatus("请至少选择 2 个有效网页标签后再添加到快照");
    return;
  }
  await loadSnapshots();

  const targetSelect = document.getElementById("targetSnapshotSelect");
  const appendTabBtn = document.querySelector('.snapshot-modal-tabs .view-tab[data-snap-mode="append"]');
  if (targetSelect) {
    targetSelect.innerHTML = "";
    for (const s of state.snapshots) {
      const opt = document.createElement("option");
      opt.value = s.id;
      opt.textContent = `${s.name}（${s.tabs.length} 个标签）`;
      targetSelect.appendChild(opt);
    }
  }
  if (appendTabBtn) {
    appendTabBtn.disabled = state.snapshots.length === 0;
    appendTabBtn.title = state.snapshots.length === 0 ? "暂无已有快照" : "";
  }

  setSnapshotModalMode("new");
  if (snapshotModalHint) {
    snapshotModalHint.textContent = `已选择 ${selectedTabs.length} 个标签页`;
  }
  if (batchSnapshotNameInput) {
    batchSnapshotNameInput.value = "";
  }
  if (snapshotModal) {
    snapshotModal.classList.remove("hidden");
    requestAnimationFrame(() => {
      if (batchSnapshotNameInput) batchSnapshotNameInput.focus();
    });
  }
}

function closeBatchSnapshotModal() {
  if (snapshotModal) snapshotModal.classList.add("hidden");
}

async function saveBatchSnapshot() {
  const selectedTabs = state.tabs.filter(
    (t) => state.selectedTabIds.has(t.id) && t.url && !t.url.startsWith("chrome://")
  );
  if (selectedTabs.length < 2) {
    closeBatchSnapshotModal();
    setStatus("请至少选择 2 个有效网页标签");
    return;
  }

  await loadSnapshots();

  if (state.snapshotModalMode === "append") {
    const targetSelect = document.getElementById("targetSnapshotSelect");
    const targetId = targetSelect ? targetSelect.value : null;
    const targetSnap = state.snapshots.find((s) => s.id === targetId);
    if (!targetSnap) {
      setStatus("请选择要追加的目标快照");
      return;
    }
    const existingUrls = new Set(targetSnap.tabs.map((t) => t.url));
    let addedCount = 0;
    let skippedCount = 0;
    if (!targetSnap.groups) targetSnap.groups = {};

    for (const t of selectedTabs) {
      if (existingUrls.has(t.url)) {
        skippedCount++;
        continue;
      }
      if (t.groupId && t.groupId !== -1 && !targetSnap.groups[String(t.groupId)]) {
        const gInfo = state.tabGroupColorMap.get(t.groupId);
        targetSnap.groups[String(t.groupId)] = {
          title: (gInfo && gInfo.title) || "",
          color: "blue",
          collapsed: false
        };
      }
      targetSnap.tabs.push({
        title: t.title,
        url: t.url,
        pinned: Boolean(t.pinned),
        groupKey: t.groupId && t.groupId !== -1 ? String(t.groupId) : null
      });
      existingUrls.add(t.url);
      addedCount++;
    }

    await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
    closeBatchSnapshotModal();
    state.multiSelect = false;
    state.selectedTabIds.clear();
    state.lastCheckedTabId = null;
    updateBatchBar();
    render();
    setStatus(
      skippedCount > 0
        ? `已向「${targetSnap.name}」追加 ${addedCount} 个标签（跳过 ${skippedCount} 个重复）`
        : `已向「${targetSnap.name}」追加 ${addedCount} 个标签`
    );
    return;
  }

  const name =
    (batchSnapshotNameInput && batchSnapshotNameInput.value.trim()) ||
    `工作区 ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;

  const groupsMap = {};
  for (const t of selectedTabs) {
    if (t.groupId && t.groupId !== -1 && !groupsMap[String(t.groupId)]) {
      const gInfo = state.tabGroupColorMap.get(t.groupId);
      groupsMap[String(t.groupId)] = {
        title: (gInfo && gInfo.title) || "",
        color: "blue",
        collapsed: false
      };
    }
  }

  const snapshot = {
    id: String(Date.now()),
    name,
    createdAt: Date.now(),
    groups: groupsMap,
    tabs: selectedTabs.map((t) => ({
      title: t.title,
      url: t.url,
      pinned: Boolean(t.pinned),
      groupKey: t.groupId && t.groupId !== -1 ? String(t.groupId) : null
    }))
  };

  state.snapshots.unshift(snapshot);
  await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });

  closeBatchSnapshotModal();
  state.multiSelect = false;
  state.selectedTabIds.clear();
  state.lastCheckedTabId = null;
  updateBatchBar();
  render();
  setStatus(`已将 ${snapshot.tabs.length} 个标签保存到快照「${name}」`);
}

document.querySelectorAll(".snapshot-modal-tabs .view-tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.disabled) return;
    setSnapshotModalMode(btn.dataset.snapMode);
    if (state.snapshotModalMode === "new" && batchSnapshotNameInput) {
      batchSnapshotNameInput.focus();
    }
  });
});

if (batchSnapshotBtn) {
  batchSnapshotBtn.addEventListener("click", openBatchSnapshotModal);
}

const closeSnapshotModalBtn = document.getElementById("closeSnapshotModalBtn");
const cancelSnapshotModalBtn = document.getElementById("cancelSnapshotModalBtn");
const confirmSnapshotModalBtn = document.getElementById("confirmSnapshotModalBtn");

if (closeSnapshotModalBtn) closeSnapshotModalBtn.addEventListener("click", closeBatchSnapshotModal);
if (cancelSnapshotModalBtn) cancelSnapshotModalBtn.addEventListener("click", closeBatchSnapshotModal);
if (confirmSnapshotModalBtn) confirmSnapshotModalBtn.addEventListener("click", saveBatchSnapshot);
if (snapshotModal) {
  snapshotModal.addEventListener("click", (e) => {
    if (e.target === snapshotModal) closeBatchSnapshotModal();
  });
}
if (batchSnapshotNameInput) {
  batchSnapshotNameInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      saveBatchSnapshot();
    }
  });
}

const closeDeleteModalBtn = document.getElementById("closeDeleteModalBtn");
const cancelDeleteModalBtn = document.getElementById("cancelDeleteModalBtn");
const confirmDeleteModalBtn = document.getElementById("confirmDeleteModalBtn");

if (closeDeleteModalBtn) closeDeleteModalBtn.addEventListener("click", closeConfirmModal);
if (cancelDeleteModalBtn) cancelDeleteModalBtn.addEventListener("click", closeConfirmModal);
if (confirmDeleteModal) {
  confirmDeleteModal.addEventListener("click", (e) => {
    if (e.target === confirmDeleteModal) closeConfirmModal();
  });
}
if (confirmDeleteModalBtn) {
  confirmDeleteModalBtn.addEventListener("click", async () => {
    const action = state.pendingConfirmAction;
    closeConfirmModal();
    if (typeof action === "function") {
      await action();
    }
  });
}

document.getElementById("batchMoveBtn").addEventListener("click", async () => {
  const ids = [...state.selectedTabIds];
  if (ids.length === 0) return;
  const win = await chrome.windows.create({ tabId: ids[0] });
  if (ids.length > 1) {
    await chrome.tabs.move(ids.slice(1), { windowId: win.id, index: -1 });
  }
  state.selectedTabIds.clear();
  updateBatchBar();
  setStatus(`已将 ${ids.length} 个标签移至新窗口`);
  await loadTabs();
});

document.getElementById("batchCloseBtn").addEventListener("click", async () => {
  const toClose = state.tabs.filter((t) => state.selectedTabIds.has(t.id));
  if (toClose.length === 0) return;
  state.selectedTabIds.clear();
  updateBatchBar();
  await closeTabsByIds(toClose, `已批量关闭 ${toClose.length} 个标签`);
});

undoBtn.addEventListener("click", async () => {
  if (state.lastClosedUrls.length === 0) return;
  const urls = [...state.lastClosedUrls];
  clearUndo();
  for (const url of urls) {
    await chrome.tabs.create({ url, active: false });
  }
  setStatus(`已撤销并恢复 ${urls.length} 个标签页`);
  await loadTabs();
});

document.getElementById("saveSnapshotBtn").addEventListener("click", async () => {
  const win = await chrome.windows.getCurrent();
  const curTabs = await chrome.tabs.query({ windowId: win.id });
  const rawGroups = await chrome.tabGroups.query({ windowId: win.id });
  const groupsMap = {};
  for (const g of rawGroups) {
    groupsMap[String(g.id)] = {
      title: g.title || "",
      color: g.color || "blue",
      collapsed: Boolean(g.collapsed)
    };
  }

  const name =
    snapshotNameInput.value.trim() ||
    `工作区 ${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`;

  const snapshot = {
    id: String(Date.now()),
    name,
    createdAt: Date.now(),
    groups: groupsMap,
    tabs: curTabs
      .filter((t) => t.url && !t.url.startsWith("chrome://"))
      .map((t) => ({
        title: t.title,
        url: t.url,
        pinned: Boolean(t.pinned),
        groupKey: t.groupId && t.groupId !== -1 ? String(t.groupId) : null
      }))
  };

  await loadSnapshots();
  state.snapshots.unshift(snapshot);
  await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
  snapshotNameInput.value = "";
  setStatus(`已保存「${name}」（${snapshot.tabs.length} 个标签）`);
  render();
});

document.getElementById("exportSnapshotsBtn").addEventListener("click", async () => {
  await loadSnapshots();
  if (state.snapshots.length === 0) {
    setStatus("没有可导出的快照");
    return;
  }
  const blob = new Blob([JSON.stringify(state.snapshots, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `tabflow-snapshots-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  setStatus(`已导出 ${state.snapshots.length} 个工作区快照`);
});

const importSnapshotsInput = document.getElementById("importSnapshotsInput");
document.getElementById("importSnapshotsBtn").addEventListener("click", () => {
  importSnapshotsInput.click();
});

importSnapshotsInput.addEventListener("change", async () => {
  const file = importSnapshotsInput.files && importSnapshotsInput.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    if (!Array.isArray(parsed)) throw new Error("Invalid format");
    await loadSnapshots();
    const existingIds = new Set(state.snapshots.map((s) => s.id));
    let added = 0;
    for (const item of parsed) {
      if (item && item.name && Array.isArray(item.tabs) && !existingIds.has(item.id)) {
        state.snapshots.push(item);
        added++;
      }
    }
    await chrome.storage.local.set({ tabflowSnapshots: state.snapshots });
    setStatus(`成功导入 ${added} 个工作区快照`);
    renderSnapshotsView();
  } catch {
    setStatus("导入失败：请确认选择的是有效的 TabFlow JSON 文件");
  } finally {
    importSnapshotsInput.value = "";
  }
});

function updateWhitelistDimState() {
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

async function persistSettings(statusText) {
  await chrome.storage.local.set({ tabflowSettings: state.settings });
  if (statusText) setStatus(statusText);
}

function parseWhitelistInput() {
  const rawWhitelist = document.getElementById("whitelistInput").value;
  return rawWhitelist
    .split(/[\n,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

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

function applyTheme(mode, palette) {
  const m = mode === "light" || mode === "dark" ? mode : "auto";
  const p = ["green", "blue", "purple", "warm", "sakura", "mono"].includes(palette) ? palette : "green";
  document.documentElement.dataset.themeMode = m;
  document.documentElement.dataset.themePalette = p;
}

function syncThemeControls(mode, palette) {
  const m = mode === "light" || mode === "dark" ? mode : "auto";
  const p = ["green", "blue", "purple", "warm", "sakura", "mono"].includes(palette) ? palette : "green";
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

function syncAnimationSetting() {
  document.body.classList.toggle("no-animations", state.settings.enableAnimations === false);
}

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
  await loadTabs();
});

document.getElementById("mergeSubdomainsCheckbox").addEventListener("change", async (e) => {
  state.settings.mergeSubdomains = e.target.checked;
  await persistSettings();
  await loadTabs();
});

const animCheckbox = document.getElementById("enableAnimationsCheckbox");
if (animCheckbox) {
  animCheckbox.addEventListener("change", async (e) => {
    state.settings.enableAnimations = e.target.checked;
    syncAnimationSetting();
    await persistSettings();
  });
}

document.getElementById("settingsBtn").addEventListener("click", () => {
  document.getElementById("autoDiscardSelect").value = String(state.settings.autoDiscardMinutes || 0);
  document.getElementById("whitelistInput").value = (state.settings.discardWhitelist || []).join(", ");
  document.getElementById("stripTrackingCheckbox").checked = Boolean(state.settings.stripTrackingParams);
  document.getElementById("mergeSubdomainsCheckbox").checked = Boolean(state.settings.mergeSubdomains);
  if (animCheckbox) animCheckbox.checked = state.settings.enableAnimations !== false;
  syncThemeControls(state.settings.themeMode, state.settings.themePalette);
  updateWhitelistDimState();
  settingsModal.classList.remove("hidden");
});

function closeSettings() {
  settingsModal.classList.add("hidden");
}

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

allWindowsToggle.addEventListener("change", () => {
  state.allWindows = allWindowsToggle.checked;
  loadTabs();
});

let reloadTimer = null;
function scheduleReload() {
  if (reloadTimer) clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    loadTabs();
  }, 120);
}

const omniFilterBox = document.getElementById("omniFilterBox");
const domainFilterBtn = document.getElementById("domainFilterBtn");
const domainPopover = document.getElementById("domainPopover");
const selectAllMatchedDomainsBtn = document.getElementById("selectAllMatchedDomainsBtn");
const clearDomainFilterBtn = document.getElementById("clearDomainFilterBtn");
const groupSelect = document.getElementById("groupSelect");

if (omniFilterBox) {
  omniFilterBox.addEventListener("click", (e) => {
    if (e.target === omniFilterBox || e.target.id === "omniSearchIcon") {
      searchInput.focus();
    }
  });
}

function openDomainPopover(highlightDomain = null) {
  domainPopover.classList.remove("hidden");
  if (omniFilterBox) omniFilterBox.classList.add("is-open");
  domainFilterBtn.setAttribute("aria-expanded", "true");
  if (highlightDomain) {
    state.expandedPopoverDomains.clear();
    state.expandedPopoverDomains.add(highlightDomain);
  }
  renderDomainPopover();
  if (highlightDomain) {
    const targetGroup = domainPopover.querySelector(
      `.popover-domain-group[data-popover-domain="${CSS.escape(highlightDomain)}"]`
    );
    if (targetGroup) {
      targetGroup.scrollIntoView({ block: "nearest" });
    }
  }
  searchInput.focus();
}

domainFilterBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const isOpen = !domainPopover.classList.contains("hidden");
  if (isOpen) {
    closeDomainPopover();
  } else {
    openDomainPopover();
  }
});

domainPopover.addEventListener("click", (e) => {
  e.stopPropagation();
});

document.addEventListener("click", () => {
  closeDomainPopover();
  let needGroupsRefresh = false;
  if (state.openGroupMenuId !== null) {
    state.openGroupMenuId = null;
    needGroupsRefresh = true;
  }
  if (state.basketPreviewOpen) {
    state.basketPreviewOpen = false;
    needGroupsRefresh = true;
  }
  if (needGroupsRefresh && state.view === "groups" && !state.flashSortMode) {
    renderGroupsView();
  }
});

if (selectAllMatchedDomainsBtn) {
  selectAllMatchedDomainsBtn.addEventListener("click", () => {
    const matched = getMatchedDomainEntries();
    for (const [domain] of matched) {
      state.selectedDomains.add(domain);
    }
    updateDomainFilterUI();
    renderDomainPopover();
    state.selectedIndex = 0;
    applyFilter();
  });
}

clearDomainFilterBtn.addEventListener("click", () => {
  state.selectedDomains.clear();
  updateDomainFilterUI();
  renderDomainPopover();
  state.selectedIndex = 0;
  applyFilter();
});

if (groupSelect) {
  groupSelect.addEventListener("change", async () => {
    state.settings.groupBy = groupSelect.value;
    state.selectedIndex = 0;
    await chrome.storage.local.set({ tabflowSettings: state.settings });
    render();
  });
}

document.querySelectorAll(".layout-btn").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const nextMode = btn.dataset.layout === "list" ? "list" : "card";
    if (state.settings.layoutMode === nextMode) return;
    state.settings.layoutMode = nextMode;
    syncLayoutButtons();
    await chrome.storage.local.set({ tabflowSettings: state.settings });
    render();
  });
});

document.querySelectorAll("#stateLegendBar .legend-chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    const nextStatus = btn.dataset.status;
    state.statusFilter = state.statusFilter === nextStatus ? null : nextStatus;
    state.selectedIndex = 0;
    updateStateLegendCounts();
    applyFilter();
  });
});

async function init() {
  await loadSettings();
  applyTheme(state.settings.themeMode, state.settings.themePalette);
  syncAnimationSetting();
  syncLayoutButtons();
  syncGroupButtons();
  if (isSidePanelMode()) {
    document.body.classList.add("sidepanel-mode");
    document.getElementById("openSidePanelBtn").classList.add("hidden");
    chrome.tabs.onCreated.addListener(scheduleReload);
    chrome.tabs.onRemoved.addListener(scheduleReload);
    chrome.tabs.onActivated.addListener(scheduleReload);
    chrome.tabs.onMoved.addListener(scheduleReload);
    chrome.tabs.onAttached.addListener(scheduleReload);
    chrome.tabs.onDetached.addListener(scheduleReload);
    chrome.tabs.onUpdated.addListener((_id, info) => {
      if (info.status === "complete" || info.title || info.pinned !== undefined || info.discarded !== undefined) {
        scheduleReload();
      }
    });
    if (chrome.tabGroups) {
      chrome.tabGroups.onCreated.addListener(scheduleReload);
      chrome.tabGroups.onUpdated.addListener(scheduleReload);
      chrome.tabGroups.onRemoved.addListener(scheduleReload);
    }
  }
  await loadTabs();
  searchInput.focus();
}

init();
