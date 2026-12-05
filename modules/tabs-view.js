import {
  FALLBACK_ICON,
  GROUP_COLORS,
  GROUP_COLOR_HEX,
  state,
  contentList,
  dedupeBar,
  dedupeCountText,
  cleanDedupeConfirmBtn,
  dedupeBtn,
  discardBar,
  discardMinutesSelect,
  discardCountText,
  discardConfirmBtn,
  discardBtn,
  batchBar,
  batchCountText,
  batchGroupBtn,
  batchSnapshotBtn,
  multiSelectBtn,
  uiMeta,
  appActions
} from "./state.js";
import {
  formatRelativeTime,
  formatDisplayUrl,
  getDomain,
  getDuplicateGroups,
  getDuplicateIds,
  getDateBucket,
  getStatusBucket,
  getSearchTerms,
  appendHighlightedText,
  setStatus,
  switchToTab,
  closeTabsByIds,
  createStateSprite
} from "./utils.js";
import {
  closeGroupContextMenu,
  openGroupContextMenu,
  renderGroupsView
} from "./groups-view.js";
import { openConfirmModal } from "./snapshots-view.js";

export function updateDedupeBar() {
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


export function updateBatchBar() {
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

export function updateTabSelectionsInDOM() {
  contentList.querySelectorAll(".tab-item[data-tab-id]").forEach((row) => {
    const cb = row.querySelector(".tab-checkbox");
    if (!cb) return;
    cb.checked = state.selectedTabIds.has(Number(row.dataset.tabId));
  });
}

export function updateTabThumbnailsInDOM(changedIds) {
  if (!changedIds || changedIds.length === 0) return;
  if (state.view !== "tabs" || state.settings.layoutMode !== "card" || !state.settings.showCardThumbnails || state.settings.enableTabPreview === false) {
    return;
  }
  const tabById = new Map(state.tabs.map((t) => [String(t.id), t]));
  for (const id of changedIds) {
    const key = String(id);
    const row = contentList.querySelector(`.tab-item[data-tab-id="${CSS.escape(key)}"]`);
    if (!row || row.classList.contains("is-list-row")) continue;
    const tab = tabById.get(key);
    const thumb = state.thumbnails[key];
    const shouldShow = Boolean(tab && thumb && thumb.dataUrl && (!thumb.url || thumb.url === tab.url));
    const existingWrap = row.querySelector(".tab-card-thumb");
    if (!shouldShow) {
      if (existingWrap) existingWrap.remove();
      continue;
    }
    if (existingWrap) {
      const img = existingWrap.querySelector("img");
      if (img) img.src = thumb.dataUrl;
      continue;
    }
    const thumbWrap = document.createElement("div");
    thumbWrap.className = "tab-card-thumb";
    const thumbImg = document.createElement("img");
    thumbImg.loading = "lazy";
    thumbImg.decoding = "async";
    thumbImg.src = thumb.dataUrl;
    thumbImg.alt = "";
    thumbWrap.appendChild(thumbImg);
    const titleEl = row.querySelector(".tab-title");
    if (titleEl) {
      row.insertBefore(thumbWrap, titleEl);
    } else {
      row.appendChild(thumbWrap);
    }
  }
}

export function toggleTabSelection(tabId, shiftKey) {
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
      updateTabSelectionsInDOM();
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


function appendTabContextTags(container, tab, dedupeRole, hideGroupTag) {
  if (dedupeRole === "keep" || dedupeRole === "dupe") {
    const roleTag = document.createElement("span");
    roleTag.className = `tab-tag ${dedupeRole === "keep" ? "keep-tag" : "dupe-tag"}`;
    roleTag.textContent = dedupeRole === "keep" ? "保留" : "重复";
    container.appendChild(roleTag);
  }

  if (!hideGroupTag && tab.groupId && tab.groupId !== -1 && state.tabGroupColorMap.has(tab.groupId)) {
    const gInfo = state.tabGroupColorMap.get(tab.groupId);
    const gTag = document.createElement("span");
    gTag.className = "tab-tag native-group-tag";
    gTag.textContent = gInfo.title || "未命名";
    gTag.title = gInfo.title ? `Chrome 分组: ${gInfo.title}` : "Chrome 分组: 未命名分组";
    if (gInfo.color) {
      gTag.style.setProperty("--group-color", gInfo.color);
    }
    container.appendChild(gTag);
  }

  if (state.allWindows && state.windowIndexMap.size > 1) {
    const winTag = document.createElement("span");
    winTag.className = "tab-tag win-tag";
    const wNum = state.windowIndexMap.get(tab.windowId);
    winTag.textContent = tab.windowId === state.currentWindowId ? "当前" : `W${wNum}`;
    container.appendChild(winTag);
  }
}

function getValidGroupId(tab) {
  return tab && tab.groupId && tab.groupId !== -1 && state.tabGroupColorMap.has(tab.groupId)
    ? tab.groupId
    : null;
}

export function createTabRow(tab, isSelected, terms, dedupeRole = null, options = {}) {
  const hideGroupTag = Boolean(options.hideGroupTag);
  const statusKey = getStatusBucket(tab).key;
  const row = document.createElement("div");
  row.className = `tab-item state-${statusKey}`;
  row.setAttribute("role", "option");
  row.setAttribute("aria-selected", isSelected ? "true" : "false");
  if (isSelected) row.classList.add("selected");
  if (tab.active && tab.windowId === state.currentWindowId) row.classList.add("current-tab");
  if (tab.pinned) row.classList.add("is-pinned-tab");
  if (tab.discarded) row.classList.add("is-discarded");
  if (dedupeRole === "dupe") row.classList.add("is-dupe-target");
  row.dataset.tabId = String(tab.id);
  row.title = tab.url || "";

  if (options.draggable) {
    row.draggable = true;
    row.addEventListener("dragstart", (e) => {
      if (e.target && e.target.closest("button, input")) {
        e.preventDefault();
        return;
      }
      state.draggedListTab = {
        tabId: tab.id,
        windowId: tab.windowId,
        index: tab.index,
        pinned: Boolean(tab.pinned),
        groupId: tab.groupId
      };
      row.classList.add("is-dragging");
      contentList.classList.add(tab.pinned ? "dragging-pinned" : "dragging-normal");
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", String(tab.id));
      }
    });
    row.addEventListener("dragend", () => {
      state.draggedListTab = null;
      row.classList.remove("is-dragging");
      contentList.classList.remove("dragging-pinned", "dragging-normal");
      contentList
        .querySelectorAll(".tab-item.drag-over-top, .tab-item.drag-over-bottom, .tab-item.drag-over-blocked")
        .forEach((el) => {
          el.classList.remove("drag-over-top", "drag-over-bottom", "drag-over-blocked");
          el.removeAttribute("data-drop-blocked-hint");
        });
      contentList
        .querySelectorAll(".flat-native-group-header.drag-over-group")
        .forEach((el) => el.classList.remove("drag-over-group"));
    });
    row.addEventListener("dragover", (e) => {
      const dragged = state.draggedListTab;
      if (!dragged || dragged.tabId === tab.id) return;
      if (Boolean(dragged.pinned) !== Boolean(tab.pinned)) {
        if (e.dataTransfer) e.dataTransfer.dropEffect = "none";
        contentList
          .querySelectorAll(".tab-item.drag-over-top, .tab-item.drag-over-bottom, .tab-item.drag-over-blocked")
          .forEach((el) => {
            if (el !== row) {
              el.classList.remove("drag-over-top", "drag-over-bottom", "drag-over-blocked");
              el.removeAttribute("data-drop-blocked-hint");
            }
          });
        row.classList.remove("drag-over-top", "drag-over-bottom");
        row.classList.add("drag-over-blocked");
        row.dataset.dropBlockedHint = dragged.pinned
          ? "固定标签仅限固定区内排序"
          : "普通标签不能拖入固定区";
        setStatus(
          dragged.pinned
            ? "固定标签仅支持在固定区内排序（右键可取消固定）"
            : "普通标签不能拖入固定标签区（右键可先固定）"
        );
        return;
      }
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      contentList
        .querySelectorAll(".tab-item.drag-over-top, .tab-item.drag-over-bottom, .tab-item.drag-over-blocked")
        .forEach((el) => {
          if (el !== row) {
            el.classList.remove("drag-over-top", "drag-over-bottom", "drag-over-blocked");
            el.removeAttribute("data-drop-blocked-hint");
          }
        });
      row.classList.remove("drag-over-blocked");
      row.removeAttribute("data-drop-blocked-hint");
      const rect = row.getBoundingClientRect();
      const isList = row.classList.contains("is-list-row");
      const placeAfter = isList
        ? e.clientY >= rect.top + rect.height / 2
        : e.clientX >= rect.left + rect.width / 2;
      row.classList.toggle("drag-over-top", !placeAfter);
      row.classList.toggle("drag-over-bottom", placeAfter);
    });
    row.addEventListener("dragleave", (e) => {
      if (e.relatedTarget && row.contains(e.relatedTarget)) return;
      row.classList.remove("drag-over-top", "drag-over-bottom", "drag-over-blocked");
      row.removeAttribute("data-drop-blocked-hint");
    });
    row.addEventListener("drop", async (e) => {
      row.classList.remove("drag-over-top", "drag-over-bottom");
      const dragged = state.draggedListTab;
      if (!dragged || dragged.tabId === tab.id) return;
      if (Boolean(dragged.pinned) !== Boolean(tab.pinned)) return;
      e.preventDefault();
      e.stopPropagation();
      state.draggedListTab = null;

      const rect = row.getBoundingClientRect();
      const isList = row.classList.contains("is-list-row");
      const placeAfter = isList
        ? e.clientY >= rect.top + rect.height / 2
        : e.clientX >= rect.left + rect.width / 2;

      // Optimistically move DOM node before dragend fires to prevent snap-back flash
      const draggedEl = contentList.querySelector(`.tab-item[data-tab-id="${dragged.tabId}"]`);
      if (draggedEl && draggedEl !== row) {
        draggedEl.classList.remove("is-dragging");
        if (placeAfter) {
          row.after(draggedEl);
        } else {
          row.before(draggedEl);
        }
      }

      let targetIndex = placeAfter ? tab.index + 1 : tab.index;
      if (dragged.windowId === tab.windowId && dragged.index < targetIndex) {
        targetIndex--;
      }
      targetIndex = Math.max(0, targetIndex);

      const draggedGid = getValidGroupId(dragged);
      const targetGid = getValidGroupId(tab);

      state.isReorderingTab = true;
      try {
        if (!dragged.pinned) {
          if (targetGid !== null && draggedGid !== targetGid) {
            if (dragged.windowId !== tab.windowId) {
              await chrome.tabs.move(dragged.tabId, { windowId: tab.windowId, index: -1 });
            }
            await chrome.tabs.group({ tabIds: [dragged.tabId], groupId: targetGid });
            const [freshDragged, freshTarget] = await Promise.all([
              chrome.tabs.get(dragged.tabId),
              chrome.tabs.get(tab.id)
            ]);
            let nextIndex = placeAfter ? freshTarget.index + 1 : freshTarget.index;
            if (freshDragged.windowId === freshTarget.windowId && freshDragged.index < nextIndex) {
              nextIndex--;
            }
            await chrome.tabs.move(dragged.tabId, {
              windowId: freshTarget.windowId,
              index: Math.max(0, nextIndex)
            });
          } else if (targetGid === null && draggedGid !== null) {
            await chrome.tabs.ungroup(dragged.tabId);
            const [freshDragged, freshTarget] = await Promise.all([
              chrome.tabs.get(dragged.tabId),
              chrome.tabs.get(tab.id)
            ]);
            let nextIndex = placeAfter ? freshTarget.index + 1 : freshTarget.index;
            if (freshDragged.windowId === freshTarget.windowId && freshDragged.index < nextIndex) {
              nextIndex--;
            }
            await chrome.tabs.move(dragged.tabId, {
              windowId: freshTarget.windowId,
              index: Math.max(0, nextIndex)
            });
          } else {
            await chrome.tabs.move(dragged.tabId, { windowId: tab.windowId, index: targetIndex });
          }
        } else {
          await chrome.tabs.move(dragged.tabId, { windowId: tab.windowId, index: targetIndex });
        }
      } catch (err) {
        console.error("Failed to reorder tab:", err);
        setStatus("移动标签失败，请重试");
      } finally {
        state.isReorderingTab = false;
        state.suppressAutoReloadUntil = Date.now() + 240;
      }
      await appActions.loadTabs();
    });
  }

  const isListMode = state.settings.layoutMode === "list";

  const createSelectionCheckbox = () => {
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.className = "tab-checkbox";
    cb.checked = state.selectedTabIds.has(tab.id);
    cb.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleTabSelection(tab.id, e.shiftKey);
    });
    return cb;
  };

  const img = document.createElement("img");
  img.className = "tab-favicon";
  img.draggable = false;
  img.decoding = "async";
  img.src = tab.favIconUrl && tab.favIconUrl.startsWith("http") ? tab.favIconUrl : FALLBACK_ICON;
  img.addEventListener("error", () => {
    img.src = FALLBACK_ICON;
  });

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

  const closeBtn = document.createElement("button");
  closeBtn.className = "tab-mini-btn close-btn";
  closeBtn.title = "关闭此标签页（或鼠标中键关闭）";
  closeBtn.setAttribute("aria-label", "关闭此标签页");
  closeBtn.textContent = "×";
  closeBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    closeTabsByIds([tab], `已关闭「${(tab.title || "标签页").slice(0, 16)}」`);
  });

  rowActions.appendChild(closeBtn);
  rightWrap.appendChild(rowActions);

  if (isListMode) {
    row.classList.add("is-list-row");

    if (state.multiSelect) {
      row.appendChild(createSelectionCheckbox());
    }

    row.appendChild(img);

    const listMain = document.createElement("div");
    listMain.className = "tab-list-main";

    const listTitleRow = document.createElement("div");
    listTitleRow.className = "tab-list-title-row";

    const titleEl = document.createElement("span");
    titleEl.className = "tab-title";
    appendHighlightedText(titleEl, tab.title || "无标题标签页", terms);
    listTitleRow.appendChild(titleEl);

    const listSprite = createStateSprite(tab);
    if (listSprite) {
      listTitleRow.appendChild(listSprite);
    }

    appendTabContextTags(listTitleRow, tab, dedupeRole, hideGroupTag);

    const urlEl = document.createElement("div");
    urlEl.className = "tab-url";
    appendHighlightedText(urlEl, formatDisplayUrl(tab.url || ""), terms);

    listMain.appendChild(listTitleRow);
    listMain.appendChild(urlEl);

    row.appendChild(listMain);
    row.appendChild(rightWrap);
  } else {
    // Top meta row: favicon + domain + relative time / hover actions
    const topRow = document.createElement("div");
    topRow.className = "tab-card-top";

    const sourceWrap = document.createElement("div");
    sourceWrap.className = "tab-card-source";

    if (state.multiSelect) {
      sourceWrap.appendChild(createSelectionCheckbox());
    }

    sourceWrap.appendChild(img);

    const domainEl = document.createElement("span");
    domainEl.className = "tab-domain-label";
    domainEl.textContent = getDomain(tab.url);
    sourceWrap.appendChild(domainEl);

    const cardSprite = createStateSprite(tab);
    if (cardSprite) {
      sourceWrap.appendChild(cardSprite);
    }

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
    appendTabContextTags(tagsWrap, tab, dedupeRole, hideGroupTag);

    if (tagsWrap.childNodes.length > 0) {
      subRow.appendChild(tagsWrap);
    }

    const cardBar = document.createElement("div");
    cardBar.className = "tab-card-bar";

    footerWrap.appendChild(subRow);
    footerWrap.appendChild(cardBar);

    row.appendChild(topRow);
    if (state.settings.showCardThumbnails && state.settings.enableTabPreview !== false) {
      const thumb = state.thumbnails[String(tab.id)];
      if (thumb && thumb.dataUrl && (!thumb.url || thumb.url === tab.url)) {
        const thumbWrap = document.createElement("div");
        thumbWrap.className = "tab-card-thumb";
        const thumbImg = document.createElement("img");
        thumbImg.loading = "lazy";
        thumbImg.decoding = "async";
        thumbImg.src = thumb.dataUrl;
        thumbImg.alt = "";
        thumbWrap.appendChild(thumbImg);
        row.appendChild(thumbWrap);
      }
    }
    row.appendChild(titleEl);
    row.appendChild(footerWrap);
  }

  row.addEventListener("click", (e) => {
    closeTabContextMenu();
    if (state.multiSelect) {
      toggleTabSelection(tab.id, e.shiftKey);
      const cb = row.querySelector(".tab-checkbox");
      if (cb) cb.checked = state.selectedTabIds.has(tab.id);
      return;
    }
    switchToTab(tab);
  });

  row.addEventListener("auxclick", (e) => {
    if (e.button === 1) {
      e.preventDefault();
      e.stopPropagation();
      closeTabsByIds([tab], `已关闭「${(tab.title || "标签页").slice(0, 16)}」`);
    }
  });

  row.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    openTabContextMenu(e, tab);
  });

  return row;
}


