export const REPO = "ohxiyu/xiyunews";
const ACTIVE = new Set(["queued", "in_progress", "waiting", "pending", "requested"]);

export async function github(env: Env, path: string, init: RequestInit = {}, expected?: number): Promise<Response> {
  const response = await fetch(`https://api.github.com/repos/${REPO}/${path}`, {
    ...init, redirect: "manual", signal: AbortSignal.timeout(10_000),
    headers: {Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28", "User-Agent": "xiyunews", "Content-Type": "application/json",
      Authorization: `Bearer ${env.GITHUB_DISPATCH_TOKEN}`, ...init.headers},
  });
  // 只报路径和状态码，不带令牌和返回内容
  if (expected ? response.status !== expected : !response.ok) throw new Error(`GitHub ${init.method ?? "GET"} ${path.split("?")[0]} HTTP ${response.status}`);
  return response;
}

export async function running(env: Env, workflow: string): Promise<boolean> {
  const {workflow_runs: runs} = await (await github(env, `actions/workflows/${workflow}/runs?per_page=10`)).json() as {workflow_runs: {status: string}[]};
  return runs.some(run => ACTIVE.has(run.status));
}

export async function start(env: Env, workflow: string, inputs: Record<string, boolean> = {}): Promise<void> {
  await github(env, `actions/workflows/${workflow}/dispatches`, {method: "POST", body: JSON.stringify({ref: "main", inputs})});
}

/** 令牌是否还能触发工作流，以及哪天到期。用不存在的分支试探：有权限时返回 422，不会真的运行。 */
export async function ready(env: Env): Promise<{status: string; token_expires_at: string | null}> {
  const probe = await github(env, "actions/workflows/daily-cards.yml/dispatches", {method: "POST", body: JSON.stringify({ref: "refs/heads/__probe__/invalid..ref"})}, 422);
  return {status: "ready", token_expires_at: probe.headers.get("github-authentication-token-expiration")};
}
