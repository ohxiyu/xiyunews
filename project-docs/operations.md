# 运行说明

## 一天的流程

1. Cloudflare Worker `xiyunews` 每 10 分钟醒一次，到点就启动对应的 GitHub 工作流。
2. **Daily Cards**：抓取、打分、写稿，核对数字和条数，把当天日报存进 `daily-data` 分支，然后启动 Deploy 和新闻推文。
3. **Deploy**：用 `daily-data` 里的全部日报生成网站，发布到 Cloudflare，再核对线上与生成的一字不差。
4. **X Distribution**：先在 `x-queue` 分支存“准备发”，发一次，再存结果。当天有回执就不再发。
5. **Daily Watch**：核对首页、两条推文和触发权限，有问题开一个 Issue，恢复后自动关闭。

8:00 到 12:00 每小时检查一次首页，没有当天内容才补。20:00、20:20、20:40 检查分享图，没有回执才发。

## 想做什么

| 想做什么 | 怎么做 |
|---|---|
| 暂停所有自动推文 | 把仓库变量 `X_DELIVERY_ENABLED` 设为 `false`，恢复时改回 `true` |
| 暂停出刊 | 在 GitHub Actions 停用 `xiyu.news Daily Cards` |
| 试跑，不影响线上 | 运行 Daily Cards，勾选 `preview` |
| 只重新发布网站 | 运行 `xiyu.news Deploy` |
| 只看分享图 | 运行 X Distribution，勾选 `capture_only` |
| 核对 X 账号 | 运行 X Distribution，勾选 `verify_only` |
| 查看状态 | [/health](https://xiyu.news/health) 是线上版本，[/ready](https://xiyu.news/ready) 是触发权限和到期日 |

推文回执是 `pending` 或 `unknown` 时，先去 X 上看有没有发出，不要删回执重发。

## 密钥

| 名字 | 放在哪 | 用途 |
|---|---|---|
| `SILICONFLOW_API_KEY` | GitHub Secrets | 写稿 |
| `X_CONSUMER_KEY`、`X_CONSUMER_SECRET`、`X_ACCESS_TOKEN`、`X_ACCESS_SECRET` | GitHub Secrets | 发推 |
| `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID` | GitHub Secrets | 发布 |
| `GITHUB_DISPATCH_TOKEN` | Cloudflare Worker `xiyunews` | 准点触发。会到期，只需这个仓库的 Actions 读写和 Contents 只读权限 |

## 旧站留下的东西

- `gh-pages` 分支有 2026-12-21 及以前的旧刊，不再发布，不要删。
- Worker 的 `RecoveryGate` 存着旧文章和旧快讯跳转，现在只读。不要改名、删除或新建空的替代它。
- 2026-12-27 以前的代码在标签 [`before-cleanup-2026-12-27`](https://github.com/ohxiyu/xiyunews/tree/before-cleanup-2026-12-27)。
