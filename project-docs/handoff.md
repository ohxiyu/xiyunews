# 当前交接

新版在 /read/ 提供人工审核的中文深度文章。编辑后台在私网内生成页面，使用独立 Ed25519 私钥签名。Worker 校验公钥、时效、顺序及文章编号后，在独立对象中一起保存文章和首页。首篇之前网站首页保留旧刊，之后从 /daily-archive/ 访问末期日报。禁止发送测试稿，禁止将后台令牌或私钥提交至仓库。

日报与 X 工作流已手动停用。保留原有采集、刊期和回执，既有定时器可能仍尝试分发。不要为验证新阅读器恢复旧发稿工作流。

<!-- execution-pointer -->
```json
{
  "goal": "上线人工审稿的深度阅读入口",
  "issue": "https://github.com/ohxiyu/xiyunews/issues/425",
  "owner": "当前 Codex 聊天",
  "branch": "agent/editorial-routing",
  "base": "583f3c29715c98f13c113ccb6279773c8c24e568",
  "status": "恢复全站动态路由并复核正式域",
  "next": "上线后由编辑台初始化无稿首页，再由编辑审核首篇",
  "blockers": []
}
```

[发布与监控](product-release.md) · [X 分享图](x-distribution.md)
