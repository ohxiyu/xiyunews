import {env, runDurableObjectAlarm, runInDurableObject} from "cloudflare:test";
import {afterEach, describe, expect, it, vi} from "vitest";
import {counted, desk, open, type Desk} from "../src/desk";
import worker from "../src/index";
import {daily} from "../src/schedule";
import {group} from "../src/group";
import {aboutCrypto} from "../src/topic";
import {article, permitted} from "../src/page";
import {amounts, needs} from "../src/translate";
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

describe("xiyuNews Desk", () => {
  const now = Date.parse("2026-12-28T04:00:00Z"); // 北京时间 12:00
  const secret = (map = {"/desk": "<main><!--desk--></main>"}) => ({...with_(map), DESK_PASSWORD: "长 password"}) as Env;
  const login = (password: string) => ({headers: {Authorization: "Basic " + btoa(String.fromCharCode(...new TextEncoder().encode("me:" + password)))}});
  const rss = (items: string) => `<?xml version="1.0"?><rss version="2.0"><channel>${items}</channel></rss>`;
  const item = (title: string, link: string, date: string, text = "") => `<item><title><![CDATA[${title}]]></title><link>${link}</link><pubDate>${date}</pubDate><description>${text}</description></item>`;

  // 假的翻译：给每段加上“译：”，其余照抄
  type Reply = (title: string, text: string) => string;
  const ai = (reply: Reply = (title, text) => `译：${title}\n\n${text && "译：" + text}`) => vi.fn(async (_model: string, {messages}: {messages: {content: string}[]}) => {
    const asked = messages[1]!.content, [, title = "", text = ""] = /<标题>([^]*?)<\/标题>\n<正文>([^]*)<\/正文>/.exec(asked) ?? ["", asked];
    return {choices: [{message: {content: reply(title, text)}}], usage: {prompt_tokens: 400, completion_tokens: 200}};
  });
  const use = async (run: ReturnType<typeof vi.fn>, fresh = true) => {
    const stub = env.DESK.getByName("main");
    await runInDurableObject(stub, (desk, state) => {
      (desk as unknown as {env: Env}).env = {...secret(), AI: {run}} as unknown as Env;
      if (fresh) { state.storage.sql.exec("DELETE FROM items"); for (const key of ["spent", "shut", "total", "trimmed"]) state.storage.kv.delete(key); state.storage.sql.exec("INSERT INTO search (search) VALUES ('delete-all')"); state.storage.sql.exec("DELETE FROM sources"); (desk as unknown as {pages: Map<string, unknown>}).pages.clear(); }
    });
    return stub;
  };
  const round = async (stub: DurableObjectStub<Desk>, at: number) => {
    await stub.collect(at);
    let batches = 0;
    while (await runDurableObjectAlarm(stub)) batches++;
    return batches;
  };
  const stats = (stub: DurableObjectStub<Desk>) => runInDurableObject(stub, desk => { (desk as unknown as {counted: unknown}).counted = undefined; return desk.stats(); });
  const page = async (at: number) => (await desk(get("/desk/", login("长 password")), {...secret(), DESK: env.DESK} as Env, at)).text();

  it("没有密码、密码不对或还没设置时，一条都看不到", async () => {
    const e = secret();
    for (const init of [undefined, login("错"), {headers: {Authorization: "Basic %%%"}}, {headers: {Authorization: "Bearer x"}}]) {
      const response = await worker.fetch!(get("/desk/full/", init) as never, e);
      expect(response.status).toBe(401);
      expect(response.headers.get("WWW-Authenticate")).toContain("Basic");
      expect(await response.text()).toBe("需要密码。");
    }
    expect((await worker.fetch!(get("/desk/full") as never, e)).status).toBe(401);
    expect((await worker.fetch!(get("/desk/full/", login("")) as never, with_({}))).status).toBe(503);
  });

  it("半小时轮完全部来源，只留七天，同一条不重复，网页内容不能变成代码", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const {host, pathname} = new URL(String(input));
      asked.push(String(input));
      if (host === "www.theblock.co") return new Response(rss(item("ETF &amp; <b>flows</b>", "https://a.com/1?utm_source=rss&amp;id=2", "Mon, 28 Dec 2026 03:30:00 GMT", "&lt;p&gt;Net &lt;script&gt;alert(1)&lt;/script &gt;inflow&lt;/p&gt;") + item("Old", "https://a.com/old", "Mon, 14 Dec 2026 03:30:00 GMT") + item("Bad", "javascript:alert(1)", "Mon, 28 Dec 2026 03:30:00 GMT")));
      if (pathname === "/s/investigations") return new Response('<div data-post="investigations/9"><div class="tgme_widget_message_text js">First line<br/>More "text"</div><time datetime="2026-12-27T20:00:00+00:00" class="time">');
      if (host === "www.sec.gov") return new Response("no", {status: 403});
      return new Response(rss(""));
    }));
    const stub = await use(ai());
    for (let i = 0; i < 6; i++) await round(stub, now + i * 600_000);
    const feeds = asked.filter(url => !url.startsWith("https://a.com/"));
    expect(new Set(feeds).size).toBeGreaterThan(35);
    expect(feeds.length).toBe(new Set(feeds).size * 2);
    vi.unstubAllGlobals();
    const response = await desk(get("/desk/", login("长 password")), {...secret(), DESK: env.DESK} as Env, now + 3000_000);
    const html = await response.text();
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(response.headers.get("X-Robots-Tag")).toContain("noindex");
    expect(html.match(/<li data-s/g)).toHaveLength(2);
    expect(html).toContain("近 24 小时");
    expect(html).toContain("2 件，2 条");
    expect(html).toContain('href="https://a.com/1?id=2"');
    expect(html).toContain('<article data-date="2026-12-28"><h3>译：ETF');
    expect(html).toContain('<a class="share" href="https://a.com/1?id=2" rel="noopener noreferrer" target="_blank">分享</a>');
    expect(html).toContain("<h3>译：ETF &#38; flows</h3><p>译：Net inflow</p>");
    expect(html).toContain("<h3>译：First line</h3><p>译：More &#34;text&#34;</p>");
    expect(html).toContain("<time>04:00</time>");
    expect(html).toContain("美国 SEC（HTTP 403）");
    expect(html).not.toMatch(/javascript:|<script|a\.com\/old/);
  });

  it("译文漏了数字就重试，第四次收下并注明，没翻译好的先不显示", async () => {
    let time = now;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(rss(String(input).includes("theblock.co") ? item("Fund raises $162M", "https://b.com/1", "Mon, 28 Dec 2026 03:30:00 GMT", "Led by A") : ""))));
    const run = ai(title => `${title.replace("1.62亿", "162亿")} 基金融资\n\n由 A 领投`), stub = await use(run);
    for (let i = 0; i < 3; i++) await stub.collect(time += 600_000);
    for (let i = 0; i < 3; i++) await runDurableObjectAlarm(stub);
    expect(run.mock.calls[0]![1].messages[1]!.content).toContain("Fund raises 1.62亿美元");
    let html = await page(time);
    expect(html).not.toContain("b.com/1");
    expect(html).toContain("还有 1 条正在翻译");
    expect(await stats(stub)).toMatchObject({items: 1, waiting: 1, error: "译文漏了数字 1.62亿美元"});
    for (let i = 0; i < 3; i++) await round(stub, time += 600_000);
    expect(run).toHaveBeenCalledTimes(1 + 3 * 2);
    expect(await stats(stub)).toMatchObject({waiting: 0, untranslated: 0});
    expect(await page(time)).toContain("译文可能漏了 1.62亿美元，请核对原文");
  });

  it("译文里残留的加粗号不显示", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(rss(String(input).includes("theblock.co") ? item("One", "https://d.com/1", "Mon, 28 Dec 2026 03:30:00 GMT", "Two") : ""))));
    const stub = await use(ai(() => "**三个因素**\n\n**重点**在后面"));
    for (let i = 1; i < 4; i++) await round(stub, now + i * 600_000);
    const html = await page(now + 1800_000);
    expect(html).toContain("<h3>三个因素</h3><p>重点在后面</p>");
    expect(html).not.toContain("**");
  });

  it("接口出错时等着，恢复后补上；免费额度快用完就停，第二天继续", async () => {
    let time = now;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(rss(String(input).includes("theblock.co") ? item("One", "https://c.com/1", "Mon, 28 Dec 2026 03:30:00 GMT") : ""))));
    let stub = await use(vi.fn(async () => { throw new Error("3040: capacity"); }));
    for (let i = 0; i < 9; i++) await round(stub, time += 600_000);
    expect(await stats(stub)).toMatchObject({waiting: 1, untranslated: 0, down: "3040: capacity"});
    expect(await page(time)).toContain("接口暂时出错");
    const run = ai();
    stub = await use(run, false);
    await runInDurableObject(stub, (_, state) => { state.storage.kv.put("spent", {day: "2026-12-28", neurons: 9700}); });
    await round(stub, time += 600_000);
    expect(run).not.toHaveBeenCalled();
    const spent = await page(time);
    expect(spent).toContain("还有 1 条先显示英文，今天的免费额度用完了，早上 8 点继续翻译");
    expect(spent).toContain("<h3>One</h3>");
    await runInDurableObject(stub, (_, state) => { state.storage.kv.put("spent", {day: "2000-01-01", neurons: 9700}); });
    await round(stub, time + 1800_000);
    expect(run).toHaveBeenCalledTimes(1);
    expect(await stats(stub)).toMatchObject({waiting: 0, down: "", neurons: 9});
  });

  it("条数多时分批接着翻译，每批不超过一次运行的请求上限；只有名字的标题可以保留原文", async () => {
    const many = Array.from({length: 70}, (_, i) => item(i ? `News number ${i} arrives today` : "Rage Weekly 50/26", `https://d.com/${i}`, "Mon, 28 Dec 2026 03:30:00 GMT", i ? "" : "...")).join("");
    let time = now;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(rss(String(input).includes("theblock.co") ? many : ""))));
    const run = ai(title => title.startsWith("Rage") ? title : `译：${title}`), stub = await use(run), batches = [];
    for (let i = 0; i < 3; i++) batches.push(await round(stub, time += 600_000));
    expect(batches.sort()).toEqual([0, 0, 9]);
    expect(run).toHaveBeenCalledTimes(70);
    expect(await stats(stub)).toMatchObject({items: 70, waiting: 0, untranslated: 0, error: "", down: ""});
  });

  it("标题和正文被并成一段时，重试改成分开译", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(rss(String(input).includes("theblock.co") ? item("Bank opens today", "https://e.com/1", "Mon, 28 Dec 2026 03:30:00 GMT", "The bank opens today") : ""))));
    const run = ai((title, text) => `译：${title}${text}`), stub = await use(run);
    for (let i = 0; i < 3; i++) await round(stub, now + i * 600_000);
    expect(run).toHaveBeenCalledTimes(3);
    expect(await page(now + 1200_000)).toContain("<h3>译：Bank opens today</h3><p>译：The bank opens today</p>");
  });

  it("标题只有金额变成中文不算译好，要重试", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(rss(String(input).includes("theblock.co") ? item("Solana ETFs in 2026: From $1.91 Billion Peak to Year-End Slump", "https://m.com/1", "Mon, 28 Dec 2026 03:30:00 GMT", "Funds fell") : ""))));
    let asked = 0;
    const run = ai((title, text) => asked++ ? `译：${title}${text}` : `${title}\n\n译：${text}`), stub = await use(run);
    for (let i = 0; i < 3; i++) await round(stub, now + i * 600_000);
    expect(run).toHaveBeenCalledTimes(3);
    expect(await page(now + 1200_000)).toContain("<h3>译：Solana ETFs in 2026: From <b>19.1亿美元</b>");
  });

  it("一直译不出中文才显示原文", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(rss(String(input).includes("theblock.co") ? item("Fund raises new money", "https://b.com/2", "Mon, 28 Dec 2026 03:30:00 GMT", "Led by A") : ""))));
    const run = ai((title, text) => title + "\n" + text), stub = await use(run);
    for (let i = 0; i < 3; i++) await round(stub, now + i * 600_000);
    expect(run).toHaveBeenCalledTimes(1 + 5 * 2);
    expect(await stats(stub)).toMatchObject({waiting: 0, untranslated: 1});
    const html = await page(now + 1200_000);
    expect(html).toContain("<h3>Fund raises new money</h3><p>Led by A</p>");
    expect(html).toContain("未能翻译");
  });

  it("有全文就取全文并保留分段；来源补长后重译，译好前旧译文还在", async () => {
    const para = "The bank said it will open to customers next week. ".repeat(8).trim(), body = (full: string) => rss(item("Bank opens today", "https://f.com/1", "Mon, 28 Dec 2026 03:30:00 GMT", "The bank opens today") + "").replace("</item>", full + "</item>");
    let full = "";
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(String(input).includes("theblock.co") ? body(full) : rss(""))));
    const zh = (title: string, text: string) => `译：${title}\n\n${text.split("\n").map(x => "译：" + x).join("\n")}`;
    let stub = await use(ai(zh));
    for (let i = 0; i < 3; i++) await round(stub, now + i * 600_000);
    full = `<content:encoded><![CDATA[<p>${para}</p><p>Second part of the story.</p>]]></content:encoded>`;
    stub = await use(vi.fn(async () => { throw new Error("3040: capacity"); }), false);
    for (let i = 3; i < 6; i++) await round(stub, now + i * 600_000);
    expect(await stats(stub)).toMatchObject({waiting: 0, longer: 1});
    expect(await page(now + 3000_000)).toContain("<p>译：The bank opens today</p>");
    stub = await use(ai(zh), false);
    for (let i = 6; i < 9; i++) await round(stub, now + i * 600_000);
    expect(await stats(stub)).toMatchObject({waiting: 0, longer: 0});
    const html = await page(now + 4800_000);
    expect(html).toContain(`<p>译：${para}\n\n译：Second part of the story.</p>`);
  });

  const body = Array.from({length: 12}, (_, i) => `<p>Paragraph ${i} says the exchange opens its doors to customers in Vietnam next week.</p>`).join("");
  const web = (inside: string) => `<html><nav><p>Menu that is long enough to look like a paragraph of text.</p></nav><article><h1>T</h1>${inside}<h2>Related news</h2><p>Another story that should never be shown to anyone here.</p></article></html>`;

  it("原网页：只要正文，不要导航、推荐、付费和对不上标题的页面；遵守 robots.txt", () => {
    const text = article(web("<p>3:12 AM · 2 min read</p>" + body + "<p>Subscribe to our newsletter for more.</p>"), "Exchange opens doors to Vietnam customers");
    expect(text.split("\n")).toHaveLength(12);
    expect(text).not.toMatch(/Menu|Another story|min read|newsletter/);
    expect(article(web(body), "Bitcoin miners report quarterly earnings decline")).toBe("");
    expect(article('<script type="application/ld+json">{"isAccessibleForFree":"False"}</script>' + web(body), "Exchange opens doors to Vietnam customers")).toBe("");
    const robots = "User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nDisallow: /news\nAllow: /news/open\nDisallow: /*?s=";
    expect(["/", "/news/1", "/news/open/1", "/a?s=1"].map(path => permitted(robots, path))).toEqual([true, false, true, false]);
  });

  it("只给摘要的去原网页取全文，几家都在报的先译；被拒绝就不再问；全文额度用完只译摘要", async () => {
    let time = now, feed = item("Exchange opens doors to Vietnam customers", "https://ok.com/1", "Mon, 28 Dec 2026 03:30:00 GMT", "Short one") + item("Alpha opens", "https://no.com/1", "Mon, 28 Dec 2026 03:31:00 GMT", "Short two") + item("Beta closes", "https://no.com/2", "Mon, 28 Dec 2026 03:32:00 GMT", "Short three") + item("Gamma", "https://ban.com/x", "Mon, 28 Dec 2026 03:33:00 GMT", "Short four");
    const asked: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input));
      if (/^(?:ok|no|ban)\.com$/.test(url.host)) asked.push(url.host + url.pathname);
      if (url.pathname === "/robots.txt") return new Response(url.host === "ban.com" ? "User-agent: *\nDisallow: /" : "", {status: url.host === "no.com" ? 404 : 200});
      if (url.host === "ok.com") return new Response(web(body));
      if (url.host === "no.com") return new Response("no", {status: 403});
      return new Response(rss(url.host === "www.theblock.co" ? feed : ""));
    }));
    const run = ai((title, text) => `译：${title}\n\n${text.split("\n").map(x => "译：" + x).join("\n")}`), stub = await use(run);
    for (let i = 0; i < 3; i++) await round(stub, time += 600_000);
    expect(asked.filter(url => !url.endsWith("robots.txt")).sort()).toEqual(["no.com/2", "ok.com/1"]);
    expect(await stats(stub)).toMatchObject({waiting: 0, longer: 0, pages: 0, shut: ["no.com"]});
    const html = await page(time);
    expect(html).toContain("译：Paragraph 11 says");
    expect(html).toContain("<em>来源只给了摘要</em>");
    // 全文额度用完：新消息照样译标题和开头，不再去取原网页
    await runInDurableObject(stub, (_, state) => { state.storage.kv.put("spent", {day: "2026-12-28", neurons: 8000}); });
    feed = item("Delta grows", "https://ok.com/2", "Mon, 28 Dec 2026 03:40:00 GMT", "The bank said it will open to customers next week. ".repeat(20));
    asked.length = 0;
    for (let i = 0; i < 3; i++) await round(stub, time += 600_000);
    expect(asked).toEqual([]);
    expect(await stats(stub)).toMatchObject({waiting: 0, longer: 1, down: ""});
    expect(await page(time)).toContain("今天的额度先留给新消息，全文稍后补");
  });

  it("来源嫌太频繁就歇两小时", async () => {
    let time = now, asked = 0;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => { if (new URL(String(input)).host === "cryptoslate.com") { asked++; return new Response("", {status: 429}); } return new Response(rss("")); }));
    const stub = await use(ai());
    for (let i = 0; i < 18; i++) await stub.collect(time += 600_000); // 三小时，平时会问六次
    expect(asked).toBe(2);
  });

  it("公开版：不用密码，只有标题和摘要；一分钟内不重复问 Desk；旧分享链接转过来，全文版仍要密码", async () => {
    const para = "The bank said it will open to customers next week. ".repeat(8).trim(), full = Array.from({length: 5}, (_, i) => `<p>Part ${i}. ${para}</p>`).join("");
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(rss(String(input).includes("theblock.co") ? item("Bank opens today", "https://j.com/1", "Mon, 28 Dec 2026 03:30:00 GMT", full.replaceAll("<", "&lt;")) : ""))));
    const stub = await use(ai((title, text) => `译：${title}\n\n${text.split("\n").map(x => "译：" + x).join("\n")}`)), at = now + 1200_000, e = {...secret(), DESK: env.DESK} as Env;
    for (let i = 0; i < 3; i++) await round(stub, now + i * 600_000);
    const response = await open(get("/desk/"), e, "html", at), html = await response.text();
    expect(response.status).toBe(200);
    expect(html).toContain("<h3>译：Bank opens today</h3>");
    expect(html).toContain("摘要，全文请看原文");
    expect(html).toContain('href="https://j.com/1"');
    expect(html).toContain("data-open");
    expect(html).not.toMatch(/Part [1-4]|个来源正常/);
    expect(await page(at)).toContain("Part 4");
    const version = /data-v="([0-9a-f]{16})"/.exec(html)![1]!, asked = vi.spyOn(env.DESK, "getByName");
    expect((await open(get("/desk/?have=" + version), e, "html", at)).status).toBe(204);
    expect(await (await open(get("/desk/?d=乱写&x=1"), e, "html", at)).text()).toBe(html);
    expect(asked).not.toHaveBeenCalled();
    // 满一分钟：先给手里的，后台换新；点刷新就等新的；浏览器一律不许存
    const work: Promise<unknown>[] = [], later = (promise: Promise<unknown>) => { work.push(promise); };
    const old = await open(get("/desk/"), e, "html", at + 90_000, later);
    expect(old.headers.get("Cache-Control")).toBe("private, no-store");
    await old.text();
    expect(work).toHaveLength(1);
    await Promise.all(work);
    expect(asked).toHaveBeenCalledTimes(1);
    await (await open(get("/desk/?fresh"), e, "html", at + 100_000, later)).text();
    expect(asked).toHaveBeenCalledTimes(1);
    await (await open(get("/desk/?fresh"), e, "html", at + 160_000, later)).text();
    expect(asked).toHaveBeenCalledTimes(2);
    const list = await (await worker.fetch!(get("/desk/list") as never, e as never)).text();
    expect(list).toMatch(/^<section data-v="[0-9a-f]{16}" data-open class="desk">[^]*<\/section>$/);
    const data = await open(get("/desk/news.json"), e, "json", at), read = await data.json() as {news: {summary: string}[]};
    expect(data.headers.get("Content-Type")).toContain("application/json");
    expect(read.news).toHaveLength(1);
    expect(read.news[0]).toMatchObject({title: "译：Bank opens today", time: "2026-12-28T11:30:00+08:00", sources: 1, articles: [{url: "https://j.com/1", original_title: "Bank opens today"}]});
    expect(read.news[0]!.summary.length).toBeLessThan(145);
    for (const [path, to] of [["/desk/s/abc123", "/"], ["/desk/s/abc123/news.json", "/desk/news.json"], ["/desk", "/"], ["/desk.html", "/"]]) {
      const moved = await worker.fetch!(get(path!) as never, e as never);
      expect([moved.status, new URL(moved.headers.get("Location")!).pathname]).toEqual([308, to]);
    }
    const moved = await worker.fetch!(get("/desk/?q=韩国") as never, e as never);
    expect(moved.headers.get("Location")).toBe("https://xiyu.news/?q=%E9%9F%A9%E5%9B%BD");
    expect((await worker.fetch!(get("/desk/full/") as never, e as never)).status).toBe(401);
  });

  it("大额数字由程序换算成中文", () => {
    for (const [english, chinese] of [["$162M", "1.62亿美元"], ["$1.62 billion", "16.2亿美元"], ["100 million users", "1亿 users"], ["€3.5bn", "35亿欧元"], ["$950K", "95万美元"],
      ["US$2.5 trillion", "2.5万亿美元"], ["$10-12 million", "$10-12 million"], ["$5-billion-dollar", "$5-billion-dollar"], ["5M context", "5M context"], ["$76,000", "$76,000"]]) expect(amounts(english!).text).toBe(chinese);
  });

  it("只有名字的标题可以不译，每个词都大写开头的普通标题必须译", () => {
    expect(["Bitcoin Core 30.6", "Rage Weekly 52/26", "AI Teams With Direct Chat Lead Letta’s Inference Test", "Bank opens today", "https://bitcoincore.org/bin/bitcoin-core-30.6/"].map(needs)).toEqual([false, false, true, true, false]);
  });

  it("打开着的页面来问有没有更新：没变回 204，变了回新页面，没密码照样拒绝", async () => {
    let text = item("One new thing", "https://g.com/1", "Mon, 28 Dec 2026 03:30:00 GMT");
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(rss(String(input).includes("theblock.co") ? text : ""))));
    const stub = await use(ai()), ask = async (have: string, auth: RequestInit = login("长 password")) => desk(get("/desk/?have=" + have, auth), {...secret(), DESK: env.DESK} as Env, now);
    for (let i = 0; i < 3; i++) await round(stub, now + i * 600_000);
    const version = /data-v="([0-9a-f]{16})"/.exec(await (await ask("")).text())![1]!;
    expect((await ask(version)).status).toBe(204);
    expect((await ask(version, {})).status).toBe(401);
    text += item("Two new things", "https://g.com/2", "Mon, 28 Dec 2026 03:40:00 GMT");
    for (let i = 0; i < 3; i++) await round(stub, now + i * 600_000);
    const changed = await ask(version);
    expect(changed.status).toBe(200);
    expect(await changed.text()).toContain("译：Two new things");
  });

  it("几家报道同一件事并成一行，用最详细的那家；同一家的模板文章不并", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const {host} = new URL(String(input));
      if (host === "www.theblock.co") return new Response(rss(item("Mt. Gox moves $1.66 billion worth of bitcoin to fresh wallets", "https://h.com/1", "Mon, 28 Dec 2026 03:10:00 GMT", "Short") + item("Vietnam grants first exchange license", "https://h.com/2", "Mon, 28 Dec 2026 03:20:00 GMT")));
      if (host === "decrypt.co") return new Response(rss(item("Mt. Gox-Linked Wallets Move $1.66 billion in Bitcoin", "https://h.com/3", "Mon, 28 Dec 2026 03:30:00 GMT", "Much longer body from Decrypt")));
      return new Response(rss(""));
    }));
    const stub = await use(ai());
    for (let i = 0; i < 3; i++) await round(stub, now + i * 600_000);
    const html = await page(now + 1200_000);
    expect(html).toContain("2 件，3 条");
    expect(html).toMatch(/data-s="Decrypt\|The Block"[^>]*data-hot="2"[^>]*><time>11:10<\/time><i>2<\/i>/);
    expect(html).toContain("<b>16.6亿美元</b>");
    // 给 agent 的精简版：只要热点、只要前几件、Markdown
    const e = {...secret(), DESK: env.DESK} as Env, when = now + 90 * 60_000;
    const news = async (path: string, kind: "json" | "hot") => (await (await open(get(path), e, kind, when)).json() as {news: {sources: number; title: string}[]}).news;
    expect((await news("/desk/news.json", "json")).map(n => n.sources)).toEqual([1, 2]);
    expect((await news("/desk/news.json?hot=1", "hot")).map(n => n.sources)).toEqual([2]);
    expect((await news("/desk/news.json?limit=1", "json")).map(n => n.title)).toEqual(["译：Vietnam grants first exchange license"]);
    expect(await news("/desk/news.json?limit=-3", "json")).toHaveLength(2);
    const md = await open(get("/desk/index.md"), e, "md", when), text = await md.text();
    expect(md.headers.get("Content-Type")).toBe("text/markdown; charset=utf-8");
    expect(text).toMatch(/## 热点（几家都在报）\n\n- \*\*译：Mt\. Gox[^]*2 家在报[^]*\[Decrypt\]\(https:\/\/h\.com\/3\)[^]*## 最新\n\n- \*\*译：Vietnam/);
    const asked = async (path: string, init?: RequestInit) => { const answer = await worker.fetch!(get(path, init) as never, e as never); await answer.text(); return answer.headers.get("Content-Type"); };
    expect(await asked("/desk/", {headers: {Accept: "text/markdown"}})).toContain("markdown");
    expect(await asked("/desk/index.md")).toContain("markdown");
    const at = now, body = "";
    expect(group([{title: "Bitcoin price in 2027 and how much ground BTC could recover", source: "a", at, excerpt: body}, {title: "Ethereum price in 2027 and how much ground ETH could recover", source: "a", at, excerpt: body}, {title: "GOPAX resumes withdrawals after 52-day halt", source: "a", at, excerpt: body}, {title: "Korean Exchange GOPAX Reopens After 52-Day Halt", source: "b", at, excerpt: body}])).toEqual([[0], [1], [2, 3]]);
  });

  it("常登别的内容的来源只留加密，只做加密的来源全留", async () => {
    const keep = ["Relay Pauses Crosschain Service Amid Suspected Exploit", "Exchanges in Iran Now Face Mandatory Central Bank Licensing", "Almost All Fed Officials Saw More Rate Hikes in 2027", "China Writes the Digital Yuan Into Legal-Tender Law", "Ripio hack exposed cloud accounts as filings cast doubt on customer data claims"];
    for (const title of keep) expect(aboutCrypto(title, "The crosschain protocol said funds on the blockchain are safe."), title).toBe(true);
    for (const title of ["Voyager 1 Resumes Sending Science Data After Outage", "Nvidia Stock Near 2024 Level as Earnings More Than Triple", "Grok 5 costs $2 per million tokens", "Appellate Court Upholds Federal Management Rule for Mexican Gray Wolves"]) expect(aboutCrypto(title, "Officials said on Thursday."), title).toBe(false);
    // 长文里只顺带提一次加密不算
    expect(aboutCrypto("The Best ETF of 2026", "Stocks rose. ".repeat(50) + "Bitcoin fell.")).toBe(false);
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const {host} = new URL(String(input));
      if (host === "thedefiant.io") return new Response(rss(item("MIT Uses AI to Screen Magnets", "https://t.com/1", "Mon, 28 Dec 2026 03:10:00 GMT") + item("Aave proposal passes", "https://t.com/2", "Mon, 28 Dec 2026 03:20:00 GMT")));
      if (host === "www.theblock.co") return new Response(rss(item("Firm names new chief", "https://t.com/3", "Mon, 28 Dec 2026 03:30:00 GMT")));
      return new Response(rss(""));
    }));
    const stub = await use(ai());
    for (let i = 0; i < 3; i++) await round(stub, now + i * 600_000);
    const html = await page(now + 1200_000);
    expect(html).toContain("Aave proposal passes");
    expect(html).toContain("Firm names new chief");
    expect(html).not.toContain("MIT Uses AI");
  });

  it("同一件事里有一家译好了，就不会因为又来一篇没译的变回英文", async () => {
    let more = "", time = now;
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const {host} = new URL(String(input));
      return new Response(rss(host === "www.theblock.co" ? item("Mt. Gox moves $1.66 billion worth of bitcoin to fresh wallets", "https://l.com/1", "Mon, 28 Dec 2026 03:10:00 GMT", "Short") : host === "decrypt.co" ? more : ""));
    }));
    const stub = await use(ai()), e = {...secret(), DESK: env.DESK} as Env;
    for (let i = 0; i < 3; i++) await round(stub, time += 600_000);
    more = item("Mt. Gox-Linked Wallets Move $1.66 billion in Bitcoin", "https://l.com/2", "Mon, 28 Dec 2026 03:30:00 GMT", "Much longer body from Decrypt ".repeat(9));
    await runInDurableObject(stub, (_, state) => { state.storage.kv.put("spent", {day: "2026-12-28", neurons: 9700}); });
    for (let i = 0; i < 3; i++) await round(stub, time += 600_000);
    const html = await page(time);
    expect(html).toContain("1 件，2 条");
    expect(html).toMatch(/<strong data-hot="2">译：Mt\. Gox moves/);
    const data = await (await open(get("/desk/news.json"), e, "json", time)).json() as {news: {title: string}[]};
    expect(data.news[0]!.title).toMatch(/^译：Mt/);
  });

  it("页面在后台排好存着：没有新内容时不重排，翻乱写的日期也不会多占地方", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(rss(String(input).includes("theblock.co") ? item("One new thing", "https://i.com/1", "Mon, 28 Dec 2026 03:30:00 GMT") : ""))));
    const stub = await use(ai());
    for (let i = 0; i < 3; i++) await round(stub, now + i * 600_000);
    const at = now + 1200_000, count = () => runInDurableObject(stub, desk => (desk as unknown as {pages: Map<string, unknown>}).pages.size);
    const first = await page(at);
    expect(await page(at + 60_000)).toBe(first);
    expect(await count()).toBe(1);
    for (const d of ["x", "2020-01-01", "../"]) await desk(get("/desk/?d=" + d, login("长 password")), {...secret(), DESK: env.DESK} as Env, at);
    expect(await count()).toBe(1);
    await stub.collect(now + 1800_000);
    expect(await count()).toBe(0);
  });

  it("旧新闻一直留着，全文留 30 天；能搜到历史，中英文都行；读取量不随存量变大", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => new Response(rss(String(input).includes("theblock.co") ? item("Regulator approves new rules", "https://n.com/1", "Mon, 28 Dec 2026 03:30:00 GMT", "Fresh") : ""))));
    const stub = await use(ai()), day = 86400_000, e = {...secret(), DESK: env.DESK} as Env, long = "很长的正文。".repeat(200);
    await runInDurableObject(stub, (_, state) => {
      for (let i = 0; i < 3000; i++) state.storage.sql.exec("INSERT INTO items (url, source, title, excerpt, at, seen, zh_title, zh_text, page) VALUES (?, 'The Block', ?, ?, ?, ?, ?, ?, 1)", "https://n.com/old" + i, `Old story ${i}`, "x".repeat(900), now - 200 * day + i * 5400_000, now - 200 * day, i === 7 ? "监管机构批准 Kraken 牌照" : `旧闻 ${i}`, long);
    });
    let read = 0;
    const measure = async (work: () => Promise<unknown>) => {
      const cursors: {rowsRead: number}[] = [];
      await runInDurableObject(stub, (desk, state) => { (desk as unknown as {sql: unknown}).sql = {databaseSize: state.storage.sql.databaseSize, exec: (...args: [string]) => { const cursor = state.storage.sql.exec(...args); cursors.push(cursor); return cursor; }}; });
      await work();
      return read = cursors.reduce((sum, cursor) => sum + cursor.rowsRead, 0);
    };
    for (let i = 0; i < 6; i++) await round(stub, now + i * 600_000);
    expect(await stats(stub)).toMatchObject({items: 3001, waiting: 0});
    await runInDurableObject(stub, (_, state) => {
      expect(state.storage.sql.exec<{n: number}>("SELECT count(*) AS n FROM items WHERE length(zh_text) > 210 AND at < ?", now - 30 * day).one().n).toBe(0);
      expect(state.storage.sql.exec<{n: number}>("SELECT count(*) AS n FROM items WHERE length(zh_text) > 210").one().n).toBeGreaterThan(100);
    });
    const at = now + 3600_000, find = async (q: string) => (await (await open(get("/desk/news.json?q=" + encodeURIComponent(q)), e, "json", at)).json() as {news: {title: string}[]}).news.map(n => n.title);
    expect(await find("监管机构")).toEqual(["监管机构批准 Kraken 牌照"]);
    expect(await find("krak 批准")).toEqual(["监管机构批准 Kraken 牌照"]);
    expect(await find("照")).toEqual(["监管机构批准 Kraken 牌照"]);
    expect(await find("批监")).toEqual([]);
    expect(await find("regulator")).toEqual(["译：Regulator approves new rules"]);
    expect(await find('" OR words:* NEAR(')).toEqual([]);
    expect(await find("旧闻")).toHaveLength(100);
    const html = await (await open(get("/desk/?q=%3Cb%3E旧闻"), e, "html", at)).text();
    expect(html).toContain("<h2>搜索“&#60;b&#62;旧闻”</h2>");
    // 三千条旧新闻不该让日常查询变贵
    expect(await measure(() => stub.collect(now + 7 * 600_000))).toBeLessThan(400);
    expect(await measure(() => stats(stub))).toBeLessThan(400);
    expect(await measure(() => stub.page(null, null, at + 600_000, true, "list", "监管机构"))).toBeLessThan(400);
    expect(read).toBeGreaterThan(0);
    // 搜得太多就先歇着，不占额度
    for (let i = 0; i < 61; i++) await (await stub.page(null, null, at + 1200_000, true, "list", "旧闻" + i)).text();
    const busy = await open(get("/desk/news.json?q=别的"), e, "json", at + 1200_000);
    expect(busy.status).toBe(429);
    await busy.text();
  });

  it("只数次数：认自己网页发的，写法不对和刷得太多的不记，只有全文版看得到", async () => {
    const e = {...secret(), DESK: env.DESK} as Env, day = Date.UTC(2027, 5, 1, 4);
    const send = async (body: string, headers: Record<string, string> = {Origin: "https://xiyu.news"}, method = "POST") => (await counted(get("/count", {method, headers, ...(method === "POST" ? {body} : {})}), e, day)).status;
    expect([await send("open home"), await send("open page"), await send("open home"), await send("follow page"), await send("share home")]).toEqual([204, 204, 204, 204, 204]);
    expect([await send("open home", {Origin: "https://evil.example"}), await send("open home", {}), await send("open desk"), await send("x".repeat(500)), await send("", {}, "GET")]).toEqual([400, 400, 400, 400, 400]);
    const stub = env.DESK.getByName("main"), read = () => runInDurableObject(stub, desk => desk.counts(day));
    expect(await read()).toEqual([["2027-06-01", {"open home": 2, "open page": 1, "follow page": 1, "share home": 1}]]);
    for (let i = 0; i < 300; i++) await stub.count("open home", day + 60_000);
    expect((await read())[0]![1]["open home"]).toBe(202);
    const full = await (await stub.page(null, null, day, false)).text(), open = await (await stub.page(null, null, day, true)).text();
    expect(full).toContain("近 14 天次数");
    expect(open).not.toContain("近 14 天次数");
  });

  it("日期只接受最近七天", async () => {
    for (const [d, title] of [["2026-12-27", "12 月 27 日"], ["2020-01-01", "近 24 小时"], ["<x>", "近 24 小时"]]) {
      expect(await (await desk(get("/desk/?d=" + encodeURIComponent(d!), login("长 password")), {...secret(), DESK: env.DESK} as Env, now)).text()).toContain(`<h2>${title}</h2>`);
    }
  });
});
