# 卡片版日报

xiyu.news 首页。每天北京时间 8:00 出一期，失败时 9:00 和 10:00 补跑，首页显示最近三天。

流程：`.github/workflows/daily-cards.yml` 运行 `run.sh`，抓取、打分、写稿 → 结果存入 `daily-data` 分支 → 触发统一的 Cloudflare 工作流，用 `build.py` 生成首页和 `/feed.xml` 并发布。

出刊程序是固定版本的 [Horizon](https://github.com/Thysrael/Horizon)（MIT），版本号写在 `run.sh`。

| 想改什么 | 改哪里 |
|---|---|
| 信息源 | `config.json` 的 `sources`。一天只抓一次，来源必须一次能给出 24 小时的内容 |
| 什么算重要 | `profiles/<栏目>/analysis.md`，用大白话描述就行 |
| 摘要、背景、标题写法 | `profiles/<栏目>/enrichment.md` |
| 每栏几条、总共几条 | `config.json` 的 `digest` |
| 网页显示几天 | `build.py` 的 `KEEP` |
| 配色和版面 | `page.css`，品牌色在开头 |
| 组件风格 | `ui/input.css`，再在 `ui` 里运行 `npm install` 和 `npm run build`。整页 CSS 加 JS 不超过 20,000 字节 |

标志来自 `brand/mark.svg`，不要单独改形状。

停用或换回原首页：停掉 `xiyu.news Daily Cards`，并从 `cloudflare-unified.yml` 去掉生成首页那一步后重新发布，Worker 会自动显示原签名首页。
