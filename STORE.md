# Chrome Web Store 上架资料

本文档为 Bilix 的 Chrome Web Store 开发者后台填写材料，全部使用简体中文，可直接复制到对应字段。最后更新：2026-12-18。

> 说明：本项目与哔哩哔哩官方无关。上架及审核由开发者账号持有人亲自在 Chrome Web Store Developer Dashboard 完成。

## 1. 基本资料

| 项目 | 填写内容 |
| --- | --- |
| 扩展名称 | Bilix |
| 版本 | 1.0.0（以 `src/manifest.json` 为准） |
| 主要语言 | 简体中文 |
| 类别 | 工具（Tools） |
| 许可协议 | MIT |
| 主页 | https://github.com/zerobiubiu/Bilix |
| 支持链接 | https://github.com/zerobiubiu/Bilix/issues |
| 隐私政策链接 | https://github.com/zerobiubiu/Bilix/blob/main/PRIVACY.md |
| 上传包 | `dist/Bilix-v1.0.0-chrome.zip`（由 `bunx extension build --browser=chrome --zip` 生成；上传 ZIP，不上传 CRX） |
| 商店图标 | `src/images/icon-128.png`（128×128 PNG） |
| 商店截图 | `store-assets/screenshots/*.png`（1280×800 PNG，共 4 张） |

## 2. 商店列表文案

**简短摘要（不超过 132 字符）**

> 为哔哩哔哩视频页提供 MPV 风格播放器底栏、悬浮视频工具箱与视频/字幕下载。

**详细描述**

```text
Bilix 是一个面向哔哩哔哩（bilibili.com）网页视频页的播放器增强与工具箱扩展，帮助你更顺手地观看和管理视频。

主要功能：
• MPV / uosc 风格播放器底栏：自定义时间线、悬停视频帧缩略图预览、滚轮快进/快退、居中倍速表、临时倍速与快捷键。
• 悬浮视频工具箱：截图、复制带时间戳的链接、听视频模式、网页全屏评论区、封面下载、aid/bvid/cid 复制。
• 视频下载：简单模式自动混流；高级模式选择画面/音频轨、CDN 线路与区间切片；支持大文件流式保存与合集批量下载（多 P、UP 合集、播单、番剧选集等）。
• 字幕下载：选择语言并导出 SRT / VTT / TXT / JSON。
• 多页面适配：普通视频、番剧、播单/合集、稍后再看；支持 SPA 切页自动刷新。
• 本地化与隐私：所有设置保存在本地，不收集或上传用户数据。

声明：Bilix 与哔哩哔哩官方无关联；请仅用于下载你拥有保存权利的内容，遵守哔哩哔哩服务条款与版权规定。
```

**截图（已生成，1280×800 PNG，可直接上传）**

1. `store-assets/screenshots/01-toolbox-overview.png`：悬浮工具箱概览（快捷操作、视频信息、清晰度下载、字幕下载）
2. `store-assets/screenshots/02-player-bar-preview.png`：MPV 风格底栏与时间线帧预览
3. `store-assets/screenshots/03-collection-batch-download.png`：UP 合集批量下载与合集命名
4. `store-assets/screenshots/04-advanced-download.png`：高级模式、CDN 线路与区间切片

- 上述截图均为 1280×800 PNG，使用匿名访问的公开 B 站页面截取，不含个人信息。
- 可选宣传图（小图 440×280、大图 1400×560）可按需从截图或 Logo 另行制作。

## 3. 隐私与权限填写

### 单一用途说明

> 在哔哩哔哩网页视频页提供自定义播放器控制栏与悬浮视频工具箱，用于增强播放体验并提供用户主动触发的视频、字幕与封面下载。

### 权限理由

