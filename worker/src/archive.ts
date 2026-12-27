import {DurableObject} from "cloudflare:workers";

// 旧站的文章和快讯跳转记录存在这里。只读，不再写入。
export class RecoveryGate extends DurableObject<Env> {
  private read(key: string): string | null {
    const sql = this.ctx.storage.sql;
    if (!sql.exec("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'gate'").toArray().length) return null;
    return sql.exec<{value: string}>("SELECT value FROM gate WHERE key = ?", key).toArray()[0]?.value ?? null;
  }
  article(id: number): string | null { return this.read("edition:" + id); }
  story(id: string): string | null { return this.read("feed:story:" + id); }
  // 旧版定时器如果还剩一次，触发后什么都不做
  alarm(): Promise<void> { return Promise.resolve(); }
}

export async function archived(path: string, env: Env): Promise<Response | null> {
  const article = /^\/read\/([1-9]\d{0,15})\/?$/.exec(path)?.[1];
  if (article) {
    const page = await env.RECOVERY_GATE.getByName("editorial-v1").article(Number(article));
    return page === null ? null : new Response(page, {headers: {
      "Content-Type": "text/html; charset=utf-8", "Cache-Control": "public, max-age=300",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    }});
  }
  const story = /^\/story\/([a-f0-9]{32})\/?$/.exec(path)?.[1];
  if (!story) return null;
  try {
    const saved = await env.RECOVERY_GATE.getByName("rolling-news").story(story);
    const source = new URL((JSON.parse(saved!) as {url: string}).url);
    if (["https:", "http:"].includes(source.protocol) && !source.username && !source.password) return Response.redirect(source.href, 308);
  } catch { /* 没有记录就回首页 */ }
  return Response.redirect("https://xiyu.news/", 308);
}
