// 顶部标出正在看的那一天。没有 JS 时页面照常能读。
const days = [...document.querySelectorAll(".day")], tabs = [...document.querySelectorAll(".top .tabs a")];
const mark = () => {
  const end = scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 2;
  const now = end ? days.at(-1) : days.filter((d) => d.getBoundingClientRect().top < 120).at(-1) || days[0];
  for (const a of tabs) now && a.hash === "#" + now.id ? a.setAttribute("aria-current", "true") : a.removeAttribute("aria-current");
};
addEventListener("scroll", mark, { passive: true });
addEventListener("resize", mark);
mark();
