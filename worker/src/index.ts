import {ready} from "./github";
import {daily} from "./schedule";
import {site} from "./site";
export {RecoveryGate} from "./archive";

const noStore = {headers: {"Cache-Control": "no-store"}};

export default {
  async fetch(request, env): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/health") return Response.json({status: "ok", service: "xiyunews", version_id: env.CF_VERSION_METADATA?.id ?? null, source_commit: env.SITE_SOURCE_COMMIT ?? null}, noStore);
    if (path === "/ready") {
      try {
        return Response.json(await ready(env), noStore);
      } catch (error) {
        console.error(String(error));
        return Response.json({status: "not_ready"}, {status: 503, ...noStore});
      }
    }
    return site(request, env);
  },
  async scheduled(controller, env): Promise<void> {
    const status = await daily(env, controller.scheduledTime, Date.now());
    if (status !== "not_due") console.log(JSON.stringify({event: "daily", status}));
  },
} satisfies ExportedHandler<Env>;
