// 临时测试：只读公开网页，遵守 robots.txt，每家最多 3 篇。合并前删掉。
import {readFileSync} from "node:fs";
import {parseFeed, parseTelegram, type Item} from "../worker/src/feed.ts";
import {article} from "../worker/src/page.ts";
const UA = {"User-Agent": "xiyu.news/1.0 (+https://xiyu.news/contact/)"};
const get = async (url: string) => { const r = await fetch(url, {headers: UA, signal: AbortSignal.timeout(20000)}); return {status: r.status, text: await r.text(), moved: r.redirected}; };
const robots = new Map<string, string[]>();
const banned = async (url: string) => {
  const {origin, pathname} = new URL(url);
  if (!robots.has(origin)) {
    const rules: string[] = [];
    const {status, text} = await get(origin + "/robots.txt");
    if (status === 200) { let mine = false, rule = false; for (const line of text.split(/\r?\n/)) { const [, k = "", v = ""] = /^\s*([\w-]+)\s*:\s*([^#]*)/.exec(line) ?? []; if (/^user-agent$/i.test(k)) { if (rule) mine = false; rule = false; mine ||= v.trim() === "*"; } else if (k) { rule = true; if (mine && /^disallow$/i.test(k) && v.trim()) rules.push(v.trim()); } } }
    robots.set(origin, rules);
  }
  return robots.get(origin)!.some(rule => new RegExp("^" + rule.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")).test(pathname));
};
const middle = (items: Item[]) => items.map(i => i.excerpt.length).sort((a, b) => a - b)[items.length >> 1] ?? 0;
const pages = async (items: Item[]) => {
  let out = "";
  for (const i of items.sort((a, b) => b.at - a.at).slice(0, 3)) {
    try {
      if (await banned(i.url)) { out += "\n   robots 不允许，跳过"; continue; }
      const p = await get(i.url), t0 = performance.now(), t = p.status === 200 ? article(p.text, i.title) : "";
      out += `\n   ${p.status}${p.moved ? " 有跳转" : ""} 网页${(p.text.length / 1000).toFixed(0)}k 正文${t.length} 段${t ? t.split("\n").length : 0} ${(performance.now() - t0).toFixed(0)}ms | ${i.title.slice(0, 50)} | 头 ${JSON.stringify(t.slice(0, 80))} | 尾 ${JSON.stringify(t.slice(-80))}`;
    } catch (e) { out += "\n   出错 " + String(e).slice(0, 80); }
  }
  return out;
};
const config = JSON.parse(readFileSync("daily/config.json", "utf8")), now = Date.now();
console.log("== 现有来源");
for (const s of config.sources.rss.filter((s: any) => s.enabled)) {
  try { const items = parseFeed((await get(s.url)).text, s.url), size = middle(items); console.log(`${s.name} 正文中位${size}` + (size > 1500 ? " 已有全文" : await pages(items))); }
  catch (e) { console.log(s.name, "失败", String(e).slice(0, 80)); }
}
console.log("== 候选来源");
const feeds: Record<string, string> = {CoinDesk: "https://www.coindesk.com/arc/outboundfeeds/rss/", Blockworks: "https://blockworks.co/feed", BeInCrypto: "https://beincrypto.com/feed/", "U.Today": "https://u.today/rss", AMBCrypto: "https://ambcrypto.com/feed/", CoinGape: "https://coingape.com/feed/", CoinJournal: "https://coinjournal.net/news/feed/", "Crypto Times": "https://www.cryptotimes.io/feed/", BitPinas: "https://bitpinas.com/feed/", "Wu Blockchain": "https://wublock.substack.com/feed", Bitcoinist: "https://bitcoinist.com/feed/", Cryptopolitan: "https://www.cryptopolitan.com/feed/", Coinpedia: "https://coinpedia.org/feed/", "Crypto News Australia": "https://cryptonews.com.au/feed/"};
for (const c of ["wublockchainenglish", "WatcherGuru", "unfolded", "coindesk", "BWEnews"]) feeds["tg " + c] = "https://t.me/s/" + c;
for (const [name, url] of Object.entries(feeds)) {
  try {
    const r = await get(url), items = url.includes("t.me") ? parseTelegram(r.text) : parseFeed(r.text, url);
    if (!items.length) { console.log(name, r.status, "空"); continue; }
    const hours = Array(24).fill(0), span = (now - Math.min(...items.map(i => i.at))) / 36e5;
    for (const i of items.filter(i => i.at > now - 3 * 864e5)) hours[new Date(i.at + 288e5).getUTCHours()]++;
    console.log(`${name} ${r.status} 共${items.length} 覆盖${span.toFixed(0)}小时 24h内${items.filter(i => i.at > now - 864e5).length} 正文中位${middle(items)} 近三天按小时[${hours.join(",")}] | ` + items.slice(0, 4).map(i => i.title.slice(0, 60)).join(" / ") + (middle(items) < 1000 && !url.includes("t.me") ? await pages(items) : ""));
  } catch (e) { console.log(name, "失败", String(e).slice(0, 80)); }
}
