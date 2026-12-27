import {github, running, start} from "./github";

// UTC 分钟数。后面几次只在前一次没成功时才动手。这些时刻的北京日期和 UTC 日期相同。
const EDITION = [0, 60, 120, 180, 240]; // 北京时间 8 点到 12 点，每小时一次
const CARD = [720, 740, 760]; // 20:00、20:20、20:40
const WATCH = 810; // 21:30
const MAX_DELAY = 15 * 60_000;

export async function daily(env: Env, scheduled: number, now: number): Promise<string> {
  const tick = new Date(scheduled), minute = tick.getUTCHours() * 60 + tick.getUTCMinutes(), day = tick.toISOString().slice(0, 10);
  if (![...EDITION, ...CARD, WATCH].includes(minute)) return "not_due";
  if (now - scheduled > MAX_DELAY) return "late";
  if (minute === WATCH) {
    await start(env, "daily-watch.yml");
    return "watch";
  }
  if (EDITION.includes(minute)) {
    // 以线上首页为准，出刊成功但发布失败时也会补
    const home = await env.ASSETS.fetch("https://xiyu.news/");
    if (home.ok && (await home.text()).includes(`id="${day}"`)) return "done";
    if (await running(env, "daily-cards.yml")) return "active";
    await start(env, "daily-cards.yml", {if_missing: true});
    return "edition";
  }
  if (await running(env, "x-distribution.yml")) return "active";
  const file = await github(env, "contents/data/x-share-cards.json?ref=x-queue", {headers: {Accept: "application/vnd.github.raw+json"}});
  const {days} = await file.json() as {days?: Record<string, unknown>};
  if (!days || typeof days !== "object") throw new Error("Invalid share-card receipts");
  // 只要有回执，就可能已经发出去了，绝不重发
  if (day in days) return "done";
  await start(env, "x-distribution.yml", {publish_card: true});
  return "card";
}
