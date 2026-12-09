// Service worker: ingest / direct publish to weibo Worker (single file, no importScripts).
(function () {
  "use strict";

  const LOG = "[Weibo]";

  function asString(value) {
    if (value == null) return "";
    if (typeof value === "string") return value;
    if (typeof value === "number" || typeof value === "boolean") return String(value);
    return "";
  }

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

  function stripTags(html) {
    const s = asString(html);
    if (!s) return "";
    return s
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ")
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">")
      .trim();
  }

  function toUnixSeconds(value) {
    if (typeof value === "number") return value > 1e12 ? Math.floor(value / 1000) : value;
    const t = Date.parse(asString(value));
    return Number.isNaN(t) ? Math.floor(Date.now() / 1000) : Math.floor(t / 1000);
  }

  const DEFAULT_REPOST_TEXT = "转发微博";

  function isDefaultRepostComment(text) {
    const t = asString(text).trim();
    return !t || t === DEFAULT_REPOST_TEXT;
  }

  function pickText(status) {
    if (!status || typeof status !== "object") return "";
    const raw = asString(status.text_raw);
    if (raw) return raw;
    const fromHtml = stripTags(status.text || status.text_html || "");
    if (fromHtml) return fromHtml;
    return "";
  }

  /** Repost comment only — never fall back to HTML or quoted original text. */
  function pickRepostComment(status) {
    if (!status || typeof status !== "object") return "";
    const raw = asString(status.text_raw).trim();
    if (raw && !isDefaultRepostComment(raw)) return raw;
    return "";
  }

  function safeRawUser(user) {
    if (!user || typeof user !== "object") return null;
    return {
      id: user.id,
      idstr: user.idstr,
      screen_name: asString(user.screen_name),
      name: asString(user.name),
    };
  }

  function safeRawStatus(obj) {
    if (!obj || typeof obj !== "object") return null;
    return {
      id: obj.id,
      idstr: obj.idstr,
      created_at: obj.created_at,
      text_raw: asString(obj.text_raw),
      text: asString(obj.text),
      source: asString(obj.source),
      region_name: asString(obj.region_name) || null,
      user: safeRawUser(obj.user),
    };
  }

  function safeRaw(status) {
    const rt = status.retweeted_status;
    return {
      id: status.id,
      idstr: status.idstr,
      created_at: status.created_at,
      text_raw: asString(status.text_raw),
      text: asString(status.text),
      source: asString(status.source),
      retweeted_status: rt ? safeRawStatus(rt) : null,
    };
  }

  function normalize(status) {
    if (!status || typeof status !== "object") {
      throw new Error("invalid status object");
    }

    const id = String(status.idstr || status.id || "");
    if (!id) throw new Error("status missing id");

    const isRetweet = Boolean(status.retweeted_status);
    const textRaw = isRetweet ? pickRepostComment(status) : pickText(status);
    const textHtml = isRetweet ? null : asString(status.text) || null;

    return {
      id,
      created_at: toUnixSeconds(status.created_at),
      text_raw: textRaw,
      text_html: textHtml,
      source: stripTags(status.source),
      region_name: asString(status.region_name) || null,
      is_retweet: isRetweet,
      retweet_of: isRetweet
        ? String(status.retweeted_status.idstr || status.retweeted_status.id || "")
        : null,
      raw: safeRaw(status),
      visibility: "public",
    };
  }

  function hasValidContent(payload, meta) {
    if (payload.text_raw) return true;
    if (meta && meta.hasImages) return true;
    if (payload.is_retweet && payload.retweet_of) return true;
    return false;
  }

  function parseRetweetOf(value) {
    const raw = asString(value).trim();
    if (!raw) return "";
    const withoutHash = raw.split("#")[0].trim();
    try {
      const isAbsolute = /^https?:\/\//i.test(withoutHash);
      const isPath = withoutHash.startsWith("/") && withoutHash.includes("/");
      if (isAbsolute || isPath) {
        const url = isAbsolute ? new URL(withoutHash) : new URL(withoutHash, "https://placeholder.local");
        const fromQuery = (url.searchParams.get("id") || url.searchParams.get("mid") || "").trim();
        if (fromQuery) return fromQuery;
        const path = decodeURIComponent(url.pathname);
        const post = path.match(/\/post\/([^/]+)\/?$/);
        if (post && post[1]) return post[1];
        const status = path.match(/\/(?:status|detail)\/([^/]+)\/?$/i);
        if (status && status[1]) return status[1];
        const segs = path.split("/").filter(Boolean);
        if (segs.length) return segs[segs.length - 1];
      }
    } catch (_) {}
    return withoutHash.replace(/^\/+/, "").split(/[?#]/)[0].trim();
  }

  function newExtensionPostId() {
    if (typeof crypto.randomUUID === "function") {
      return "ext-" + crypto.randomUUID().replace(/-/g, "").toLowerCase();
    }
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    let hex = "";
    for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, "0");
    return "ext-" + hex;
  }

  function buildDirectPayload(text, hasImages, isPrivate, retweetOfRaw) {
    const textRaw = asString(text).trim();
    const retweetOf = parseRetweetOf(retweetOfRaw);
    if (!textRaw && !hasImages && !retweetOf) throw new Error("正文、图片或转发 ID 至少填写一项");

    const now = Math.floor(Date.now() / 1000);
    const id = newExtensionPostId();
    const privatePost = isPrivate !== false;
    const isRetweet = Boolean(retweetOf);

    return {
      id,
      created_at: now,
      text_raw: textRaw,
      text_html: null,
      source: "插件发布",
      region_name: null,
      is_retweet: isRetweet,
      retweet_of: isRetweet ? retweetOf : null,
      raw: { source: "extension", id, image_count: hasImages ? 1 : 0, retweet_of: isRetweet ? retweetOf : null },
      visibility: privatePost ? "private" : "public",
    };
  }

  async function recordPipeline(stage, detail, ok) {
    const cfg = await chrome.storage.local.get(["lastPipeline"]);
    const prev = cfg.lastPipeline || {};
    const steps = Array.isArray(prev.steps) ? prev.steps.slice() : [];
    const reset = /^intercept:/.test(stage);
    if (reset) steps.length = 0;
    steps.push({ stage: stage, detail: detail || null, ok: ok !== false, at: Date.now() });
    if (steps.length > 24) steps.splice(0, steps.length - 24);
    await chrome.storage.local.set({
      lastPipeline: {
        startedAt: reset ? Date.now() : prev.startedAt || Date.now(),
        steps: steps,
      },
    });
  }

  function formatApiError(data, httpStatus) {
    const base =
      data && data.error != null
        ? errMsg(data.error)
        : data && data.detail != null
          ? errMsg(data.detail)
          : httpStatus
            ? "HTTP " + httpStatus
            : "unknown_error";
    if (data && data.detail != null && data.error != null) {
      return base + ": " + errMsg(data.detail);
    }
    return base;
  }

  async function ensureHostPermission(apiUrl) {
    let origin;
    try {
      origin = new URL(apiUrl).origin + "/*";
    } catch {
      return { ok: false, error: "invalid_api_url: 站点地址不是合法的 URL" };
    }

    const has = await chrome.permissions.contains({ origins: [origin] });
    if (has) return { ok: true, origin };

    const granted = await chrome.permissions.request({ origins: [origin] });
    if (!granted) {
      return { ok: false, error: "permission_denied: 需要授权访问镜像站点才能发布" };
    }
    return { ok: true, origin };
  }

  async function postPayload(payload, cfg, meta) {
    if (!cfg.apiUrl || !cfg.token) {
      return { ok: false, error: "not_configured: 请打开插件设置页填写站点地址和 Token" };
    }

    const perm = await ensureHostPermission(cfg.apiUrl);
    if (!perm.ok) return perm;

    if (!hasValidContent(payload, meta)) {
      const err = "missing_content: 微博正文与图片均为空";
      await chrome.storage.local.set({
        lastSync: {
          at: Date.now(),
          id: payload.id,
          ok: false,
          error: err,
          source: meta && meta.source,
        },
      });
      return { ok: false, error: err, id: payload.id };
    }

    const endpoint = cfg.apiUrl.replace(/\/+$/, "") + "/api/ingest";

    let body;
    try {
      body = JSON.stringify(payload);
    } catch (e) {
      return { ok: false, error: "payload_json_error: " + errMsg(e.message || e), id: payload.id };
    }

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + cfg.token,
        },
        body,
      });
      const data = await res.json().catch(function () {
        return {};
      });
      const error = res.ok ? null : formatApiError(data, res.status);
      await chrome.storage.local.set({
        lastSync: {
          at: Date.now(),
          id: payload.id,
          ok: res.ok,
          error: error,
          source: meta && meta.source,
        },
      });
      return { ok: res.ok, status: res.status, id: payload.id, error: error };
    } catch (e) {
      const msg = "network_error: " + errMsg(e.message || e) + "（请到插件设置页重新保存并授权）";
      await chrome.storage.local.set({
        lastSync: { at: Date.now(), id: payload.id, ok: false, error: msg, source: meta && meta.source },
      });
      return { ok: false, error: msg, id: payload.id };
    }
  }

  function imageExt(mime) {
    if (mime === "image/jpeg") return "jpg";
    if (mime === "image/png") return "png";
    if (mime === "image/webp") return "webp";
    if (mime === "image/gif") return "gif";
    return "bin";
  }

  async function postMultipart(payload, images, cfg, meta) {
    if (!cfg.apiUrl || !cfg.token) {
      return { ok: false, error: "not_configured: 请打开插件设置页填写站点地址和 Token" };
    }

    const perm = await ensureHostPermission(cfg.apiUrl);
    if (!perm.ok) return perm;

    const endpoint = cfg.apiUrl.replace(/\/+$/, "") + "/api/ingest";
    const form = new FormData();
    form.append("payload", JSON.stringify(payload));

    for (let i = 0; i < images.length; i++) {
      const img = images[i];
      const bytes = img.data instanceof Uint8Array ? img.data : new Uint8Array(img.data || []);
      const mime = img.mime || "image/png";
      const blob = new Blob([bytes], { type: mime });
      form.append("images", blob, "image-" + i + "." + imageExt(mime));
    }

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + cfg.token,
        },
        body: form,
      });
      const data = await res.json().catch(function () {
        return {};
      });
      const error = res.ok ? null : formatApiError(data, res.status);
      await chrome.storage.local.set({
        lastSync: {
          at: Date.now(),
          id: payload.id,
          ok: res.ok,
          error: error,
          source: meta && meta.source,
        },
      });
      return { ok: res.ok, status: res.status, id: payload.id, error: error };
    } catch (e) {
      const msg = "network_error: " + errMsg(e.message || e) + "（请到插件设置页重新保存并授权）";
      await chrome.storage.local.set({
        lastSync: { at: Date.now(), id: payload.id, ok: false, error: msg, source: meta && meta.source },
      });
      return { ok: false, error: msg, id: payload.id };
    }
  }

  async function ingestStatus(status) {
    const cfg = await chrome.storage.local.get(["apiUrl", "token"]);
    let payload;
    try {
      payload = normalize(status);
      await recordPipeline("background:normalized", {
        id: payload.id,
        is_retweet: payload.is_retweet,
        retweet_of: payload.retweet_of,
        text_raw: payload.text_raw ? payload.text_raw.slice(0, 40) : "",
      });
    } catch (e) {
      await recordPipeline("background:normalize_error", { error: errMsg(e.message || e) }, false);
      return { ok: false, error: "normalize_error: " + errMsg(e.message || e) };
    }
    const result = await postPayload(payload, cfg, { source: "weibo" });
    await recordPipeline(
      result.ok ? "background:api_ok" : "background:api_failed",
      { id: payload.id, error: result.error || null, status: result.status || null },
      result.ok
    );
    return result;
  }

  async function publishPost(text, images, isPrivate, retweetOf) {
    const cfg = await chrome.storage.local.get(["apiUrl", "token"]);
    const imgs = Array.isArray(images) ? images : [];
    let payload;
    try {
      payload = buildDirectPayload(text, imgs.length > 0, isPrivate, retweetOf);
      if (payload.raw && typeof payload.raw === "object") {
        payload.raw.image_count = imgs.length;
      }
    } catch (e) {
      return { ok: false, error: errMsg(e.message || e) };
    }
    if (imgs.length) {
      return postMultipart(payload, imgs, cfg, { source: "extension" });
    }
    return postPayload(payload, cfg, { source: "extension" });
  }

  async function openMirrorWithAuth() {
    const cfg = await chrome.storage.local.get(["apiUrl", "token"]);
    if (!cfg.apiUrl || !cfg.token) {
      return { ok: false, error: "not_configured: 请打开插件设置页填写站点地址和 Token" };
    }

    const perm = await ensureHostPermission(cfg.apiUrl);
    if (!perm.ok) return perm;

    const base = cfg.apiUrl.replace(/\/+$/, "");
    try {
      const res = await fetch(base + "/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: cfg.token }),
      });
      const data = await res.json().catch(function () {
        return {};
      });
      if (!res.ok || !data.ok) {
        if (res.status === 405) {
          return {
            ok: false,
            error:
              "站点未支持登录接口（HTTP 405）：请重新部署最新 Worker（npm run deploy），或确认站点地址填写的是根地址而非 /api/ingest",
          };
        }
        return { ok: false, error: formatApiError(data, res.status) || "auth_failed" };
      }

      if (data.session) {
        const cookieUrl = base + "/";
        await chrome.cookies.set({
          url: cookieUrl,
          name: "wb_session",
          value: data.session,
          path: "/",
          secure: cookieUrl.startsWith("https://"),
          sameSite: "lax",
        });
      }

      await chrome.tabs.create({ url: base + "/" });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: "network_error: " + errMsg(e.message || e) };
    }
  }

  async function recordDebug(message) {
    await recordPipeline(message.stage || "debug", message.detail || null);
    return { ok: true };
  }

  async function getDiagnostics() {
    const cfg = await chrome.storage.local.get(["apiUrl", "token", "lastSync", "lastPipeline"]);
    return {
      ok: true,
      apiUrl: cfg.apiUrl || null,
      tokenSet: Boolean(cfg.token),
      lastSync: cfg.lastSync || null,
      lastPipeline: cfg.lastPipeline || null,
    };
  }

  chrome.runtime.onMessage.addListener(function (message, _sender, sendResponse) {
    if (!message || !message.action) return false;

    const run =
      message.action === "ingest"
        ? ingestStatus(message.status)
        : message.action === "publish"
          ? publishPost(message.text, message.images, message.isPrivate, message.retweetOf)
          : message.action === "openMirror"
            ? openMirrorWithAuth()
            : message.action === "debug"
              ? recordDebug(message)
              : message.action === "getDiagnostics"
                ? getDiagnostics()
                : null;

    if (!run) return false;

    run
      .then(function (result) {
        sendResponse(result);
      })
      .catch(function (e) {
        sendResponse({ ok: false, error: String(e && e.message ? e.message : e) });
      });

    return true;
  });

  function keepAlive() {
    chrome.alarms.create("keepAlive", { periodInMinutes: 4 });
  }

  function reloadWeiboTabs() {
    chrome.tabs.query({ url: ["https://weibo.com/*", "https://www.weibo.com/*"] }, function (tabs) {
      for (let i = 0; i < tabs.length; i++) {
        const tab = tabs[i];
        if (tab.id) chrome.tabs.reload(tab.id);
      }
    });
  }

  function onExtensionReady(details) {
    keepAlive();
    if (details && (details.reason === "install" || details.reason === "update")) {
      reloadWeiboTabs();
    }
  }

  chrome.runtime.onInstalled.addListener(onExtensionReady);
  chrome.runtime.onStartup.addListener(keepAlive);
  keepAlive();

  chrome.alarms.onAlarm.addListener(function (alarm) {
    if (alarm.name !== "keepAlive") return;
    chrome.storage.local.get(["apiUrl"], function () {});
  });

  console.log(LOG + " service worker loaded");
})();
