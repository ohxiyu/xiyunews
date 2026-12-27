# 当前交接

首页为卡片版日报，由 `daily/` 生成，每天北京时间 8:07 出刊。内容写入 `daily-data` 分支，由统一的 Cloudflare 工作流发布为 `/daily-home/`，Worker 在根路径显示。该文件缺失时，根路径自动退回原签名首页。

原编辑后台、签名校验和文章隔离不变：/read/{id}/ 仅展示已审核发布的文章，/news/{date}/{rank}/ 提供旧简报单条正文，旧刊入口跳转当日合集。编辑后台仍可发布文章，但其首页暂不显示。禁止发送测试稿，禁止将后台令牌或私钥提交至仓库。

原日报与 X 工作流已手动停用。保留原有采集、刊期和回执，既有定时器可能仍尝试分发。不要为验证新首页恢复旧发稿工作流。

<!-- execution-pointer -->
```json
{
  "goal": "首页换成卡片版日报并每天自动出刊",
  "issue": "https://github.com/ohxiyu/xiyunews/issues/429",
  "owner": "当前 Claude 会话",
  "branch": "agent/daily-cards-verify",
  "base": "c782e2110ee0f81a6da61dcd8ffabe8f59f3d718",
  "status": "首页已上线，修正上线核对对统计脚本插入的误判",
  "next": "合并后手动出首期，核对首页、RSS、旧链接，并观察次日定时出刊",
  "blockers": []
}
```

[发布与监控](product-release.md) · [X 分享图](x-distribution.md)
