# silent

Chrome 扩展，清理微博与 X 的广告等干扰内容，加宽内容显示，让阅读更加专注。

## 功能

| 站点 | 功能 |
|------|------|
| 微博 (weibo.com) | 隐藏热搜与右侧推荐，加宽信息流 |
| X (x.com) | 隐藏推荐与推广内容，加宽信息流 |

点击扩展图标即可在弹窗中分别开关各站点的净化功能。

## 预览

### 微博

![微博净化效果](weibo.png)

### X

![X 净化效果](x.png)

## 安装

1. 打开 Chrome → `chrome://extensions`
2. 开启「开发者模式」
3. 点击「加载已解压的扩展程序」
4. 选择本项目目录

## 文件结构

```
manifest.json
icons/                 # 扩展图标
popup.html / popup.js  # 工具栏弹窗
sites/
  weibo/
    content.js         # 微博布局处理
    clean.css          # 微博注入样式
  x/
    content.js         # X 布局处理
    clean.css          # X 注入样式
```

## 配置

开关状态保存在 `chrome.storage.local` 的 `sites` 字段中，修改后刷新对应页面生效：

```json
{
  "sites": {
    "weibo": { "cleanEnabled": true },
    "x": { "cleanEnabled": true }
  }
}
```
