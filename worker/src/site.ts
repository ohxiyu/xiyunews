import {archived} from "./archive";

// 以前用过的地址。左边匹配，右边是现在的位置。
const MOVED: [RegExp, string][] = [
  [/^\/(?:index\.html|read|daily-archive|history|about)\/?$/, "/"],
  [/^\/(?:en\/)?(?:events|threads|entity|weekly)(?:[/.].*)?$/, "/"],
  [/^\/en(?:\/.*)?$/, "/"],
  [/^\/feed-(?:zh|en)\.xml$|^\/feeds\/.*\.xml$/, "/feed.xml"],
  [/^\/index\.html\.md$/, "/index.md"],
  [/^\/api\/(?:live|quick-posts|events|entities)(?:[/.].*)?$/, "/api/latest.json"],
  [/^\/(\d{4})\/(\d{2})\/(\d{2})\/summary-(?:zh|en)(?:\.html)?\/?$/, "/news/$1-$2-$3/"],
  [/^\/editions\/(\d{4}-\d{2}-\d{2})\/(?:zh|en)(?:\.html)?\/?$/, "/news/$1/"],
  [/^\/news\/(\d{4}-\d{2}-\d{2})\/\d{1,2}\/?$/, "/news/$1/"],
];
const CSP = "default-src 'none'; style-src 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; img-src 'self' data: blob:; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

/** AI 工具会把 text/markdown 放在 text/html 前面；浏览器不会提到它。 */
export function wantsMarkdown(accept: string | null): boolean {
  const md = accept?.indexOf("text/markdown") ?? -1, html = accept?.indexOf("text/html") ?? -1;
  return md >= 0 && (html < 0 || md < html);
}

export async function site(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  if (url.hostname === "www.xiyu.news") {
    url.hostname = "xiyu.news";
    return Response.redirect(url.href, 308);
  }
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, {status: 405, headers: {Allow: "GET, HEAD"}});
  const old = await archived(url.pathname, env);
  if (old) return old;
  for (const [pattern, target] of MOVED) {
    if (!pattern.test(url.pathname)) continue;
    url.pathname = url.pathname.replace(pattern, target);
    return Response.redirect(url.href, 308);
  }
  const page = url.pathname.endsWith("/");
  if (page && wantsMarkdown(request.headers.get("Accept"))) {
    const text = await env.ASSETS.fetch(new Request(new URL(url.pathname + "index.md", url), request));
    if (text.ok || text.status === 304) return withHeaders(text, {"Content-Type": "text/markdown; charset=utf-8", "Vary": "Accept", "Access-Control-Allow-Origin": "*"});
  }
  const response = await env.ASSETS.fetch(request);
  // 日期页可能还没有，比如很久以前的旧刊
  if (response.status === 404 && /^\/news\/[\d-]+\/$/.test(url.pathname)) return Response.redirect(new URL("/", url).href, 302);
  return withHeaders(response, response.headers.get("Content-Type")?.startsWith("text/html") ? {"Content-Security-Policy": CSP, ...(page ? {"Vary": "Accept"} : {})} : {});
}

function withHeaders(response: Response, extra: Record<string, string>): Response {
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(extra)) headers.set(name, value);
  return new Response(response.body, {status: response.status, headers});
}
