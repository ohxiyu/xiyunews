// 原始新闻面板：筛选、排序、展开、复制、键盘操作、标出新到的和看过的、每分钟自动更新
const desk = document.querySelector(".desk"), list = desk.querySelector("ol"), none = desk.querySelector(".none"), fresh = desk.querySelector(".fresh"), title = document.title;
const [find, from] = desk.querySelectorAll(".find>*"), hot = desk.querySelector(".find [type=checkbox]");
let rows = [], waiting = null, arrived = 0;
const collect = (root) => [...root.querySelectorAll("li[data-n]")];
const links = (li) => [...li.querySelectorAll(".full a")].map((a) => a.href);
const store = (key, value) => { try { if (value === undefined) return JSON.parse(localStorage.getItem(key)); localStorage.setItem(key, JSON.stringify(value)); } catch { return null; } };

const arrange = () => {
  const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
  for (const li of rows) li.hidden = !!(from.value && !li.dataset.s.split("|").includes(from.value)) || !words.every((w) => (li.textContent + li.dataset.en).toLowerCase().includes(w));
  none.hidden = rows.some((li) => !li.hidden);
};
// 多家报道在前：家数相同的仍按时间
const order = () => {
  list.classList.toggle("hot", hot.checked);
  const all = [...list.children].map((li, i) => [li, i]);
  const key = ([li]) => (hot.checked ? Number(li.dataset.hot ?? 0) : 0);
  list.append(...all.sort((a, b) => key(b) - key(a) || (a[0].dataset.i ?? a[1]) - (b[0].dataset.i ?? b[1])).map(([li]) => li));
};
const start = () => {
  [...list.children].forEach((li, i) => { li.dataset.i = i; });
  rows = collect(list);
  const read = new Set(store("desk-read") ?? []);
  for (const li of rows) if (links(li).some((url) => read.has(url))) li.classList.add("read");
  if (hot.checked) order();
  arrange();
};
const remember = (mark) => {
  const seen = Number(store("desk-seen") ?? 0);
  if (mark) for (const li of rows) li.classList.toggle("new", seen > 0 && li.dataset.n > seen);
  store("desk-seen", Math.max(seen, ...rows.map((li) => Number(li.dataset.n))));
};
const live = (text) => { desk.querySelector(".live").textContent = text; };

const toggle = (li, open = !li.classList.contains("open")) => {
  li.classList.toggle("open", open);
  li.querySelector(".line").setAttribute("aria-expanded", open);
  if (open) {
    li.classList.add("read");
    store("desk-read", [...new Set([...(store("desk-read") ?? []), ...links(li)])].slice(-1500));
  }
  li.scrollIntoView({block: "nearest"});
};
const copy = async (button) => {
  const li = button.closest("li"), part = button.closest("article") ?? li.querySelector("article");
  const text = [part.querySelector("h3"), part.querySelector("p")].filter(Boolean).map((x) => x.textContent).join("\n\n");
  let done = true;
  try { await navigator.clipboard.writeText(text); } catch { done = false; }
  button.textContent = done ? "已复制" : "失败";
  button.classList.toggle("ok", done);
  setTimeout(() => { button.textContent = "复制"; button.classList.remove("ok"); }, 1500);
};
list.addEventListener("click", (e) => {
  const button = e.target.closest(".copy"), line = e.target.closest(".line");
  if (button) copy(button);
  else if (line && !String(getSelection())) toggle(line.closest("li"));
});

addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.matches("input,select")) { if (e.key === "Escape") { if (e.target === find) find.value = ""; e.target.blur(); arrange(); } return; }
  const seen = rows.filter((li) => !li.hidden).sort((a, b) => a.compareDocumentPosition(b) & 4 ? -1 : 1), here = document.activeElement.closest?.("li[data-n]"), key = e.key.toLowerCase();
  const go = (li) => { if (li) { li.querySelector(".line").focus({preventScroll: true}); li.scrollIntoView({block: "nearest"}); } };
  if (key === "/") find.focus();
  else if (key === "j") go(here ? seen[seen.indexOf(here) + 1] : seen[0]);
  else if (key === "k") go(here ? seen[seen.indexOf(here) - 1] : seen[0]);
  else if (key === "escape") { for (const li of rows) if (li.classList.contains("open")) toggle(li, false); }
  else if (!here || e.target.matches("a,button")) return;
  else if (key === " " || key === "enter") toggle(here);
  else if (key === "c") copy(here.querySelector(".copy"));
  else if (key === "o") here.querySelector("cite a").click();
  else return;
  e.preventDefault();
});

// 自动更新：停在页面顶部、没展开东西时直接换上；正在读时只提示有几件，点了再换，免得内容跳走
const added = () => { const have = new Set(rows.flatMap(links)); return collect(waiting).filter((li) => !links(li).some((url) => have.has(url))); };
const apply = () => {
  const recent = added(), of = (name) => new Set(rows.filter((li) => li.classList.contains(name)).flatMap(links)), marked = of("new"), open = of("open"), picked = from.value;
  const here = document.activeElement.closest?.("li[data-n]"), focus = new Set(here ? links(here) : []);
  for (const li of recent) li.classList.add("new");
  for (const li of collect(waiting)) {
    if (links(li).some((url) => marked.has(url))) li.classList.add("new");
    if (links(li).some((url) => open.has(url))) { li.classList.add("open"); li.querySelector(".line").setAttribute("aria-expanded", true); }
  }
  for (const part of ["header>p", "ol", ".find select", "nav", ".state"]) desk.querySelector(part).replaceChildren(...waiting.querySelector(part).childNodes);
  from.value = picked;
  if (from.selectedIndex < 0) from.value = "";
  desk.dataset.v = waiting.dataset.v;
  waiting = null;
  fresh.hidden = true;
  start();
  remember(false);
  live("每分钟自动更新。");
  if (focus.size) rows.find((li) => links(li).some((url) => focus.has(url)))?.querySelector(".line").focus({preventScroll: true});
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
    if (!count || (scrollY < 30 && !rows.some((li) => li.classList.contains("open")))) return apply();
    fresh.textContent = `${count} 件新消息`;
    fresh.hidden = false;
    if (document.hidden) document.title = `(${arrived + count}) ${title}`;
  } catch { live("连不上，正在重试。"); }
};

find.form.addEventListener("submit", (e) => e.preventDefault());
find.addEventListener("input", arrange);
from.addEventListener("change", arrange);
hot.addEventListener("change", () => { store("desk-hot", hot.checked); order(); });
hot.checked = !!store("desk-hot");
start();
remember(true);
fresh.addEventListener("click", () => { apply(); scrollTo({top: 0}); });
live("每分钟自动更新。");
setInterval(check, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { arrived = 0; document.title = title; check(); } });
