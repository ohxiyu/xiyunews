# 当前交接

根路径为唯一首页，/read/ 永久跳转到首页，/read/{id}/ 仅展示已审核发布的文章。编辑后台在私网内生成页面，使用独立 Ed25519 私钥签名。Worker 校验公钥、时效、顺序及文章编号后，在独立对象中一起保存文章和首页。首篇发布前使用已签名首页与已公开的末期简报。/news/{date}/{rank}/ 提供单条正文，旧刊入口跳转同版式的当日合集。禁止发送测试稿，禁止将后台令牌或私钥提交至仓库。

日报与 X 工作流已手动停用。保留原有采集、刊期和回执，既有定时器可能仍尝试分发。不要为验证新阅读器恢复旧发稿工作流。

<!-- execution-pointer -->
```json
{
  "goal": "统一新闻首页及已公开简报全文",
  "issue": "https://github.com/ohxiyu/xiyunews/issues/427",
  "owner": "当前 Codex 聊天",
  "branch": "agent/unified-news-home",
  "base": "669f74232b72f1985c6b2d53d5b70536500a4dca",
  "status": "校验统一路由与已公开内容",
  "next": "上线后复核入口、正文和待审隔离，首稿等待人工审核",
  "blockers": []
}
```

[发布与监控](product-release.md) · [X 分享图](x-distribution.md)
