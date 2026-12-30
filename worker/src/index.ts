import {desk, open} from "./desk";
import {ready} from "./github";
import {daily} from "./schedule";
import {site, wantsMarkdown} from "./site";
export {RecoveryGate} from "./archive";
export {Desk} from "./desk";

const noStore = {headers: {"Cache-Control": "no-store"}};

export default {
  async fetch(request: Request, env: Env, context?: ExecutionContext): Promise<Response> {
    const later = (work: Promise<unknown>): void => { context?.waitUntil(work); };
    const path = new URL(request.url).pathname;
    if (path === "/health") return Response.json({status: "ok", desk: await env.DESK.getByName("main").stats().catch(() => null), service: "xiyunews", version_id: env.CF_VERSION_METADATA?.id ?? null, source_commit: env.SITE_SOURCE_COMMIT ?? null}, noStore);
    if (path === "/ready") {
      try {
        return Response.json(await ready(env), noStore);
      } catch (error) {
        console.error(String(error));
        return Response.json({status: "not_ready"}, {status: 503, ...noStore});
      }
    }
    if (path === "/desk") return Response.redirect(new URL("/desk/", request.url).href, 308);
    if (path === "/desk/index.md" || (path === "/desk/" && wantsMarkdown(request.headers.get("Accept")))) return open(request, env, "md", Date.now(), later);
    if (path === "/desk/" || path === "/desk.html") return open(request, env, "html", Date.now(), later);
    if (path === "/desk/list") return open(request, env, "list", Date.now(), later);
    if (path === "/desk/news.json") return open(request, env, new URL(request.url).searchParams.get("hot") === "1" ? "hot" : "json", Date.now(), later);
    if (path === "/desk/full/" || path === "/desk/full") return desk(request, env);
    // 2026-12-30 之前发出去的分享链接
    const shared = /^\/desk\/s\/[\w-]+(\/news\.json)?\/?$/.exec(path);
    if (shared) return Response.redirect(new URL("/desk/" + (shared[1] ? "news.json" : ""), request.url).href, 308);
    return site(request, env);
  },
  async scheduled(controller, env, context): Promise<void> {
    // 面板抓取单独进行，出错也不影响出刊和发推
    context.waitUntil(env.DESK.getByName("main").collect(controller.scheduledTime)
      .then(result => console.log(JSON.stringify({event: "desk", ...result})), error => console.error("desk: " + String(error))));
    const status = await daily(env, controller.scheduledTime, Date.now());
    if (status !== "not_due") console.log(JSON.stringify({event: "daily", status}));
  },
} satisfies ExportedHandler<Env>;
