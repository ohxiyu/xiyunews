import {DurableObject} from "cloudflare:workers";
import config from "../../daily/config.json";
import {parseFeed, parseTelegram, type Item} from "./feed";
import {group} from "./group";
import {calls, translate} from "./translate";

// 只给站长看的原始新闻面板。和日报用同一份来源清单，不筛选、不改写，只翻译成中文。内容只存在这里，不进公开的仓库。
const KEEP = 7 * 86400_000, ROUND = 3; // 每 10 分钟抓三分之一，半小时轮完一遍
const ASKS = 40, AT_ONCE = 6, TRIES = 6; // Cloudflare 免费版每次运行只能对外请求 50 次，所以一批最多问 40 次，翻译完再接下一批；一条最多试 6 次
const AGAIN = -3; // 来源后来给了更长的正文：旧译文先留着，tries 从 -3 数起，最多再译 3 次
const FREE = 9000; // 每天免费 10000 Neurons，北京时间 8 点重置；用到 9000 就停，不产生费用
const RECENT = 36 * 3600_000; // 只给一天半以内的补长正文，更早的不再花额度
const PATIENCE = 6 * 3600_000; // 等了 6 小时还没翻译，就先显示原文
// 面板上显示的来源名
const LABEL: Record<string, string> = {SEC: "美国 SEC", CFTC: "美国 CFTC", "CFTC Enforcement": "CFTC 执法", "US DOJ": "美国司法部", OCC: "美国货币监理署", "Federal Reserve": "美联储", "Ethereum Foundation": "以太坊基金会",
  binance_announcements: "币安公告", okxannouncements: "OKX 公告", hyperliquid_announcements: "Hyperliquid 公告", investigations: "ZachXBT"};
const SOURCES = [
  ...config.sources.rss.filter(s => s.enabled).map(s => ({name: s.name, url: s.url, telegram: false})),
  ...config.sources.telegram.channels.filter(c => c.enabled).map(c => ({name: c.channel, url: "https://t.me/s/" + c.channel, telegram: true})),
];
type Row = Item & {source: string; seen: number; zh_title: string; zh_text: string; tries: number};
type Status = {name: string; error: string; checked: number};
type Spent = {day: string; neurons: number};
type Trouble = {error: string; down: string};
export type Stats = {items: number; waiting: number; longer: number; untranslated: number; failed: string[]; neurons: number} & Trouble;
const SPENT = "今天的免费额度用完了";

type Page = {body: Uint8Array; version: string};

