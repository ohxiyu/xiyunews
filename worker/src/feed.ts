export type Item = {url: string; title: string; excerpt: string; at: number};

const NAMED: Record<string, string> = {amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”"};
const unescape = (text: string) => text.replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
  const code = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
  return code ? (code <= 0x10ffff ? String.fromCodePoint(code) : "") : NAMED[String(name).toLowerCase()] ?? all;
});
/** 去掉标签和转义，按原文分段。摘要常常转义两层，所以去两遍。 */
export const paragraphs = (text: string): string[] => {
  let out = text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
  for (let i = 0; i < 2; i++) out = unescape(out.replace(/<(?:script|style)\b[\s\S]*?<\/(?:script|style)\b[^>]*>/gi, " ").replace(/<br\s*\/?>|<\/(?:p|li|h\d|div|blockquote|tr|figcaption)\s*>/gi, "\u0001").replace(/<\/?[a-z!][^>]*>/gi, " "));
  return out.split("\u0001").map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
};
export const plain = (text: string) => paragraphs(text).join(" ");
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

const ENDING = /\s*(?:The post .{0,300}? (?:first )?appeared first on .*|This post .{0,300}? first appeared on .*|Read the full story (?:on|at) .*|Read more.{0,20}|\[…\]|\[\.\.\.\])$/i;
/** 来源给多少就取多少，去掉套话。太长的取到 4000 字符，在句子结尾处截断。 */
const LONGEST = 4000;
export const shorten = (whole: string, limit: number) => {
  if (whole.length <= limit) return whole;
  const cut = whole.slice(0, limit), end = Math.max(...[...cut.matchAll(/[.!?。]["”’)]?(?=\s)/g)].map(m => m.index + m[0].length), 0);
  return (end > limit / 2 ? cut.slice(0, end) : cut.slice(0, cut.lastIndexOf(" "))) + " …";
};
export const story = (lines: string[]) => {
  const whole = lines.map(line => line.replace(ENDING, "").trim()).filter(Boolean).join("\n");
  if (!/\p{L}/u.test(whole)) return ""; // 只有省略号之类
  return shorten(whole, LONGEST);
};
/** 有的来源同时给摘要和全文，取长的那份 */
const fullest = (block: string) => ["description", "summary", "content:encoded", "content"].map(name => story(paragraphs(tag(block, name).slice(0, 40_000)))).reduce((a, b) => b.length > a.length ? b : a);

/** RSS 和 Atom */
export function parseFeed(xml: string, base: string): Item[] {
  if (!/<(?:rss|feed|rdf:RDF)\b/i.test(xml)) throw new Error("不是 RSS");
  return [...xml.matchAll(/<(item|entry)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(([, , block]) => {
    const atom = [...block!.matchAll(/<link\b([^>]*)\/?>/gi)].map(m => m[1]!).filter(a => /href=/.test(a));
    const href = (atom.find(a => /rel=["']alternate/.test(a)) ?? atom.find(a => !/rel=/.test(a)) ?? "").match(/href=["']([^"']+)/)?.[1];
    return {
      url: web(plain(tag(block!, "link")) || unescape(href ?? "") || plain(tag(block!, "guid")), base),
      title: plain(tag(block!, "title")).slice(0, 300),
      excerpt: fullest(block!),
      at: Date.parse(plain(tag(block!, "pubDate", "published", "updated", "dc:date"))),
    };
  }).filter(item => item.url && item.title && item.at).map(item => item.excerpt === item.title ? {...item, excerpt: ""} : item);
}

/** Telegram 频道的公开网页版 */
export function parseTelegram(html: string): Item[] {
  return html.split(/(?=data-post=")/).slice(1).map(block => {
    const [first = "", ...rest] = paragraphs(/tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/.exec(block)?.[1] ?? "");
    const [title = "", ...tail] = first.split(/(?<=[^\s.]{3}[.!?。]) /); // “vs. ”不算一句结束
    return {url: "https://t.me/" + (/^data-post="([\w/]+)"/.exec(block)?.[1] ?? ""), title: title.slice(0, 300), excerpt: story([tail.join(" "), ...rest]), at: Date.parse(/datetime="([^"]+)"/.exec(block)?.[1] ?? "")};
  }).filter(item => item.title && item.at);
}
