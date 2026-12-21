import { DurableObject } from "cloudflare:workers";
import {armX, dispatchXAlarm, type Wakeup} from "./x-clock";
import {stateOperation} from "./publication-state";

// One object per edition. Synchronous SQL claims are committed before any
// caller performs external I/O; a crashed caller leaves a bounded lease.
export class RecoveryGate extends DurableObject<Env> {
  publicationState(action:string, body:Record<string,unknown>, migration:boolean): Promise<Response> {
    return stateOperation(this.ctx, action, body, migration);
  }
  armX(due: Wakeup | null, guard: boolean): Promise<number | null> {
    return armX(this.ctx, due, guard);
  }

  alarm(): Promise<void> {
    const env = this.env as Env & {ENABLE_DISPATCHER?: string};
    if (env.ENABLE_DISPATCHER !== "true") return Promise.resolve();
    return dispatchXAlarm(this.ctx, this.env);
  }

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS gate (key TEXT PRIMARY KEY, value TEXT NOT NULL)",
    );
  }

  private read(key: string): string | null {
    return this.ctx.storage.sql.exec<{ value: string }>(
      "SELECT value FROM gate WHERE key = ?", key,
    ).toArray()[0]?.value ?? null;
  }

  private write(key: string, value: string): void {
    this.ctx.storage.sql.exec(
      "INSERT OR REPLACE INTO gate (key, value) VALUES (?, ?)", key, value,
    );
  }

  // A dedicated named object atomically commits the permalink and the index.
  acceptEdition(item: import("./editorial").Edition): boolean {
    return this.ctx.storage.transactionSync(() => {
      const current = Number(this.read("edition:serial") ?? "0");
      const name = "edition:" + item.id;
      if (item.id && this.read(name) !== null) {
        return this.read(name) === item.page && this.read("serial:"+item.id) === String(item.number);
      }
      if (item.number !== (item.id ? current+1 : 0) || (!item.id && current)) return false;
      if (item.id) {
        this.write(name, item.page);
        this.write("serial:"+item.id, String(item.number));
      }
      this.write("edition:0", item.home);
      this.write("edition:serial", String(item.number));
      return true;
    });
  }

  editionPage(id:number, primary:boolean):string|null {
    if (primary && !Number(this.read("edition:serial"))) return null;
    return this.read("edition:"+id);
  }

  legacyStory(id:string):string|null {
    if(!/^[a-f0-9]{32}$/.test(id))throw new Error("invalid legacy story id");
    return this.read("feed:story:"+id);
  }

  alertClaim(key: string): boolean {
    if (!/^[a-z0-9:.-]{1,100}$/.test(key)) throw new Error("invalid alert key");
    if (this.read("alert:"+key)!==null) return false;
    this.write("alert:"+key,"unknown");
    return true;
  }

  alertStatus(key: string, status: string): void {
    if (!/^[a-z0-9:.-]{1,100}$/.test(key) || !["sent","failed","unknown"].includes(status)) throw new Error("invalid alert status");
    this.write("alert:"+key,status);
  }

  alertGeneration(): number {
    this.write("collection_incident","active");
    return Number(this.read("collection_generation") ?? "0");
  }

  alertRecover(): void {
    if (this.read("collection_incident")!=="active") return;
    this.write("collection_generation",String(Number(this.read("collection_generation") ?? "0")+1));
    this.write("collection_incident","recovered");
  }

  claim(now: number): string | null {
    if (Number(this.read("lease_until") ?? "0") > now) return null;
    const token = crypto.randomUUID();
    this.write("owner", token);
    this.write("lease_until", String(now + 120_000));
    return token;
  }

  release(token: string): void {
    if (this.read("owner") === token) this.write("lease_until", "0");
  }

  firstRawSeen(now: number): number {
    const previous = this.read("raw_seen");
    if (previous !== null) return Number(previous);
    this.write("raw_seen", String(now));
    return now;
  }

  claimAction(token: string, kind: "daily" | "pages" | "collection", now: number): string {
    if (this.read("owner") !== token ||
        Number(this.read("lease_until")) <= now) return "lock_lost";
    const attempts = Number(this.read(kind + "_attempts") ?? "0");
    if (attempts >= (kind === "daily" ? 3 : 2)) return "retry_limit";
    if (Number(this.read(kind + "_next") ?? "0") > now) return "cooldown";
    this.write(kind + "_attempts", String(attempts + 1));
    // Keep the cooldown even on timeouts: GitHub/the hook may have accepted
    // the request although the response was lost.
    this.write(kind + "_next", String(now + 30 * 60_000));
    return "claimed";
  }
}
