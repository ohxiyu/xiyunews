// 顶部标出正在看的那一天。没有 JS 时页面照常能读。
const days = [...document.querySelectorAll(".day")], tabs = [...document.querySelectorAll(".days a")];
const mark = () => {
  const end = scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
  const now = end ? days.at(-1) : days.filter((d) => d.getBoundingClientRect().top < 120).at(-1) || days[0];
  for (const a of tabs) now && a.hash === "#" + now.id ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current");
};
if (days.length) {
  addEventListener("scroll", mark, { passive: true });
  addEventListener("resize", mark);
  mark();
}
// 分享按钮：没有 JS 时就是通往单条页面的普通链接
addEventListener("click", async (e) => {
  const button = e.target.closest(".share");
  if (!button || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  try { (await import("/assets/daily/share.js")).share(button.closest("article")); } catch { location.href = button.href; }
});
