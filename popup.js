import {
  GROUP_COLORS,
  GROUP_COLOR_HEX,
  state,
  searchInput,
  contentList,
  tabStats,
  undoBtn,
  dupeBadge,
  snapshotBar,
  allWindowsToggle,
  groupsToolbar,
  groupsDockWrap,
  groupsFlashBtn,
  groupSelectionBasket,
  dedupeBar,
  dedupeBtn,
  discardBar,
  discardMinutesSelect,
  discardConfirmBtn,
  discardCancelBtn,
  discardBtn,
  batchBar,
  batchGroupBtn,
  multiSelectBtn,
  settingsModal,
  snapshotModal,
  groupModal,
  batchGroupTitleInput,
  groupModalHint,
  confirmDeleteModal,
  domainPopover,
  viewOptionsAnchor,
  viewOptionsBtn,
  viewOptionsPopover,
  viewOptionsLabel,
  uiMeta,
  appActions
} from "./modules/state.js";
import {
  isSidePanelMode,
  getDomain,
  getDuplicateGroups,
  getDuplicateIds,
  getStatusBucket,
  applySort,
  clearUndo,
  setStatus,
  switchToTab,
  closeTabsByIds,
  openAccessibleModal,
  closeAccessibleModal
} from "./modules/utils.js";
import {
  loadSettings,
  loadSnapshots,
  hasTabPreviewPermission,
  requestTabPreviewPermission,
  loadThumbnails,
  handleThumbnailStorageChange
} from "./modules/storage.js";
import {
  createTabRow,
  closeTabContextMenu,
  openTabContextMenu,
  renderAllView,
  renderGroupedView,
  renderDedupeView,
  renderDiscardView,
  getVisibleTabRows,
  clearSelectionHighlight,
  navigateTabGrid,
  getDiscardCandidates,
  updateDiscardBar,
  updateDedupeBar,
  updateBatchBar,
  updateTabSelectionsInDOM,
  updateTabThumbnailsInDOM
} from "./modules/tabs-view.js";
import {
  getAutoGroupCandidates,
  getNextGroupColor,
  moveGroupAfterExistingGroups,
  createNativeGroupWithTabs,
  closeGroupContextMenu,
  closeGroupPopover,
  renderGroupsView,
  showGroupDissolveHint,
  clearGroupDissolveHint
} from "./modules/groups-view.js";
import {
  getFlashQueue,
  undoFlashAction
} from "./modules/flash-sort.js";
import {
  openConfirmModal,
  closeConfirmModal,
  openBatchSnapshotModal,
  closeBatchSnapshotModal,
  renderSnapshotsView,
  bindSnapshotEvents
} from "./modules/snapshots-view.js";
import { renderOverviewView } from "./modules/overview-view.js";
import {
  applyTheme,
  syncAnimationSetting,
  closeSettings,
  bindSettingsEvents
} from "./modules/settings.js";
import {
  closeDomainPopover,
  updateClearButtonState,
  updateDomainFilterUI,
  renderDomainPopover,
  openDomainPopover,
  bindDomainPopoverEvents
} from "./modules/domain-popover.js";
import { initMarqueeObserver } from "./modules/marquee.js";

