// xiyuNews Desk：筛选、分类、热点、右侧全文、复制、键盘操作、标出新到的和看过的、每分钟自动更新
// 首页上还没有滚动新闻：上次看过的先从浏览器里拿出来，马上能看，同时取新的。/desk/ 和全文版的页面里已经有了
// 脚本存在浏览器里时会比页面先到，等页面就绪再开始
if (document.readyState === "loading") await new Promise((ready) => addEventListener("DOMContentLoaded", ready, {once: true}));
const work = document.querySelector(".work"), full = location.pathname.startsWith("/desk/full"), base = full ? location.pathname : "/desk/list";
const searching = new URLSearchParams(location.search).has("q");
const box = full || searching ? null : await caches.open("desk").catch(() => null), page = base + location.search;
const keep = (answer) => { if (answer.status === 200) box?.put(page, answer.clone()).catch(() => {}); return answer; };
const parse = (text) => new DOMParser().parseFromString(text, "text/html").querySelector(".desk");
let newer = null; // 先放了旧的时，正在路上的新列表
if (!work.querySelector(".desk")) {
  const old = await box?.match(page), coming = (window.deskList ?? fetch(page)).then(keep);
  const usable = old && Date.now() - Date.parse(old.headers.get("Date")) < 12 * 3600000;
  if (usable) newer = coming; // 旧的超过 12 小时就等新的
  const answer = usable ? old : await coming;
  if (!answer.ok) throw new Error(answer.status);
  document.querySelector("style").textContent += STYLE;
  work.querySelector(".picks").before(parse(await answer.text()));
}
const desk = work.querySelector(".desk"), list = desk.querySelector("ol"), none = desk.querySelector(".none"), fresh = desk.querySelector(".fresh"), title = document.title;
const [find, from] = desk.querySelectorAll(".find>:is(input,select)"), pane = desk.querySelector(".pane");
const reader = desk.querySelector(".reader"), bar = desk.querySelector(".watch"), sources = desk.querySelector(".from"), wide = matchMedia("(min-width:1100px)");
const isPublic = "open" in desk.dataset;
// 手机上只留分类一行，筛选框、来源和日期收在这个按钮里。看某一天或搜索时先打开，免得不知道在看什么
const fold = Object.assign(document.createElement("button"), {type: "button", className: "fold"});
const unfold = (open) => { fold.setAttribute("aria-expanded", open); };
unfold(/[?&][dq]=/.test(location.search));
fold.addEventListener("click", () => unfold(fold.ariaExpanded !== "true"));
desk.querySelector(".side").prepend(fold);
// 换了分类从头看。宽屏滚的是中间一栏，窄屏滚的是整页
const rise = () => { pane.scrollTop = 0; if (!wide.matches) scrollTo({top: 0}); };
let rows = [], waiting = null, arrived = 0, view = "all"; // view：all 全部，hot 热点，unread 未读，或者 "=" 加关注的名字
const collect = (root) => [...root.querySelectorAll("li[data-n]")];
const links = (li) => [...li.querySelectorAll(".full a")].map((a) => a.href);
const store = (key, value) => { try { if (value === undefined) return JSON.parse(localStorage.getItem(key)); localStorage.setItem(key, JSON.stringify(value)); } catch { return null; } };

