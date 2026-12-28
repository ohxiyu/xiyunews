// 原始新闻面板：筛选、展开、复制、标出上次之后新到的、每分钟自动更新
let rows = [...document.querySelectorAll(".desk li")], [find, from] = document.querySelectorAll(".find>*"), none = document.querySelector(".none");
const sift = () => {
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
  for (const li of rows) li.hidden = !!(from.value && li.dataset.s !== from.value) || !words.every((w) => (li.textContent + li.dataset.en).toLowerCase().includes(w));
  none.hidden = rows.some((li) => !li.hidden);
};
find.form.addEventListener("submit", (e) => e.preventDefault());
find.addEventListener("input", sift);
from.addEventListener("change", sift);
sift();
document.querySelector(".desk ol").addEventListener("click", async (e) => {
  const button = e.target.closest("button");
  if (!button) return;
  if (button.className === "more") {
    const open = button.getAttribute("aria-expanded") === "false";
    button.setAttribute("aria-expanded", open);
    button.textContent = open ? "收起" : "展开全文";
    if (!open) button.closest("li").scrollIntoView({block: "nearest"});
    return;
  }
  const li = button.closest("li"), text = [li.querySelector("a"), li.querySelector("p")].filter(Boolean).map((x) => x.textContent).join("\n\n");
  let done = true;
  try { await navigator.clipboard.writeText(text); } catch { done = false; }
  button.textContent = done ? "已复制" : "失败";
  button.classList.toggle("ok", done);
  setTimeout(() => { button.textContent = "复制"; button.classList.remove("ok"); }, 1500);
});
const remember = (mark) => {
  try {
    const seen = Number(localStorage.getItem("desk-seen"));
    if (mark) for (const li of rows) li.classList.toggle("new", seen > 0 && li.dataset.n > seen);
    localStorage.setItem("desk-seen", Math.max(seen, ...rows.map((li) => Number(li.dataset.n))));
  } catch { /* 不能存就不标 */ }
};
remember(true);

// 自动更新：在页面顶部时直接换上；正往下读时只提示有几条，点了再换，免得内容跳走
const desk = document.querySelector(".desk"), fresh = desk.querySelector(".fresh"), title = document.title;
const link = (li) => li.querySelector("a").href;
let waiting = null, arrived = 0;
const live = (text) => { desk.querySelector(".live").textContent = text; };
const added = () => { const have = new Set(rows.map(link)); return [...waiting.querySelectorAll("li")].filter((li) => !have.has(link(li))); };
const apply = () => {
  const recent = added(), marked = new Set(rows.filter((li) => li.classList.contains("new")).map(link)), open = new Set(rows.filter((li) => li.querySelector(".more[aria-expanded=true]")).map(link)), picked = from.value;
  for (const li of recent) li.classList.add("new");
  for (const li of waiting.querySelectorAll("li")) {
    if (marked.has(link(li))) li.classList.add("new");
    const more = li.querySelector(".more");
    if (more && open.has(link(li))) { more.setAttribute("aria-expanded", true); more.textContent = "收起"; }
  }
  for (const part of ["header", "ol", ".find select", ".state"]) desk.querySelector(part).replaceChildren(...waiting.querySelector(part).childNodes);
  from.value = picked;
  if (from.selectedIndex < 0) from.value = "";
  desk.dataset.v = waiting.dataset.v;
  rows = [...desk.querySelectorAll("li")];
  waiting = null;
  fresh.hidden = true;
  sift();
  remember(false);
  live("每分钟自动更新。");
  if (document.hidden && recent.length) document.title = `(${arrived += recent.length}) ${title}`;
};
const check = async () => {
  try {
    const url = new URL(location.pathname + location.search, location.origin);
    url.searchParams.set("have", (waiting ?? desk).dataset.v);
    const answer = await fetch(url);
    if (!answer.ok) throw new Error(answer.status);
    live("每分钟自动更新。");
    if (answer.status === 204) return;
    const next = new DOMParser().parseFromString(await answer.text(), "text/html").querySelector(".desk");
    if (!next) throw new Error("没有内容");
    waiting = next;
    const count = added().length;
    if (scrollY < 80 || !count) return apply();
    fresh.textContent = `有 ${count} 条新内容`;
    fresh.hidden = false;
    if (document.hidden) document.title = `(${arrived + count}) ${title}`;
  } catch { live("连不上，正在重试。"); }
};
fresh.addEventListener("click", () => { apply(); scrollTo({top: 0}); });
live("每分钟自动更新。");
setInterval(check, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { arrived = 0; document.title = title; check(); } });
