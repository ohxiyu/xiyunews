// 首页和面板：够宽就分三栏，窄屏分两页切换；用到滚动新闻时才载入 desk.js
const wide = matchMedia("(min-width:1100px)"), root = document.documentElement;
const live = () => import("/assets/daily/desk.js").catch(() => { root.classList.remove("js", "split"); document.querySelector(".work").dataset.tab = "picks"; });
const lay = () => { root.classList.toggle("split", wide.matches); if (wide.matches) live(); };
root.classList.add("js");
lay();
wide.addEventListener("change", lay);
addEventListener("DOMContentLoaded", () => { if (document.querySelector(".desk")) live(); });
addEventListener("click", (e) => {
  const pick = e.target.closest(".pick"), tab = e.target.closest(".tabs button")?.dataset.tab;
  if (pick && !e.target.closest("a") && !String(getSelection())) pick.querySelector("h3").ariaExpanded = pick.classList.toggle("open");
  if (!tab) return;
  document.querySelector(".work").dataset.tab = tab;
  scrollTo({top: 0, behavior: "instant"});
  if (tab === "live") live();
});