export function closeTabContextMenu() {
  const backdrop = document.getElementById("tabContextBackdrop");
  if (backdrop) backdrop.remove();
  const existing = document.getElementById("tabContextMenu");
  if (existing) existing.remove();
}

export async function openTabContextMenu(e, tab) {
  closeTabContextMenu();
  closeGroupContextMenu();
  appActions.closeDomainPopover();
  uiMeta.tabContextMenuOpenedAt = performance.now();

  const backdrop = document.createElement("div");
  backdrop.id = "tabContextBackdrop";
  backdrop.className = "tab-context-backdrop";
  backdrop.addEventListener("click", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (performance.now() - uiMeta.tabContextMenuOpenedAt < 150) return;
    closeTabContextMenu();
  });
  backdrop.addEventListener("auxclick", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    if (ev.button === 2 || performance.now() - uiMeta.tabContextMenuOpenedAt < 150) return;
    closeTabContextMenu();
  });
  backdrop.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    ev.stopPropagation();
    closeTabContextMenu();
  });
  backdrop.addEventListener("wheel", (ev) => ev.preventDefault(), { passive: false });

  const menu = document.createElement("div");
  menu.id = "tabContextMenu";
  menu.className = "tab-context-menu";
  menu.addEventListener("click", (ev) => ev.stopPropagation());

  const addItem = (svgInner, labelText, onClick, isDanger = false) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `tab-ctx-item${isDanger ? " danger" : ""}`;
    btn.innerHTML = `<svg class="group-more-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${svgInner}</svg><span></span>`;
    btn.querySelector("span").textContent = labelText;
    btn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      closeTabContextMenu();
      await onClick();
    });
    menu.appendChild(btn);
    return btn;
  };

  const addSep = () => {
    const sep = document.createElement("div");
    sep.className = "tab-ctx-sep";
    menu.appendChild(sep);
  };

  if (state.view === "groups" && !tab.active) {
    addItem(
      '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
      "切换到此标签页",
      () => switchToTab(tab)
    );
  }

  addItem(
    '<path d="M12 17v5"/><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
    tab.pinned ? "取消固定标签页" : "固定标签页",
    async () => {
      await chrome.tabs.update(tab.id, { pinned: !tab.pinned });
      setStatus(tab.pinned ? "已取消固定" : "已固定标签页");
      await appActions.loadTabs();
    }
  );

  if (!tab.active && !tab.pinned && !tab.audible && !tab.discarded) {
    addItem(
      '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>',
      "休眠释放内存",
      async () => {
        try {
          await chrome.tabs.discard(tab.id);
          setStatus(`已休眠「${(tab.title || "标签页").slice(0, 14)}」`);
          await appActions.loadTabs();
        } catch {
          setStatus("该标签页暂不支持休眠");
        }
      }
    );
  } else {
    addItem(
      '<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>',
      "重新加载标签页",
      async () => {
        await chrome.tabs.reload(tab.id);
        setStatus(`已重新加载「${(tab.title || "标签页").slice(0, 14)}」`);
        await appActions.loadTabs();
      }
    );
  }

  if (!tab.pinned) {
    let winGroups = [];
    try {
      winGroups = await chrome.tabGroups.query({ windowId: tab.windowId });
    } catch {
      winGroups = [];
    }

    const groupBtn = document.createElement("button");
    groupBtn.type = "button";
    groupBtn.className = "tab-ctx-item has-sub";
    groupBtn.innerHTML = '<svg class="group-more-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg><span style="flex:1">移入分组</span><span class="tab-ctx-caret">▸</span>';
    menu.appendChild(groupBtn);

    const subList = document.createElement("div");
    subList.className = "tab-ctx-sublist hidden";

    for (const g of winGroups) {
      const isCurrentGroup = tab.groupId === g.id;
      const subBtn = document.createElement("button");
      subBtn.type = "button";
      subBtn.className = `tab-ctx-subitem${isCurrentGroup ? " is-active" : ""}`;
      const dot = document.createElement("span");
      dot.className = "group-dock-dot";
      dot.style.background = GROUP_COLOR_HEX[g.color] || GROUP_COLOR_HEX.blue;
      const gName = document.createElement("span");
      gName.className = "tab-ctx-subname";
      gName.textContent = g.title || "未命名分组";
      subBtn.append(dot, gName);
      if (isCurrentGroup) {
        const check = document.createElement("span");
        check.textContent = "✓";
        check.style.color = "var(--accent)";
        subBtn.appendChild(check);
      }
      subBtn.addEventListener("click", async (ev) => {
        ev.stopPropagation();
        closeTabContextMenu();
        await chrome.tabs.group({ tabIds: [tab.id], groupId: g.id });
        state.selectedUngroupedTabIds.delete(tab.id);
        setStatus(`已移入分组「${g.title || "未命名分组"}」`);
        await appActions.loadTabs();
      });
      subList.appendChild(subBtn);
    }

    const newGrpBtn = document.createElement("button");
    newGrpBtn.type = "button";
    newGrpBtn.className = "tab-ctx-subitem is-new";
    newGrpBtn.textContent = "+ 新建分组...";
    newGrpBtn.addEventListener("click", async (ev) => {
      ev.stopPropagation();
      closeTabContextMenu();
      if (state.view === "groups" && !state.flashSortMode) {
        state.activeGroupId = null;
        state.dockCreatePendingTabIds = [tab.id];
        state.dockCreatingGroup = true;
        renderGroupsView();
        setStatus("请输入新分组名称");
        return;
      }
      await appActions.openBatchGroupModal("single", tab);
    });
    subList.appendChild(newGrpBtn);

    groupBtn.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const isOpen = !subList.classList.contains("hidden");
      subList.classList.toggle("hidden", isOpen);
      groupBtn.classList.toggle("is-open", !isOpen);
    });
    menu.appendChild(subList);

    if (tab.groupId && tab.groupId !== -1) {
      addItem(
        '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="13" width="8" height="8" rx="1.5"/>',
        "移出当前分组",
        async () => {
          await chrome.tabs.ungroup(tab.id);
          setStatus("已将标签移出分组");
          await appActions.loadTabs();
        }
      );
    }
  }

  addSep();

  const domain = getDomain(tab.url);
  addItem(
    '<polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/>',
    `筛选同站 (${domain})`,
    () => {
      state.selectedDomains = new Set([domain]);
      if (state.view !== "tabs") {
        appActions.switchView("tabs");
      }
      appActions.updateDomainFilterUI();
      state.selectedIndex = state.query.trim() ? 0 : -1;
      appActions.applyFilter();
    }
  );

  if (tab.url) {
    addItem(
      '<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
      "复制页面网址",
      async () => {
        try {
          await navigator.clipboard.writeText(tab.url);
          setStatus("已复制标签页网址");
        } catch {
          setStatus("复制失败");
        }
      }
    );
  }

  addItem(
    '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
    "移至新窗口",
    async () => {
      await chrome.windows.create({ tabId: tab.id });
      setStatus("已移至新窗口");
      await appActions.loadTabs();
    }
  );

  addSep();

  addItem(
    '<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>',
    "关闭标签页",
    () => closeTabsByIds([tab], `已关闭「${(tab.title || "标签页").slice(0, 16)}」`),
    true
  );

  document.body.appendChild(backdrop);
  document.body.appendChild(menu);
  const rect = menu.getBoundingClientRect();
  const margin = 8;
  const left = Math.min(e.clientX, window.innerWidth - rect.width - margin);
  const top = Math.min(e.clientY, window.innerHeight - rect.height - margin);
  menu.style.left = `${Math.max(margin, left)}px`;
  menu.style.top = `${Math.max(margin, top)}px`;
}


