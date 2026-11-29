# 当前交接

xiyu.news 只展示最新一期中文日报。首页、刊期页、最新 API 与 RSS 由 Cloudflare 静态资产直接交付。后台每 30 分钟采集和去重，06:30 北京时间预评分，07:26 出刊。候选、评分及简版缓存在私有 SQLite。X 每天北京时间 12:37 生成并发布一张 xiyu999 分享图，保留日期和帖子回执。

<!-- execution-pointer -->
```json
{
  "goal": "X 每日发布最新 xiyu999 分享图",
  "issue": "https://github.com/ohxiyu/xiyunews/issues/417",
  "owner": "当前 Codex 聊天",
  "branch": "agent/daily-xiyu999-share-card",
  "base": "608a0d0b3df0bedfe23097a76c65c8209a69b35c",
  "status": "日报推文已暂停，分享图改用独立定时任务",
  "next": "核对线上截图和首次 X 帖子回执",
  "blockers": []
}
```

[发布与监控](product-release.md) · [X 分享图](x-distribution.md)
