// Bấm vào biểu tượng extension -> mở (hoặc chuyển tới) trang công cụ.
// Dùng một tab riêng thay vì popup để quá trình tải không bị dừng khi popup đóng.
chrome.action.onClicked.addListener(async () => {
  const url = chrome.runtime.getURL('hoa-don.html');
  const tabs = await chrome.tabs.query({ url });
  if (tabs.length) {
    await chrome.tabs.update(tabs[0].id, { active: true });
    await chrome.windows.update(tabs[0].windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
});
