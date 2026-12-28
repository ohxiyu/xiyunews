import {cloudflareTest} from "@cloudflare/vitest-pool-workers";
import {defineConfig} from "vitest/config";

export default defineConfig({plugins: [cloudflareTest({
  main: "./src/index.ts",
  remoteBindings: false,
  wrangler: {configPath: "./wrangler.jsonc"},
  miniflare: {compatibilityDate: "2026-07-29", durableObjects: {RECOVERY_GATE: {className: "RecoveryGate", useSQLite: true}, DESK: {className: "Desk", useSQLite: true}}, bindings: {GITHUB_DISPATCH_TOKEN: "test-token"}},
})]});
