interface Env {
  ASSETS: Fetcher;
  CF_VERSION_METADATA?: WorkerVersionMetadata;
  GITHUB_DISPATCH_TOKEN: string;
  SITE_SOURCE_COMMIT?: string;
  RECOVERY_GATE: DurableObjectNamespace<import("./src/index").RecoveryGate>;
  DESK: DurableObjectNamespace<import("./src/index").Desk>;
  DESK_PASSWORD?: string; DESK_SHARE?: string;
  AI: Ai;
}
declare namespace Cloudflare {
  interface GlobalProps { mainModule: typeof import("./src/index"); durableNamespaces: "RecoveryGate" | "Desk" }
  interface Env { ASSETS: Fetcher; GITHUB_DISPATCH_TOKEN: string; RECOVERY_GATE: DurableObjectNamespace<import("./src/index").RecoveryGate>; DESK: DurableObjectNamespace<import("./src/index").Desk>; DESK_PASSWORD?: string; DESK_SHARE?: string; AI: Ai }
}
