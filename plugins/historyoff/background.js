/**
 * historyoff Background Service Worker (Manifest V3)
 * 核心逻辑：监听浏览器历史记录产生并在其后立即清除。
 */

// 获取当前设置的工具函数
const getSettings = async () => {
  const result = await chrome.storage.local.get(['isEnabled', 'clearDelay']);
  return {
    isEnabled: result.isEnabled !== undefined ? result.isEnabled : true,
    clearDelay: result.clearDelay !== undefined ? result.clearDelay : 0
  };
};

/**
 * 清除指定 URL 的记录
 * @param {string} url 
 * @param {number} delay 
 */
const deleteHistory = (url, delay = 0) => {
  const performDeletion = () => {
    chrome.history.deleteUrl({ url }, () => {
      if (chrome.runtime.lastError) {
        console.error(`[historyoff] 清除失败 [${url}]:`, chrome.runtime.lastError);
      } else {
        console.log(`[historyoff] 已执行清除: ${url} (延时: ${delay}ms)`);
      }
    });
  };

  if (delay > 0) {
    setTimeout(performDeletion, delay);
  } else {
    performDeletion();
  }
};

// 监听历史记录被访问事件
chrome.history.onVisited.addListener(async (historyItem) => {
  const { isEnabled, clearDelay } = await getSettings();
  
  if (!isEnabled) return;
  
  const url = historyItem.url;
  if (!url) return;

  // 过滤内部页面和扩展页面
  const protocol = new URL(url).protocol;
  const ignoredProtocols = ['chrome:', 'chrome-extension:', 'about:', 'edge:', 'view-source:'];
  if (ignoredProtocols.includes(protocol)) {
    return;
  }
  
  deleteHistory(url, clearDelay);
});

// 消息中心：处理来自 popup 的主动指令
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  const { action } = message;
  
  if (action === 'clearAllHistory') {
    chrome.history.deleteAll(() => {
      console.log('[historyoff] 警告：已手动清除全部历史记录');
      sendResponse({ success: true });
    });
    return true; // 保持通道开启以进行异步响应
  }
  
  // getStatus, setEnabled, setDelay 在 MV3 中建议直接操作 storage
  // 这里保留空实现或按需扩展
});