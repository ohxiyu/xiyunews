interface Env {
  ASSETS: Fetcher;
  CF_VERSION_METADATA?: WorkerVersionMetadata;
  GITHUB_DISPATCH_TOKEN: string;
  SITE_SOURCE_COMMIT?: string;
  RECOVERY_GATE: DurableObjectNamespace<import("./src/index").RecoveryGate>;
}
declare namespace Cloudflare {
  interface GlobalProps { mainModule: typeof import("./src/index"); durableNamespaces: "RecoveryGate" }
  interface Env { ASSETS: Fetcher; GITHUB_DISPATCH_TOKEN: string; RECOVERY_GATE: DurableObjectNamespace<import("./src/index").RecoveryGate> }
}
