// 有的来源在订阅源里只给一两句摘要，这里从原网页里取出正文。只读公开内容：要付费、要登录或拒绝访问的不取。
import {paragraphs, story} from "./feed";

const SKIP = /<(script|style|noscript|template|svg|nav|aside|footer|form|figure|button|select|iframe)\b[\s\S]*?<\/\1\s*>/gi;
// 从这类小标题往后是推荐和声明，不要了
const END = /^(?:related|read more|read next|recommended|more from|more on|you may also|you might also|most read|latest news|trending|share this|about the author|disclaimer|disclosure|tags?|comments?|sign up|subscribe|newsletter|join (?:our|the)|follow us|keep reading|up next|also read)\b/i;
const NOISE = /^(?:advertisement|sponsored|image|photo|source|credit|by |updated|published|posted|share|copy link|listen|follow|cookie|©|all rights)|(?:sign up|subscribe) (?:to|for) (?:our|the)|newsletter|cookie(?:s| policy)|terms of (?:use|service)|privacy policy|\d+ min read|start every day with|join the professionals|last reviewed or updated|official websites? (?:of|use)|secure \.gov websites|uses akismet|all rights reserved|google news|not (?:financial|investment) advice|for informational purposes/i;

/** robots.txt 允不允许：看对所有程序的规则，写得最具体的那条说了算 */
export function permitted(robots: string, path: string): boolean {
  let mine = false, ruled = false, best = -1, open = true;
  for (const line of robots.split(/\r?\n/)) {
    const [, key = "", value = ""] = /^\s*([\w-]+)\s*:\s*([^#]*)/.exec(line) ?? [], rule = value.trim();
    if (/^user-agent$/i.test(key)) { if (ruled) mine = false; ruled = false; mine ||= rule === "*"; continue; }
    if (key) ruled = true;
    if (!mine || !rule || !/^(?:dis)?allow$/i.test(key) || rule.length <= best) continue;
    if (new RegExp("^" + rule.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*+/g, ".*?")).test(path)) best = rule.length, open = /^allow$/i.test(key);
  }
  return open;
}

const jsonLd = (html: string): unknown[] => [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script\s*>/gi)].flatMap(m => {
  try {
    const data = JSON.parse(m[1]!) as {"@graph"?: unknown[]} | unknown[];
    return Array.isArray(data) ? data : data["@graph"] ?? [data];
  } catch { return []; }
});

export function article(html: string, title: string): string {
  const facts = jsonLd(html) as {articleBody?: unknown; isAccessibleForFree?: unknown}[];
  if (facts.some(x => /^false$/i.test(String(x?.isAccessibleForFree)))) return "";
  const clean = html.split("<!--").map((part, i) => i ? part.split("-->").slice(1).join(" ") : part).join(" ").replace(SKIP, " ");
  const region = (tag: string) => [...clean.matchAll(new RegExp(`<${tag}\\b[^>]*>[\\s\\S]*?</${tag}\\s*>`, "gi"))].map(m => m[0]);
  const read = (part: string): string[] => {
    const lines: string[] = [];
    for (const [, tag = "", inside = ""] of part.matchAll(/<(p|h2|h3|li|blockquote)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)) {
      const text = paragraphs(inside).join(" "), heading = /^h/i.test(tag);
      if (heading && END.test(text) && lines.join("").length > 400) break;
      const linked = paragraphs([...inside.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a\s*>/gi)].map(m => m[1]).join(" ")).join(" ").length;
      if (heading || !text || text === title || NOISE.test(text) && text.length < 300 || linked > text.length * 0.6) continue;
      if (/^li$/i.test(tag) ? text.length < 40 : text.length < 25 && !/[.!?:”"]$/.test(text)) continue;
      if (!lines.some(line => line.includes(text))) lines.push(text);
    }
    return lines;
  };
  const size = (lines: string[]) => lines.reduce((sum, line) => sum + line.length, 0);
  let best = [...region("article"), ...region("main")].map(read).reduce((a, b) => size(b) > size(a) ? b : a, []);
  if (size(best) < 500) best = read(clean);
  const said = facts.map(x => x?.articleBody).find((x): x is string => typeof x === "string" && x.length > 500);
  if (size(best) < 500 && said) best = paragraphs(said.replace(/\n+/g, "<br>"));
  // 标题里的词大多要出现在正文里，免得把验证页、首页当成正文
  const words = [...new Set(title.toLowerCase().match(/[a-z]{4,}|\d{2,}/g) ?? [])], text = best.join(" ").toLowerCase();
  if (size(best) < 500 || words.length && words.filter(w => text.includes(w.slice(0, 6))).length < words.length * 0.4) return "";
  return story(best);
}
