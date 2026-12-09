// MAIN world hook on weibo.com — observes fetch/XHR for publish & repost responses.
(function () {
  "use strict";

  if (window.__WEIBO_INJECTED__) return;
  window.__WEIBO_INJECTED__ = true;

  const MARK = "__WEIBO__";
  const LOG = "[Weibo]";
  const EVENT_NAME = "weibo-status";
  const DEFAULT_REPOST_TEXT = "转发微博";
  const WRITE_PATH =
    /\/ajax\/statuses\/(?:update|normal_repost|send|share)$/i;
  const READ_PATH =
    /\/ajax\/statuses\/(?:repostTimeline|mymblog|show|longtext|feed|unread|extend|batch)/i;

  console.log(LOG, "inject loaded", location.href);

  function pathOf(url) {
    return String(url || "").split("?")[0];
  }

  function isWriteEndpoint(url) {
    const path = pathOf(url);
    if (READ_PATH.test(path)) return false;
    return WRITE_PATH.test(path);
  }

  function isRepostEndpoint(url) {
    return /\/ajax\/statuses\/(?:normal_repost|share)$/i.test(pathOf(url));
  }

  function getUid() {
    try {
      const cfg = window.$CONFIG || window.$config;
      if (cfg?.oid) return String(cfg.oid);
      if (cfg?.uid) return String(cfg.uid);
    } catch (_) {}
    const m = location.pathname.match(/\/u\/(\d+)/);
    return m ? m[1] : null;
  }

  function hasStatusShape(obj) {
    return (
      obj &&
      typeof obj === "object" &&
      (obj.idstr || obj.id) &&
      (obj.text_raw != null || obj.text != null || obj.retweeted_status)
    );
  }

  function extractStatus(data) {
    if (!data || typeof data !== "object") return null;
    if (hasStatusShape(data)) return data;

    const direct = [data.data, data.status, data.data?.status];
    for (const item of direct) {
      if (hasStatusShape(item)) return item;
    }

    const list = data.data?.list || data.list;
    if (Array.isArray(list) && hasStatusShape(list[0])) return list[0];

    const queue = [data];
    const seen = new Set();
    while (queue.length && seen.size < 24) {
      const cur = queue.shift();
      if (!cur || typeof cur !== "object" || seen.has(cur)) continue;
      seen.add(cur);
      if (hasStatusShape(cur)) return cur;
      for (const v of Object.values(cur)) {
        if (v && typeof v === "object") queue.push(v);
      }
    }
    return null;
  }

  function parseFormBody(body) {
    if (!body) return {};
    if (typeof body === "string") {
      try {
        return Object.fromEntries(new URLSearchParams(body));
      } catch (_) {
        return {};
      }
    }
    if (body instanceof URLSearchParams) return Object.fromEntries(body.entries());
    if (body instanceof FormData) return Object.fromEntries(body.entries());
    return {};
  }

  function isDefaultRepostText(status) {
    const raw = String(status?.text_raw ?? "").trim();
    return !raw || raw === DEFAULT_REPOST_TEXT;
  }

  function needsEnrichment(status, meta) {
    if (!status) return false;
    if (meta?.url && isRepostEndpoint(meta.url)) return true;
    if (!status.retweeted_status) return true;
    if (isDefaultRepostText(status)) return true;
    return false;
  }

  function parentIdFromBody(body) {
    if (!body || typeof body !== "object") return null;
    const keys = ["id", "mid", "status_id", "repost_id", "repost_status_id"];
    for (let i = 0; i < keys.length; i++) {
      const value = body[keys[i]];
      if (value != null && String(value).trim()) return String(value).trim();
    }
    return null;
  }

  function debugStage(stage, detail) {
    const payload = { source: "__WEIBO_DEBUG__", stage: stage, detail: detail || null, at: Date.now() };
    const origin = window.location.origin;
    try {
      window.postMessage(payload, origin);
    } catch (_) {}
    try {
      if (window.top && window.top !== window.self) window.top.postMessage(payload, origin);
    } catch (_) {}
  }

  async function fetchStatusById(id, attempt) {
    if (attempt > 0) {
      await new Promise(function (resolve) {
        setTimeout(resolve, 400 * attempt);
      });
    }
    try {
      const res = await window.__WEIBO_FETCH__(
        `/ajax/statuses/show?id=${encodeURIComponent(id)}&locale=zh-CN`,
        { credentials: "include" }
      );
      const data = await res.json();
      return extractStatus(data) || (hasStatusShape(data) ? data : null);
    } catch (e) {
      console.warn(LOG, "show?id fetch failed", id, e);
      return null;
    }
  }

  async function fetchStatusWithRetry(id) {
    for (let attempt = 0; attempt < 3; attempt++) {
      const status = await fetchStatusById(id, attempt);
      if (status) return status;
    }
    return null;
  }

  async function attachRetweetedStatus(status, meta) {
    if (!status || status.retweeted_status) return status;
    if (!meta?.url || !isRepostEndpoint(meta.url)) return status;

    const parentId = parentIdFromBody(meta.body);
    if (!parentId) {
      debugStage("enrich:no_parent_in_body", meta.body || {});
      return status;
    }

    const parent = await fetchStatusWithRetry(parentId);
    status.retweeted_status = parent || { idstr: parentId, id: parentId };
    debugStage("enrich:attached_parent", {
      parentId: parentId,
      hasParentText: Boolean(parent?.text_raw || parent?.text),
    });
    return status;
  }

  async function enrichStatus(status, meta) {
    if (!status) return status;
    const id = status.idstr || status.id;
    if (!id) return status;

    let result = status;
    if (needsEnrichment(status, meta)) {
      const full = await fetchStatusWithRetry(id);
      if (full) {
        console.log(LOG, "enriched status via show?id=", id);
        debugStage("enrich:show_ok", { id: id, hasRetweeted: Boolean(full.retweeted_status) });
        result = full;
      } else {
        debugStage("enrich:show_failed", { id: id });
      }
    }

    if (!result.retweeted_status) {
      result = await attachRetweetedStatus(result, meta);
    }
    return result;
  }

  function deliverStatus(status) {
    const payload = { source: MARK, status };
    const origin = window.location.origin;

    try {
      window.postMessage(payload, origin);
    } catch (e) {
      console.warn(LOG, "postMessage failed", e);
    }

    try {
      if (window.top && window.top !== window.self) {
        window.top.postMessage(payload, origin);
      }
    } catch (e) {
      console.warn(LOG, "top postMessage failed", e);
    }

    try {
      document.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: { status } }));
    } catch (e) {
      console.warn(LOG, "CustomEvent failed", e);
    }
  }

  async function postStatus(status, meta) {
    const enriched = await enrichStatus(status, meta);
    if (!enriched || !(enriched.idstr || enriched.id)) {
      console.warn(LOG, "skip empty status");
      return;
    }
    console.log(LOG, "status captured", enriched.idstr || enriched.id);
    debugStage("capture:ok", {
      id: enriched.idstr || enriched.id,
      isRetweet: Boolean(enriched.retweeted_status),
      retweetOf: enriched.retweeted_status
        ? enriched.retweeted_status.idstr || enriched.retweeted_status.id
        : null,
    });
    deliverStatus(enriched);
  }

  async function fetchLatestStatus() {
    const uid = getUid();
    if (!uid) {
      console.warn(LOG, "fallback skipped: uid not found");
      return null;
    }
    try {
      const res = await window.__WEIBO_FETCH__(
        `/ajax/statuses/mymblog?uid=${uid}&page=1&feature=0`,
        { credentials: "include" }
      );
      const data = await res.json();
      const list = data?.data?.list || data?.data?.statuses || data?.list || [];
      const status = Array.isArray(list) ? list[0] : null;
      if (hasStatusShape(status)) {
        console.log(LOG, "fallback fetched latest status", status.idstr || status.id);
        return status;
      }
    } catch (e) {
      console.warn(LOG, "fallback fetch failed", e);
    }
    return null;
  }

  function responseOk(data) {
    return data.ok === 1 || data.ok === "1" || data.code === "100000";
  }

  async function emit(rawText, meta) {
    let data;
    try {
      data = JSON.parse(rawText);
    } catch (_) {
      console.warn(LOG, "response is not JSON", meta?.url || "");
      return;
    }

    let status = extractStatus(data);
    const ok = responseOk(data);
    const msg = typeof data.msg === "string" ? data.msg : "";

    if (!status && ok && isWriteEndpoint(meta?.url || "") && /转发|发布|成功/.test(msg)) {
      console.log(LOG, "success response without status, trying fallback", msg);
      status = await fetchLatestStatus();
    }

    if (status && (status.idstr || status.id)) {
      await postStatus(status, meta);
      return;
    }

    console.warn(LOG, "no status in response", meta?.url || "", data);
    debugStage("capture:failed", { url: meta?.url || "", ok: ok, msg: msg });
  }

  function requestUrl(input) {
    if (typeof input === "string") return input;
    if (input instanceof Request) return input.url;
    return input?.url || "";
  }

  function requestBody(input, init) {
    if (init?.body) return init.body;
    if (input instanceof Request && input.body) return input.body;
    return null;
  }

  function patchFetch() {
    const original = window.fetch;
    if (typeof original !== "function") return;
    if (original.__WEIBO_PATCHED__) return;

    window.__WEIBO_FETCH__ = original;

    const patched = async function (...args) {
      const response = await original.apply(this, args);
      try {
        const url = requestUrl(args[0]);
        if (isWriteEndpoint(url)) {
          console.log(LOG, "fetch intercepted", url);
          debugStage("intercept:fetch", { url: url });
          const body = requestBody(args[0], args[1]);
          response
            .clone()
            .text()
            .then((text) =>
              emit(text, { url, body: parseFormBody(body) }).catch(function (e) {
                console.warn(LOG, "emit failed", e);
              })
            )
            .catch((e) => console.warn(LOG, "fetch read failed", e));
        }
      } catch (e) {
        console.warn(LOG, "fetch hook error", e);
      }
      return response;
    };

    patched.__WEIBO_PATCHED__ = true;
    window.fetch = patched;
  }

  function patchXHR() {
    if (XMLHttpRequest.prototype.__WEIBO_PATCHED__) return;

    const open = XMLHttpRequest.prototype.open;
    const send = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url) {
      this.__wm_method = method;
      this.__wm_url = url;
      return open.apply(this, arguments);
    };

    XMLHttpRequest.prototype.send = function (body) {
      this.__wm_body = body;
      this.addEventListener("load", function () {
        try {
          const url = this.responseURL || this.__wm_url || "";
          if (isWriteEndpoint(url)) {
            console.log(LOG, "xhr intercepted", url);
            debugStage("intercept:xhr", { url: url });
            void emit(this.responseText, { url, body: parseFormBody(this.__wm_body) }).catch(function (e) {
              console.warn(LOG, "emit failed", e);
            });
          }
        } catch (e) {
          console.warn(LOG, "xhr hook error", e);
        }
      });
      return send.apply(this, arguments);
    };

    XMLHttpRequest.prototype.__WEIBO_PATCHED__ = true;
  }

  patchFetch();
  patchXHR();
  document.addEventListener("DOMContentLoaded", patchFetch);
  window.addEventListener("load", patchFetch);
  setTimeout(patchFetch, 0);
  setTimeout(patchFetch, 1000);
})();