export function renderAllView() {
  const prevScroll = contentList.scrollTop;
  if (state.filteredTabs.length === 0) {
    contentList.innerHTML = '<div class="empty-state">没有找到匹配的标签页</div>';
    return;
  }
  const terms = getSearchTerms();
  const gridClass = state.settings.layoutMode === "list" ? "tab-grid is-list" : "tab-grid";

  const useNativeGroupHeaders =
    state.sortBy === "default" && state.filteredTabs.some((tab) => getValidGroupId(tab) !== null);

  const canDragReorder = state.sortBy === "default";

  if (!useNativeGroupHeaders) {
    const grid = document.createElement("div");
    grid.className = gridClass;
    state.filteredTabs.forEach((tab, idx) => {
      grid.appendChild(createTabRow(tab, idx === state.selectedIndex, terms, null, { draggable: canDragReorder }));
    });
    contentList.innerHTML = "";
    contentList.appendChild(grid);
    contentList.scrollTop = prevScroll;
    return;
  }

  const runs = [];
  state.filteredTabs.forEach((tab, idx) => {
    const gid = getValidGroupId(tab);
    const lastRun = runs[runs.length - 1];
    if (lastRun && lastRun.groupId === gid) {
      lastRun.items.push({ tab, idx });
    } else {
      runs.push({ groupId: gid, items: [{ tab, idx }] });
    }
  });

  const sections = document.createElement("div");
  sections.className = "flat-sections";
  let visibleIdx = 0;

  for (const run of runs) {
    if (run.groupId === null) {
      const grid = document.createElement("div");
      grid.className = gridClass;
      for (const { tab } of run.items) {
        const selected = visibleIdx === state.selectedIndex;
        visibleIdx++;
        grid.appendChild(createTabRow(tab, selected, terms, null, { draggable: canDragReorder }));
      }
      sections.appendChild(grid);
      continue;
    }

    const gInfo = state.tabGroupColorMap.get(run.groupId);
    const isCollapsed = state.collapsedFlatGroups.has(run.groupId);
    const groupWrap = document.createElement("div");
    groupWrap.className = `flat-native-group${isCollapsed ? " collapsed" : ""}`;
    if (gInfo && gInfo.color) {
      groupWrap.style.setProperty("--group-color", gInfo.color);
    }

    const header = document.createElement("div");
    header.className = "flat-native-group-header";
    header.title = "点击折叠/展开 · 右键管理分组";
    header.setAttribute("aria-expanded", String(!isCollapsed));
    header.addEventListener("click", (ev) => {
      if (state.editingNativeGroupId === run.groupId) return;
      ev.stopPropagation();
      const nextCollapsed = !state.collapsedFlatGroups.has(run.groupId);
      if (nextCollapsed) {
        state.collapsedFlatGroups.add(run.groupId);
      } else {
        state.collapsedFlatGroups.delete(run.groupId);
      }
      groupWrap.classList.toggle("collapsed", nextCollapsed);
      header.setAttribute("aria-expanded", String(!nextCollapsed));
      syncSelectedIndexAfterCollapseToggle();
    });
    header.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      const allGroupTabs = state.tabs.filter((t) => t.groupId === run.groupId);
      openGroupContextMenu(ev, run.groupId, gInfo, allGroupTabs);
    });
    if (canDragReorder) {
      header.addEventListener("dragover", (ev) => {
        const dragged = state.draggedListTab;
        if (!dragged || dragged.pinned || getValidGroupId(dragged) === run.groupId) return;
        ev.preventDefault();
        if (ev.dataTransfer) ev.dataTransfer.dropEffect = "move";
        header.classList.add("drag-over-group");
      });
      header.addEventListener("dragleave", (ev) => {
        if (ev.relatedTarget && header.contains(ev.relatedTarget)) return;
        header.classList.remove("drag-over-group");
      });
      header.addEventListener("drop", async (ev) => {
        header.classList.remove("drag-over-group");
        const dragged = state.draggedListTab;
        if (!dragged || dragged.pinned || getValidGroupId(dragged) === run.groupId) return;
        ev.preventDefault();
        ev.stopPropagation();
        state.draggedListTab = null;

        const draggedEl = contentList.querySelector(`.tab-item[data-tab-id="${dragged.tabId}"]`);
        const targetGrid = groupWrap.querySelector(".tab-grid");
        if (draggedEl && targetGrid) {
          draggedEl.classList.remove("is-dragging");
          targetGrid.appendChild(draggedEl);
        }

        state.isReorderingTab = true;
        try {
          await chrome.tabs.group({ tabIds: [dragged.tabId], groupId: run.groupId });
          setStatus(`已移入分组「${(gInfo && gInfo.title) || "未命名分组"}」`);
        } catch {
          setStatus("移入分组失败，请重试");
        } finally {
          state.isReorderingTab = false;
          state.suppressAutoReloadUntil = Date.now() + 240;
        }
        await appActions.loadTabs();
      });
    }

    const pill = document.createElement("span");
    pill.className = "flat-native-group-pill";

    const dot = document.createElement("span");
    dot.className = "flat-native-group-dot";
    pill.appendChild(dot);

    if (state.editingNativeGroupId === run.groupId) {
      pill.classList.add("is-editing");
      const input = document.createElement("input");
      input.type = "text";
      input.className = "flat-native-group-rename-input";
      input.maxLength = 20;
      input.value = (gInfo && gInfo.title) || "";
      input.placeholder = "输入组名";
      let handled = false;
      const commitRename = async () => {
        if (handled) return;
        handled = true;
        const nextTitle = input.value.trim().slice(0, 20);
        state.editingNativeGroupId = null;
        if (nextTitle !== ((gInfo && gInfo.title) || "")) {
          await chrome.tabGroups.update(run.groupId, { title: nextTitle });
          setStatus(`分组已重命名为「${nextTitle || "未命名分组"}」`);
          await appActions.loadTabs();
        } else {
          appActions.render();
        }
      };
      input.addEventListener("click", (ev) => ev.stopPropagation());
      input.addEventListener("keydown", (ev) => {
        ev.stopPropagation();
        if (ev.isComposing || ev.keyCode === 229) return;
        if (ev.key === "Enter") {
          ev.preventDefault();
          commitRename();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          handled = true;
          state.editingNativeGroupId = null;
          appActions.render();
        }
      });
      input.addEventListener("blur", commitRename);
      pill.appendChild(input);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    } else {
      const titleSpan = document.createElement("span");
      titleSpan.className = "flat-native-group-title";
      titleSpan.textContent = (gInfo && gInfo.title) || "未命名分组";
      pill.appendChild(titleSpan);
    }

    const line = document.createElement("span");
    line.className = "flat-native-group-line";

    const meta = document.createElement("span");
    meta.className = "flat-native-group-meta";

    const countSpan = document.createElement("span");
    countSpan.className = "flat-native-group-count";
    countSpan.textContent = String(run.items.length);

    const chevron = document.createElement("span");
    chevron.className = "flat-native-group-chevron";
    chevron.setAttribute("aria-hidden", "true");
    chevron.innerHTML =
      '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>';

    meta.appendChild(countSpan);
    meta.appendChild(chevron);

    header.appendChild(pill);
    header.appendChild(line);
    header.appendChild(meta);

    const grid = document.createElement("div");
    grid.className = gridClass;
    for (const { tab } of run.items) {
      const selected = !isCollapsed && visibleIdx === state.selectedIndex;
      if (!isCollapsed) visibleIdx++;
      grid.appendChild(createTabRow(tab, selected, terms, null, { hideGroupTag: true, draggable: canDragReorder }));
    }

    groupWrap.appendChild(header);
    groupWrap.appendChild(grid);
    sections.appendChild(groupWrap);
  }

  contentList.innerHTML = "";
  contentList.appendChild(sections);
  contentList.scrollTop = prevScroll;
}


