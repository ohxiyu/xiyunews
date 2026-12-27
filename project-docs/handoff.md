# 当前交接

首页为卡片版日报，由 `daily/` 生成，每天北京时间 8:00 由 Cloudflare 触发出刊。内容写入 `daily-data` 分支，由统一的 Cloudflare 工作流发布为 `/daily-home/`，Worker 在根路径显示。该文件缺失时，根路径自动退回原签名首页。

原编辑后台、签名校验和文章隔离不变：/read/{id}/ 仅展示已审核发布的文章，/news/{date}/{rank}/ 提供旧简报单条正文，旧刊入口跳转当日合集。编辑后台仍可发布文章，但其首页暂不显示。禁止发送测试稿，禁止将后台令牌或私钥提交至仓库。

原日报工作流已手动停用，保留原有采集、刊期和回执。不要为验证新首页恢复旧发稿工作流。X 每天自动发两条，所有者 2026-12-27 确定：出刊后一条新闻汇总，20:00 一张 xiyu999 分享图。首页允许 Cloudflare Web Analytics 加载和上报。每条新闻另有长期网址 `/news/日期/8 位代码/`，卡片和单条页面都有分享面板。

<!-- execution-pointer -->
```json
{
  "goal": "日报专注加密货币，出刊前核对数字",
  "issue": "https://github.com/ohxiyu/xiyunews/issues/443",
  "owner": "当前 Claude 会话",
  "branch": "agent/summary-from-source",
  "base": "6d541c23ab9af975b7f2251caf9033eab756099a",
  "status": "三次试跑后完成，来源和打分已改为只做加密",
  "next": "核对首次 20:00 分享图、次日 8:00 出刊和新闻推文",
  "blockers": []
}
```

[发布与监控](product-release.md) · [X 每日两条](x-distribution.md)
