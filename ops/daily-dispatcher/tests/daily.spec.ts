import {env} from "cloudflare:test";
import {afterEach, expect, it, vi} from "vitest";
import {dispatchDaily} from "../src/daily";

afterEach(() => { vi.unstubAllGlobals(); });
const run = (status: string, conclusion: string | null, at: string) => ({status, conclusion, head_branch: "main", run_started_at: at, html_url: null});
function github(runs: unknown[], days: Record<string, unknown> = {}) {
  const posts: Request[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (request.method === "POST") { posts.push(request); return new Response(null, {status: 204}); }
    return Response.json(request.url.includes("x-share-cards.json") ? {version: 1, days} : {workflow_runs: runs});
  }));
  return posts;
}
const at = (time: string) => Date.parse(`2026-12-28T${time}Z`);
const send = (time: string) => dispatchDaily(env, at(time), at(time));

it("starts the card at 20:00 Beijing time and asks only for the card", async () => {
  const posts = github([run("completed", "success", "2026-12-28T00:20:00Z")], {"2026-12-27": {status: "sent"}});
  expect(await send("12:00:00")).toBe("card_dispatched");
  expect(posts[0]!.url).toContain("/x-distribution.yml/dispatches");
  expect(await posts[0]!.json()).toEqual({ref: "main", inputs: {publish_card: true}});
});
it.each(["sent", "pending", "unknown", "failed"])("never repeats a card with a %s receipt", async status => {
  const posts = github([], {"2026-12-28": {status}});
  expect(await send("12:20:00")).toBe("done");
  expect(posts).toHaveLength(0);
});
it("retries the edition until the deployed homepage shows today", async () => {
  // The run succeeded but its deployment did not: still not done.
  const posts = github([run("completed", "success", "2026-12-28T00:00:20Z")]);
  const live = (html: string) => dispatchDaily({...env, ASSETS: {fetch: async () => new Response(html)}} as unknown as Env, at("01:00:00"), at("01:00:00"));
  expect(await live('<section id="2026-12-27">')).toBe("edition_dispatched");
  expect(await posts[0]!.json()).toEqual({ref: "main", inputs: {if_missing: true}});
  expect(await live('<section id="2026-12-28">')).toBe("done");
  expect(posts).toHaveLength(1);
});
it("asks for the evening check at 21:30", async () => {
  const posts = github([]);
  expect(await send("13:30:00")).toBe("watch_dispatched");
  expect(posts[0]!.url).toContain("/daily-watch.yml/dispatches");
});
it("does nothing off schedule, late, or while a run is active", async () => {
  const posts = github([run("in_progress", null, "2026-12-28T11:59:00Z")]);
  expect(await send("12:00:00")).toBe("active");
  expect(await send("12:10:00")).toBe("not_due");
  expect(await dispatchDaily(env, at("12:00:00"), at("12:16:00"))).toBe("late");
  expect(posts).toHaveLength(0);
});
