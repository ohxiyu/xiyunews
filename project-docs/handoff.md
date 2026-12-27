# 当前交接

首页为卡片版日报，由 `daily/` 生成，每天北京时间 8:07 出刊。内容写入 `daily-data` 分支，由统一的 Cloudflare 工作流发布为 `/daily-home/`，Worker 在根路径显示。该文件缺失时，根路径自动退回原签名首页。

原编辑后台、签名校验和文章隔离不变：/read/{id}/ 仅展示已审核发布的文章，/news/{date}/{rank}/ 提供旧简报单条正文，旧刊入口跳转当日合集。编辑后台仍可发布文章，但其首页暂不显示。禁止发送测试稿，禁止将后台令牌或私钥提交至仓库。

原日报工作流已手动停用，保留原有采集、刊期和回执。不要为验证新首页恢复旧发稿工作流。X 每天只发布一张 xiyu999 分享图，所有者已于 2026-12-27 同意恢复。首页允许 Cloudflare Web Analytics 加载和上报。

<!-- execution-pointer -->
```json
{
  "goal": "恢复 xiyu999 每日分享图，并统计首页访问",
  "issue": "https://github.com/ohxiyu/xiyunews/issues/434",
  "owner": "当前 Claude 会话",
  "branch": "agent/xiyu999-card-analytics",
  "base": "661f15b11e72073da642ccf33f1bed3c954646b9",
  "status": "修复已完成，合并后启用 X 分享图工作流",
  "next": "观察 12 月 28 日首次定时出刊和分享图发布",
  "blockers": []
}
```

[发布与监控](product-release.md) · [X 分享图](x-distribution.md)
