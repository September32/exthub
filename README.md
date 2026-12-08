# exthub - 浏览器扩展管理

自托管的 `Chrome` / `Edge` 插件中心，服务端基于 `Cloudflare Workers`，构建产物以静态资源形式随 Worker 一起发布。

由于 `Chrome` 已经不支持个人通过 `crx` 方式安装插件，本项目改为通过压缩包分发：用户下载并解压插件包，在开发者模式下加载即可。`Chrome` 同样禁止了本地解压插件的自动升级，升级时下载新版本覆盖旧目录即可。

## 功能特性

- 自动扫描 `plugins/` 目录，逐个读取 `manifest.json` 并打包为 zip
- 同时产出带版本号的包和 `-latest.zip` 别名，便于固定下载链接
- 生成 `plugins.json` 清单，供下载页和 API 使用
- 内置下载页：展示插件名称、描述、最新版本及历史版本
- 提供 `/api/plugins` JSON 接口，可直接对接其他客户端
- 访问 `*-latest.zip` 时 302 跳转到当前最新版本，无需改链接即可获取更新
- 插件名称、版本、描述均来自各自的 `manifest.json`，无需重复维护

## 目录结构

```text
exthub/
├── plugins/                 # 插件源码，每个子目录一个插件
│   ├── historyoff/          # 示例：自动清除浏览历史
│   │   ├── manifest.json
│   │   ├── background.js
│   │   ├── icons/
│   │   └── popup/
│   └── test/                # 占位测试插件
├── scripts/
│   └── build.mjs            # 构建脚本：打包 zip、生成 plugins.json
├── worker/
│   └── index.js             # Worker 入口：下载页、API、latest 跳转
├── dist/                    # 构建产物（已忽略，不提交）
├── wrangler.toml            # Workers 与静态资源绑定配置
└── package.json
```

## 快速开始

```bash
npm install
npm run build       # 构建所有插件 zip 并生成 dist/plugins.json
npm run preview     # 本地构建并启动 wrangler dev（默认 http://localhost:8787）
npm run deploy      # 构建并部署到 Cloudflare Workers
```

首次部署需要登录 Cloudflare：

```bash
npm install -g wrangler
wrangler login
```

部署后的访问地址形如 `https://exthub.<yourname>.workers.dev`。

## 插件规范

- 每个插件对应 `plugins/` 下的一个目录，目录名即插件标识（用于 zip 文件名和 URL）
- 目录中必须包含 `manifest.json`，其中 `name`、`version`、`description` 会被构建脚本读取
- 打包时会包含以下文件/目录：
  - 文件：`manifest.json`、`background.js`、`popup.html/js/css`、`options.html/js/css`
  - 目录：`icons/`、`popup/`、`options/`、`_locales/`、`assets/`
- 打包时会跳过 `.svg` 文件，图标请以 `png` 形式提供
- 新增插件：在 `plugins/` 下创建目录并放入插件代码即可，重新构建后自动出现在下载页

## 发布新版本

1. 修改插件 `manifest.json` 中的 `version`
2. 运行 `npm run deploy`

构建脚本会重新生成 `dist/releases/<name>-<version>.zip` 和对应的 `latest` 别名，并更新 `dist/plugins.json`。旧版本包会随 `dist/` 重建而清理，如需保留历史版本请自行备份。

## HTTP 接口

| 路径 | 说明 |
| --- | --- |
| `/` | 插件下载页 |
| `/api/plugins` | 插件列表 JSON，包含名称、描述、最新版本及所有发行包地址 |
| `/releases/<name>-<version>.zip` | 指定版本的插件包 |
| `/releases/<name>-latest.zip` | 302 跳转到该插件的最新版本包 |

## 插件安装方式

1. 访问下载页，下载需要的插件 zip 包
2. 解压到固定目录（扩展运行期间不要删除或移动）
3. 在浏览器地址栏进入 `chrome://extensions/` 或 `edge://extensions/`
4. 开启右上角的 **开发者模式**
5. 点击 **加载已解压的扩展程序**，选择解压后的插件目录

插件需要升级时，下载新版本并覆盖解压目录，再在扩展管理页点击刷新即可。

## 技术说明

- 运行时：Cloudflare Workers（`worker/index.js`）
- 静态资源：`dist/` 通过 `ASSETS` 绑定提供，`plugins.json` 与 zip 包均由此读取
- 最新版本判断：按点分数字逐段比较，支持 `1.2` 与 `1.1.0` 这类不同位数的版本号
