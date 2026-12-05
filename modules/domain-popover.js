import {
  FALLBACK_ICON,
  state,
  searchInput,
  clearSearchBtn,
  omniFilterBox,
  domainFilterBtn,
  domainPopover,
  selectAllMatchedDomainsBtn,
  clearDomainFilterBtn,
  appActions
} from "./state.js";
import { getDomain, switchToTab } from "./utils.js";

export function closeDomainPopover() {
  if (domainPopover) domainPopover.classList.add("hidden");
  if (omniFilterBox) omniFilterBox.classList.remove("is-open");
  if (domainFilterBtn) domainFilterBtn.setAttribute("aria-expanded", "false");
  state.expandedPopoverDomains.clear();
}

export function updateClearButtonState() {
  const hasAny = Boolean(state.query.trim()) || state.selectedDomains.size > 0;
  clearSearchBtn.classList.toggle("hidden", !hasAny);
}

export function updateDomainFilterUI() {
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
    img.decoding = "async";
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
      if (domainPopover && !domainPopover.classList.contains("hidden")) {
        renderDomainPopover();
      }
      state.selectedIndex = state.query.trim() ? 0 : -1;
      appActions.applyFilter();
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

export function renderDomainPopover() {
  const listEl = document.getElementById("popoverDomainList");
  if (!listEl) return;

  if (clearDomainFilterBtn) {
    clearDomainFilterBtn.disabled = state.selectedDomains.size === 0;
  }
  updatePopoverMatchCount();

  const sorted = getMatchedDomainEntries();
  if (selectAllMatchedDomainsBtn) {
    selectAllMatchedDomainsBtn.disabled = sorted.length === 0;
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
      if (clearDomainFilterBtn) clearDomainFilterBtn.disabled = state.selectedDomains.size === 0;
      updateDomainFilterUI();
      updatePopoverMatchCount();
      state.selectedIndex = state.query.trim() ? 0 : -1;
      appActions.applyFilter();
    });

    const icon = document.createElement("img");
    icon.className = "tab-favicon";
    icon.decoding = "async";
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

export function openDomainPopover(highlightDomain = null) {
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

export function bindDomainPopoverEvents() {
  if (omniFilterBox) {
    omniFilterBox.addEventListener("click", (e) => {
      if (e.target === omniFilterBox || e.target.id === "omniSearchIcon") {
        searchInput.focus();
      }
    });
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

  if (selectAllMatchedDomainsBtn) {
    selectAllMatchedDomainsBtn.addEventListener("click", () => {
      const matched = getMatchedDomainEntries();
      for (const [domain] of matched) {
        state.selectedDomains.add(domain);
      }
      updateDomainFilterUI();
      renderDomainPopover();
      state.selectedIndex = state.query.trim() ? 0 : -1;
      appActions.applyFilter();
    });
  }

  clearDomainFilterBtn.addEventListener("click", () => {
    state.selectedDomains.clear();
    updateDomainFilterUI();
    renderDomainPopover();
    state.selectedIndex = state.query.trim() ? 0 : -1;
    appActions.applyFilter();
  });
}