// 空格隔开的词都要有，用 | 隔开的有一个就行
const match = (text, query) => query.toLowerCase().split(/\s+/).filter(Boolean).every((word) => word.split("|").some((w) => w && text.includes(w)));
// 关注只看标题。四个字母以内的英文要整词相同（eth 不算 tether），更长的认开头
const about = (li, words) => words.toLowerCase().split(/\s+/).every((word) => word.split("|").filter(Boolean).some((w) => /^[\w.-]+$/.test(w) ? new RegExp(`(?<![a-z0-9])${w.replaceAll(".", "\\.")}${w.length < 5 ? "(?![a-z0-9])" : ""}`).test(heads(li)) : heads(li).includes(w)));
const known = new WeakMap(); // 每条的标题只拼一次
const heads = (li) => known.get(li) ?? (known.set(li, ([...li.querySelectorAll("h3")].map((h) => h.textContent).join(" ") + " " + li.dataset.en).toLowerCase()), known.get(li));
const watched = store("desk-watch") ?? [
  {name: "安全", words: "被盗|黑客|攻击|漏洞|入侵|泄露|钓鱼|私钥|hack|hacks|hacked|hackers|exploit|breach"},
  {name: "监管", words: "监管|法案|法律|牌照|诉讼|起诉|制裁|税|sec|cftc|央行|美联储"},
  {name: "比特币", words: "比特币|bitcoin|btc"},
  {name: "以太坊", words: "以太坊|以太币|ethereum|eth"},
  {name: "ETF 和资金", words: "etf|流入|流出|回购|增持|减持|融资"},
  {name: "交易所", words: "交易所|币安|binance|coinbase|okx|bybit|kraken|upbit|hyperliquid"},
  {name: "稳定币", words: "稳定币|stablecoin|usdt|usdc|tether|circle"},
];
const past = (words) => { location.search = "?q=" + encodeURIComponent(words); }; // 搜全部历史
const HOT = 2, TOP = 6; // 至少 2 家在报算热点，全部里最多放 6 件在最前面
const group = () => (view[0] === "=" ? watched.find((w) => w.name === view.slice(1)) : undefined);
const shows = {all: () => true, hot: (li) => li.dataset.hot >= HOT, unread: (li) => !li.classList.contains("read")};
const button = (value, label, count, on, tag = "i") => {
  const b = document.createElement("button"), n = document.createElement(tag);
  b.type = "button"; b.dataset.value = value; b.textContent = label; n.textContent = count || "";
  if (on !== undefined) b.setAttribute("aria-pressed", on);
  b.append(n);
  return b;
};
const chips = () => {
  const words = find.value.trim(), unread = rows.filter(shows.unread);
  const all = [button("all", "全部", rows.length, view === "all"), button("hot", "热点", rows.filter(shows.hot).length, view === "hot"), button("unread", "未读", unread.length, view === "unread")];
  for (const w of watched) { const b = button("=" + w.name, w.name, unread.filter((li) => about(li, w.words)).length, view === "=" + w.name, "b"); b.title = w.words; all.push(b); }
  if (words) all.unshift(button("?", `搜历史“${words}”`));
  if (words && !watched.some((w) => w.words === words)) all.push(button("+", `关注“${words}”`));
  if (group()) all.push(button("-", `删除“${group().name}”`));
  fold.textContent = words || from.value ? "筛选中" : "筛选";
  bar.replaceChildren(...all);
  sources.replaceChildren(...[...from.options].map((o) => button(o.value, o.textContent, o.dataset.count, o.value === from.value)));
};
const arrange = () => {
  const watch = group(), plain = !searching && view === "all" && !from.value && !find.value.trim();
  for (const li of rows) li.hidden = !(watch ? about(li, watch.words) : shows[view](li)) || !!(from.value && !li.dataset.s.split("|").includes(from.value)) || !!(find.value.trim() && !match((li.textContent + li.dataset.en).toLowerCase(), find.value));
  // 全部里把热点放最前面，热点里按家数排，其余按时间
  const heat = (a, b) => b.dataset.hot - a.dataset.hot || a.dataset.i - b.dataset.i, all = [...list.querySelectorAll("li:not(.top-head)")].sort((a, b) => a.dataset.i - b.dataset.i);
  const top = plain ? rows.filter((li) => li.dataset.hot >= HOT).sort(heat).slice(0, TOP) : [], heads = [];
  list.querySelectorAll(".top-head").forEach((li) => li.remove());
  const head = (text) => { const li = document.createElement("li"); li.className = "head top-head"; li.textContent = text; return li; };
  if (top.length) list.append(head("热点"), ...top, head("最新"));
  list.append(...(view === "hot" ? all.sort((a, b) => (a.dataset.n && b.dataset.n ? heat(a, b) : a.dataset.n ? -1 : 1)) : all.filter((li) => !top.includes(li))));
  // 下面没有内容的日期不显示
  let below = false;
  for (const li of [...list.children].reverse()) if (li.dataset.n) below ||= !li.hidden; else if (!li.matches(".top-head")) { li.hidden = !below || view === "hot"; below = false; }
  none.hidden = rows.some((li) => !li.hidden);
  chips();
};
const choose = (value) => { view = view === value ? "all" : value; arrange(); rise(); };
bar.addEventListener("click", (e) => {
  const value = e.target.closest("button")?.dataset.value, words = find.value.trim();
  if (!value) return;
  if (value === "?") past(words);
  else if (value === "+") { watched.push({name: words, words}); find.value = ""; store("desk-watch", watched); choose("=" + words); }
  else if (value === "-") { if (!confirm(`删除关注“${group().name}”？`)) return; watched.splice(watched.indexOf(group()), 1); store("desk-watch", watched); choose("all"); }
  else choose(value);
});
sources.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { from.value = from.value === b.dataset.value ? "" : b.dataset.value; arrange(); pane.scrollTop = 0; } });
const start = () => {
  [...list.children].forEach((li, i) => { li.dataset.i = i; });
  rows = collect(list);
  const read = new Set(store("desk-read") ?? []);
  for (const li of rows) if (links(li).some((url) => read.has(url))) li.classList.add("read");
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
const make = (tag, text, props = {}) => Object.assign(document.createElement(tag), {textContent: text}, props);
const ago = (at) => { const minutes = Math.max(1, Math.round((Date.now() - at) / 60000)); return minutes < 60 ? `${minutes} 分钟前` : minutes < 1440 ? `${Math.floor(minutes / 60)} 小时前` : `${Math.floor(minutes / 1440)} 天前`; };
// 关掉全文，右边回到今日精选
const shut = () => {
  const li = rows.find((other) => other.classList.contains("on"));
  work.classList.remove("reading");
  li?.classList.remove("on");
  li?.querySelector(".line").focus({preventScroll: true});
};
const show = (li) => {
  const before = rows.find((other) => other.classList.contains("on"));
  if (before && before !== li) seen(before);
  for (const other of rows) other.classList.toggle("on", other === li);
  const [main, ...others] = [...li.querySelectorAll(".full article")].map((x) => x.cloneNode(true)), bar = document.createElement("header"), head = make("h2", ""), moves = document.createElement("span");
  moves.append(make("button", "上一条", {type: "button", className: "back"}), make("button", "下一条", {type: "button", className: "next-one"}), make("button", "关闭", {type: "button", className: "shut", title: "回到今日精选（Esc）"}));
  bar.append(make("a", "打开原文", {href: main.querySelector("a").href, target: "_blank", rel: "noopener noreferrer"}), make("button", "复制", {type: "button", className: "copy"}), make("button", "分享", {type: "button", className: "send"}), moves);
  head.append(...li.querySelector("strong").cloneNode(true).childNodes);
  reader.replaceChildren(bar, head, make("p", `${main.querySelector("a").textContent.replace(" 原文", "")}，${li.dataset.hot > 1 ? `${li.dataset.hot} 家在报，最早 ` : ""}${li.querySelector("time").textContent}（${ago(li.dataset.at)}）${main.querySelector("em").textContent && "，" + main.querySelector("em").textContent}`), main);
  if (!main.querySelector("p")) reader.append(make("p", "这个来源只给了标题，点“打开原文”看全文。"));
  if (others.length) reader.append(make("h4", "其他报道"));
  for (const other of others) {
    const box = document.createElement("details"), line = document.createElement("summary");
    line.append(make("strong", other.querySelector("h3").textContent), make("cite", other.querySelector("a").textContent.replace(" 原文", "")), make("time", other.querySelector("time").textContent));
    box.append(line, other);
    reader.append(box);
  }
  work.classList.add("reading");
  reader.scrollTop = 0;
  seen(li);
};
const toggle = (li, open = !li.classList.contains("open")) => {
  if (wide.matches) { if (li.classList.contains("on")) shut(); else if (open) show(li); return; }
  li.classList.toggle("open", open);
  li.querySelector(".line").setAttribute("aria-expanded", open);
  if (open) seen(li);
  li.scrollIntoView({block: "nearest"});
};
const copy = async (button) => {
  const li = button.closest("li"), part = button.closest("article") ?? (li ?? reader).querySelector("article");
  const text = [part.querySelector("h3"), part.querySelector("p")].filter(Boolean).map((x) => x.textContent).join("\n\n");
  let done = true;
  try { await navigator.clipboard.writeText(text); } catch { done = false; }
  button.textContent = done ? "已复制" : "失败";
  button.classList.toggle("ok", done);
  setTimeout(() => { button.textContent = "复制"; button.classList.remove("ok"); }, 1500);
};
// 精选用键盘也能展开，鼠标点的在 split.js
const picks = work.querySelector(".picks");
const press = () => { for (const name of picks.querySelectorAll("h3")) for (const [key, value] of [["role", "button"], ["tabindex", "0"], ["aria-expanded", "false"]]) name.setAttribute(key, value); };
press();
// 页面一直开着、新一期已经出了，就把精选换成新的
const renew = async (asked) => {
  const today = new Date(Date.now() + 8 * 3600000).toISOString(); // 北京时间
  if (!asked && (picks.querySelector(".day").id >= today.slice(0, 10) || today.slice(11, 13) < "08")) return;
  const next = new DOMParser().parseFromString(await (await fetch("/", {cache: "no-cache"})).text(), "text/html").querySelector(".picks");
  if (!next || next.textContent === picks.textContent) return;
  picks.replaceChildren(...next.childNodes);
  press();
};
picks.addEventListener("keydown", (e) => {
  if (!e.target.matches("h3") || (e.key !== "Enter" && e.key !== " ")) return;
  e.preventDefault(); e.stopPropagation(); e.target.click();
});
reader.addEventListener("click", (e) => {
  const button = e.target.closest("button");
  if (button?.matches(".copy")) copy(button);
  else if (button?.matches(".send")) reader.querySelector("article .share")?.click(); // 分享面板由 page.js 打开
  else if (button?.matches(".shut")) shut();
  else if (button) go(button.matches(".back") ? -1 : 1);
});
list.addEventListener("click", (e) => {
  const button = e.target.closest(".copy"), line = e.target.closest(".line");
  if (button) copy(button);
  else if (line && !String(getSelection())) toggle(line.closest("li"));
});

const shown = () => collect(list).filter((li) => !li.hidden);
const current = () => document.activeElement.closest?.("li[data-n]") ?? rows.find((li) => li.classList.contains("on") && !li.hidden);
const go = (step) => {
  const all = shown(), here = current(), li = here ? all[all.indexOf(here) + step] : all[0];
  if (!li) return;
  li.querySelector(".line").focus({preventScroll: true});
  li.scrollIntoView({block: "nearest"});
  if (wide.matches) show(li);
};
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.matches("input,select")) { if (e.key === "Escape") { if (e.target === find) find.value = ""; e.target.blur(); arrange(); } return; }
  const here = current(), key = e.key.toLowerCase();
  if (key === "/") find.focus();
  else if (key === "j" || key === "arrowdown") go(1);
  else if (key === "k" || key === "arrowup") go(-1);
  else if (/^[1-9]$/.test(key) && watched[key - 1]) choose("=" + watched[key - 1].name);
  else if (key === "escape" && work.classList.contains("reading")) shut();
  else if (key === "escape") { for (const li of rows) if (li.classList.contains("open")) toggle(li, false); from.value = ""; view = "all"; arrange(); }
  else if (e.target.matches("a,button,summary")) return;
  else if (key === " " && wide.matches) {
    // 先往下读，读完了到下一件
    if (here && !work.classList.contains("reading")) show(here);
    else if (here && e.shiftKey) reader.scrollBy({top: -reader.clientHeight * 0.85});
    else if (here && reader.scrollTop + reader.clientHeight < reader.scrollHeight - 4) reader.scrollBy({top: reader.clientHeight * 0.85});
    else go(1);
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
  for (const part of [".pane>header>p", "ol", ".find select", "nav", ".state"]) desk.querySelector(part).replaceChildren(...waiting.querySelector(part).childNodes);
  from.value = source;
  if (from.selectedIndex < 0) from.value = "";
  desk.dataset.v = waiting.dataset.v;
  waiting = null;
  fresh.hidden = true;
  start();
  remember(false);
  live("");
  if (focus.size) rows.find((li) => links(li).some((url) => focus.has(url)))?.querySelector(".line").focus({preventScroll: true});
  if (document.hidden && recent.length) document.title = `(${arrived += recent.length}) ${title}`;
};
// asked：读者点了刷新，要最新的，来了直接换上
const check = async (asked = false, coming) => {
  try {
    const url = new URL(page, location.origin);
    url.searchParams.set("have", (waiting ?? desk).dataset.v);
    if (asked) url.searchParams.set("fresh", "");
    renew(asked).catch(() => {});
    const answer = await (coming ?? fetch(url).then(keep));
    if (!answer.ok) throw new Error(answer.status);
    live("");
    if (answer.status === 204) return waiting && asked ? apply() : undefined;
    const next = parse(await answer.text());
    if (!next) throw new Error("没有内容");
    if (next.dataset.v === desk.dataset.v) return;
    waiting = next;
    const count = added().length;
    if (!count || asked || ((wide.matches ? pane.scrollTop : scrollY) < 30 && !rows.some((li) => li.classList.contains("open")))) return apply();
    fresh.textContent = `${count} 件新消息`;
    fresh.hidden = false;
    if (document.hidden) document.title = `(${arrived + count}) ${title}`;
  } catch { live("连不上，正在重试。"); }
};

find.form.addEventListener("submit", (e) => { e.preventDefault(); if (find.value.trim()) past(find.value.trim()); });
find.addEventListener("input", arrange);
from.addEventListener("change", arrange);
start();
remember(true);
if (newer) check(false, newer);
for (const button of desk.querySelectorAll(".again")) button.addEventListener("click", async () => {
  const before = desk.dataset.v;
  button.disabled = true;
  button.textContent = "刷新中";
  await check(true);
  if (desk.dataset.v !== before) { pane.scrollTop = 0; scrollTo({top: 0}); }
  button.textContent = desk.querySelector(".live").textContent ? "没连上" : desk.dataset.v === before ? "已是最新" : "已更新";
  setTimeout(() => { button.disabled = false; button.textContent = "刷新"; }, 1500);
});
fresh.addEventListener("click", () => { apply(); pane.scrollTop = 0; scrollTo({top: 0}); });
setInterval(() => { if (!isPublic || !document.hidden) check(); }, isPublic ? 300000 : 60000); // 公开版看的人多，少问一些
document.addEventListener("visibilitychange", () => { if (!document.hidden) { arrived = 0; document.title = title; check(); } });
