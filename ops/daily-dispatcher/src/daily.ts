import {ACTIVE_STATUSES, fetchWorkflowRuns, githubRequest} from "./lib";
import {readPrivateJson} from "./distribution";

// UTC minutes of the day. Later ticks only act when the first one did not finish the job.
const EDITION = [0, 60, 120]; // 08:00, 09:00, 10:00 Beijing
const CARD = [720, 740, 760]; // 20:00, 20:20, 20:40 Beijing
const MAX_DELAY = 15 * 60_000;

async function dispatch(env: Env, workflow: string, inputs: Record<string, boolean>): Promise<void> {
  await githubRequest(env, `/repos/${env.GITHUB_REPOSITORY}/actions/workflows/${workflow}/dispatches`,
    {method: "POST", body: JSON.stringify({ref: env.GITHUB_REF, inputs})});
}

export async function dispatchDaily(env: Env, scheduled: number, now: number): Promise<string> {
  const tick = new Date(scheduled), minute = tick.getUTCHours() * 60 + tick.getUTCMinutes();
  const edition = EDITION.includes(minute);
  if (!edition && !CARD.includes(minute)) return "not_due";
  if (now - scheduled > MAX_DELAY) return "late";
  const workflow = edition ? "daily-cards.yml" : "x-distribution.yml";
  const runs = (await fetchWorkflowRuns(env, workflow)).filter(run => run.headBranch === env.GITHUB_REF);
  if (runs.some(run => ACTIVE_STATUSES.has(run.status))) return "active";
  // At both hours the Beijing date equals the UTC date.
  const day = tick.toISOString().slice(0, 10);
  if (edition) {
    if (runs.some(run => run.conclusion === "success" && run.startedAt.toISOString().startsWith(day))) return "done";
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
