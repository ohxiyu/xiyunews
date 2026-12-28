import {DurableObject} from "cloudflare:workers";
import config from "../../daily/config.json";
import {parseFeed, parseTelegram, type Item} from "./feed";

// 只给站长看的原始新闻面板。和日报用同一份来源清单，不经过 AI。内容只存在这里，不进公开的仓库。
const KEEP = 7 * 86400_000, ROUND = 3; // 每 10 分钟抓三分之一，半小时轮完一遍
const SOURCES = [
  ...config.sources.rss.filter(s => s.enabled).map(s => ({name: s.name, url: s.url, telegram: false})),
  ...config.sources.telegram.channels.filter(c => c.enabled).map(c => ({name: c.channel, url: "https://t.me/s/" + c.channel, telegram: true})),
];
type Row = Item & {source: string; seen: number};
type Status = {name: string; error: string; checked: number};

export class Desk extends DurableObject<Env> {
  private sql = this.ctx.storage.sql;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql.exec("CREATE TABLE IF NOT EXISTS items (url TEXT PRIMARY KEY, source TEXT, title TEXT, excerpt TEXT, at INTEGER, seen INTEGER)");
    this.sql.exec("CREATE INDEX IF NOT EXISTS items_at ON items (at)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS sources (name TEXT PRIMARY KEY, error TEXT, checked INTEGER)");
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
    return {added, failed};
  }

  private save(source: string, items: Item[], now: number): number {
    let added = 0;
    for (const item of items) {
      if (item.at < now - KEEP || item.at > now + 3600_000) continue;
      added += this.sql.exec("INSERT INTO items VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (url) DO NOTHING RETURNING 1", item.url, source, item.title, item.excerpt, item.at, now).toArray().length;
    }
    return added;
  }

  read(from: number, to: number): {items: Row[]; status: Status[]} {
    return {
      items: this.sql.exec<Row>("SELECT * FROM items WHERE at >= ? AND at < ? ORDER BY at DESC", from, to).toArray(),
      status: this.sql.exec<Status>("SELECT * FROM sources ORDER BY name").toArray().filter(s => SOURCES.some(x => x.name === s.name)),
    };
  }
}

const esc = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
const clock = (at: number) => new Date(at + 8 * 3600_000).toISOString(); // 北京时间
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

export async function desk(request: Request, env: Env, now = Date.now()): Promise<Response> {
  const headers = {"Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
  if (!env.DESK_PASSWORD) return new Response("面板还没有设置密码。", {status: 503, headers});
  if (!await allowed(request, env.DESK_PASSWORD)) return new Response("需要密码。", {status: 401, headers: {...headers, "WWW-Authenticate": 'Basic realm="xiyu.news desk", charset="UTF-8"'}});
  const today = clock(now).slice(0, 10), asked = new URL(request.url).searchParams.get("d") ?? "";
  const days = Array.from({length: 7}, (_, i) => clock(now - i * 86400_000).slice(0, 10)), day = days.includes(asked) ? asked : today;
  const {items, status} = await env.DESK.getByName("main").read(start(day), start(day) + 86400_000);
  const count = new Map<string, number>();
  for (const item of items) count.set(item.source, (count.get(item.source) ?? 0) + 1);
  const bad = status.filter(s => s.error), last = Math.max(0, ...status.map(s => s.checked));
  const body = `<section class="day desk"><header><h2>${Number(day.slice(5, 7))} 月 ${Number(day.slice(8))} 日</h2><p>${week(day)}，${items.length} 条</p><nav aria-label="其他日期">${days.filter(d => d !== day).slice(0, 6).map(d => `<a href="/desk/?d=${d}">${short(d)}</a>`).join("")}</nav></header>
<form class="find" role="search"><input type="search" placeholder="筛选标题和摘要" aria-label="筛选标题和摘要"><select aria-label="来源"><option value="">全部来源</option>${[...count].sort((a, b) => b[1] - a[1]).map(([name, n]) => `<option value="${esc(name)}">${esc(name)} ${n}</option>`).join("")}</select></form>
<ol>${items.map(item => `<li data-s="${esc(item.source)}" data-n="${item.seen}"><time>${clock(item.at).slice(11, 16)}</time><div><a href="${esc(item.url)}" rel="noopener noreferrer" target="_blank">${esc(item.title)}</a>${item.excerpt ? `<p>${esc(item.excerpt)}</p>` : ""}</div><span>${esc(item.source)}</span></li>`).join("")}</ol>
<p class="none"${items.length ? " hidden" : ""}>没有符合的内容</p>
<p class="state">${last ? `${clock(last).slice(11, 16)} 更新，每半小时抓一遍。${status.length - bad.length} 个来源正常` : "还没有开始抓取"}${bad.length ? `，${bad.length} 个抓取失败：${bad.map(s => `${esc(s.name)}（${esc(s.error)}）`).join("、")}` : ""}</p></section>`;
  const page = await (await env.ASSETS.fetch(new URL("/desk", request.url).href)).text();
  return new Response(page.replace("<!--desk-->", () => body), {headers});
}
