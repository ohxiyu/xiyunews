// 原始新闻面板：筛选、关注、排序、右侧全文、复制、键盘操作、标出新到的和看过的、每分钟自动更新
const desk = document.querySelector(".desk"), list = desk.querySelector("ol"), none = desk.querySelector(".none"), fresh = desk.querySelector(".fresh"), title = document.title;
const [find, from] = desk.querySelectorAll(".find>*"), hot = desk.querySelector(".find [type=checkbox]");
const reader = desk.querySelector(".reader"), bar = desk.querySelector(".watch"), wide = matchMedia("(min-width:1100px)");
let rows = [], waiting = null, arrived = 0, picked = "";
const collect = (root) => [...root.querySelectorAll("li[data-n]")];
const links = (li) => [...li.querySelectorAll(".full a")].map((a) => a.href);
const store = (key, value) => { try { if (value === undefined) return JSON.parse(localStorage.getItem(key)); localStorage.setItem(key, JSON.stringify(value)); } catch { return null; } };

// 空格隔开的词都要有，用 | 隔开的有一个就行
const match = (text, query) => query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => word.split("|").some((w) => w && text.includes(w)));
// 关注只看标题。四个字母以内的英文要整词相同（eth 不算 tether），更长的认开头
const about = (li, words) => words.toLowerCase().split(/\s+/).every((word) => word.split("|").filter(Boolean).some((w) => /^[\w.-]+$/.test(w) ? new RegExp(`(?<![a-z0-9])${w.replaceAll(".", "\\.")}${w.length < 5 ? "(?![a-z0-9])" : ""}`).test(heads(li)) : heads(li).includes(w)));
const heads = (li) => ([...li.querySelectorAll("h3")].map((h) => h.textContent).join(" ") + " " + li.dataset.en).toLowerCase();
const watched = store("desk-watch") ?? [
  {name: "安全", words: "被盗|黑客|攻击|漏洞|入侵|泄露|钓鱼|私钥|hack|hacks|hacked|hackers|exploit|breach"},
  {name: "监管", words: "监管|法案|法律|牌照|诉讼|起诉|制裁|税|sec|cftc|央行|美联储"},
  {name: "比特币", words: "比特币|bitcoin|btc"},
  {name: "以太坊", words: "以太坊|以太币|ethereum|eth"},
  {name: "ETF 和资金", words: "etf|流入|流出|回购|增持|减持|融资"},
  {name: "交易所", words: "交易所|币安|binance|coinbase|okx|bybit|kraken|upbit|hyperliquid"},
  {name: "稳定币", words: "稳定币|stablecoin|usdt|usdc|tether|circle"},
];
const chips = () => {
  const button = (name, label, on) => { const b = document.createElement("button"); b.type = "button"; b.dataset.name = name; b.textContent = label; if (on !== undefined) b.setAttribute("aria-pressed", on); return b; };
  const all = watched.map(({name, words}) => {
    const b = button(name, name, name === picked), left = rows.filter((li) => !li.classList.contains("read") && about(li, words)).length, n = document.createElement("b");
    b.title = words;
    n.textContent = left || "";
    b.append(n);
    return b;
  });
  if (find.value.trim() && !watched.some((w) => w.words === find.value.trim())) all.push(button("+", `关注“${find.value.trim()}”`));
  if (picked) all.push(button("-", `删除“${picked}”`));
  bar.replaceChildren(...all);
};
const arrange = () => {
  const group = watched.find((w) => w.name === picked);
  for (const li of rows) li.hidden = !!(from.value && !li.dataset.s.split("|").includes(from.value)) || !!(group && !about(li, group.words)) || !match((li.textContent + li.dataset.en).toLowerCase(), find.value);
  none.hidden = rows.some((li) => !li.hidden);
  chips();
};
bar.addEventListener("click", (e) => {
  const name = e.target.closest("button")?.dataset.name, words = find.value.trim();
  if (!name) return;
  if (name === "+") { watched.push({name: words, words}); picked = words; find.value = ""; store("desk-watch", watched); }
  else if (name === "-") { if (!confirm(`删除关注“${picked}”？`)) return; watched.splice(watched.findIndex((w) => w.name === picked), 1); picked = ""; store("desk-watch", watched); }
  else picked = picked === name ? "" : name;
  arrange();
});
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

