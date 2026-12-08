export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path.includes('-latest.zip')) {
      return handleLatestRedirect(request, env, url);
    }

    if (path === '/' || path === '/index.html') {
      return serveIndexPage(env);
    }

    if (path === '/api/plugins') {
      return servePluginsApi(request, env);
    }

    return env.ASSETS.fetch(request);
  }
};

async function loadPlugins(env) {
  try {
    const resp = await env.ASSETS.fetch(
      new URL('/plugins.json', 'https://placeholder.invalid')
    );
    if (!resp.ok) return {};
    return await resp.json();
  } catch {
    return {};
  }
}

function toAbsoluteUrl(url, origin) {
  if (!url) return url;
  if (/^https?:\/\//i.test(url)) return url;
  return origin + (url.startsWith('/') ? url : '/' + url);
}

function getLatestVersion(plugin) {
  if (!plugin || !Array.isArray(plugin.releases) || plugin.releases.length === 0) {
    return null;
  }
  return plugin.releases.reduce((latest, r) => {
    if (latest === null) return r.version;
    return compareVersions(r.version, latest) > 0 ? r.version : latest;
  }, null);
}

function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na !== nb) return na - nb;
  }
  return 0;
}

async function handleLatestRedirect(request, env, url) {
  const originalFileName = url.pathname.split('/').pop();
  const pluginKey = originalFileName.replace(/-latest\.zip$/, '');

  const plugins = await loadPlugins(env);
  const plugin = plugins[pluginKey];
  const latest = getLatestVersion(plugin);

  if (!latest) {
    return env.ASSETS.fetch(request);
  }

  const targetFileName = `${pluginKey}-${latest}.zip`;
  const redirectUrl = new URL(`./${targetFileName}`, url);
  return Response.redirect(redirectUrl.toString(), 302);
}

async function servePluginsApi(request, env) {
  const origin = new URL(request.url).origin;
  const plugins = await loadPlugins(env);
  const list = Object.entries(plugins).map(([key, plugin]) => ({
    key,
    name: plugin.name || key,
    description: plugin.description || '',
    icon: plugin.icon || '',
    latestVersion: getLatestVersion(plugin),
    releases: (plugin.releases || []).map(r => ({
      ...r,
      zipUrl: toAbsoluteUrl(r.zipUrl, origin),
    }))
  }));

  return new Response(JSON.stringify(list, null, 2), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-cache'
    }
  });
}