async function loadTabs() {
  if (reloadTimer) {
    clearTimeout(reloadTimer);
    reloadTimer = null;
  }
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
  const dupeIdleText = document.getElementById("dupeIdleText");
  if (dupes.length > 0) {
    dupeBadge.textContent = `${dupes.length} 重复`;
    dupeBadge.classList.remove("hidden");
    if (dupeIdleText) dupeIdleText.classList.add("hidden");
    dedupeBtn.classList.remove("is-empty");
  } else {
    dupeBadge.classList.add("hidden");
    if (dupeIdleText) dupeIdleText.classList.remove("hidden");
    dedupeBtn.classList.add("is-empty");
  }

  const discardQuickCount = document.getElementById("discardQuickCount");
  const discardableCount = state.tabs.filter(
    (t) => !t.active && !t.pinned && !t.audible && !t.discarded
  ).length;
  if (discardQuickCount) {
    discardQuickCount.textContent = discardableCount > 0 ? `${discardableCount} 可休眠` : "暂无";
  }
  if (discardBtn) {
    discardBtn.classList.toggle("has-items", discardableCount > 0);
    discardBtn.classList.toggle("is-empty", discardableCount === 0);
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

  if (state.discardMode) updateDiscardBar();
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
    state.selectedIndex = state.filteredTabs.length > 0 && state.query.trim() ? 0 : -1;
  }
  if (state.lastClosedTabs.length === 0) {
    const isFiltered = Boolean(q || state.selectedDomains.size > 0 || state.statusFilter);
    setStatus(
      isFiltered
        ? `显示 ${state.filteredTabs.length} / ${state.tabs.length} 个标签`
        : `共 ${state.tabs.length} 个标签 · Alt+Shift+T 唤起`
    );
  }
  render();
}


function syncLayoutButtons() {
  const mode = state.settings.layoutMode === "list" ? "list" : "card";
  document.querySelectorAll(".layout-btn").forEach((btn) => {
    const active = btn.dataset.layout === mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });
  const previewBtn = document.getElementById("cardPreviewToggleBtn");
  const previewRow = document.getElementById("voPreviewRow");
  const featureEnabled = state.settings.enableTabPreview !== false;
  if (previewRow) {
    previewRow.classList.toggle("hidden", mode === "list" || !featureEnabled);
  }
  if (previewBtn) {
    const show = Boolean(state.settings.showCardThumbnails) && state.hasTabPreviewPermission;
    previewBtn.classList.toggle("active", show);
    previewBtn.setAttribute("aria-checked", show ? "true" : "false");
    previewBtn.title = state.hasTabPreviewPermission
      ? "显示/隐藏卡片页面预览"
      : "点击授权并开启卡片页面预览";
  }
}

const GROUP_LABELS = {
  none: "平铺显示",
  domain: "按网站",
  date: "按日期",
  status: "按状态"
};

const SORT_LABELS = {
  default: "默认顺序",
  recent: "最近访问",
  oldest: "最久未用",
  title: "按标题"
};

function closeViewOptionsPopover() {
  if (!viewOptionsPopover || !viewOptionsBtn) return;
  viewOptionsPopover.classList.add("hidden");
  viewOptionsBtn.setAttribute("aria-expanded", "false");
}

