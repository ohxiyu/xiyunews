import {ACTIVE_STATUSES, fetchWorkflowRuns, githubRequest} from "./lib";
import {readPrivateJson} from "./distribution";

// UTC minutes of the day. Later ticks only act when the first one did not finish the job.
const EDITION = [0, 60, 120, 180, 240]; // 08:00 to 12:00 Beijing, hourly
const CARD = [720, 740, 760]; // 20:00, 20:20, 20:40 Beijing
const WATCH = 810; // 21:30 Beijing
const MAX_DELAY = 15 * 60_000;

async function dispatch(env: Env, workflow: string, inputs: Record<string, boolean>): Promise<void> {
  await githubRequest(env, `/repos/${env.GITHUB_REPOSITORY}/actions/workflows/${workflow}/dispatches`,
    {method: "POST", body: JSON.stringify({ref: env.GITHUB_REF, inputs})});
}

// Judge by the deployed homepage, so a failed deployment is retried as well.
async function published(env: Env, day: string): Promise<boolean> {
  const assets = (env as Env & {ASSETS?: Fetcher}).ASSETS;
  if (!assets) return false;
  const page = await assets.fetch(new Request("https://xiyu.news/daily-home/"));
  return page.ok && (await page.text()).includes(`id="${day}"`);
}

export async function dispatchDaily(env: Env, scheduled: number, now: number): Promise<string> {
  const tick = new Date(scheduled), minute = tick.getUTCHours() * 60 + tick.getUTCMinutes();
  const edition = EDITION.includes(minute);
  if (!edition && !CARD.includes(minute) && minute !== WATCH) return "not_due";
  if (now - scheduled > MAX_DELAY) return "late";
  if (minute === WATCH) {
    await dispatch(env, "daily-watch.yml", {});
    return "watch_dispatched";
  }
  // At all these hours the Beijing date equals the UTC date.
  const day = tick.toISOString().slice(0, 10);
  if (edition && await published(env, day)) return "done";
  const workflow = edition ? "daily-cards.yml" : "x-distribution.yml";
  const runs = (await fetchWorkflowRuns(env, workflow)).filter(run => run.headBranch === env.GITHUB_REF);
  if (runs.some(run => ACTIVE_STATUSES.has(run.status))) return "active";
  if (edition) {
    await dispatch(env, workflow, {if_missing: true});
    return "edition_dispatched";
  }
  const receipts = await readPrivateJson(env, "data/x-share-cards.json", "x-queue") as {days?: Record<string, unknown>} | null;
  if (!receipts?.days || typeof receipts.days !== "object") throw new Error("Invalid share-card receipts");
  // Any receipt means X may have the post already. Never send it twice.
  if (day in receipts.days) return "done";
  await dispatch(env, workflow, {publish_card: true});
  return "card_dispatched";
}
