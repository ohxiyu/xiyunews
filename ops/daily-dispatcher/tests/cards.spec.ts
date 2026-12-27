import {env} from "cloudflare:test";
import {expect, it, vi} from "vitest";
import {cardsRoute} from "../src/cards";
import unified, {type UnifiedEnv} from "../src/unified";

const context = {waitUntil: vi.fn()} as unknown as ExecutionContext;
const assets = (status: number, body: string | null = "cards") => {
  const fetch = vi.fn(async (_request: Request) => new Response(status === 304 ? null : body, {status, headers: {ETag: "one"}}));
  return {fetch} as unknown as Fetcher & {fetch: typeof fetch};
};
const get = (path: string, init?: RequestInit) => new Request("https://xiyu.news" + path, init);

it("serves the self-contained cards page at the root with a closed policy", async () => {
  const ASSETS = assets(200);
  const page = (await cardsRoute(get("/?ref=x", {headers: {"If-None-Match": "one"}}), {ASSETS}))!;
  expect(await page.text()).toBe("cards");
  expect(page.headers.get("X-Xiyu-Reader")).toBe("daily-cards");
  expect(page.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
  const policy = page.headers.get("Content-Security-Policy")!;
  expect(policy).toContain("script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com;");
  expect(policy).toContain("connect-src 'self' https://cloudflareinsights.com;");
  const inner = ASSETS.fetch.mock.calls[0]![0];
  expect(new URL(inner.url).pathname).toBe("/daily-home/");
  expect(inner.headers.get("If-None-Match")).toBe("one");
  expect((await cardsRoute(get("/"), {ASSETS: assets(304)}))!.status).toBe(304);
});
it("serves lasting story pages without touching retired issue addresses", async () => {
  const ASSETS = assets(200);
  const page = (await cardsRoute(get("/news/2026-12-27/30552473/"), {ASSETS}))!;
  expect(page.headers.get("X-Xiyu-Reader")).toBe("daily-story");
  expect(page.headers.get("Content-Security-Policy")).toContain("img-src 'self' data: blob:;");
  expect(new URL(ASSETS.fetch.mock.calls[0]![0].url).pathname).toBe("/news/2026-12-27/30552473/");
  expect((await cardsRoute(get("/news/2026-12-27/7624d57d"), {ASSETS}))!.headers.get("Location")).toBe("https://xiyu.news/news/2026-12-27/7624d57d/");
  expect(await cardsRoute(get("/news/2026-12-27/7624d57d/"), {ASSETS: assets(404)})).toBeNull();
  for (const path of ["/news/2026-12-21/1/", "/news/2026-12-21/12/", "/news/2026-12-27/7624D57D/", "/news/2026-12-27/7624d57d/x"]) {
    expect(await cardsRoute(get(path), {ASSETS})).toBeNull();
  }
});
it("falls back to the signed editorial homepage when no cards were deployed", async () => {
  expect(await cardsRoute(get("/"), {ASSETS: assets(404)})).toBeNull();
  const gate = env.RECOVERY_GATE.getByName("cards-fallback-test");
  await gate.acceptEdition({at: Date.now(), number: 0, id: 0, home: "<!doctype html>signed", page: ""});
  const RECOVERY_GATE = {getByName: () => gate} as unknown as Env["RECOVERY_GATE"];
  const response = await unified.fetch(get("/"), {...env, RECOVERY_GATE, ASSETS: assets(404), STATE: {} as KVNamespace} as UnifiedEnv, context);
  expect(await response.text()).toBe("<!doctype html>signed");
});
it("leaves every other route alone and keeps one canonical address", async () => {
  const ASSETS = assets(200);
  for (const path of ["/read/1/", "/daily-archive/", "/news/2026-12-21/1/", "/feed.xml"]) expect(await cardsRoute(get(path), {ASSETS})).toBeNull();
  expect(await cardsRoute(get("/", {method: "POST"}), {ASSETS})).toBeNull();
  expect(ASSETS.fetch).not.toHaveBeenCalled();
  for (const path of ["/daily-home", "/daily-home/", "/daily-home/index.html"]) {
    expect((await cardsRoute(get(path), {ASSETS}))!.headers.get("Location")).toBe("https://xiyu.news/");
  }
});