export function renderGroupedView() {
  const prevScroll = contentList.scrollTop;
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

    if (!(mode === "status" && key === "pinned")) {
      const closeAllBtn = document.createElement("button");
      closeAllBtn.className = "mini-action-btn danger";
      closeAllBtn.textContent = "关闭";
      closeAllBtn.title = `关闭「${label}」内所有非固定标签`;
      closeAllBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const toClose = tabs.filter((t) => !t.pinned);
        if (toClose.length === 0) return;
        openConfirmModal({
          title: "确认批量关闭",
          message: `确定要关闭「${label}」中的 ${toClose.length} 个标签页吗？`,
          confirmLabel: "确认关闭",
          onConfirm: async () => {
            await closeTabsByIds(toClose, `已关闭 ${toClose.length} 个「${label}」标签`);
          }
        });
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
      syncSelectedIndexAfterCollapseToggle();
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
  contentList.scrollTop = prevScroll;
}


export function renderDedupeView() {
  const prevScroll = contentList.scrollTop;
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
    cleanGroupBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openConfirmModal({
        title: "确认清理重复标签",
        message: `确定要关闭「${g.title.slice(0, 20)}」的 ${g.dupeTabs.length} 个重复标签页吗？`,
        confirmLabel: "确认清理",
        onConfirm: async () => {
          await closeTabsByIds(g.dupeTabs, `已清理「${g.title.slice(0, 14)}」的 ${g.dupeTabs.length} 个重复标签`);
        }
      });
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
  contentList.scrollTop = prevScroll;
}

export function toggleDiscardExclude(tabId) {
  if (state.discardExcludedIds.has(tabId)) {
    state.discardExcludedIds.delete(tabId);
  } else {
    state.discardExcludedIds.add(tabId);
  }
  updateDiscardBar();
  renderDiscardView();
}

export function renderDiscardView() {
  const prevScroll = contentList.scrollTop;
  const baseCandidates = getDiscardBaseCandidates();

  if (baseCandidates.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    const title = document.createElement("div");
    title.className = "empty-title";
    title.textContent = "当前筛选下没有可休眠的标签页";
    const sub = document.createElement("div");
    sub.className = "empty-sub";
    sub.textContent = "可切换上方闲置时间阈值，或点击取消返回";
    empty.appendChild(title);
    empty.appendChild(sub);
    contentList.innerHTML = "";
    contentList.appendChild(empty);
    return;
  }

  const toDiscardCount = baseCandidates.filter((t) => !state.discardExcludedIds.has(t.id)).length;
  const frag = document.createDocumentFragment();
  const card = document.createElement("div");
  card.className = "domain-group";

  const header = document.createElement("div");
  header.className = "domain-header";

  const left = document.createElement("div");
  left.className = "domain-left";

  const name = document.createElement("span");
  name.className = "domain-name";
  name.textContent = `待休眠候选 (${toDiscardCount}/${baseCandidates.length})`;

  const hint = document.createElement("span");
  hint.className = "domain-count";
  hint.textContent = "已跳过当前、固定与播放中";

  left.appendChild(name);
  left.appendChild(hint);

  const actions = document.createElement("div");
  actions.className = "domain-actions";
  const toggleAllBtn = document.createElement("button");
  toggleAllBtn.className = "mini-action-btn";
  const allExcluded = toDiscardCount === 0;
  toggleAllBtn.textContent = allExcluded ? "全部勾选" : "全部保留";
  toggleAllBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (allExcluded) {
      for (const t of baseCandidates) state.discardExcludedIds.delete(t.id);
    } else {
      for (const t of baseCandidates) state.discardExcludedIds.add(t.id);
    }
    updateDiscardBar();
    renderDiscardView();
  });
  actions.appendChild(toggleAllBtn);
  header.appendChild(left);
  header.appendChild(actions);

  const itemsWrap = document.createElement("div");
  itemsWrap.className = "domain-items tab-grid is-list";

  for (const t of baseCandidates) {
    const isExcluded = state.discardExcludedIds.has(t.id);
    const row = document.createElement("div");
    row.className = isExcluded
      ? "discard-candidate-row is-discard-excluded"
      : "discard-candidate-row";

    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "discard-row-check";
    check.checked = !isExcluded;
    check.setAttribute("aria-label", `选择休眠 ${t.title || t.url}`);
    check.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleDiscardExclude(t.id);
    });

    const icon = document.createElement("img");
    icon.className = "tab-favicon";
    icon.decoding = "async";
    icon.src = t.favIconUrl && t.favIconUrl.startsWith("http") ? t.favIconUrl : FALLBACK_ICON;
    icon.addEventListener("error", () => {
      icon.src = FALLBACK_ICON;
    });

    const info = document.createElement("div");
    info.className = "discard-row-info";
    const titleEl = document.createElement("div");
    titleEl.className = "discard-row-title";
    titleEl.textContent = t.title || t.url || "未命名标签页";
    titleEl.title = t.url || "";
    const metaEl = document.createElement("div");
    metaEl.className = "discard-row-meta";
    metaEl.textContent = `${getDomain(t.url)} · ${formatRelativeTime(t.lastAccessed)}`;
    info.appendChild(titleEl);
    info.appendChild(metaEl);

    const keepBtn = document.createElement("button");
    keepBtn.type = "button";
    keepBtn.className = isExcluded
      ? "mini-action-btn discard-keep-btn is-kept"
      : "mini-action-btn discard-keep-btn";
    keepBtn.textContent = isExcluded ? "已保留" : "保留";
    keepBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleDiscardExclude(t.id);
    });

    row.addEventListener("click", () => toggleDiscardExclude(t.id));
    row.appendChild(check);
    row.appendChild(icon);
    row.appendChild(info);
    row.appendChild(keepBtn);
    itemsWrap.appendChild(row);
  }

  card.appendChild(header);
  card.appendChild(itemsWrap);
  frag.appendChild(card);
  contentList.innerHTML = "";
  contentList.appendChild(frag);
  contentList.scrollTop = prevScroll;
}

