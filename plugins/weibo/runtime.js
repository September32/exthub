// Shared Chrome runtime helpers for content scripts and extension pages.
(function (global) {
  "use strict";

  const LOG = "[Weibo]";
  let warned = false;

  function runtimeReady() {
    try {
      const rt = global.chrome && global.chrome.runtime;
      return Boolean(rt && rt.id && typeof rt.sendMessage === "function");
    } catch (_) {
      return false;
    }
  }

  function showReloadBanner() {
    try {
      if (typeof document === "undefined") return;
      if (document.getElementById("weibo-sync-reload-banner")) return;

      const bar = document.createElement("div");
      bar.id = "weibo-sync-reload-banner";
      bar.setAttribute("role", "alert");
      bar.style.cssText =
        "position:fixed;z-index:2147483646;top:0;left:0;right:0;display:flex;align-items:center;justify-content:center;gap:12px;padding:10px 16px;background:#fef3c7;color:#92400e;font:600 14px/1.4 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC',sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.12)";

      const text = document.createElement("span");
      text.textContent = "微博同步插件已更新，需刷新本页才能继续同步";

      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "刷新页面";
      btn.style.cssText =
        "border:0;border-radius:6px;padding:6px 12px;background:#f59e0b;color:#fff;font:inherit;font-weight:700;cursor:pointer";
      btn.addEventListener("click", function () {
        location.reload();
      });

      bar.appendChild(text);
      bar.appendChild(btn);
      (document.body || document.documentElement).appendChild(bar);
    } catch (_) {}
  }

  function warnContextInvalid() {
    if (warned) return;
    warned = true;
    console.warn(LOG + " 插件已更新或重载，请刷新本页后继续使用同步功能");
    showReloadBanner();
  }

  function isContextError(message) {
    const msg = String(message || "");
    return /invalidated|context|receiving end does not exist|message port closed/i.test(msg);
  }

  function sendMessage(message, timeoutMs) {
    if (!runtimeReady()) {
      warnContextInvalid();
      return Promise.reject(new Error("插件上下文已失效，请刷新页面"));
    }

    const timeout = typeof timeoutMs === "number" ? timeoutMs : 30000;

    return new Promise(function (resolve, reject) {
      let settled = false;

      const timer =
        timeout > 0
          ? setTimeout(function () {
              if (settled) return;
              settled = true;
              reject(new Error("后台无响应，请重试或重新加载插件"));
            }, timeout)
          : null;

      function finish(fn, value) {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        fn(value);
      }

      try {
        global.chrome.runtime.sendMessage(message, function (response) {
          let err = null;
          try {
            err = global.chrome.runtime.lastError;
          } catch (_) {
            err = { message: "插件上下文已失效，请刷新页面" };
          }

          if (err) {
            if (!runtimeReady() || isContextError(err.message)) warnContextInvalid();
            finish(reject, new Error(err.message || "sendMessage failed"));
            return;
          }
          finish(resolve, response);
        });
      } catch (e) {
        warnContextInvalid();
        finish(reject, e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  function sanitizeUser(user) {
    if (!user || typeof user !== "object") return null;
    return {
      id: user.id,
      idstr: user.idstr,
      screen_name: user.screen_name,
      name: user.name,
    };
  }

  function sanitizeStatus(status) {
    if (!status || typeof status !== "object") return status;
    const rt = status.retweeted_status;
    const out = {
      id: status.id,
      idstr: status.idstr,
      created_at: status.created_at,
      text_raw: status.text_raw,
      text: status.text,
      text_html: status.text_html,
      source: status.source,
      region_name: status.region_name,
    };
    if (rt && typeof rt === "object") {
      out.retweeted_status = {
        id: rt.id,
        idstr: rt.idstr,
        created_at: rt.created_at,
        text_raw: rt.text_raw,
        text: rt.text,
        text_html: rt.text_html,
        source: rt.source,
        region_name: rt.region_name,
        user: sanitizeUser(rt.user),
      };
    }
    return out;
  }

  global.__WEIBO_RUNTIME__ = {
    runtimeReady: runtimeReady,
    warnContextInvalid: warnContextInvalid,
    sendMessage: sendMessage,
    sanitizeStatus: sanitizeStatus,
  };
})(typeof globalThis !== "undefined" ? globalThis : self);