function syncGroupButtons() {
  const groupVal = state.settings.groupBy || "none";
  const sortVal = state.sortBy || "default";

  if (viewOptionsLabel) {
    const gLabel = GROUP_LABELS[groupVal] || GROUP_LABELS.none;
    if (sortVal === "default") {
      viewOptionsLabel.textContent = gLabel;
    } else {
      const sLabel = SORT_LABELS[sortVal] || SORT_LABELS.default;
      const shortG = groupVal === "none" ? "平铺" : gLabel;
      viewOptionsLabel.textContent = `${shortG} · ${sLabel}`;
    }
  }
  if (viewOptionsBtn) {
    viewOptionsBtn.classList.toggle("is-customized", groupVal !== "none" || sortVal !== "default");
  }

  document.querySelectorAll("[data-vo-group]").forEach((btn) => {
    const active = btn.dataset.voGroup === groupVal;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-checked", active ? "true" : "false");
  });
  document.querySelectorAll("[data-vo-sort]").forEach((btn) => {
    const active = btn.dataset.voSort === sortVal;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-checked", active ? "true" : "false");
  });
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
    closeGroupContextMenu();
    closeGroupPopover();
  }
  if (!isTabsView) closeDomainPopover();
  snapshotBar.classList.toggle("hidden", state.view !== "snapshots");
  if (!isTabsView) {
    if (dedupeBar) dedupeBar.classList.add("hidden");
    if (discardBar) discardBar.classList.add("hidden");
    batchBar.classList.add("hidden");
  } else {
    if (dedupeBar) dedupeBar.classList.toggle("hidden", !state.dedupeMode);
    if (discardBar) discardBar.classList.toggle("hidden", !state.discardMode);
    batchBar.classList.toggle("hidden", !state.multiSelect);
  }

  if (state.view === "tabs") {
    if (state.dedupeMode) {
      renderDedupeView();
    } else if (state.discardMode) {
      renderDiscardView();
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
  state.selectedIndex = viewName === "tabs" && state.query.trim() ? 0 : -1;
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
let searchDebounceTimer = null;
function flushSearchFilter() {
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
  state.selectedIndex = state.query.trim() ? 0 : -1;
  applyFilter();
  const popover = document.getElementById("domainPopover");
  if (popover && !popover.classList.contains("hidden")) {
    renderDomainPopover();
  }
}

searchInput.addEventListener("input", () => {
  state.query = searchInput.value;
  updateClearButtonState();
  if (state.view !== "tabs") {
    switchView("tabs");
    return;
  }
  if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
  searchDebounceTimer = setTimeout(flushSearchFilter, 90);
});

clearSearchBtn.addEventListener("click", () => {
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
  searchInput.value = "";
  state.query = "";
  state.selectedDomains.clear();
  updateDomainFilterUI();
  if (!document.getElementById("domainPopover").classList.contains("hidden")) {
    renderDomainPopover();
  }
  state.selectedIndex = -1;
  applyFilter();
  searchInput.focus();
});

document.addEventListener("keydown", (e) => {
  if (!settingsModal.classList.contains("hidden")) {
    if (e.key === "Escape") closeSettings();
    return;
  }

  if (snapshotModal && !snapshotModal.classList.contains("hidden")) {
    if (e.key === "Escape") closeBatchSnapshotModal();
    return;
  }

  if (groupModal && !groupModal.classList.contains("hidden")) {
    if (e.key === "Escape") closeBatchGroupModal();
    return;
  }

  if (confirmDeleteModal && !confirmDeleteModal.classList.contains("hidden")) {
    if (e.key === "Escape") closeConfirmModal();
    return;
  }

  if (document.getElementById("groupContextMenu") && e.key === "Escape") {
    e.preventDefault();
    closeGroupContextMenu();
    return;
  }

  if (document.getElementById("tabContextMenu") && e.key === "Escape") {
    e.preventDefault();
    closeTabContextMenu();
    return;
  }

  if (state.view === "groups" && state.activeGroupId !== null && e.key === "Escape") {
    e.preventDefault();
    state.activeGroupId = null;
    renderGroupsView();
    return;
  }

  if (viewOptionsPopover && !viewOptionsPopover.classList.contains("hidden") && e.key === "Escape") {
    e.preventDefault();
    closeViewOptionsPopover();
    return;
  }

  const popover = document.getElementById("domainPopover");
  if (popover && !popover.classList.contains("hidden") && e.key === "Escape") {
    e.preventDefault();
    closeDomainPopover();
    return;
  }

  if (
    state.renamingSnapshotId !== null ||
    state.editingNativeGroupId !== null ||
    state.popoverRenamingGroupId !== null
  ) {
    return;
  }

  if (e.key === "Escape" && state.basketPreviewOpen) {
    e.preventDefault();
    state.basketPreviewOpen = false;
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

  if (e.key === "Escape" && state.discardMode) {
    e.preventDefault();
    state.discardMode = false;
    state.discardExcludedIds.clear();
    updateDiscardBar();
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
    if (e.key === "z" || e.key === "Z") {
      if (state.flashHistory.length > 0) {
        e.preventDefault();
        undoFlashAction();
      }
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
        const gTitle = (gInfo && gInfo.title) || "未命名分组";
        chrome.tabs.group({ tabIds: [currentTab.id], groupId: targetGid }).then(async () => {
          state.flashHistory.push({ type: "group", tabIds: [currentTab.id], label: gTitle });
          state.activeGroupId = targetGid;
          setStatus(`已归入「${gTitle}」`);
          await loadTabs();
        });
      }
      return;
    }
    if (e.key === " ") {
      e.preventDefault();
      state.flashSkippedIds.add(currentTab.id);
      state.flashHistory.push({ type: "skip", tabId: currentTab.id });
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
  const activeEl = document.activeElement;
  const activeTag = activeEl ? activeEl.tagName : "";
  if (
    (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") &&
    activeEl !== searchInput
  ) {
    return;
  }

  const rows = getVisibleTabRows();
  if (rows.length === 0) return;

  if (e.key === "ArrowDown") {
    e.preventDefault();
    navigateTabGrid("down");
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    navigateTabGrid("up");
  } else if (e.key === "ArrowRight" && activeEl !== searchInput && state.settings.layoutMode !== "list") {
    e.preventDefault();
    navigateTabGrid("right");
  } else if (e.key === "ArrowLeft" && activeEl !== searchInput && state.settings.layoutMode !== "list") {
    e.preventDefault();
    navigateTabGrid("left");
  } else if (e.key === "Enter") {
    if (searchDebounceTimer) flushSearchFilter();
    if (state.selectedIndex < 0) return;
    e.preventDefault();
    const curRows = getVisibleTabRows();
    const targetRow = curRows[state.selectedIndex];
    const tabId = targetRow ? Number(targetRow.dataset.tabId) : null;
    const target = state.tabs.find((t) => t.id === tabId);
    if (target) switchToTab(target);
  } else if (
    (e.key === "Backspace" && e.altKey) ||
    ((e.key === "Delete" || e.key === "Backspace") &&
      activeTag !== "INPUT" &&
      activeTag !== "TEXTAREA")
  ) {
    if (state.selectedIndex < 0) return;
    e.preventDefault();
    const targetRow = rows[state.selectedIndex];
    const tabId = targetRow ? Number(targetRow.dataset.tabId) : null;
    const target = state.tabs.find((t) => t.id === tabId);
    if (target) {
      closeTabsByIds([target], `已关闭「${(target.title || "标签页").slice(0, 16)}」`);
    }
  }
});

let lastPointerPos = { x: -1, y: -1 };
contentList.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse" || state.selectedIndex < 0) return;
  if (e.clientX === lastPointerPos.x && e.clientY === lastPointerPos.y) return;
  lastPointerPos = { x: e.clientX, y: e.clientY };
  if (!state.query.trim()) {
    clearSelectionHighlight();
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
  if (state.discardMode) {
    state.discardMode = false;
    state.discardExcludedIds.clear();
    updateDiscardBar();
  }
  state.dedupeMode = true;
  state.selectedIndex = -1;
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

document.getElementById("cleanDedupeConfirmBtn").addEventListener("click", () => {
  const { dupeIds } = getDuplicateGroups(state.tabs);
  if (dupeIds.size === 0) {
    state.dedupeMode = false;
    updateDedupeBar();
    render();
    setStatus("当前没有可清理的重复标签页");
    return;
  }
  const toClose = state.tabs.filter((t) => dupeIds.has(t.id));
  openConfirmModal({
    title: "确认清理重复标签",
    message: `确定要关闭全部 ${toClose.length} 个重复标签页吗？每组将保留最近访问的 1 个标签。`,
    confirmLabel: "确认清理",
    onConfirm: async () => {
      state.dedupeMode = false;
      updateDedupeBar();
      await closeTabsByIds(toClose, `已清理 ${toClose.length} 个重复标签页`);
    }
  });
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
      await moveGroupAfterExistingGroups(gid, state.currentWindowId);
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
    confirmBtn.textContent = state.groupModalMode === "append" ? "移入分组" : "创建分组";
  }
}

function getGroupTargetTabs() {
  if (state.groupModalSource === "single") {
    return state.groupModalTargetTab && !state.groupModalTargetTab.pinned
      ? [state.groupModalTargetTab]
      : [];
  }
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

function getGroupTargetWindowId() {
  if (state.groupModalSource === "single" && state.groupModalTargetTab) {
    return state.groupModalTargetTab.windowId;
  }
  return state.currentWindowId;
}

async function openBatchGroupModal(source = "batch", targetTab = null) {
  state.groupModalSource =
    source === "current" || source === "ungrouped" || source === "single" ? source : "batch";
  state.groupModalTargetTab = state.groupModalSource === "single" ? targetTab : null;
  const selectedTabs = getGroupTargetTabs();
  if (selectedTabs.length === 0) {
    setStatus(
      state.groupModalSource === "current"
        ? "当前激活的标签已固定，无法移入分组"
        : "请在当前窗口至少选择 1 个非固定标签后再分组"
    );
    return;
  }

  const targetWinId = getGroupTargetWindowId();
  let curGroups = [];
  try {
    curGroups = await chrome.tabGroups.query({ windowId: targetWinId });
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
        ? `将当前网页「${(selectedTabs[0].title || "").slice(0, 16)}」移入分组`
        : state.groupModalSource === "single"
          ? `将网页「${(selectedTabs[0].title || "").slice(0, 16)}」移入分组`
          : `已选择当前窗口 ${selectedTabs.length} 个标签页`;
  }
  if (batchGroupTitleInput) {
    batchGroupTitleInput.value = "";
  }
  openAccessibleModal(groupModal, batchGroupTitleInput);
}

function closeBatchGroupModal() {
  state.groupModalTargetTab = null;
  closeAccessibleModal(groupModal);
}

async function confirmBatchGroup() {
  const selectedTabs = getGroupTargetTabs();
  const targetWinId = getGroupTargetWindowId();
  if (selectedTabs.length === 0) {
    closeBatchGroupModal();
    setStatus("没有可分组的非固定标签");
    return;
  }

  if (state.groupModalMode === "append") {
    const targetSelect = document.getElementById("targetGroupSelect");
    const targetGid = targetSelect ? Number(targetSelect.value) : NaN;
    if (!Number.isFinite(targetGid)) {
      setStatus("请选择要移入的目标分组");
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
    setStatus(`已将 ${selectedTabs.length} 个标签移入分组「${(gInfo && gInfo.title) || "未命名分组"}」`);
    await loadTabs();
    return;
  }

  const title = (batchGroupTitleInput && batchGroupTitleInput.value.trim()) || "新分组";
  const gid = await chrome.tabs.group({
    tabIds: selectedTabs.map((t) => t.id),
    createProperties: { windowId: targetWinId }
  });
  await chrome.tabGroups.update(gid, {
    title,
    color: state.batchGroupColor || "blue"
  });
  await moveGroupAfterExistingGroups(gid, targetWinId);
  closeBatchGroupModal();
  if (state.groupModalSource === "batch") {
    state.multiSelect = false;
    state.selectedTabIds.clear();
    state.lastCheckedTabId = null;
    updateBatchBar();
  } else if (state.groupModalSource === "ungrouped") {
    state.selectedUngroupedTabIds.clear();
  }
  setStatus(`已将 ${selectedTabs.length} 个标签移入分组「${title}」`);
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
      setStatus(`已解散 ${groupedIds.length} 个标签的分组`);
      await loadTabs();
    }
  });
});


discardBtn.addEventListener("click", () => {
  if (state.discardMode) {
    state.discardMode = false;
    state.discardExcludedIds.clear();
    updateDiscardBar();
    render();
    return;
  }
  const totalAvailable = state.tabs.filter((t) => !t.active && !t.pinned && !t.audible && !t.discarded).length;
  if (totalAvailable === 0) {
    setStatus("当前没有可休眠的后台标签页");
    return;
  }
  if (state.dedupeMode) {
    state.dedupeMode = false;
    updateDedupeBar();
  }
  state.discardExcludedIds.clear();
  state.discardMode = true;
  if (state.view !== "tabs") {
    switchView("tabs");
  } else {
    render();
  }
  updateDiscardBar();
});

if (discardMinutesSelect) {
  discardMinutesSelect.addEventListener("change", () => {
    updateDiscardBar();
    if (state.discardMode) render();
  });
}

if (discardCancelBtn) {
  discardCancelBtn.addEventListener("click", () => {
    state.discardMode = false;
    state.discardExcludedIds.clear();
    updateDiscardBar();
    render();
  });
}

if (discardConfirmBtn) {
  discardConfirmBtn.addEventListener("click", () => {
    const candidates = getDiscardCandidates();
    if (candidates.length === 0) {
      setStatus("当前没有可休眠的后台标签页");
      return;
    }
    openConfirmModal({
      title: "确认批量休眠",
      message: `确定要休眠这 ${candidates.length} 个后台标签页以释放内存吗？再次打开时页面将重新加载，未保存的表单内容可能丢失。`,
      confirmLabel: "确认休眠",
      onConfirm: async () => {
        state.discardMode = false;
        state.discardExcludedIds.clear();
        updateDiscardBar();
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
      }
    });
  });
}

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
  updateTabSelectionsInDOM();
});

document.getElementById("batchDiscardBtn").addEventListener("click", () => {
  const targets = state.tabs.filter(
    (t) => state.selectedTabIds.has(t.id) && !t.active && !t.discarded
  );
  if (targets.length === 0) {
    setStatus("所选标签均为当前活动或已休眠状态，无需休眠");
    return;
  }
  openConfirmModal({
    title: "确认批量休眠",
    message: `确定要休眠这 ${targets.length} 个选中标签页吗？再次打开时页面将重新加载，未保存的表单内容可能丢失。`,
    confirmLabel: "确认休眠",
    onConfirm: async () => {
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
    }
  });
});


document.getElementById("batchMoveBtn").addEventListener("click", () => {
  const ids = [...state.selectedTabIds];
  if (ids.length === 0) return;
  const groupedCount = state.tabs.filter(
    (t) => state.selectedTabIds.has(t.id) && t.groupId && t.groupId !== -1
  ).length;
  const extraHint = groupedCount > 0 ? `其中 ${groupedCount} 个标签的原分组归属将被解除。` : "";
  openConfirmModal({
    title: "确认移至新窗口",
    message: `确定要将已选中的 ${ids.length} 个标签页移至新窗口吗？${extraHint}`,
    confirmLabel: "确认移动",
    onConfirm: async () => {
      const win = await chrome.windows.create({ tabId: ids[0] });
      if (ids.length > 1) {
        await chrome.tabs.move(ids.slice(1), { windowId: win.id, index: -1 });
      }
      state.selectedTabIds.clear();
      updateBatchBar();
      setStatus(`已将 ${ids.length} 个标签移至新窗口`);
      await loadTabs();
    }
  });
});

document.getElementById("batchCloseBtn").addEventListener("click", () => {
  const toClose = state.tabs.filter((t) => state.selectedTabIds.has(t.id));
  if (toClose.length === 0) return;
  openConfirmModal({
    title: "确认批量关闭",
    message: `确定要关闭已选中的 ${toClose.length} 个标签页吗？`,
    confirmLabel: "确认关闭",
    onConfirm: async () => {
      state.selectedTabIds.clear();
      updateBatchBar();
      await closeTabsByIds(toClose, `已批量关闭 ${toClose.length} 个标签`);
    }
  });
});

undoBtn.addEventListener("click", async () => {
  if (state.lastClosedTabs.length === 0) return;
  const items = [...state.lastClosedTabs];
  clearUndo();
  let openWindowIds = new Set();
  try {
    const wins = await chrome.windows.getAll();
    openWindowIds = new Set(wins.map((w) => w.id));
  } catch {
    openWindowIds = new Set();
  }
  let restored = 0;
  for (const item of items) {
    const createProps = {
      url: item.url,
      active: false,
      pinned: Boolean(item.pinned)
    };
    if (item.windowId && openWindowIds.has(item.windowId)) {
      createProps.windowId = item.windowId;
      if (Number.isFinite(item.index)) {
        createProps.index = item.index;
      }
    }
    try {
      await chrome.tabs.create(createProps);
      restored++;
    } catch {
      if ("index" in createProps) {
        delete createProps.index;
        try {
          await chrome.tabs.create(createProps);
          restored++;
        } catch {
          // ignore un-restorable URL
        }
      }
    }
  }
  setStatus(`已撤销并恢复 ${restored} 个标签页`);
  await loadTabs();
});


allWindowsToggle.addEventListener("change", () => {
  state.allWindows = allWindowsToggle.checked;
  loadTabs();
});

let reloadTimer = null;
function scheduleReload() {
  if (state.isReorderingTab || Date.now() < state.suppressAutoReloadUntil) return;
  if (reloadTimer) clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => {
    reloadTimer = null;
    if (state.isReorderingTab || Date.now() < state.suppressAutoReloadUntil) return;
    loadTabs();
  }, 120);
}


contentList.addEventListener("scroll", closeTabContextMenu);

document.addEventListener(
  "click",
  (e) => {
    const gMenu = document.getElementById("groupContextMenu");
    if (gMenu) {
      if (gMenu.contains(e.target)) return;
      if (performance.now() - uiMeta.groupContextMenuOpenedAt < 150) return;
      e.preventDefault();
      e.stopPropagation();
      closeGroupContextMenu();
      return;
    }
    const menu = document.getElementById("tabContextMenu");
    if (!menu || menu.contains(e.target)) return;
    if (performance.now() - uiMeta.tabContextMenuOpenedAt < 150) return;
    e.preventDefault();
    e.stopPropagation();
    closeTabContextMenu();
  },
  true
);

document.addEventListener(
  "auxclick",
  (e) => {
    const gMenu = document.getElementById("groupContextMenu");
    if (gMenu) {
      if (gMenu.contains(e.target)) return;
      if (e.button === 2 || performance.now() - uiMeta.groupContextMenuOpenedAt < 150) return;
      e.preventDefault();
      e.stopPropagation();
      closeGroupContextMenu();
      return;
    }
    const menu = document.getElementById("tabContextMenu");
    if (!menu || menu.contains(e.target)) return;
    if (e.button === 2 || performance.now() - uiMeta.tabContextMenuOpenedAt < 150) return;
    e.preventDefault();
    e.stopPropagation();
    closeTabContextMenu();
  },
  true
);


document.addEventListener("dragover", (e) => {
  if (!state.draggedDockGroup) return;
  const insideDock = groupsDockWrap && groupsDockWrap.contains(e.target);
  if (insideDock) {
    clearGroupDissolveHint(false);
    return;
  }
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
  showGroupDissolveHint(state.draggedDockGroup.title);
});

document.addEventListener("drop", async (e) => {
  if (!state.draggedDockGroup) return;
  const insideDock = groupsDockWrap && groupsDockWrap.contains(e.target);
  if (insideDock) {
    clearGroupDissolveHint(true);
    return;
  }
  e.preventDefault();
  const dragged = state.draggedDockGroup;
  state.draggedDockGroup = null;
  clearGroupDissolveHint(true);
  try {
    await chrome.tabs.ungroup(dragged.tabIds);
    if (state.activeGroupId === dragged.groupId) state.activeGroupId = null;
    if (state.editingNativeGroupId === dragged.groupId) state.editingNativeGroupId = null;
    if (state.feedModeGroupId === dragged.groupId) state.feedModeGroupId = null;
    setStatus(`已解散分组「${dragged.title || "未命名分组"}」`);
    await loadTabs();
  } catch (err) {
    console.error("Failed to ungroup dragged dock group:", err);
  }
});

document.addEventListener("click", () => {
  closeDomainPopover();
  let needGroupsRefresh = false;
  if (state.activeGroupId !== null) {
    state.activeGroupId = null;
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

if (viewOptionsBtn && viewOptionsPopover) {
  viewOptionsBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    const isOpen = !viewOptionsPopover.classList.contains("hidden");
    if (isOpen) {
      closeViewOptionsPopover();
    } else {
      closeDomainPopover();
      viewOptionsPopover.classList.remove("hidden");
      viewOptionsBtn.setAttribute("aria-expanded", "true");
    }
  });

  document.addEventListener("click", (e) => {
    if (!viewOptionsPopover.classList.contains("hidden") && viewOptionsAnchor && !viewOptionsAnchor.contains(e.target)) {
      closeViewOptionsPopover();
    }
  });
}

document.querySelectorAll("[data-vo-group]").forEach((btn) => {
  btn.addEventListener("click", async () => {
    const nextGroup = btn.dataset.voGroup || "none";
    if (state.settings.groupBy === nextGroup) {
      closeViewOptionsPopover();
      return;
    }
    state.settings.groupBy = nextGroup;
    state.selectedIndex = state.query.trim() ? 0 : -1;
    syncGroupButtons();
    await chrome.storage.local.set({ tabflowSettings: state.settings });
    render();
    closeViewOptionsPopover();
  });
});

document.querySelectorAll("[data-vo-sort]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const nextSort = btn.dataset.voSort || "default";
    if (state.sortBy === nextSort) {
      closeViewOptionsPopover();
      return;
    }
    state.sortBy = nextSort;
    state.selectedIndex = state.query.trim() ? 0 : -1;
    syncGroupButtons();
    applyFilter();
    closeViewOptionsPopover();
  });
});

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

