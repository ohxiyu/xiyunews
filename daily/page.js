// 分享按钮：没有 JS 时就是通往单条页面的普通链接
addEventListener("click", async (e) => {
  const button = e.target.closest(".share");
  if (!button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  try { (await import("/assets/daily/share.js")).share(button.closest("article")); } catch { location.href = button.href; }
});
