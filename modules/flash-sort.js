import {
  FALLBACK_ICON,
  GROUP_COLORS,
  GROUP_COLOR_HEX,
  state,
  contentList,
  appActions
} from "./state.js";
import {
  formatRelativeTime,
  formatDisplayUrl,
  getDomain,
  setStatus,
  switchToTab,
  closeTabsByIds
} from "./utils.js";

export function getFlashQueue(ungroupedTabs) {
  return ungroupedTabs.filter((t) => !state.flashSkippedIds.has(t.id));
}

export async function undoFlashAction() {
  const last = state.flashHistory.pop();
  if (!last) return;
  if (last.type === "skip") {
    state.flashSkippedIds.delete(last.tabId);
    setStatus("已撤销跳过");
    appActions.render();
    return;
  }
  if (last.type === "group" && last.tabIds && last.tabIds.length > 0) {
    try {
      await chrome.tabs.ungroup(last.tabIds);
      setStatus(`已撤销归入「${last.label || "分组"}」`);
    } catch {
      setStatus("无法撤销：部分标签页可能已关闭");
    }
    await appActions.loadTabs();
  }
}

export function renderFlashSortView(existingGroupsMap, ungroupedTabs) {
  const wrap = document.createElement("div");
  wrap.className = "flash-sort-wrap";

  const queue = getFlashQueue(ungroupedTabs);
  const skippedCount = ungroupedTabs.filter((t) => state.flashSkippedIds.has(t.id)).length;
  const totalUngrouped = ungroupedTabs.length;
  const processedRatio = totalUngrouped === 0 ? 100 : Math.round(((totalUngrouped - queue.length) / totalUngrouped) * 100);

  const header = document.createElement("div");
  header.className = "flash-sort-header";

  const headerLeft = document.createElement("div");
  headerLeft.className = "flash-sort-header-left";

  const progressText = document.createElement("span");
  progressText.className = "flash-progress-text";
  progressText.textContent = totalUngrouped === 0 ? "已全部归类" : `待归类 ${queue.length} / ${totalUngrouped}`;
  headerLeft.appendChild(progressText);

  if (skippedCount > 0 && queue.length > 0) {
    const resetSkipBtn = document.createElement("button");
    resetSkipBtn.type = "button";
    resetSkipBtn.className = "flash-skip-pill";
    resetSkipBtn.textContent = `已跳过 ${skippedCount} · 恢复`;
    resetSkipBtn.title = "点击重新审视已跳过的标签";
    resetSkipBtn.addEventListener("click", () => {
      state.flashSkippedIds.clear();
      appActions.render();
    });
    headerLeft.appendChild(resetSkipBtn);
  }

  const exitBtn = document.createElement("button");
  exitBtn.type = "button";
  exitBtn.className = "mini-action-btn";
  exitBtn.textContent = "退出";
  exitBtn.addEventListener("click", () => {
    state.flashSortMode = false;
    state.flashCreatingGroup = false;
    appActions.render();
  });

  header.appendChild(headerLeft);
  header.appendChild(exitBtn);
  wrap.appendChild(header);

  if (totalUngrouped > 0) {
    const progressTrack = document.createElement("div");
    progressTrack.className = "flash-progress-track";
    const progressFill = document.createElement("div");
    progressFill.className = "flash-progress-fill";
    progressFill.style.width = `${Math.max(4, processedRatio)}%`;
    progressTrack.appendChild(progressFill);
    wrap.appendChild(progressTrack);
  }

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
      appActions.render();
    });
    skippedEl.appendChild(resetBtn);
    wrap.appendChild(skippedEl);
    contentList.innerHTML = "";
    contentList.appendChild(wrap);
    return;
  }

  const currentTab = queue[0];
  const currentDomain = getDomain(currentTab.url);
  const sameDomainQueue = queue.filter((t) => getDomain(t.url) === currentDomain);

  const cardStack = document.createElement("div");
  cardStack.className = "flash-card-stack";
  if (queue.length > 1) {
    const backdrop = document.createElement("div");
    backdrop.className = "flash-card-backdrop";
    cardStack.appendChild(backdrop);
  }

  const card = document.createElement("div");
  card.className = "flash-sort-card";

  const cardTop = document.createElement("div");
  cardTop.className = "flash-sort-card-top";

  const favWrap = document.createElement("div");
  favWrap.className = "flash-sort-favicon-wrap";
  const fav = document.createElement("img");
  fav.className = "flash-sort-favicon";
  fav.src =
    currentTab.favIconUrl && currentTab.favIconUrl.startsWith("http")
      ? currentTab.favIconUrl
      : FALLBACK_ICON;
  fav.addEventListener("error", () => {
    fav.src = FALLBACK_ICON;
  });
  favWrap.appendChild(fav);

  const domEl = document.createElement("span");
  domEl.className = "flash-sort-domain";
  domEl.textContent = currentDomain;

  const metaRight = document.createElement("div");
  metaRight.className = "flash-sort-meta-right";

  if (currentTab.audible) {
    const st = document.createElement("span");
    st.className = "tab-tag";
    st.textContent = "播放中";
    metaRight.appendChild(st);
  } else if (currentTab.discarded) {
    const st = document.createElement("span");
    st.className = "tab-tag discarded";
    st.textContent = "已休眠";
    metaRight.appendChild(st);
  }

  const timeEl = document.createElement("span");
  timeEl.className = "flash-sort-time";
  timeEl.textContent = formatRelativeTime(currentTab.lastAccessed) || "刚刚";
  metaRight.appendChild(timeEl);

  const inspectBtn = document.createElement("button");
  inspectBtn.type = "button";
  inspectBtn.className = "flash-inspect-btn";
  inspectBtn.textContent = "查看 ↗";
  inspectBtn.title = "切换到该标签页查看内容";
  inspectBtn.addEventListener("click", () => switchToTab(currentTab));
  metaRight.appendChild(inspectBtn);

  cardTop.appendChild(favWrap);
  cardTop.appendChild(domEl);
  cardTop.appendChild(metaRight);

  const titleEl = document.createElement("div");
  titleEl.className = "flash-sort-title";
  titleEl.textContent = currentTab.title || "无标题标签页";

  const urlEl = document.createElement("div");
  urlEl.className = "flash-sort-url";
  urlEl.textContent = formatDisplayUrl(currentTab.url || "");

  card.appendChild(cardTop);
  card.appendChild(titleEl);
  card.appendChild(urlEl);

  if (state.settings.enableTabPreview !== false) {
    const thumb = state.thumbnails[String(currentTab.id)];
    if (thumb && thumb.dataUrl && (!thumb.url || thumb.url === currentTab.url)) {
      const previewBox = document.createElement("div");
      previewBox.className = "flash-sort-preview";
      previewBox.title = "点击切换到该标签页查看";
      previewBox.addEventListener("click", () => switchToTab(currentTab));
      const previewImg = document.createElement("img");
      previewImg.src = thumb.dataUrl;
      previewImg.alt = currentTab.title || "页面预览";
      const previewBadge = document.createElement("span");
      previewBadge.className = "flash-sort-preview-badge";
      previewBadge.textContent = "上次浏览画面 · 点击查看 ↗";
      previewBox.appendChild(previewImg);
      previewBox.appendChild(previewBadge);
      card.appendChild(previewBox);
    } else if (/^https?:\/\//i.test(currentTab.url || "")) {
      const emptyPreview = document.createElement("button");
      emptyPreview.type = "button";
      emptyPreview.className = "flash-sort-preview-empty";
      emptyPreview.textContent = "暂无页面截图 · 点击过去看一眼即可自动缓存 ↗";
      emptyPreview.addEventListener("click", () => switchToTab(currentTab));
      card.appendChild(emptyPreview);
    }
  }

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
    hintTxt.textContent =
      sameDomainQueue.length > 1
        ? `同站已在「${matchedSameGroup.title}」· 队列共 ${sameDomainQueue.length} 个`
        : `发现同站已在分组「${matchedSameGroup.title}」`;
    const quickBtn = document.createElement("button");
    quickBtn.type = "button";
    quickBtn.className = "mini-action-btn primary-outline";
    quickBtn.textContent = sameDomainQueue.length > 1 ? `全部归入 (${sameDomainQueue.length})` : "一键归入";
    quickBtn.addEventListener("click", async () => {
      const ids = sameDomainQueue.map((t) => t.id);
      await chrome.tabs.group({ tabIds: ids, groupId: matchedSameGroup.gid });
      state.flashHistory.push({ type: "group", tabIds: ids, label: matchedSameGroup.title });
      state.activeGroupId = matchedSameGroup.gid;
      setStatus(`已将 ${ids.length} 个同站标签归入「${matchedSameGroup.title}」`);
      await appActions.loadTabs();
    });
    hint.appendChild(hintTxt);
    hint.appendChild(quickBtn);
    card.appendChild(hint);
  } else if (sameDomainQueue.length > 1) {
    const hint = document.createElement("div");
    hint.className = "flash-sort-same-hint";
    const hintTxt = document.createElement("span");
    hintTxt.textContent = `队列中共有 ${sameDomainQueue.length} 个 ${currentDomain} 标签`;
    const quickGroupBtn = document.createElement("button");
    quickGroupBtn.type = "button";
    quickGroupBtn.className = "mini-action-btn primary-outline";
    quickGroupBtn.textContent = `同站建组 (${sameDomainQueue.length})`;
    quickGroupBtn.addEventListener("click", async () => {
      const ids = sameDomainQueue.map((t) => t.id);
      const autoName = currentDomain.split(".")[0] || "新分组";
      const color = appActions.getNextGroupColor(existingGroupsMap);
      await appActions.createNativeGroupWithTabs(ids, autoName, color);
      state.flashHistory.push({ type: "group", tabIds: ids, label: autoName });
      setStatus(`已为 ${ids.length} 个 ${currentDomain} 标签新建分组「${autoName}」`);
    });
    hint.appendChild(hintTxt);
    hint.appendChild(quickGroupBtn);
    card.appendChild(hint);
  }

  cardStack.appendChild(card);
  wrap.appendChild(cardStack);

  const targetsHead = document.createElement("div");
  targetsHead.className = "flash-sort-targets-head";
  const targetsLabel = document.createElement("span");
  targetsLabel.className = "flash-sort-targets-label";
  targetsLabel.textContent = "归入分组";
  const targetsSub = document.createElement("span");
  targetsSub.className = "flash-sort-targets-sub";
  targetsSub.textContent = "按数字键 1-9 秒速归组";
  targetsHead.appendChild(targetsLabel);
  targetsHead.appendChild(targetsSub);
  wrap.appendChild(targetsHead);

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
    name.className = "flash-target-name";
    name.textContent = `${gInfo.title || "未命名"} (${gTabs.length})`;
    btn.title = `${gInfo.title || "未命名分组"}（${gTabs.length} 个标签）`;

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
      state.flashHistory.push({ type: "group", tabIds: [currentTab.id], label: gInfo.title || "未命名分组" });
      state.activeGroupId = gid;
      setStatus(`已归入「${gInfo.title || "未命名分组"}」`);
      await appActions.loadTabs();
    });

    targetsWrap.appendChild(btn);
  });

  if (state.flashCreatingGroup) {
    let selectedColorName = appActions.getNextGroupColor(existingGroupsMap);
    const getSelectedHex = () => GROUP_COLOR_HEX[selectedColorName] || GROUP_COLOR_HEX.blue;

    const editNewBtn = document.createElement("div");
    editNewBtn.className = "flash-new-group-btn is-editing";
    editNewBtn.style.setProperty("--pill-color", getSelectedHex());
    editNewBtn.addEventListener("click", (e) => e.stopPropagation());

    const dot = document.createElement("span");
    dot.className = "group-dock-dot";
    dot.style.background = getSelectedHex();
    dot.title = "点击切换新分组颜色";
    dot.addEventListener("mousedown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const idx = GROUP_COLORS.indexOf(selectedColorName);
      selectedColorName = GROUP_COLORS[(idx + 1) % GROUP_COLORS.length];
      const nextHex = getSelectedHex();
      dot.style.background = nextHex;
      editNewBtn.style.setProperty("--pill-color", nextHex);
    });

    const input = document.createElement("input");
    input.type = "text";
    input.className = "group-dock-create-input";
    input.maxLength = 20;
    input.placeholder = "输入分组名...";

    let handled = false;
    const commitFlashCreate = async () => {
      if (handled) return;
      handled = true;
      const rawTitle = input.value.trim();
      if (!rawTitle) {
        state.flashCreatingGroup = false;
        appActions.render();
        return;
      }
      await appActions.createNativeGroupWithTabs([currentTab.id], rawTitle, selectedColorName);
      state.flashHistory.push({ type: "group", tabIds: [currentTab.id], label: rawTitle });
      setStatus(`已新建分组「${rawTitle}」并归入当前标签`);
    };

    input.addEventListener("click", (e) => e.stopPropagation());
    input.addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "Enter") {
        e.preventDefault();
        commitFlashCreate();
      } else if (e.key === "Escape") {
        e.preventDefault();
        handled = true;
        state.flashCreatingGroup = false;
        appActions.render();
      }
    });
    input.addEventListener("blur", commitFlashCreate);

    editNewBtn.append(dot, input);
    targetsWrap.appendChild(editNewBtn);
    wrap.appendChild(targetsWrap);
    requestAnimationFrame(() => input.focus());
  } else {
    const newGroupBtn = document.createElement("button");
    newGroupBtn.type = "button";
    newGroupBtn.className = "flash-new-group-btn";
    newGroupBtn.textContent = "+ 新建分组";
    newGroupBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      state.flashCreatingGroup = true;
      appActions.render();
    });
    targetsWrap.appendChild(newGroupBtn);
    wrap.appendChild(targetsWrap);
  }

  const footer = document.createElement("div");
  footer.className = "flash-sort-footer";

  const footerLeft = document.createElement("div");
  footerLeft.className = "flash-footer-left";

  const skipBtn = document.createElement("button");
  skipBtn.type = "button";
  skipBtn.className = "mini-action-btn";
  skipBtn.textContent = "跳过 (Space)";
  skipBtn.addEventListener("click", () => {
    state.flashSkippedIds.add(currentTab.id);
    state.flashHistory.push({ type: "skip", tabId: currentTab.id });
    appActions.render();
  });

  const undoFlashBtn = document.createElement("button");
  undoFlashBtn.type = "button";
  undoFlashBtn.className = "mini-action-btn";
  undoFlashBtn.textContent = "撤销 (Z)";
  undoFlashBtn.disabled = state.flashHistory.length === 0;
  undoFlashBtn.addEventListener("click", undoFlashAction);

  footerLeft.appendChild(skipBtn);
  footerLeft.appendChild(undoFlashBtn);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "mini-action-btn danger";
  closeBtn.textContent = "关闭标签 (Del)";
  closeBtn.addEventListener("click", async () => {
    await closeTabsByIds([currentTab], `已关闭「${(currentTab.title || "标签页").slice(0, 14)}」`);
  });

  footer.appendChild(footerLeft);
  footer.appendChild(closeBtn);
  wrap.appendChild(footer);

  contentList.innerHTML = "";
  contentList.appendChild(wrap);
}

