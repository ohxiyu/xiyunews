// 分享按钮：没有 JS 时就是通往单条页面的普通链接
addEventListener("click", async (e) => {
  const button = e.target.closest(".share");
  if (!button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  try { (await import("/assets/daily/share.js")).share(button.closest("article")); } catch { location.href = button.href; }
});
// 只数次数：打开、点关注、点分享。不带任何个人信息；打开过全文版的浏览器是站长自己，不数
const count = (what) => {
  try {
    if (location.pathname.startsWith("/desk/")) localStorage.setItem("xiyu-own", "1");
    if (localStorage.getItem("xiyu-own") || navigator.webdriver) return;
  } catch {}
  navigator.sendBeacon("/count", what + (location.pathname === "/" ? " home" : " page"));
};
count("open");
addEventListener("click", (e) => {
  if (e.target.closest('a[href$="x.com/ohxiyu"]')) count("follow");
  else if (e.target.closest(".share")) count("share");
}, true);
