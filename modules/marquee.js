const MARQUEE_SELECTOR = [
  ".popover-domain-name",
  ".popover-domain-preview",
  ".popover-subtab-btn",
  ".flat-native-group-title",
  ".tab-domain-label",
  ".tab-title",
  ".tab-url",
  ".tab-ctx-item > span:first-of-type",
  ".tab-ctx-subname",
  ".domain-name",
  ".snapshot-meta h3",
  ".snapshot-tab-title",
  ".snapshot-edit-title",
  "#statusMsg",
  ".bar-label",
  ".viz-preview-title",
  ".tab-tag.native-group-tag",
  ".group-member-title",
  ".ungrouped-tab-domain",
  ".group-dock-label",
  ".group-same-domain-title",
  ".flash-sort-domain",
  ".flash-sort-title",
  ".flash-sort-url",
  ".flash-target-name",
  ".upward-stack-item-title",
  ".discard-row-title",
  ".discard-row-meta"
].join(", ");

let measureRange = null;
let scheduledRaf = 0;
let isMutatingMarquee = false;

function getExistingTrack(el) {
  const first = el.firstElementChild;
  if (first && first.classList && first.classList.contains("tf-marquee-track") && el.childElementCount === 1) {
    return first;
  }
  return null;
}

function measureContentWidth(el, existingTrack) {
  if (existingTrack) {
    return existingTrack.getBoundingClientRect().width;
  }
  if (!measureRange) {
    measureRange = document.createRange();
  }
  measureRange.selectNodeContents(el);
  return measureRange.getBoundingClientRect().width;
}

function updateElementMarquee(el) {
  if (!el || !el.isConnected) return;
  const clientWidth = el.clientWidth;
  if (clientWidth <= 0) return;

  const style = getComputedStyle(el);
  const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
  const availableWidth = clientWidth - padX;
  if (availableWidth <= 0) return;

  const existingTrack = getExistingTrack(el);
  const contentWidth = measureContentWidth(el, existingTrack);
  const overflowPx = Math.ceil(contentWidth - availableWidth);

  if (overflowPx > 1) {
    if (!existingTrack) {
      el.classList.remove("is-marquee-ended");
      isMutatingMarquee = true;
      try {
        const track = document.createElement("span");
        track.className = "tf-marquee-track";
        while (el.firstChild) {
          track.appendChild(el.firstChild);
        }
        el.appendChild(track);
      } finally {
        isMutatingMarquee = false;
      }
    }
    const shiftVal = `${overflowPx}px`;
    const durationVal = `${Math.max(0.8, Math.min(20, overflowPx / 28)).toFixed(2)}s`;
    if (el.style.getPropertyValue("--marquee-shift") !== shiftVal) {
      el.style.setProperty("--marquee-shift", shiftVal);
      el.classList.remove("is-marquee-ended");
    }
    if (el.style.getPropertyValue("--marquee-duration") !== durationVal) {
      el.style.setProperty("--marquee-duration", durationVal);
    }
    el.classList.add("is-marquee-overflow");
  } else {
    if (el.classList.contains("is-marquee-overflow") || el.classList.contains("is-marquee-ended")) {
      el.classList.remove("is-marquee-overflow", "is-marquee-ended");
      el.style.removeProperty("--marquee-shift");
      el.style.removeProperty("--marquee-duration");
    }
    if (existingTrack) {
      isMutatingMarquee = true;
      try {
        while (existingTrack.firstChild) {
          el.insertBefore(existingTrack.firstChild, existingTrack);
        }
        existingTrack.remove();
      } finally {
        isMutatingMarquee = false;
      }
    }
  }
}

export function refreshMarquees(root = document) {
  const nodes = root.querySelectorAll(MARQUEE_SELECTOR);
  nodes.forEach(updateElementMarquee);
}

export function scheduleMarqueeRefresh() {
  if (scheduledRaf) return;
  scheduledRaf = requestAnimationFrame(() => {
    scheduledRaf = 0;
    refreshMarquees(document);
  });
}

export function initMarqueeObserver() {
  if (!document.body) return;
  document.addEventListener("animationstart", (e) => {
    if (e.animationName !== "tf-marquee-scroll") return;
    const parent = e.target && e.target.parentElement;
    if (parent && parent.classList) {
      parent.classList.remove("is-marquee-ended");
    }
  });
  document.addEventListener("animationend", (e) => {
    if (e.animationName !== "tf-marquee-scroll") return;
    const parent = e.target && e.target.parentElement;
    if (parent && parent.classList) {
      parent.classList.add("is-marquee-ended");
    }
  });

  const mutationObserver = new MutationObserver((mutations) => {
    if (isMutatingMarquee) return;
    for (const m of mutations) {
      if (m.type === "childList" || m.type === "characterData") {
        scheduleMarqueeRefresh();
        return;
      }
    }
  });
  mutationObserver.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true
  });

  if (typeof ResizeObserver === "function") {
    const resizeObserver = new ResizeObserver(() => {
      scheduleMarqueeRefresh();
    });
    resizeObserver.observe(document.body);
  } else {
    window.addEventListener("resize", scheduleMarqueeRefresh);
  }

  scheduleMarqueeRefresh();
}