const cardPreviewToggleBtn = document.getElementById("cardPreviewToggleBtn");
if (cardPreviewToggleBtn) {
  cardPreviewToggleBtn.addEventListener("click", async () => {
    if (!state.hasTabPreviewPermission) {
      const granted = await requestTabPreviewPermission();
      if (!granted) {
        setStatus("未授予截图权限，无法开启卡片预览");
        return;
      }
      state.settings.showCardThumbnails = true;
    } else {
      state.settings.showCardThumbnails = !state.settings.showCardThumbnails;
    }
    if (state.settings.showCardThumbnails && state.hasTabPreviewPermission && Object.keys(state.thumbnails).length === 0) {
      await loadThumbnails();
    }
    syncLayoutButtons();
    await chrome.storage.local.set({ tabflowSettings: state.settings });
    render();
  });
}

document.querySelectorAll("#stateLegendBar .legend-chip").forEach((btn) => {
  btn.addEventListener("click", () => {
    const nextStatus = btn.dataset.status;
    state.statusFilter = state.statusFilter === nextStatus ? null : nextStatus;
    state.selectedIndex = state.query.trim() ? 0 : -1;
    updateStateLegendCounts();
    applyFilter();
  });
});

async function init() {
  await loadSettings();
  state.hasTabPreviewPermission = await hasTabPreviewPermission();
  if (state.settings.enableTabPreview !== false && state.hasTabPreviewPermission) {
    await loadThumbnails();
  }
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
      if (
        info.status === "complete" ||
        info.title ||
        info.pinned !== undefined ||
        info.discarded !== undefined ||
        info.audible !== undefined ||
        info.groupId !== undefined
      ) {
        scheduleReload();
      }
    });
    if (chrome.tabGroups) {
      chrome.tabGroups.onCreated.addListener(scheduleReload);
      chrome.tabGroups.onUpdated.addListener(scheduleReload);
      chrome.tabGroups.onRemoved.addListener(scheduleReload);
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    const changedThumbIds = handleThumbnailStorageChange(changes);
    if (changedThumbIds.length === 0) return;
    if (state.view === "groups" && state.flashSortMode) {
      render();
    } else if (state.view === "tabs" && state.settings.layoutMode === "card" && state.settings.showCardThumbnails) {
      updateTabThumbnailsInDOM(changedThumbIds);
    }
  });
  await loadTabs();
  searchInput.focus();
}

Object.assign(appActions, {
  render,
  loadTabs,
  switchView,
  applyFilter,
  updateStateLegendCounts,
  updateClearButtonState,
  updateDomainFilterUI,
  openDomainPopover,
  closeDomainPopover,
  syncLayoutButtons,
  syncGroupButtons,
  openBatchGroupModal,
  openBatchSnapshotModal,
  updateBatchBar,
  closeTabContextMenu,
  openTabContextMenu,
  createNativeGroupWithTabs,
  getNextGroupColor
});

bindDomainPopoverEvents();
bindSnapshotEvents();
bindSettingsEvents();
initMarqueeObserver();
init();