const seen = (li) => {
  if (li.classList.contains("read")) return;
  li.classList.add("read");
  store("desk-read", [...new Set([...(store("desk-read") ?? []), ...links(li)])].slice(-1500));
  chips();
};
// 宽屏：在右边显示全文，列表不动
const show = (li, glance) => {
  const before = rows.find((other) => other.classList.contains("on"));
  if (before) seen(before);
  for (const other of rows) other.classList.toggle("on", other === li);
  const head = document.createElement("h2"), meta = document.createElement("p");
  head.append(...li.querySelector("strong").cloneNode(true).childNodes);
  meta.textContent = `${li.querySelector("time").textContent} 最早报道，共 ${li.dataset.hot} 家`;
  reader.replaceChildren(head, meta, li.querySelector(".full").cloneNode(true));
  reader.scrollTop = 0;
  if (!glance) seen(li);
};
const toggle = (li, open = !li.classList.contains("open")) => {
  if (wide.matches) { if (open) show(li); return; }
  li.classList.toggle("open", open);
  li.querySelector(".line").setAttribute("aria-expanded", open);
  if (open) seen(li);
  li.scrollIntoView({block: "nearest"});
};
const copy = async (button) => {
  const li = button.closest("li"), part = button.closest("article") ?? li?.querySelector("article");
  const text = [part.querySelector("h3"), part.querySelector("p")].filter(Boolean).map((x) => x.textContent).join("\n\n");
  let done = true;
  try { await navigator.clipboard.writeText(text); } catch { done = false; }
  button.textContent = done ? "已复制" : "失败";
  button.classList.toggle("ok", done);
  setTimeout(() => { button.textContent = "复制"; button.classList.remove("ok"); }, 1500);
};
reader.addEventListener("click", (e) => { const button = e.target.closest(".copy"); if (button) copy(button); });
list.addEventListener("click", (e) => {
  const button = e.target.closest(".copy"), line = e.target.closest(".line");
  if (button) copy(button);
  else if (line && !String(getSelection())) toggle(line.closest("li"));
});

addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.matches("input,select")) { if (e.key === "Escape") { if (e.target === find) find.value = ""; e.target.blur(); arrange(); } return; }
  const shown = collect(list).filter((li) => !li.hidden), here = document.activeElement.closest?.("li[data-n]") ?? shown.find((li) => li.classList.contains("on")), key = e.key.toLowerCase();
  const go = (li) => { if (!li) return; li.querySelector(".line").focus({preventScroll: true}); li.scrollIntoView({block: "nearest"}); if (wide.matches) show(li); };
  const next = () => go(here ? shown[shown.indexOf(here) + 1] : shown[0]), back = () => go(here ? shown[shown.indexOf(here) - 1] : shown[0]);
  if (key === "/") find.focus();
  else if (key === "j" || key === "arrowdown") next();
  else if (key === "k" || key === "arrowup") back();
  else if (/^[1-9]$/.test(key) && watched[key - 1]) { picked = picked === watched[key - 1].name ? "" : watched[key - 1].name; arrange(); }
  else if (key === "escape") { picked = ""; for (const li of rows) if (li.classList.contains("open")) toggle(li, false); arrange(); }
  else if (e.target.matches("a,button")) return;
  else if (key === " " && wide.matches) {
    // 先往下读，读完了到下一件
    if (!here) next();
    else if (e.shiftKey) reader.scrollBy({top: -reader.clientHeight * 0.85});
    else if (reader.scrollTop + reader.clientHeight < reader.scrollHeight - 4) reader.scrollBy({top: reader.clientHeight * 0.85});
    else next();
  }
  else if (!here) return;
  else if (key === " " || key === "enter") toggle(here);
  else if (key === "c") copy(here.querySelector(".copy"));
  else if (key === "o") here.querySelector("cite a").click();
  else return;
  e.preventDefault();
});

// 自动更新：停在页面顶部、没有就地展开时直接换上；正在读时只提示有几件，点了再换，免得内容跳走
const added = () => { const have = new Set(rows.flatMap(links)); return collect(waiting).filter((li) => !links(li).some((url) => have.has(url))); };
const apply = () => {
  const recent = added(), of = (name) => new Set(rows.filter((li) => li.classList.contains(name)).flatMap(links)), marked = of("new"), open = of("open"), on = of("on"), source = from.value;
  const here = document.activeElement.closest?.("li[data-n]"), focus = new Set(here ? links(here) : []);
  for (const li of recent) li.classList.add("new");
  for (const li of collect(waiting)) {
    if (links(li).some((url) => marked.has(url))) li.classList.add("new");
    if (links(li).some((url) => on.has(url))) li.classList.add("on");
    if (links(li).some((url) => open.has(url))) { li.classList.add("open"); li.querySelector(".line").setAttribute("aria-expanded", true); }
  }
  for (const part of ["header>p", "ol", ".find select", "nav", ".state"]) desk.querySelector(part).replaceChildren(...waiting.querySelector(part).childNodes);
  from.value = source;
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
if (wide.matches && rows.length) show(rows[0], true); // 打开时先放最新的一件，翻到下一件才算看过
fresh.addEventListener("click", () => { apply(); scrollTo({top: 0}); });
live("每分钟自动更新。");
setInterval(check, 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) { arrived = 0; document.title = title; check(); } });
