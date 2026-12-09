// Content script: bridge inject.js → background ingest.
(function () {
  "use strict";

  const RT = self.__WEIBO_RUNTIME__;
  if (!RT) {
    console.error("[Weibo] runtime.js failed to load");
    return;
  }
  const MARK = "__WEIBO__";
  const EVENT_NAME = "weibo-status";
  const LOG = "[Weibo]";

  let lastId = "";
  let lastAt = 0;

  function errMsg(value) {
    if (value == null || value === "") return "unknown";
    if (typeof value === "string") return value;
    if (value instanceof Error) return value.message || "Error";
    try {
      return JSON.stringify(value);
    } catch (_) {
      return String(value);
    }
  }

  function ingest(status) {
    return RT.sendMessage({ action: "ingest", status: RT.sanitizeStatus(status) });
  }

  function recordDebug(stage, detail) {
    if (!RT.runtimeReady()) return;
    RT.sendMessage({ action: "debug", stage: stage, detail: detail || null }).catch(function () {});
  }

  async function forward(status) {
    if (!status || !(status.idstr || status.id)) return;
    if (!RT.runtimeReady()) {
      RT.warnContextInvalid();
      recordDebug("content:context_invalid", null);
      return;
    }

    const id = String(status.idstr || status.id);
    const now = Date.now();
    if (id === lastId && now - lastAt < 5000) {
      recordDebug("content:deduped", { id: id });
      return;
    }
    lastId = id;
    lastAt = now;

    console.log(LOG + " syncing " + id);
    recordDebug("content:syncing", {
      id: id,
      isRetweet: Boolean(status.retweeted_status),
      retweetOf: status.retweeted_status
        ? status.retweeted_status.idstr || status.retweeted_status.id
        : null,
    });

    try {
      const result = await ingest(status);
      if (result && result.ok) {
        console.log(LOG + " synced " + (result.id || id));
        recordDebug("content:synced", { id: result.id || id });
      } else {
        console.warn(LOG + " sync failed: " + errMsg(result && result.error));
        recordDebug("content:sync_failed", { id: id, error: errMsg(result && result.error) });
      }
    } catch (e) {
      const msg = errMsg(e.message || e);
      if (/invalidated|上下文已失效|refresh/i.test(msg)) {
        RT.warnContextInvalid();
      } else {
        console.warn(LOG + " forward error: " + msg);
      }
      recordDebug("content:error", { id: id, error: msg });
    }
  }

  function isDebugMessage(event) {
    if (event.origin !== window.location.origin) return false;
    const data = event.data;
    return Boolean(data && data.source === "__WEIBO_DEBUG__" && data.stage);
  }

  function onDebugMessage(event) {
    if (!isDebugMessage(event)) return;
    recordDebug(event.data.stage, event.data.detail);
  }

  function isWeiboMessage(event) {
    if (event.origin !== window.location.origin) return false;
    const data = event.data;
    return Boolean(data && data.source === MARK && data.status);
  }

  function onStatusMessage(event) {
    if (!isWeiboMessage(event)) return;
    recordDebug("content:received", {
      id: event.data.status.idstr || event.data.status.id,
      isRetweet: Boolean(event.data.status.retweeted_status),
    });
    void forward(event.data.status);
  }

  if (window.top === window.self) {
    console.log(LOG + " content ready");

    if (RT.runtimeReady()) {
      chrome.storage.local.get(["apiUrl", "token"], function (cfg) {
        console.log(
          LOG +
            " config: apiUrl=" +
            (cfg.apiUrl || "(未配置)") +
            " token=" +
            (cfg.token ? "已设置" : "(未设置)")
        );
      });
    } else {
      RT.warnContextInvalid();
    }

    window.addEventListener("message", onStatusMessage);
    window.addEventListener("message", onDebugMessage);
    document.addEventListener(EVENT_NAME, function (event) {
      void forward(event.detail && event.detail.status);
    });

    document.addEventListener("visibilitychange", function () {
      if (document.visibilityState === "visible" && !RT.runtimeReady()) {
        RT.warnContextInvalid();
      }
    });
  }
})();
