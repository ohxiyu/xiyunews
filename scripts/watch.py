"""每天核对无人值守的结果：日报、两条推文、网站发布和两个会到期的令牌。有问题就开一个 Issue 指派给所有者。只读，不补发。"""
from __future__ import annotations

import json
import os
import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

TITLE = "自动运行异常"
OWNER = "ohxiyu"
WARN_DAYS = 14
DEPLOY_STEP = "Deploy the site and the Worker together"
CLOUDFLARE = "https://api.cloudflare.com/client/v4"
RENEW = "在 Cloudflare 新建令牌，换掉 GitHub Secrets 里的 CLOUDFLARE_API_TOKEN"


def problems(now: datetime, home: str, news: dict, cards: dict, ready: dict, token: dict, deploy: dict) -> list[str]:
    """定时可能晚几个小时，所以按实际时间决定该核对哪一天。"""
    local = now.astimezone(timezone(timedelta(hours=8)))
    today, yesterday = local.date().isoformat(), (local.date() - timedelta(days=1)).isoformat()
    edition, card = today if local.hour >= 11 else yesterday, today if local.hour >= 21 else yesterday
    found = []
    invalid = token.get("status", "active") != "active"
    if f'id="{edition}"' not in home:
        if invalid or deploy:
            found.append(f"首页没有 {edition} 的日报。很可能是网站没有发布成功，原因见下面。")
        else:
            found.append(f"首页没有 {edition} 的日报。常见原因：硅基流动余额不足或密钥失效。查看 xiyu.news Daily Cards 最近一次运行。")
    if invalid:
        found.append(f"发布网站用的 Cloudflare 令牌失效（{token['status']}），网站不会再更新。{RENEW}，再运行一次 xiyu.news Deploy。")
    elif expires := token.get("expires_on"):
        left = datetime.fromisoformat(expires.replace("Z", "+00:00")) - now
        if left < timedelta(days=WARN_DAYS):
            found.append(f"发布网站用的 Cloudflare 令牌还有 {max(left.days, 0)} 天到期，到期后网站不会再更新。{RENEW}。")
    if deploy:
        hint = "令牌没查出失效，可能是权限不够或 Cloudflare 出错。" if deploy["step"] == DEPLOY_STEP and not invalid else ""
        found.append(f"最近一次网站发布失败，停在“{deploy['step']}”这一步。{hint}日志：{deploy['url']}")
    for name, day, receipts in (("新闻推文", edition, news), ("xiyu999 分享图", card, cards)):
        status = receipts.get("days", {}).get(day, {}).get("status")
        if status != "sent":
            found.append(f"{day} 的{name}没有确认发出（{status or '没有回执'}）。先到 X 上看有没有，再查看 xiyu.news X Distribution 最近一次运行。")
    if ready.get("status") != "ready":
        found.append("Cloudflare 触发 GitHub 的权限失效，准点触发会停。需要更换 Worker 的 GITHUB_DISPATCH_TOKEN。")
    elif expires := ready.get("token_expires_at"):
        left = datetime.fromisoformat(expires.replace(" UTC", "+00:00")) - now
        if left < timedelta(days=WARN_DAYS):
            found.append(f"Worker 的 GITHUB_DISPATCH_TOKEN 还有 {max(left.days, 0)} 天到期，到期后准点触发会停。")
    return found


def read(url: str) -> str:
    try:
        with urlopen(Request(url, headers={"User-Agent": "xiyunews-daily-watch/1.0", "Cache-Control": "no-cache"}), timeout=30) as response:
            return response.read(4_000_000).decode()
    except OSError as error:
        print(f"::warning::{url} {error}")
        return ""


def gh(*args: str) -> str:
    return subprocess.run(["gh", *args], check=True, capture_output=True, text=True).stdout


def deploy_token(key: str, account: str) -> dict:
    """令牌的状态和到期日。账户令牌和个人令牌各有一个查询地址，都不认才算失效；查不到时返回空，不误报。"""
    refused = 0
    for path in (f"accounts/{account}/tokens/verify", "user/tokens/verify"):
        try:
            with urlopen(Request(f"{CLOUDFLARE}/{path}", headers={"Authorization": f"Bearer {key}", "User-Agent": "xiyunews-daily-watch/1.0"}), timeout=30) as response:
                result = json.load(response)["result"]
                return {"status": result["status"], "expires_on": result.get("expires_on")}
        except HTTPError as error:
            # 只有 Cloudflare 接口明确拒绝才算，限流、故障和拦截页不算
            try:
                refused += error.code in (400, 401, 403, 404) and json.load(error).get("success") is False
            except ValueError:
                pass
        except (OSError, ValueError):
            pass
    if refused == 2:
        return {"status": "invalid"}
    print("::warning::没能查到 Cloudflare 令牌的状态")
    return {}


def failed_deploy() -> dict:
    """最近一次跑完的发布如果失败了，返回停在哪一步和日志地址。"""
    repo = os.environ["GITHUB_REPOSITORY"]
    try:
        runs = json.loads(gh("api", f"repos/{repo}/actions/workflows/deploy.yml/runs?branch=main&status=completed&per_page=1"))["workflow_runs"]
        if not runs or runs[0]["conclusion"] not in ("failure", "timed_out", "startup_failure"):
            return {}
        jobs = json.loads(gh("api", f"repos/{repo}/actions/runs/{runs[0]['id']}/jobs"))["jobs"]
    except subprocess.CalledProcessError as error:
        print(f"::warning::没能查到最近一次发布 {error}")
        return {}
    step = next((s["name"] for job in jobs for s in job["steps"] if s["conclusion"] in ("failure", "timed_out", "cancelled")), "启动")
    return {"step": step, "url": runs[0]["html_url"]}


def report(found: list[str]) -> None:
    repo = os.environ["GITHUB_REPOSITORY"]
    issues = json.loads(gh("api", f"repos/{repo}/issues?state=open&creator=github-actions%5Bbot%5D&per_page=50"))
    number = next((i["number"] for i in issues if i["title"] == TITLE), None)
    if found:
        body = "\n".join(f"- {line}" for line in found)
        if number:
            gh("api", f"repos/{repo}/issues/{number}/comments", "-f", f"body={body}")
        else:
            gh("api", f"repos/{repo}/issues", "-f", f"title={TITLE}", "-f", f"body=@{OWNER}\n\n{body}\n\n恢复正常后会自动关闭。", "-f", f"assignees[]={OWNER}")
    elif number:
        gh("api", f"repos/{repo}/issues/{number}/comments", "-f", "body=已恢复正常。")
        gh("api", "-X", "PATCH", f"repos/{repo}/issues/{number}", "-f", "state=closed")


def main() -> None:
    queue = Path(os.environ["QUEUE_DIR"])

    def receipts(name: str) -> dict:
        path = queue / "data" / name
        return json.loads(path.read_text("utf-8")) if path.exists() else {}

    token = deploy_token(os.environ["CLOUDFLARE_API_TOKEN"], os.environ["CLOUDFLARE_ACCOUNT_ID"])
    if token:
        print(f"Cloudflare 发布令牌：{token['status']}，到期日 {token.get('expires_on') or '无'}")
    ready = read("https://xiyu.news/ready")
    found = problems(datetime.now(timezone.utc), read("https://xiyu.news/"), receipts("x-news.json"), receipts("x-share-cards.json"), json.loads(ready) if ready else {}, token, failed_deploy())
    print("\n".join(found) or "一切正常")
    report(found)


if __name__ == "__main__":
    main()