export function getVisibleTabRows() {
  if (state.view !== "tabs") return [];
  if (state.dedupeMode) {
    return Array.from(contentList.querySelectorAll(".tab-item"));
  }
  if (state.settings.groupBy && state.settings.groupBy !== "none") {
    return Array.from(contentList.querySelectorAll(".domain-group:not(.collapsed) .tab-item"));
  }
  return Array.from(contentList.querySelectorAll(".tab-item")).filter(
    (el) => !el.closest(".flat-native-group.collapsed")
  );
}

function syncSelectedIndexAfterCollapseToggle() {
  if (state.selectedIndex < 0) return;
  const visibleRows = getVisibleTabRows();
  const currentSelectedEl = contentList.querySelector(".tab-item.selected");
  if (currentSelectedEl && visibleRows.includes(currentSelectedEl)) {
    state.selectedIndex = visibleRows.indexOf(currentSelectedEl);
    return;
  }
  if (currentSelectedEl) {
    currentSelectedEl.classList.remove("selected");
    currentSelectedEl.setAttribute("aria-selected", "false");
  }
  state.selectedIndex = -1;
}

export function clearSelectionHighlight() {
  if (state.selectedIndex === -1) return;
  state.selectedIndex = -1;
  getVisibleTabRows().forEach((el) => {
    el.classList.remove("selected");
    el.setAttribute("aria-selected", "false");
  });
}

