// Content script: x.com page layout cleanup.
(function () {
  "use strict";

  if (window.top !== window.self) return;

  const MIN_GUTTER = 16;
  const MIN_FEED_WIDTH = 360;
  const DEFAULT_NAV_WIDTH = 275;
  const SYNC_DELAY = 150;

  // X 把信息流限制在 ~600px，逐层识别这类容器并解除限制。
  const WIDEN_MAX_DEPTH = 5;
  const WIDEN_MAX_NODES_PER_LEVEL = 120;
  const NARROW_MIN_WIDTH = 480;
  const NARROW_MAX_WIDTH = 780;

  let feedMaxWidth = 960;
  let enabled = true;
  let observer = null;
  let syncTimer = null;
  let resizeBound = false;

  const marked = {
    shell: null,
    header: null,
    nav: null,
    main: null,
    center: null,
  };

  const MARK_ATTRS = {
    shell: "data-wm-shell",
    header: "data-wm-header",
    nav: "data-wm-nav",
    main: "data-wm-main",
    center: "data-wm-center",
  };

  const WIDE_ATTR = "data-wm-wide";
  const widened = new Set();

  function getXConfig(sites) {
    const x = (sites && sites.x) || {};
    return {
      cleanEnabled: x.cleanEnabled !== false,
      feedMaxWidth: Number(x.feedMaxWidth) || 960,
    };
  }

  function findHeader() {
    return (
      document.querySelector('header[role="banner"]') ||
      document.querySelector('[aria-label="root-header"]')
    );
  }

  function findCenterColumn() {
    return document.querySelector('[data-testid="primaryColumn"]');
  }

  function findMainColumn(center) {
    return (center && center.closest("main")) || document.querySelector("main");
  }

  // 同时包含左侧导航与主内容区的最近共同祖先。
  function findShell(header, main) {
    if (!header || !main) return null;
    const ancestors = new Set();
    let node = header.parentElement;
    while (node) {
      ancestors.add(node);
      node = node.parentElement;
    }
    node = main.parentElement;
    while (node) {
      if (ancestors.has(node)) return node;
      node = node.parentElement;
    }
    return null;
  }

  // 导航内部真正悬浮定位的那一层，需要单独跟随偏移。
  function findFixedNav(header) {
    if (!header) return null;
    if (window.getComputedStyle(header).position === "fixed") return null;

    let node = header.firstElementChild;
    let depth = 0;
    while (node && depth < 4) {
      if (window.getComputedStyle(node).position === "fixed") return node;
      node = node.firstElementChild;
      depth += 1;
    }
    return null;
  }

  // 优先量内层，header 自身的宽度已被本插件强制，量它会自我循环。
  function measureNavWidth(header, nav) {
    const candidates = [nav, header && header.firstElementChild, header];
    for (let i = 0; i < candidates.length; i++) {
      if (!candidates[i]) continue;
      const width = Math.round(candidates[i].getBoundingClientRect().width);
      if (width >= 60 && width <= 400) return width;
    }
    return DEFAULT_NAV_WIDTH;
  }

  // 关键：总宽度必须夹紧在视口内，否则居中会退化成左对齐并溢出。
  function computeMetrics(header, nav) {
    const viewport = document.documentElement.clientWidth || window.innerWidth;
    const navWidth = measureNavWidth(header, nav);
    const available = viewport - navWidth - MIN_GUTTER * 2;
    const feedWidth = Math.max(MIN_FEED_WIDTH, Math.min(feedMaxWidth, available));
    const offset = Math.max(0, Math.round((viewport - navWidth - feedWidth) / 2));
    return { navWidth: navWidth, feedWidth: feedWidth, offset: offset };
  }

  // 必须写成内联变量：clean.css 里的 html:not(.wm-clean-off) 优先级高于 :root，
  // 用注入 <style> 的方式会被默认值覆盖。
  function writeVars(metrics) {
    const style = document.documentElement.style;
    style.setProperty("--wm-nav-width", metrics.navWidth + "px");
    style.setProperty("--wm-feed-max-width", metrics.feedWidth + "px");
    style.setProperty("--wm-page-offset", metrics.offset + "px");
  }

  function clearVars() {
    const style = document.documentElement.style;
    style.removeProperty("--wm-nav-width");
    style.removeProperty("--wm-feed-max-width");
    style.removeProperty("--wm-page-offset");
  }

  function markNode(key, node) {
    const attr = MARK_ATTRS[key];
    const current = marked[key];
    if (node === current) return;
    if (current) current.removeAttribute(attr);
    if (node) node.setAttribute(attr, "1");
    marked[key] = node;
  }

  function clearMarks() {
    Object.keys(MARK_ATTRS).forEach(function (key) {
      markNode(key, null);
    });
    widened.forEach(function (node) {
      node.removeAttribute(WIDE_ATTR);
    });
    widened.clear();
  }

  // 已标记的元素保持标记：它的 max-width 已被改写，重新判定会导致反复抖动。
  function widenInnerColumns(center) {
    if (!center) return;

    widened.forEach(function (node) {
      if (!center.contains(node)) {
        node.removeAttribute(WIDE_ATTR);
        widened.delete(node);
      }
    });

    let level = [center];
    let depth = 0;

    while (level.length && depth < WIDEN_MAX_DEPTH) {
      const next = [];

      for (let i = 0; i < level.length; i++) {
        const children = level[i].children;
        for (let j = 0; j < children.length; j++) {
          const child = children[j];
          if (child.tagName === "ARTICLE") continue;

          if (!widened.has(child)) {
            const maxWidth = parseFloat(window.getComputedStyle(child).maxWidth);
            if (maxWidth >= NARROW_MIN_WIDTH && maxWidth <= NARROW_MAX_WIDTH) {
              child.setAttribute(WIDE_ATTR, "1");
              widened.add(child);
            }
          }

          // 推文容器内部不再下探，避免遍历整条长列表。
          if (child.getAttribute("data-testid") === "cellInnerDiv") continue;
          if (next.length < WIDEN_MAX_NODES_PER_LEVEL) next.push(child);
        }
      }

      level = next;
      depth += 1;
    }
  }

  function sync() {
    if (!enabled) return;

    const header = findHeader();
    const center = findCenterColumn();
    const main = findMainColumn(center);
    const shell = findShell(header, main);
    const nav = findFixedNav(header);

    markNode("shell", shell);
    markNode("header", header);
    markNode("nav", nav);
    markNode("main", main);
    markNode("center", center);

    writeVars(computeMetrics(header, nav));
    widenInnerColumns(center);
  }

  function scheduleSync() {
    if (!enabled) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(sync, SYNC_DELAY);
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver(scheduleSync);
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function stopObserver() {
    if (!observer) return;
    observer.disconnect();
    observer = null;
  }

  function bindResize() {
    if (resizeBound) return;
    window.addEventListener("resize", scheduleSync, { passive: true });
    resizeBound = true;
  }

  function unbindResize() {
    if (!resizeBound) return;
    window.removeEventListener("resize", scheduleSync);
    resizeBound = false;
  }

  function applyConfig(cfg) {
    enabled = cfg.cleanEnabled !== false;
    feedMaxWidth = Number(cfg.feedMaxWidth) || 960;

    if (!enabled) {
      clearTimeout(syncTimer);
      clearVars();
      document.documentElement.classList.add("wm-clean-off");
      stopObserver();
      unbindResize();
      clearMarks();
      return;
    }

    document.documentElement.classList.remove("wm-clean-off");

    startObserver();
    bindResize();
    sync();
  }

  function start() {
    chrome.storage.local.get(["sites"], function (cfg) {
      applyConfig(getXConfig(cfg.sites));
      setTimeout(sync, 1000);
    });
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local" || !changes.sites) return;
      applyConfig(getXConfig(changes.sites.newValue));
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
