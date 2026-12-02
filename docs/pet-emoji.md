# 宠物表情包

首页内容区 Tab 上方 banner → `/pages/guzi/emoji`，复用谷子子包及 `/pages/guzi/crop` 的 1:1 裁切。页面使用原有 page-header 和谷子活动视觉规范。首页使用确认的透明整图 `static/activity/emoji-banner.png`（1206×288，显示比例 402:96），整张 banner 点击进入功能页。

## 接口

按同级服务端仓库 `docs/pet-emoji-api.md` 接入：

- `GET /api/miniprogram/image-generations/prompts`：当前仅 `pet-attitude` 支持表情包输出，按 `available` 控制是否可提交。其他徽章风格不能当作表情包风格。
- `POST /api/miniprogram/image-generations`：multipart `image`、`style=pet-attitude`、`request_id`，携带当前 Bearer token，不传 `prompt`。
- `GET /api/miniprogram/image-generations/:id`：复用原有轮询、超时和幂等重试。成功读取 `emoji_items`，必须是完整 9 项，每项含 `caption`、`png_url`、可选 `gif_url`。
- 依次下载并解码 9 张 PNG 后进入结果页。失败保留任务 ID，重试只查询和下载原结果，不重复生图。表情包与徽章的本地任务缓存分开。
- 历史任务若缺少 `emoji_items`，显示结果不完整错误，不能把九宫格原图冒充 9 张独立结果。

结果是服务端已包含文案的图片，UI 不再重复叠加文案。预览支持左右滑动和 GIF 动态预览；相册按钮保存 PNG，不承诺保存 GIF 动画。

## 恢复及保存

草稿、任务阶段和结果元数据按账号保存。重新进入未完成任务显示继续入口；成功结果使用稳定 PNG URL 恢复，避免持久化临时下载路径。退出页面仅停止本地轮询，服务端任务继续。

全部保存逐张执行，成功后立即记录，失败停止；再点仅保存剩余图片。支持相册授权和设置入口、未保存离开提醒、再次制作前确认，以及切换账号时清除当前展示。首次登录保留刚选的匿名草稿。

## 验证

- `npm run test:emoji`：9 张独立下载、GIF 地址、旧响应、取消、下载失败恢复、账号隔离、重复提交、部分保存重试、稳定地址恢复。
- `npm run test:guzi`、`npm run test:contracts`、`node scripts/check-home-overview.cjs`：现有功能回归。
- 微信开发者工具已检查真实首页 banner 跳转和线上风格元数据；结果九宫格及第 9 张预览用明确的 UI fixture 检查。
- 尚未提交新的收费生图任务；端到端生成及真机相册授权、保存仍需联调。未修改或部署服务端。

## 三种聊天玩法

从表情包制作页上方选择「我家开口了」「双宠接话」或「谁喂过它」，进入 `/pages/guzi/play`。示例可在未登录时试玩。上传自家宠物照片时使用登录、裁切和原有生图任务轮询流程，先检查服务端 `emoji_plays` 能力。

「我家开口了」支持选择台词和输入最多 16 字，自定义文字直接在本机画布上合成；「双宠接话」邀请携带第一只宠物的生成素材 ID，好友上传照片制作回应；「谁喂过它」一次生成讨饭和作证两个场景。单图导出为 384×384 PNG，双图为 768×384 PNG。草稿和生成素材按账号、玩法及邀请区分保存。
