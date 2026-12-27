import {env, runInDurableObject} from "cloudflare:test";
import {afterEach, describe, expect, it, vi} from "vitest";
import worker from "../src/index";
import {daily} from "../src/schedule";
import {site, wantsMarkdown} from "../src/site";

afterEach(() => { vi.unstubAllGlobals(); });
const files = (map: Record<string, string>) => ({fetch: vi.fn(async (input: RequestInfo | URL) => {
  const path = new URL(input instanceof Request ? input.url : String(input)).pathname, body = map[path];
  return body === undefined ? new Response("lost", {status: 404, headers: {"Content-Type": "text/html"}})
    : new Response(body, {headers: {"Content-Type": path.endsWith("/") ? "text/html; charset=utf-8" : "text/plain"}});
})}) as unknown as Fetcher;
const with_ = (map: Record<string, string>) => ({...env, ASSETS: files(map)}) as Env;
const get = (path: string, init?: RequestInit) => new Request("https://xiyu.news" + path, init);

describe("网站", () => {
  it("页面带安全策略，AI 请求拿到 Markdown，浏览器拿到网页", async () => {
    const e = with_({"/": "<html>", "/index.md": "# md"});
    const page = await site(get("/", {headers: {Accept: "text/html,application/xhtml+xml,*/*;q=0.8"}}), e);
    expect(await page.text()).toBe("<html>");
    expect(page.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    expect(page.headers.get("Vary")).toBe("Accept");
    const text = await site(get("/", {headers: {Accept: "text/markdown, text/html, */*"}}), e);
    expect(await text.text()).toBe("# md");
    expect(text.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(wantsMarkdown(null)).toBe(false);
    expect(wantsMarkdown("text/html, text/markdown")).toBe(false);
  });
  it.each([
    ["/2026/12/21/summary-zh.html", "/news/2026-12-21/"], ["/editions/2026-12-21/zh", "/news/2026-12-21/"], ["/news/2026-12-21/8/", "/news/2026-12-21/"],
    ["/read/", "/"], ["/index.html", "/"], ["/en/threads.html", "/"], ["/weekly/2026-10-01/", "/"], ["/feed-zh.xml", "/feed.xml"], ["/feeds/crypto-zh.xml", "/feed.xml"],
    ["/api/live.json", "/api/latest.json"], ["/index.html.md", "/index.md"], ["/story/0123456789abcdef0123456789abcdef", "/"],
  ])("旧地址 %s 跳到 %s", async (from, to) => {
    const response = await site(get(from), with_({}));
    expect(response.status).toBe(308);
    expect(response.headers.get("Location")).toBe("https://xiyu.news" + to);
  });
  it("现有地址不被旧规则影响", async () => {
    for (const path of ["/news/2026-12-27/30552473/", "/news/2026-12-27/", "/editions/2026-12-27/edition.json", "/api/latest.json", "/api/editions.json", "/llms.txt"]) {
      expect((await site(get(path), with_({[path]: "ok"}))).status).toBe(200);
    }
    expect((await site(get("/news/2025-01-01/"), with_({}))).headers.get("Location")).toBe("https://xiyu.news/");
    expect((await site(get("/nothing/"), with_({}))).status).toBe(404);
    expect((await site(get("/", {method: "POST"}), with_({}))).status).toBe(405);
    expect((await site(new Request("https://www.xiyu.news/a?b=1"), with_({}))).headers.get("Location")).toBe("https://xiyu.news/a?b=1");
  });
  it("旧文章和旧快讯跳转还能读到", async () => {
    const save = (name: string, key: string, value: string) => runInDurableObject(env.RECOVERY_GATE.getByName(name), (_, state) => {
      state.storage.sql.exec("CREATE TABLE IF NOT EXISTS gate (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
      state.storage.sql.exec("INSERT INTO gate VALUES (?, ?)", key, value);
    });
    await save("editorial-v1", "edition:7", "<!doctype html>旧文");
    await save("rolling-news", "feed:story:" + "a".repeat(32), JSON.stringify({url: "https://example.com/x"}));
    expect(await (await site(get("/read/7/"), with_({}))).text()).toContain("旧文");
    expect((await site(get("/read/8/"), with_({}))).status).toBe(404);
    expect((await site(get("/story/" + "a".repeat(32)), with_({}))).headers.get("Location")).toBe("https://example.com/x");
  });
});

describe("定时", () => {
  function api(options: {status?: string; days?: unknown; code?: number} = {}) {
    const posts: {url: string; body: unknown}[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      expect(request.headers.get("Authorization")).toBe("Bearer test-token");
      if (request.method === "POST") {
        posts.push({url: request.url, body: await request.json()});
        return new Response(null, {status: options.code ?? 204, headers: {"github-authentication-token-expiration": "2027-12-31 00:00:00 UTC"}});
      }
      return Response.json(request.url.includes("x-share-cards.json") ? {days: options.days ?? {}} : {workflow_runs: [{status: options.status ?? "completed"}]});
    }));
    return posts;
  }
  const at = (time: string) => Date.parse(`2026-12-28T${time}Z`);
  const run = (time: string, home = "") => daily(with_({"/": home}), at(time), at(time));

  it("首页没有当天日报就出刊，有了就停", async () => {
    const posts = api();
    expect(await run("00:00:00", '<section id="2026-12-27">')).toBe("edition");
    expect(posts[0]).toMatchObject({url: expect.stringContaining("/daily-cards.yml/dispatches"), body: {ref: "main", inputs: {if_missing: true}}});
    expect(await run("01:00:00", '<section id="2026-12-28">')).toBe("done");
    expect(posts).toHaveLength(1);
  });
  it("晚上 8 点发图，任何回执都阻止重发", async () => {
    const posts = api({days: {"2026-12-27": {status: "sent"}}});
    expect(await run("12:00:00")).toBe("card");
    expect(posts[0]!.body).toEqual({ref: "main", inputs: {publish_card: true}});
    for (const status of ["sent", "pending", "unknown", "failed"]) {
      const again = api({days: {"2026-12-28": {status}}});
      expect(await run("12:20:00")).toBe("done");
      expect(again).toHaveLength(0);
    }
  });
  it("不在时间点、来晚了或正在运行时不动手", async () => {
    const posts = api({status: "in_progress"});
    expect(await run("12:10:00")).toBe("not_due");
    expect(await run("12:00:00")).toBe("active");
    expect(await daily(with_({}), at("12:00:00"), at("12:16:00"))).toBe("late");
    expect(posts).toHaveLength(0);
    expect(await run("13:30:00")).toBe("watch");
  });
  it("报告令牌状态和到期日，失败时不泄露细节", async () => {
    api({code: 422});
    expect(await (await worker.fetch!(get("/ready") as never, with_({}))).json()).toEqual({status: "ready", token_expires_at: "2027-12-31 00:00:00 UTC"});
    api({code: 403});
    const bad = await worker.fetch!(get("/ready") as never, with_({}));
    expect(bad.status).toBe(503);
    expect(await bad.json()).toEqual({status: "not_ready"});
  });
});
