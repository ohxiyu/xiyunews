# X 每日分享图

[指数页面](https://www.xiyu.im/xiyu999.html) 用当天最新可用的 UTC 收盘数据在浏览器绘制分享图。GitHub Actions 每天北京时间 12:37 打开页面，选择「大白话」，调用「生成分享图」并核对图中日期与实时数据，使用现有 @ohxiyu 凭证把 PNG 作为单张附件发布。网站日报独立出刊。

## 触发与验证

- 生产只接受每日定时任务或主分支显式的 `publish_card: true` 手动任务。旧日报发布链和旧 Cloudflare 唤醒都无法触发发送。
- `capture_only: true` 校验页面和图片，保存当天预览。 `verify_only: true` 只确认现有 OAuth 账号，两者均不发布。
- 仓库变量 `X_DELIVERY_ENABLED=false` 暂停发送。恢复开关后仍通过日期和回执检查，无需更换凭证或提高额度。

## 回执与去重

`x-queue` 分支的 `data/x-share-cards.json` 保留图的 UTC 数据日期、PNG 校验值、尝试时间和 X 回执。历史日报推文回执仍保存在同一分支原文件中。北京时间当日已有尝试、数据日期重复或倒退时跳过。

发送前先上传媒体，然后将 `pending` 回执正常推送至远端。远端保存失败即中止。X 返回帖子 ID 后保存 `sent` 和确认时间。拒绝记为 `failed`，超时、服务端故障或缺少帖子 ID 记为 `unknown`。已尝试的同一张图不自动重发，`pending` 和 `unknown` 应先核对账号实际状态。