export class Desk extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;
  private pages = new Map<string, Promise<Page>>(); // 排好的页面，内容变了或过了 10 分钟就重排
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec("CREATE TABLE IF NOT EXISTS items (url TEXT PRIMARY KEY, source TEXT, title TEXT, excerpt TEXT, at INTEGER, seen INTEGER)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS items_at ON items (at)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS sources (name TEXT PRIMARY KEY, error TEXT, checked INTEGER)");
    // 2026-12-28 加的中文栏目
    if (!this.sql.exec("SELECT 1 FROM pragma_table_info('items') WHERE name = 'tries'").toArray().length) {
      this.sql.exec("ALTER TABLE items ADD COLUMN zh_title TEXT NOT NULL DEFAULT ''");
      this.sql.exec("ALTER TABLE items ADD COLUMN zh_text TEXT NOT NULL DEFAULT ''");
      this.sql.exec("ALTER TABLE items ADD COLUMN tries INTEGER NOT NULL DEFAULT 0");
    }
  }

  async collect(now: number): Promise<{added: number; failed: string[]}> {
    const turn = Math.floor(now / 600_000) % ROUND, failed: string[] = [];
    let added = 0;
    await Promise.all(SOURCES.filter((_, i) => i % ROUND === turn).map(async source => {
      let error = "";
      try {
        const response = await fetch(source.url, {signal: AbortSignal.timeout(20_000), headers: {"User-Agent": "xiyu.news/1.0 (+https://xiyu.news/contact/)"}});
        const text = await response.text();
        if (!response.ok) throw new Error("HTTP " + response.status);
        const items = source.telegram ? parseTelegram(text) : parseFeed(text, source.url);
        if (!items.length) throw new Error("返回空内容");
        added += this.save(source.name, items, now);
      } catch (caught) {
        error = (caught instanceof Error ? caught.message : String(caught)).slice(0, 120);
        failed.push(source.name);
      }
      this.sql.exec("INSERT INTO sources VALUES (?, ?, ?) ON CONFLICT (name) DO UPDATE SET error = excluded.error, checked = excluded.checked", source.name, error, now);
    }));
    this.sql.exec("DELETE FROM items WHERE at < ?", now - KEEP);
    this.pages.clear();
    if (this.untranslated(1).length) await this.ctx.storage.setAlarm(Date.now() + 2000);
    return {added, failed};
  }

  /** 翻译一批，还有剩的就接着来 */
  async alarm(): Promise<void> {
    const {done, down} = await this.translate(Date.now()), left = this.untranslated(1).length;
    console.log(JSON.stringify({event: "desk-translate", done, down}));
    if (left && !down) await this.ctx.storage.setAlarm(Date.now() + 2000);
  }

  /** 没翻译的排前面，然后是要补长的；没试过的优先，再从新到旧 */
  private untranslated(limit: number): Row[] {
    return this.sql.exec<Row>("SELECT * FROM items WHERE (zh_title = '' AND tries < ?) OR tries < 0 ORDER BY zh_title <> '', tries, at DESC LIMIT ?", TRIES, limit).toArray();
  }

  /** 额度用完或接口报错就停下，等下次抓取后再试 */
  private async translate(now: number): Promise<{done: number; down: string}> {
    const kv = this.ctx.storage.kv, today = new Date(now).toISOString().slice(0, 10), before = kv.get<Spent>("spent");
    let neurons = before?.day === today ? before.neurons : 0, done = 0, asked = 0, error = "", down = "";
    const waiting = this.untranslated(ASKS), bad: string[] = [], refused: string[] = [];
    await Promise.all(Array.from({length: AT_ONCE}, async () => {
      while (waiting.length && !down) {
        if (neurons >= FREE) { down = SPENT; break; }
        const item = waiting[0]!, attempt = item.tries < 0 ? item.tries - AGAIN : item.tries, asks = calls(item.excerpt, attempt);
        if (asked + asks > ASKS) break;
        asked += asks;
        waiting.shift();
        try {
          const zh = await translate(this.env.AI, item.title, item.excerpt, used => { neurons += used; }, attempt);
          this.sql.exec("UPDATE items SET zh_title = ?, zh_text = ?, tries = max(tries, 0) WHERE url = ? AND excerpt = ?", zh.title, zh.text, item.url, item.excerpt);
          done++;
        } catch (caught) {
          const message = (caught instanceof Error ? caught.message : String(caught)).slice(0, 120);
          if (message.startsWith("译文")) { error = message; bad.push(item.url); } else { down = message; refused.push(item.url); }
        }
      }
    }));
    // 接口报错时一条都没成功，多半是接口的问题，不算在这几条头上
    for (const url of [...bad, ...done ? refused : []]) this.sql.exec("UPDATE items SET tries = tries + 1 WHERE url = ?", url);
    kv.put("spent", {day: today, neurons});
    kv.put("translate", {error, down});
    this.pages.clear();
    return {done, down};
  }

  /** 给 /health 用，只有数量，没有内容 */
  stats(): Stats {
    const row = this.sql.exec<{items: number; waiting: number; longer: number; untranslated: number}>("SELECT count(*) AS items, coalesce(sum(zh_title = '' AND tries < ?), 0) AS waiting, coalesce(sum(tries < 0), 0) AS longer, coalesce(sum(zh_title = '' AND tries >= ?), 0) AS untranslated FROM items", TRIES, TRIES).one();
    return {...row, failed: this.sql.exec<Status>("SELECT * FROM sources WHERE error <> ''").toArray().map(s => `${s.name}: ${s.error}`), neurons: Math.round(this.ctx.storage.kv.get<Spent>("spent")?.neurons ?? 0), ...this.trouble()};
  }

  private save(source: string, items: Item[], now: number): number {
    let added = 0;
    for (const item of items) {
      if (item.at < now - KEEP || item.at > now + 3600_000) continue;
      added += this.sql.exec<{seen: number}>("INSERT INTO items (url, source, title, excerpt, at, seen) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (url) DO UPDATE SET excerpt = excluded.excerpt, tries = iif(zh_title = '', 0, ?) WHERE length(excluded.excerpt) > length(excerpt) + 40 AND at > ? RETURNING seen",
        item.url, source, item.title, item.excerpt, item.at, now, AGAIN, now - RECENT).toArray().filter(row => row.seen === now).length;
    }
    return added;
  }

  private trouble(): Trouble { return this.ctx.storage.kv.get<Trouble>("translate") ?? {error: "", down: ""}; }

  /** 归类和排版很费计算，免费版的网页请求只有 10 毫秒，所以放在这里做，做好了存着 */
  async page(asked: string | null, have: string | null, now: number): Promise<Response> {
    const day = lastDays(now).find(d => d === asked), key = `${Math.floor(now / 600_000)} ${day ?? "now"}`;
    for (const old of this.pages.keys()) if (old.split(" ")[0] !== key.split(" ")[0]) this.pages.delete(old);
    let page = this.pages.get(key);
    if (!page) {
      page = render(this.env, (from, to) => this.read(from, to), day, now);
      this.pages.set(key, page);
      page.catch(() => this.pages.delete(key));
    }
    const {body, version} = await page;
    return have === version ? new Response(null, {status: 204, headers: HEADERS}) : new Response(body, {headers: HEADERS});
  }

  private read(from: number, to: number): {items: Row[]; status: Status[]; down: string} {
    return {
      down: this.trouble().down,
      items: this.sql.exec<Row>("SELECT * FROM items WHERE at >= ? AND at < ? ORDER BY at DESC", from, to).toArray(),
      status: this.sql.exec<Status>("SELECT * FROM sources ORDER BY name").toArray().filter(s => SOURCES.some(x => x.name === s.name)),
    };
  }
}