export function updateSelectionHighlight(newIndex) {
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

export function navigateTabGrid(direction) {
  const rows = getVisibleTabRows();
  if (rows.length === 0) return;
  if (state.selectedIndex < 0) {
    const initialIdx = direction === "up" || direction === "left" ? rows.length - 1 : 0;
    updateSelectionHighlight(initialIdx);
    return;
  }
  const curIdx = Math.max(0, Math.min(state.selectedIndex, rows.length - 1));

  if (state.settings.layoutMode === "list" || direction === "left" || direction === "right") {
    const delta = direction === "up" || direction === "left" ? -1 : 1;
    updateSelectionHighlight(curIdx + delta);
    return;
  }

  const curRect = rows[curIdx].getBoundingClientRect();
  const curCenterX = curRect.left + curRect.width / 2;
  const curCenterY = curRect.top + curRect.height / 2;
  const isDown = direction === "down";

  const candidates = [];
  for (let i = 0; i < rows.length; i++) {
    if (i === curIdx) continue;
    const r = rows[i].getBoundingClientRect();
    const cy = r.top + r.height / 2;
    const dy = cy - curCenterY;
    if (isDown ? dy > 10 : dy < -10) {
      candidates.push({ idx: i, absDy: Math.abs(dy), absDx: Math.abs(r.left + r.width / 2 - curCenterX) });
    }
  }

  if (candidates.length === 0) {
    updateSelectionHighlight(isDown ? 0 : rows.length - 1);
    return;
  }

  candidates.sort((a, b) => a.absDy - b.absDy);
  const nearestRowDy = candidates[0].absDy;
  const sameRow = candidates.filter((c) => Math.abs(c.absDy - nearestRowDy) <= 24);
  sameRow.sort((a, b) => a.absDx - b.absDx);
  updateSelectionHighlight(sameRow[0].idx);
}


export function getDiscardBaseCandidates() {
  const minMinutes = Number(discardMinutesSelect?.value || 0);
  const cutoff = minMinutes > 0 ? Date.now() - minMinutes * 60 * 1000 : 0;
  return state.tabs
    .filter((t) => {
      if (t.active || t.pinned || t.audible || t.discarded) return false;
      if (cutoff > 0 && (t.lastAccessed || 0) > cutoff) return false;
      return true;
    })
    .sort((a, b) => (a.lastAccessed || 0) - (b.lastAccessed || 0));
}

export function getDiscardCandidates() {
  return getDiscardBaseCandidates().filter((t) => !state.discardExcludedIds.has(t.id));
}

export function updateDiscardBar() {
  const baseCount = getDiscardBaseCandidates().length;
  const count = getDiscardCandidates().length;
  if (discardBar) discardBar.classList.toggle("hidden", !state.discardMode || state.view !== "tabs");
  if (discardBtn) discardBtn.classList.toggle("active", state.discardMode);
  if (discardCountText) {
    discardCountText.textContent = baseCount > count ? `待休眠 ${count}/${baseCount}` : `可休眠 ${count} 个`;
  }
  if (discardConfirmBtn) {
    discardConfirmBtn.textContent = `确认休眠 (${count})`;
    discardConfirmBtn.disabled = count === 0;
  }
}

