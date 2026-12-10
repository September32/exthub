// Content script: weibo.com page layout cleanup.
(function () {
  "use strict";

  if (window.top !== window.self) return;

  let feedWidth = 960;
  let enabled = true;
  let observer = null;
  let markedCenter = null;
  let markedLayout = null;

  function getWeiboConfig(sites) {
    const weibo = (sites && sites.weibo) || {};
    return {
      cleanEnabled: weibo.cleanEnabled !== false,
      feedMaxWidth: Number(weibo.feedMaxWidth) || 960,
    };
  }

  function classText(el) {
    return typeof el.className === "string" ? el.className : "";
  }

  // 必须写成内联变量：clean.css 里的 html:not(.wm-clean-off) 优先级高于 :root，
  // 用注入 <style> 的方式会被默认值覆盖。
  function writeVars() {
    const style = document.documentElement.style;
    style.setProperty("--wm-feed-max-width", feedWidth + "px");
    style.setProperty("--wm-page-max-width", feedWidth + 220 + "px");
  }

  function clearVars() {
    const style = document.documentElement.style;
    style.removeProperty("--wm-feed-max-width");
    style.removeProperty("--wm-page-max-width");
  }

  function findCenterColumn() {
    const content = document.querySelector('[class*="_content_"]');
    if (content) {
      for (let i = 0; i < content.children.length; i++) {
        const child = content.children[i];
        const cls = classText(child);
        if (/rightSide/i.test(cls)) continue;
        if (/^_side_/i.test(cls) || /leftSide/i.test(cls)) continue;
        return child;
      }
    }

    const right = document.querySelector('[class*="rightSide"]');
    if (right) {
      let prev = right.previousElementSibling;
      while (prev) {
        const cls = classText(prev);
        if (!/rightSide/i.test(cls) && !/^_side_/i.test(cls) && !/leftSide/i.test(cls)) return prev;
        prev = prev.previousElementSibling;
      }
    }

    return document.querySelector('main[class*="_wrap_"]')?.parentElement || null;
  }

  function findLayoutRoot(center) {
    if (!center) return null;
    return center.closest('[class*="_content_"], [class*="Main_full"], [class*="Frame_wrap"]');
  }

  function markLayout() {
    const center = findCenterColumn();
    const layout = findLayoutRoot(center);

    if (center !== markedCenter) {
      if (markedCenter) markedCenter.removeAttribute("data-wm-center");
      if (center) center.setAttribute("data-wm-center", "1");
      markedCenter = center;
    }

    if (layout !== markedLayout) {
      if (markedLayout) markedLayout.removeAttribute("data-wm-layout");
      if (layout) layout.setAttribute("data-wm-layout", "1");
      markedLayout = layout;
    }
  }

  function applyVars(cfg) {
    enabled = cfg.cleanEnabled !== false;
    feedWidth = Number(cfg.feedMaxWidth) || 960;

    if (!enabled) {
      clearVars();
      document.documentElement.classList.add("wm-clean-off");
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (markedCenter) {
        markedCenter.removeAttribute("data-wm-center");
        markedCenter = null;
      }
      if (markedLayout) {
        markedLayout.removeAttribute("data-wm-layout");
        markedLayout = null;
      }
      return;
    }

    document.documentElement.classList.remove("wm-clean-off");

    writeVars();
    markLayout();
  }

  function startObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver(markLayout);
    observer.observe(document.body, { childList: true, subtree: true });
  }

  function boot(sites) {
    applyVars(getWeiboConfig(sites));
    startObserver();
    setTimeout(markLayout, 1000);
  }

  function start() {
    chrome.storage.local.get(["sites"], function (cfg) {
      boot(cfg.sites);
    });
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local" || !changes.sites) return;
      applyVars(getWeiboConfig(changes.sites.newValue));
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