/** 成段的文章段间空一行，一条条的清单不空 */
const spaced = (text: string) => text.length / text.split("\n").length > 40 ? text.replaceAll("\n", "\n\n") : text;
/** 标题里的金额、数量和百分比标出来，扫一眼就能看到 */
const figures = (html: string) => html.replace(/(?:[$€£]\s?\d[\d,.]*|\d[\d,.]*\s?(?:万亿|亿|万|美元|%|(?:BTC|ETH|SOL|XRP)\b|枚))(?:\s?(?:万亿|亿|万))?(?:\s?(?:美元|欧元|英镑|港元|韩元|枚))?/g, "<b>$&</b>");
const esc = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const clock = (at: number) => new Date(at + 8 * 3600_000).toISOString(); // 北京时间
const lastDays = (now: number) => Array.from({length: 7}, (_, i) => clock(now - i * 86400_000).slice(0, 10));
const start = (day: string) => Date.parse(day + "T00:00:00+08:00");
const short = (day: string) => `${Number(day.slice(5, 7))}.${Number(day.slice(8))}`;
const week = (day: string) => "周" + "日一二三四五六"[new Date(day).getUTCDay()];

async function allowed(request: Request, password: string): Promise<boolean> {
  const given = /^Basic (.+)$/.exec(request.headers.get("Authorization") ?? "")?.[1];
  if (!given) return false;
  let text: string;
  try {
    text = new TextDecoder().decode(Uint8Array.from(atob(given), c => c.charCodeAt(0)));
  } catch { return false; }
  // 先取摘要再比较，长度和内容都不会从耗时里漏出去
  const digest = (value: string) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  const [a, b] = await Promise.all([digest(text.slice(text.indexOf(":") + 1)), digest(password)]);
  return crypto.subtle.timingSafeEqual(a, b);
}

