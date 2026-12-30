# 内容和网页

整个 xiyu.news 网站都从这里生成。首页显示最近三天，更早的在 `/news/日期/`。

流程：`.github/workflows/daily-cards.yml` 运行 `run.sh`，抓取、打分、写稿 → 结果存入 `daily-data` 分支 → `deploy.yml` 用 `build.py` 生成整个网站并发布。

出刊程序是固定版本的 [Horizon](https://github.com/Thysrael/Horizon)（MIT），版本号写在 `run.sh`。

| 想改什么 | 改哪里 |
|---|---|
| 试跑 | 在 `xiyu.news Daily Cards` 里手动运行并勾选 `preview`，只生成文件供下载，不保存、不发布、不发推。一次约 1.5 元 |
| 信息源 | `config.json` 的 `sources`。一天只抓一次，来源必须一次能给出 24 小时的内容。只用海外英文来源，能抓到正文的优先 |
| 什么算重要 | `profiles/<栏目>/analysis.md`，用大白话描述就行 |
| 摘要、背景、标题写法 | `profiles/<栏目>/enrichment.md` |
| 每栏几条、总共几条 | `config.json` 的 `digest` |
| 网页显示几天 | `build.py` 的 `KEEP` |
| 配色和版面 | `page.css`（全站共用）、`home.css`（首页和 Desk）、`desk.css`（滚动新闻）、`cards.css`（日期页），颜色在开头，与 [xiyu.im](https://www.xiyu.im/) 相同，两边要一起改 |
| 版权、联系、开发者页面的文字 | `pages/*.md` |
| 给 AI 读的版本 | `machine.py`，生成 `llms.txt`、JSON 接口、每页的 Markdown 和结构化数据，内容与网页相同 |
| 组件风格 | 直接改 `ui/ui.css`，由 Basecoat 1.5.2 精简而来。整页 CSS 加 JS 不超过 20,000 字节 |

每条新闻有长期网址 `/news/日期/8 位代码/`，代码由来源链接算出，重新出刊也不变。所有已出刊的日期都会生成，不只最近三天。

分享按钮打开的面板在 `share.js`，第一次点击才加载，不计入 20,000 字节。分享图在读者的浏览器里画，文字直接取自页面；二维码用 `ui/qr.js`，版本见 `ui/LICENSE-qrcode.txt`。

保存前会核对当天日报至少有 3 条，空的或残缺的不保存，下个整点重试。

2026-12-27 起只做加密货币。AI、芯片、股市和一般宏观消息不收，央行利率决议和来源明确写出对加密影响的政策除外。卡片标签按标题和 AI 标签分成安全、监管、市场、行业，规则在 `build.py` 的 `TOPICS`。

`engine.py` 在成稿时核对数字：带“万、亿、%”的数字、四位以上的数字（年份除外）和版本号必须有出处（标题和正文只认原文，检索结果只能支持背景），否则退回重写一次，仍不对就不登。背景说明没有出处就省略。写好后再让同一个模型逐句对照来源，来源没写的背景、用途和预测会删掉，删了什么记在运行日志里（“来源没写”）；这一步出错时照常出刊。

`engine.py` 还会把入选的新闻和最近三天已登的比对，只是换家媒体再报一遍的去掉，有实质新进展的留下。

2026-12-28 起全部改用海外英文来源。CoinDesk 不允许程序抓正文，只有标题，所以不用。The Defiant 的 RSS 只有短摘要且不允许抓全文，这类条目只写原文给出的内容。

标志来自 `brand/mark.svg` 和 `brand/wordmark-path.svg`，不要单独改形状。

`archive/` 是旧站最后一期，已转成现在的格式。`static/` 里的文件原样发布，其中 `service-worker.js` 只用来清掉旧站留在读者浏览器里的缓存。
