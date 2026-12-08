document.addEventListener('DOMContentLoaded', async () => {
  const enableToggle = document.getElementById('enableToggle');
  const delayInput = document.getElementById('delayInput');
  const clearAllBtn = document.getElementById('clearAllBtn');
  
  // 初始化界面状态
  const settings = await chrome.storage.local.get(['isEnabled', 'clearDelay']);
  enableToggle.checked = settings.isEnabled !== undefined ? settings.isEnabled : true;
  delayInput.value = settings.clearDelay !== undefined ? settings.clearDelay : 0;
  
  // 切换保护状态
  enableToggle.addEventListener('change', () => {
    const isEnabled = enableToggle.checked;
    chrome.storage.local.set({ isEnabled });
  });
  
  // 设置延时 (带防抖处理)
  let delayTimer;
  delayInput.addEventListener('input', () => {
    clearTimeout(delayTimer);
    delayTimer = setTimeout(() => {
      let delay = parseInt(delayInput.value);
      if (isNaN(delay) || delay < 0) delay = 0;
      if (delay > 10000) delay = 10000; // 最大10秒
      
      delayInput.value = delay;
      chrome.storage.local.set({ clearDelay: delay });
    }, 500);
  });
  
  // 清除全部历史
  clearAllBtn.addEventListener('click', () => {
    const originalContent = clearAllBtn.innerHTML;
    
    if (confirm('确定要彻底清除浏览记录吗？此操作不可逆。')) {
      clearAllBtn.disabled = true;
      clearAllBtn.classList.add('loading');
      clearAllBtn.innerHTML = '<span class="icon">⌛</span> 正在清理...';
      
      chrome.runtime.sendMessage({ action: 'clearAllHistory' }, (response) => {
        if (response && response.success) {
          // 清理成功状态
          clearAllBtn.classList.remove('loading');
          clearAllBtn.classList.add('success');
          clearAllBtn.innerHTML = '<span class="icon">✅</span> 清理完毕！';
          
          // 2秒后恢复原状
          setTimeout(() => {
            clearAllBtn.classList.remove('success');
            clearAllBtn.disabled = false;
            clearAllBtn.innerHTML = originalContent;
          }, 2000);
        } else {
          // 失败处理
          clearAllBtn.classList.remove('loading');
          clearAllBtn.disabled = false;
          clearAllBtn.innerHTML = originalContent;
        }
      });
    }
  });
});