const HEADERS = {"Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Content-Type": "text/html; charset=utf-8",
  "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};

/** 只核对密码，页面由 Desk 排好直接转出去 */
export async function desk(request: Request, env: Env, now = Date.now()): Promise<Response> {
  if (!env.DESK_PASSWORD) return new Response("面板还没有设置密码。", {status: 503, headers: HEADERS});
  if (!await allowed(request, env.DESK_PASSWORD)) return new Response("需要密码。", {status: 401, headers: {...HEADERS, "WWW-Authenticate": 'Basic realm="xiyu.news desk", charset="UTF-8"'}});
  const query = new URL(request.url).searchParams;
  return env.DESK.getByName("main").page(query.get("d"), query.get("have"), now);
}

async function render(env: Env, read: (from: number, to: number) => {items: Row[]; status: Status[]; down: string}, day: string | undefined, now: number): Promise<Page> {
  const days = lastDays(now);
  // 平时看近 24 小时，免得零点一过就空了；也可以翻某一天
  const from = day ? start(day) : Math.floor(now / 600_000) * 600_000 - 86400_000;
  const {items: all, status, down} = read(from, from + (day ? 86400_000 : 2 * 86400_000));
  // 还没翻译的先不显示；试了几次都不行或等太久的显示原文，免得漏掉消息
  const items = all.filter(item => item.zh_title || item.tries >= TRIES || now - item.seen > PATIENCE), waiting = all.length - items.length;
  const label = (source: string) => esc(LABEL[source] ?? source), count = new Map<string, number>();
  for (const item of items) count.set(item.source, (count.get(item.source) ?? 0) + 1);
  // 同一件事并成一行：时间按最早报道的算，标题和正文用写得最详细的那家
  const events = group(items).map(members => members.map(i => items[i]!)).sort((a, b) => b[0]!.at - a[0]!.at);
  const title = (item: Row) => figures(esc(item.zh_title || item.title)), text = (item: Row) => item.zh_title ? item.zh_text : item.excerpt;
  const link = (item: Row, inside: string) => `<a href="${esc(item.url)}" rel="noopener noreferrer" target="_blank">${inside}</a>`;
  const row = (event: Row[]) => {
    const [main, ...others] = [...event].sort((a, b) => text(b).length - text(a).length) as [Row, ...Row[]], sources = [...new Set([main, ...others].map(item => item.source))];
    const full = [main, ...others].map(item => `<article><h3>${title(item)}</h3>${text(item) ? `<p>${esc(spaced(text(item)))}</p>` : ""}<footer>${link(item, label(item.source) + " 原文")}<time>${clock(item.at).slice(11, 16)}</time>${item.zh_title ? "" : "未能翻译"}<button type="button" class="copy">复制</button></footer></article>`).join("");
    return `<li data-s="${esc(sources.join("|"))}" data-n="${Math.min(...event.map(item => item.seen))}" data-at="${event[0]!.at}" data-hot="${sources.length}" data-en="${esc(event.map(item => item.zh_title ? item.title : "").join(" "))}"><time>${clock(event[0]!.at).slice(11, 16)}</time><i>${sources.length > 1 ? sources.length : ""}</i><div class="line" role="button" tabindex="0" aria-expanded="false"><strong>${title(main)}</strong> <span>${esc(text(main).slice(0, 160).replaceAll("\n", " "))}</span></div><cite>${link(main, label(main.source))}</cite><button type="button" class="copy">复制</button><div class="full">${full}</div></li>`;
  };
  let last = "";
  const list = events.map(event => {
    const date = clock(event[0]!.at).slice(0, 10), mark = !day && last && date !== last ? `<li class="head">${Number(date.slice(5, 7))} 月 ${Number(date.slice(8))} 日，${week(date)}</li>` : "";
    last = date;
    return mark + row(event);
  }).join("");
  const bad = status.filter(s => s.error), checked = Math.max(0, ...status.map(s => s.checked));
  const names = [...count].sort((a, b) => b[1] - a[1]), failures = bad.map(s => `${label(s.name)}（${esc(s.error)}）`).join("、");
  // 屏幕够宽时三栏：左边分类，中间列表，右边全文；窄屏依次往下排
  const body = `<section class="desk"><div class="side"><h1>原始新闻</h1><form class="find" role="search"><input type="search" placeholder="筛选" aria-label="筛选标题和正文，中英文都行"><select aria-label="来源"><option value="">全部来源</option>${names.map(([name, n]) => `<option value="${esc(name)}" data-count="${n}">${label(name)}</option>`).join("")}</select></form>
<div class="watch" role="toolbar" aria-label="分类"></div><h3>日期</h3><nav aria-label="日期"><a href="/desk/"${day ? "" : ' aria-current="page"'}>近 24 小时</a>${days.map(d => `<a href="/desk/?d=${d}"${d === day ? ' aria-current="page"' : ""}>${short(d)} <i>${week(d)}</i></a>`).join("")}</nav><h3>来源</h3><div class="from" role="toolbar" aria-label="来源"></div></div>
<div class="pane"><header><h2>${day ? `${Number(day.slice(5, 7))} 月 ${Number(day.slice(8))} 日` : "近 24 小时"}</h2><p>${events.length} 件，${items.length} 条</p><button type="button" class="fresh" hidden></button></header>
<ol>${list}</ol><p class="none"${items.length ? " hidden" : ""}>没有符合的内容</p></div>
<aside class="reader" aria-label="全文"></aside>
<div class="state"><p><span class="live"></span>${checked ? `${clock(checked).slice(11, 16)} 抓取。${waiting ? `还有 ${waiting} 条${down === SPENT ? "等着翻译，今天的免费额度用完了，早上 8 点继续" : down ? "等着翻译，接口暂时出错，会自动重试" : "正在翻译"}。` : ""}` : "还没有开始抓取。"}</p><details><summary>${status.length - bad.length} 个来源正常${bad.length ? `，${bad.length} 个失败` : ""}</summary>${failures}</details><details class="keys"><summary>键盘操作</summary>上下键或 J K 换条，空格往下读，C 复制，O 打开原文，1 到 9 切换关注，/ 筛选，Esc 清除</details></div></section>`;
  // 打开着的页面每分钟带着手里的版本来问一次，没有变化就只回一个空的 204
  const version = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body)))].slice(0, 8).map(byte => byte.toString(16).padStart(2, "0")).join("");
  const shell = await (await env.ASSETS.fetch("https://xiyu.news/desk")).text();
  return {version, body: new TextEncoder().encode(shell.replace("<!--desk-->", () => body.replace("<section ", `<section data-v="${version}" `)))};
}