- **`storage`**：保存用户外观主题、悬浮图标位置、字幕默认格式、下载阈值等本地设置；不收集用户数据。
- **`downloads`**：在用户主动点击下载后，将视频、字幕或封面文件保存到本地。
- **`offscreen`**：Chromium Manifest V3 需要 offscreen 文档在后台拉取并混流视频流、生成导出文件，且不显示界面；仅在用户触发下载/导出时使用。
- **`declarativeNetRequestWithHostAccess`**：仅为哔哩哔哩媒体 CDN 请求补充必要的 `Referer` 请求头，解决防盗链返回 403；不拦截页面导航，不修改网页内容。
- **`https://api.bilibili.com/*`**：通过后台代理读取当前视频的只读元数据（视频信息、播放地址、字幕索引、缩略图索引）。
- **`https://*.hdslb.com/*`**：加载封面、字幕文件与时间线缩略图。
- **`https://subtitle.bilibili.com/*`**：获取哔哩哔哩字幕元数据与字幕内容。
- **`https://*.bilivideo.com/*`、`https://*.bilivideo.cn/*`、`https://*.mountaintoys.cn/*`、`https://*.akamaized.net/*`、`https://*.fastly.net/*`、`https://*.yirujs.com/*`**：用户点击下载时拉取哔哩哔哩 DASH 音视频媒体分片，并通过动态规则补充 `Referer`。
- **内容脚本 `https://www.bilibili.com/*`、`https://bilibili.com/*`**：仅在哔哩哔哩页面注入播放器底栏与悬浮工具箱，并通过 MAIN world 桥接读取只读播放状态（播放时间、播放/暂停、音量等）；不向页面暴露扩展权限。

### 远程代码

选择：**否，我没有使用远程代码**。

说明：所有 JavaScript、Worker 与资源均随扩展包打包；不加载远程脚本、不执行 `eval` 或动态代码。

### 数据使用

- 不收集、不传输任何用户数据；仅使用 `chrome.storage.local` 保存本地设置。
- 不向开发者或第三方出售/传输数据；不将数据用于无关目的。
- 网络请求仅直接发往哔哩哔哩 API 与媒体 CDN；浏览器自动附带当前哔哩哔哩登录态 Cookie 用于只读接口权限判断，扩展不读取、不保存、不导出 Cookie。
- 隐私政策：https://github.com/zerobiubiu/Bilix/blob/main/PRIVACY.md

按 Dashboard 表单如实勾选“不收集用户数据”，并确认所有数据使用认证项后提交。

## 4. 分发范围建议

- **首次提审**：建议先选择「未列出（Unlisted）」或「私密（Private，Trusted testers）」验证商店安装与更新流程；确认无误后再改为「公开（Public）」。
- **地区**：先选择「所有地区」或按需排除。
- **付费**：免费，不含应用内购买。

## 5. 审核测试说明

```text
无需测试账号即可验证基础功能：
1. 安装扩展后打开公开视频页：https://www.bilibili.com/video/BV1GJ411x7h7/
2. 页面右侧显示 Bilix 悬浮图标，点击展开工具箱；可验证截图、复制空降链接、听视频、网页全屏评论区、封面下载、aid/bvid/cid 复制与字幕下载。
3. 视频下方显示自定义 MPV 风格底栏；鼠标悬停时间线显示缩略图预览，滚轮跳转，拖动或悬停倍速表调整倍速。
4. 在工具箱“视频下载”区域可验证清晰度列表、高级模式 CDN/轨道选择与区间切片。
5. 高清晰度、会员内容与稍后再看相关功能需要登录哔哩哔哩账号并按账号权限使用；未登录时扩展会按接口返回的可用清晰度正常工作，不会报错。
```

## 6. 版本说明（1.0.0）

```text
Bilix 首个公开版本：
- MPV 风格播放器底栏、时间线帧预览、滚轮跳转与倍速表
- 悬浮工具箱：截图、空降链接、听视频、网页全屏评论区、视频信息与封面下载
- 视频/合集批量下载、区间切片与流式保存
- 字幕多格式下载与多页面 SPA 适配
```
