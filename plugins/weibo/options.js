const $ = (id) => document.getElementById(id);

let loading = true;
let syncTimer = null;
let statusTimer = null;

function setStatus(msg, ok, autoHide = false) {
  const el = $("status");
  el.textContent = msg;
  el.className = ok ? "" : "err";
  clearTimeout(statusTimer);
  if (autoHide && ok) {
    statusTimer = setTimeout(() => {
      el.textContent = "";
      el.className = "";
    }, 2000);
  }
}

function readForm() {
  return {
    apiUrl: $("apiUrl").value.trim(),
    token: $("token").value.trim(),
    showDebugInfo: $("showDebugInfo").checked,
  };
}

async function load() {
  const cfg = await chrome.storage.local.get(["apiUrl", "token", "showDebugInfo"]);
  if (cfg.apiUrl) $("apiUrl").value = cfg.apiUrl;
  if (cfg.token) $("token").value = cfg.token;
  $("showDebugInfo").checked = cfg.showDebugInfo === true;
}

async function testIngest(apiUrl, token) {
  const endpoint = apiUrl.replace(/\/+$/, "") + "/api/ingest/test";
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token,
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || "HTTP " + res.status);
  }
}

async function persist({ testConnection = false } = {}) {
  if (loading) return;

  const data = readForm();
  await chrome.storage.local.set(data);

  if (!testConnection || !data.apiUrl || !data.token) {
    setStatus("已保存", true, true);
    return;
  }

  let origin;
  try {
    origin = new URL(data.apiUrl).origin + "/*";
  } catch {
    setStatus("站点地址不是合法的 URL。", false);
    return;
  }

  const granted = await chrome.permissions.request({ origins: [origin] });
  if (!granted) {
    setStatus("需要授权访问该站点才能同步。", false);
    return;
  }

  try {
    await testIngest(data.apiUrl, data.token);
    setStatus("已保存，连接测试成功 ✓", true, true);
  } catch (e) {
    setStatus("已保存，但连接测试失败：" + e.message, false);
  }
}

function schedulePersist() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => persist(), 600);
}

function bindAutoSave() {
  $("toggleToken").addEventListener("click", () => {
    const input = $("token");
    const btn = $("toggleToken");
    const visible = input.type === "password";
    input.type = visible ? "text" : "password";
    btn.classList.toggle("is-visible", visible);
    btn.setAttribute("aria-label", visible ? "隐藏令牌" : "显示令牌");
    btn.title = visible ? "隐藏令牌" : "显示令牌";
  });

  $("showDebugInfo").addEventListener("change", () => persist());

  for (const id of ["apiUrl", "token"]) {
    $(id).addEventListener("input", schedulePersist);
    $(id).addEventListener("blur", () => persist({ testConnection: true }));
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  await load();
  loading = false;
  bindAutoSave();
});
