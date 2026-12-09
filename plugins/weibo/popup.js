const configEl = document.getElementById("config");
const lastEl = document.getElementById("last");
const pipelineEl = document.getElementById("pipeline");

function syncLabel(source) {
  if (source === "extension") return "发布";
  if (source === "weibo") return "同步";
  return "同步";
}

function formatSyncId(source, id) {
  if (!id || source !== "extension" || !id.startsWith("ext-")) return id || "";
  const parts = id.split("-");
  if (parts.length >= 3) return parts[parts.length - 1];
  return parts.slice(1).join("-");
}

function stageLabel(stage) {
  const map = {
    "intercept:fetch": "① 拦截 fetch",
    "intercept:xhr": "① 拦截 XHR",
    "capture:ok": "② 捕获成功",
    "capture:failed": "② 捕获失败",
    "enrich:show_ok": "③ 补全成功",
    "enrich:show_failed": "③ show?id 失败",
    "enrich:attached_parent": "③ 从请求体关联原博",
    "enrich:no_parent_in_body": "③ 请求体无原博 id",
    "content:received": "④ content 收到",
    "content:syncing": "④ 开始同步",
    "content:synced": "⑤ 同步成功",
    "content:sync_failed": "⑤ 同步失败",
    "content:error": "⑤ 同步异常",
    "content:context_invalid": "④ 插件上下文失效",
    "content:deduped": "④ 重复忽略",
    "background:normalized": "⑤ 规范化完成",
    "background:normalize_error": "⑤ 规范化失败",
    "background:api_ok": "⑥ API 成功",
    "background:api_failed": "⑥ API 失败",
  };
  return map[stage] || stage;
}

function renderPipeline(lastPipeline, showDebugInfo) {
  if (!showDebugInfo) {
    pipelineEl.textContent = "";
    pipelineEl.className = "row muted";
    pipelineEl.hidden = true;
    return;
  }

  pipelineEl.hidden = false;

  if (!lastPipeline || !Array.isArray(lastPipeline.steps) || !lastPipeline.steps.length) {
    pipelineEl.textContent = "";
    pipelineEl.className = "row muted";
    return;
  }

  const lines = lastPipeline.steps.slice(-8).map(function (step) {
    const ok = step.ok !== false;
    const detail =
      step.detail && step.detail.error
        ? " — " + step.detail.error
        : step.detail && step.detail.id
          ? " · " + step.detail.id
          : "";
    return (ok ? "✓ " : "✗ ") + stageLabel(step.stage) + detail;
  });

  pipelineEl.innerHTML = "<strong>最近链路</strong><br>" + lines.join("<br>");
  pipelineEl.className = "row";
}

async function render() {
  const cfg = await chrome.storage.local.get(["apiUrl", "token", "showDebugInfo", "lastSync", "lastPipeline"]);
  const configured = Boolean(cfg.apiUrl && cfg.token);

  if (configured) {
    configEl.innerHTML = `已连接：<span class="muted">${cfg.apiUrl}</span>`;
    configEl.className = "row ok";
  } else {
    configEl.textContent = "尚未配置，请先点“设置”。";
    configEl.className = "row err";
  }

  if (cfg.lastSync) {
    const t = new Date(cfg.lastSync.at).toLocaleString("zh-CN");
    const label = syncLabel(cfg.lastSync.source);
    const ref = formatSyncId(cfg.lastSync.source, cfg.lastSync.id);
    lastEl.innerHTML = cfg.lastSync.ok
      ? `<span class="ok">${label}成功： ${t}${ref ? " · " + ref : ""}</span>`
      : `<span class="err">${label}失败： ${t}${ref ? " · " + ref : ""} - ${cfg.lastSync.error || ""}</span>`;
  } else {
    lastEl.textContent = "还没有同步记录。";
    lastEl.className = "row muted";
  }

  renderPipeline(cfg.lastPipeline, cfg.showDebugInfo === true);
}

document.getElementById("openPublish").addEventListener("click", () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("publish.html") });
});

document.getElementById("openMirror").addEventListener("click", async () => {
  const btn = document.getElementById("openMirror");
  btn.disabled = true;
  btn.textContent = "打开中…";
  try {
    const result = await __WEIBO_RUNTIME__.sendMessage({ action: "openMirror" });
    if (result && !result.ok) {
      lastEl.innerHTML = `<span class="err">${result.error || "打开失败"}</span>`;
    }
  } catch (e) {
    lastEl.innerHTML = `<span class="err">${e.message || "打开失败"}</span>`;
  } finally {
    btn.disabled = false;
    btn.textContent = "镜像站";
  }
});

document.getElementById("openOptions").addEventListener("click", () => {
  chrome.runtime.openOptionsPage();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.apiUrl || changes.token || changes.showDebugInfo || changes.lastSync || changes.lastPipeline) render();
});

document.addEventListener("DOMContentLoaded", render);
