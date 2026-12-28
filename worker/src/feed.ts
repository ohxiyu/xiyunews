export type Item = {url: string; title: string; excerpt: string; at: number};

const NAMED: Record<string, string> = {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”"};
const unescape = (text: string) => text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
  return code ? (code <= 0x10ffff ? String.fromCodePoint(code) : "") : NAMED[String(name).toLowerCase()] ?? all;
});
/** 去掉标签和转义，只留一行文字。摘要常常转义两层，所以去两遍。 */
export const plain = (text: string) => {
  let out = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  for (let i = 0; i < 2; i++) out = unescape(out.replace(/<(?:script|style)\b[\s\S]*?<\/(?:script|style)\b[^>]*>/gi, " ").replace(/<\/?[a-z!][^>]*>/gi, " "));
  return out.replace(/\s+/g, " ").trim();
};
const tag = (block: string, ...names: string[]) => {
  for (const name of names) {
    const found = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block)?.[1];
    if (found?.trim()) return found;
  }
  return "";
};
const web = (value: string, base: string) => {
  try {
    const url = new URL(value.trim(), base);
    for (const key of [...url.searchParams.keys()]) if (key.startsWith("utm_")) url.searchParams.delete(key);
    return /^https?:$/.test(url.protocol) ? url.href : "";
  } catch { return ""; }
};

const ENDING = /\s*(?:The post .{0,300}? (?:first )?appeared first on .*|This post .{0,300}? first appeared on .*|Read the full story on .*|Read more.{0,20}|\[…\]|\[\.\.\.\])$/i;
/** 正文取来源给的摘要或开头，去掉套话，在句子结尾处截断。 */
const brief = (text: string, limit = 480) => {
  const whole = text.replace(ENDING, "").trim();
  if (!/\p{L}/u.test(whole)) return ""; // 只有省略号之类
  if (whole.length <= limit) return whole;
  const cut = whole.slice(0, limit), end = Math.max(...[". ", "! ", "? ", "。"].map(mark => cut.lastIndexOf(mark)));
  return end > limit / 3 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(" ")) + "…";
};

/** RSS 和 Atom */
export function parseFeed(xml: string, base: string): Item[] {
  if (!/<(?:rss|feed|rdf:RDF)\b/i.test(xml)) throw new Error("不是 RSS");
  return [...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(([, , block]) => {
    const atom = [...block!.matchAll(/<link\b([^>]*)\/?>/gi)].map(m => m[1]!).filter(a => /href=/.test(a));
    const href = (atom.find(a => /rel=["']alternate/.test(a)) ?? atom.find(a => !/rel=/.test(a)) ?? "").match(/href=["']([^"']+)/)?.[1];
    return {
      url: web(plain(tag(block!, "link")) || unescape(href ?? "") || plain(tag(block!, "guid")), base),
      title: plain(tag(block!, "title")).slice(0, 300),
      excerpt: brief(plain(tag(block!, "description", "summary", "content:encoded", "content").slice(0, 8000))),
      at: Date.parse(plain(tag(block!, "pubDate", "published", "updated", "dc:date"))),
    };
  }).filter(item => item.url && item.title && item.at).map(item => item.excerpt === item.title ? {...item, excerpt: ""} : item);
}

/** Telegram 频道的公开网页版 */
export function parseTelegram(html: string): Item[] {
  return html.split(/(?=data-post=")/).slice(1).map(block => {
    const text = plain((/tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/.exec(block)?.[1] ?? "").replace(/<br\s*\/?>/gi, " \u0001 "));
    const [title = "", ...rest] = text.split(/\u0001|(?<=[.!?。]) /).map(x => x.trim()).filter(Boolean);
    return {url: "https://t.me/" + (/^data-post="([\w/]+)"/.exec(block)?.[1] ?? ""), title: title.slice(0, 300), excerpt: brief(rest.join(" ")), at: Date.parse(/datetime="([^"]+)"/.exec(block)?.[1] ?? "")};
  }).filter(item => item.title && item.at);
}