async function serveIndexPage(env) {
  const plugins = await loadPlugins(env);
  const pluginEntries = Object.entries(plugins);

  const gradients = [
    'linear-gradient(135deg, #667eea, #5a67d8)',
    'linear-gradient(135deg, #f093fb, #e53e8c)',
    'linear-gradient(135deg, #4facfe, #3182ce)',
    'linear-gradient(135deg, #43e97b, #38a169)',
    'linear-gradient(135deg, #fa709a, #d53f5b)',
    'linear-gradient(135deg, #ffecd2, #ed8936)',
    'linear-gradient(135deg, #a18cd1, #805ad5)',
    'linear-gradient(135deg, #fbc2eb, #d53f8c)',
  ];

  const pluginCards = pluginEntries.map(([key, plugin], idx) => {
    const latest = getLatestVersion(plugin);
    const releases = (plugin.releases || [])
      .slice()
      .sort((a, b) => compareVersions(b.version, a.version));

    const latestR = releases[0];
    const olderReleases = releases.slice(1);
    const iconBg = gradients[idx % gradients.length];

    const olderLinks = olderReleases.length > 0
      ? olderReleases.map(r => `<a class="older-release" href="${r.zipUrl}" download>v${r.version}</a>`).join('')
      : '';

    return `      <div class="card" data-key="${key}">
        <div class="card-left">
          <div class="icon" style="background:${iconBg}" aria-hidden="true">${(plugin.name || key).charAt(0).toUpperCase()}</div>
          <div class="info">
            <div class="info-top">
              <h2>${plugin.name || key}</h2>
              <span class="latest-tag">最新 v${latest || '?'}</span>
            </div>
            <p>${plugin.description || ''}</p>
            ${olderLinks ? `<div class="older-wrap"><span class="older-label">其他版本：</span>${olderLinks}</div>` : ''}
          </div>
        </div>
        <div class="card-right">
          <a class="btn-download" href="${latestR ? latestR.zipUrl : '#'}" download>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            下载
          </a>
        </div>
      </div>`;
  }).join('\n');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>插件管理中心</title>
<style>
  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

  body {
    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', Roboto, sans-serif;
    background: #f5f6f8;
    min-height: 100vh;
    color: #1a1a2e;
    -webkit-font-smoothing: antialiased;
    display: flex;
    flex-direction: column;
  }

  .container {
    max-width: 1080px;
    width: 100%;
    margin: 0 auto;
    padding: 48px 32px 0;
    flex: 1;
  }

  header {
    margin-bottom: 20px;
  }
  header h1 {
    font-size: 1.6em;
    font-weight: 700;
    color: #111;
    letter-spacing: -0.3px;
  }
  header .subtitle {
    font-size: 0.9rem;
    color: #999;
    font-weight: 400;
    margin-left: 12px;
  }

  .help {
    background: #fff;
    border: 1px solid #e8e8ed;
    border-radius: 12px;
    padding: 20px 28px;
    margin-bottom: 20px;
    font-size: 0.86em;
    color: #555;
    line-height: 1.7;
  }
  .help h3 {
    font-size: 1em;
    font-weight: 600;
    color: #111;
    margin-bottom: 10px;
  }
  .help ol {
    padding-left: 20px;
    margin-top: 0;
  }
  .help li { margin-bottom: 4px; }
  .help code {
    background: #f0f1f4;
    padding: 1px 6px;
    border-radius: 4px;
    font-size: 0.9em;
    font-family: 'SF Mono', Consolas, monospace;
    color: #c7254e;
  }

  .plugin-list {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .card {
    display: flex;
    align-items: center;
    gap: 20px;
    background: #fff;
    border: 1px solid #e8e8ed;
    border-radius: 14px;
    padding: 20px 24px;
    transition: border-color 0.15s, box-shadow 0.15s;
  }
  .card:hover {
    border-color: #d0d0d8;
    box-shadow: 0 2px 12px rgba(0,0,0,0.04);
  }

  .card-left {
    display: flex;
    align-items: center;
    gap: 16px;
    flex: 1;
    min-width: 0;
  }

  .icon {
    width: 52px;
    height: 52px;
    border-radius: 12px;
    background: linear-gradient(135deg, #667eea, #5a67d8);
    color: #fff;
    font-size: 1.4em;
    font-weight: 700;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .info {
    flex: 1;
    min-width: 0;
  }

  .info-top {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .info h2 {
    font-size: 1.05em;
    font-weight: 600;
    color: #111;
    flex: 0 0 80px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .latest-tag {
    font-size: 0.72em;
    font-weight: 500;
    color: #2563eb;
    background: #eff6ff;
    padding: 2px 8px;
    border-radius: 20px;
    flex-shrink: 0;
  }

  .info p {
    font-size: 0.86em;
    color: #888;
    line-height: 1.55;
    margin-top: 4px;
  }

  .card-right {
    flex-shrink: 0;
    margin-left: auto;
  }

  .btn-download {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: #2563eb;
    color: #fff;
    text-decoration: none;
    padding: 9px 18px;
    border-radius: 8px;
    font-size: 0.85em;
    font-weight: 500;
    transition: background 0.15s;
    line-height: 1;
    white-space: nowrap;
  }
  .btn-download:hover { background: #1d4ed8; }

  .older-wrap {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 0.78em;
    color: #999;
    margin-top: 6px;
  }
  .older-wrap .older-label { color: #aaa; }
  .older-release {
    color: #888;
    text-decoration: none;
    padding: 2px 6px;
    border-radius: 4px;
    transition: color 0.15s, background 0.15s;
  }
  .older-release:hover { color: #2563eb; background: #eff6ff; }

  .empty {
    text-align: center;
    padding: 60px 20px;
    color: #aaa;
    font-size: 0.9em;
  }

  footer {
    text-align: center;
    padding: 24px 32px;
    border-top: 1px solid #e8e8ed;
    color: #bbb;
    font-size: 0.78em;
  }
</style>
</head>
<body>
  <div class="container">
    <header>
      <h1>插件管理中心 <span class="subtitle">自托管浏览器扩展发布</span></h1>
    </header>

    <div class="help">
      <h3>安装指引</h3>
      <ol>
        <li>点击下方插件的下载按钮，保存 <code>.zip</code> 到本地</li>
        <li>解压到固定目录（不要删除，扩展运行需要）</li>
        <li>地址栏输入 <code>chrome://extensions</code> 或 <code>edge://extensions</code></li>
        <li>开启右上角 <strong>开发者模式</strong></li>
        <li>点击 <strong>加载已解压的扩展程序</strong>，选择解压目录</li>
      </ol>
    </div>

${pluginCards ? `    <div class="plugin-list">\n${pluginCards}\n    </div>` : `    <div class="empty">暂无可用插件</div>`}
  </div>

  <footer>Powered by Cloudflare Workers</footer>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-cache'
    }
  });
}