import {desk, share} from "./desk";
import {ready} from "./github";
import {daily} from "./schedule";
import {site} from "./site";
export {RecoveryGate} from "./archive";
export {Desk} from "./desk";

const noStore = {headers: {"Cache-Control": "no-store"}};

export default {
  async fetch(request, env): Promise<Response> {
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
    if (path === "/desk/" || path === "/desk.html") return desk(request, env);
    const shared = /^\/desk\/s\/([\w-]+)(\/news\.json|\/?)$/.exec(path);
    if (shared) return share(shared[1]!, request, env, Date.now(), shared[2] === "/news.json");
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
