# xiyu.news

每天早上 8 点的中文加密货币新闻，由 [xiyu / @ohxiyu](https://x.com/ohxiyu) 维护。[打开网站](https://xiyu.news/)

程序从公开来源收集，AI 筛选、整理并补充背景，每条都附原文链接。

## 每天自动发生什么

| 北京时间 | 事情 | 在哪里 |
|---|---|---|
| 8:00 | 收集、打分、写稿，发布网站 | `daily/` |
| 出刊后 | 在 X 发一条当日新闻 | `x/news.py` |
| 11:30、21:30 | 核对网站和推文，有问题就开 Issue | `scripts/watch.py` |
| 20:00 | 在 X 发一张 [xiyu999](https://www.xiyu.im/xiyu999.html) 分享图 | `x/card.py` |

8:00、20:00 和 21:30 由 Cloudflare 准点触发（`worker/`），出刊失败时每小时补一次，到 12:00 为止。

## xiyuNews Desk

每天打开、点“关注”和点分享的次数由 `/count` 记进 Desk，只存数字，在全文版左下角“近 14 天次数”里看。打开过全文版的浏览器是站长自己，不计入。

首页和 Desk 是同一个版面：宽屏左边是滚动新闻，右边平时放当天精选，点开一条就换成那一条，关掉（Esc）又回到精选；手机上分“今日精选”和“滚动新闻”两个标签，点了才载入。首页本身只有精选，滚动新闻由 `daily/desk.js` 从 `/desk/list` 取来，取不到时首页照常是精选。浏览器里存着上次的列表，再次打开时先显示它，同时取新的；服务器端每份最多存一分钟，过了就在后台换新。

首页的滚动新闻谁都能看，只有标题、摘要和原文链接（以前的 `/desk/` 会跳到首页）；[/desk/news.json](https://xiyu.news/desk/news.json) 是给程序读的数据版，加 `?hot=1&limit=20` 只要热点前 20 件；[/desk/index.md](https://xiyu.news/desk/index.md) 是给 AI 读的 Markdown 版。参数写在 `daily/machine.py` 和 `daily/pages/developers.md`，有改动要一起改。[/desk/full/](https://xiyu.news/desk/full/) 是站长自己的全文版，要密码，用户名随便填：全文翻译不公开，免得侵权。Cloudflare 每半小时把 `daily/config.json` 里的来源，加上只进面板的 `worker/desk-sources.json`，轮一遍，只留和加密有关的（常登 AI、股票的来源按用词筛，规则在 `worker/src/topic.ts`，不花额度），其余全部列出，几家报道同一件事时并成一行。标题和正文用 Cloudflare 自带的模型译成中文，每条可以一键复制，打开着会每分钟自动更新。列表里几家都在报的热点在最前面。关注的分组存在浏览器里。新消息先译标题和开头，再译全文（最长 4000 个英文字符）。来源只给摘要时去原网页取，网站规则不允许、要付费或拒绝访问的不取。只用免费额度：先按剩下的小时数给新消息的标题和开头留够，余下的才译全文；用到 9700 Neurons 就停，新消息先显示英文，早上 8 点继续。标题、摘要和链接一直留着（从 2026-12-24 起），全文留 30 天；日期只能翻最近七天，更早的用搜索：在筛选框里按回车，或在网址后加 `?q=词`。内容存在 Cloudflare 的 Durable Object（免费版共 5 GB），不进这个公开仓库；`/health` 里的 `megabytes` 是用量。免费版每天最多读 500 万行，所以查询都要用得上索引，不能整表读。代码在 `worker/src/desk.ts`、`feed.ts`、`page.ts`、`translate.ts`、`group.ts`、`topic.ts` 和 `search.ts`。

## 目录

- `daily/`：内容和网页。改来源、筛选标准或版面，看 [daily/README.md](daily/README.md)
- `worker/`：Cloudflare 程序，负责显示网站、旧地址跳转、准点触发和 xiyuNews Desk
- `x/`：两条自动推文
- `scripts/`：发布后核对和每日核对
- `brand/`：标志母版

## 想做什么

| 想做什么 | 怎么做 |
|---|---|
| 暂停所有自动推文 | 把仓库变量 `X_DELIVERY_ENABLED` 设为 `false`，恢复时改回 `true` |
| 暂停出刊 | 在 GitHub Actions 停用 `xiyu.news Daily Cards` |
| 试跑，不影响线上 | 运行 Daily Cards，勾选 `preview` |
| 只重新发布网站 | 运行 `xiyu.news Deploy` |
| 只看分享图，或核对 X 账号 | 运行 X Distribution，勾选 `capture_only` 或 `verify_only` |
| 查看状态 | [/health](https://xiyu.news/health) 是线上版本，[/ready](https://xiyu.news/ready) 是触发权限和到期日 |

每条推文先在 `x-queue` 分支存回执，再发一次。回执是 `pending` 或 `unknown` 时，先去 X 上看有没有发出，不要删回执重发。

## 密钥

| 名字 | 放在哪 | 用途 |
|---|---|---|
| `SILICONFLOW_API_KEY` | GitHub Secrets | 写稿 |
| `X_CONSUMER_KEY`、`X_CONSUMER_SECRET`、`X_ACCESS_TOKEN`、`X_ACCESS_SECRET` | GitHub Secrets | 发推 |
| `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID` | GitHub Secrets | 发布。令牌会到期，到期前 14 天开 Issue 提醒 |
| `DESK_PASSWORD` | Cloudflare Worker `xiyunews` | 面板全文版 `/desk/full/` 的密码。没设置时全文版打不开，公开版不受影响 |
| `GITHUB_DISPATCH_TOKEN` | Cloudflare Worker `xiyunews` | 准点触发。会到期，只需这个仓库的 Actions 读写和 Contents 只读权限 |

## 不要删的分支和数据

- `daily-data` 是所有日报，`x-queue` 是推文回执，`gh-pages` 是 2026-12-21 及以前的旧刊。
- Worker 的 `RecoveryGate` 存着旧文章和旧快讯跳转，只读。不要改名、删除或新建空的替代它。
- 2026-12-27 以前的代码在提交 [`7ef9ea8d`](https://github.com/ohxiyu/xiyunews/tree/7ef9ea8d553683c03e2addd4d7c236f6f97f86ed)。

## 给 AI 和开发者

[llms.txt](https://xiyu.news/llms.txt)、JSON 接口、每页的 Markdown 版和 OpenAPI 定义，见[说明页](https://xiyu.news/developers/)。

## 本地运行

```bash
uv run --extra dev pytest
git fetch origin daily-data && git worktree add .daily-data origin/daily-data
uv run python daily/build.py .daily-data/summaries .site   # 网站生成在 .site
cd worker && npm ci && npm run check
```

## 权利与来源

代码遵循 [MIT License](LICENSE)。第三方新闻和生成的日报不适用软件授权，见[内容与数据权利](CONTENT-LICENSE.md)及[第三方声明](THIRD_PARTY_NOTICES.md)。
