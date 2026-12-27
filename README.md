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

## 目录

- `daily/`：内容和网页。改来源、筛选标准或版面，看 [daily/README.md](daily/README.md)
- `worker/`：Cloudflare 程序，负责显示网站、旧地址跳转和准点触发
- `x/`：两条自动推文
- `scripts/`：发布后核对和每日核对
- `brand/`：标志母版

出问题怎么办、怎么暂停、密钥放在哪，看[运行说明](project-docs/operations.md)。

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
