const $ = (id) => document.getElementById(id);

function getWeiboConfig(sites) {
  const weibo = (sites && sites.weibo) || {};
  return {
    cleanEnabled: weibo.cleanEnabled !== false,
  };
}

function getXConfig(sites) {
  const x = (sites && sites.x) || {};
  return {
    cleanEnabled: x.cleanEnabled !== false,
  };
}

function updateCardState(cardId, enabled) {
  const card = $(cardId);
  card.classList.toggle("active", enabled);
}

async function load() {
  const cfg = await chrome.storage.local.get(["sites"]);
  const weibo = getWeiboConfig(cfg.sites);
  const x = getXConfig(cfg.sites);
  $("weiboCleanEnabled").checked = weibo.cleanEnabled;
  $("xCleanEnabled").checked = x.cleanEnabled;
  updateCardState("weiboCard", weibo.cleanEnabled);
  updateCardState("xCard", x.cleanEnabled);
}

$("weiboCleanEnabled").addEventListener("change", async () => {
  const enabled = $("weiboCleanEnabled").checked;
  const cfg = await chrome.storage.local.get(["sites"]);
  const sites = cfg.sites || {};
  sites.weibo = { ...(sites.weibo || {}), cleanEnabled: enabled };
  await chrome.storage.local.set({ sites });
  updateCardState("weiboCard", enabled);
});

$("xCleanEnabled").addEventListener("change", async () => {
  const enabled = $("xCleanEnabled").checked;
  const cfg = await chrome.storage.local.get(["sites"]);
  const sites = cfg.sites || {};
  sites.x = { ...(sites.x || {}), cleanEnabled: enabled };
  await chrome.storage.local.set({ sites });
  updateCardState("xCard", enabled);
});

document.addEventListener("DOMContentLoaded", load);
