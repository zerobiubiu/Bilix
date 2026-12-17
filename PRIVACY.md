# Bilix 隐私政策

> 生效日期：2026-12-18

Bilix 是运行在浏览器本地的哔哩哔哩（bilibili.com）网页视频增强扩展。本政策说明 Bilix 如何处理与保护你的信息。

## 1. 我们不收集用户数据

- Bilix **不收集、不上报、不出售、不共享**任何个人身份信息、浏览历史、账号信息、Cookie、视频内容或统计数据。
- 扩展不包含任何遥测、统计、广告 SDK 或开发者自建服务器。
- 扩展设置（外观主题、悬浮图标位置、字幕默认格式、下载阈值、评论区宽度、合集命名方式等）仅保存在浏览器本地 `chrome.storage.local` 中，不会离开你的设备，卸载扩展后由浏览器清除。

## 2. 网络请求说明

Bilix 仅在为你提供当前页面功能时直接向哔哩哔哩及其 CDN 发起请求，不经过任何第三方或开发者服务器：

- 读取当前视频信息、播放地址、字幕索引、缩略图索引等只读元数据（`api.bilibili.com`）。
- 加载封面、字幕与时间线缩略图（`*.hdslb.com`、`subtitle.bilibili.com`）。
- 在你主动点击下载时，请求你选择下载的视频、音频、字幕或封面文件（哔哩哔哩媒体 CDN 域名）。
- 上述请求由浏览器自动附带你当前登录哔哩哔哩的 Cookie，用于按你的账号权限返回只读接口结果；Bilix 不申请 `cookies` 权限，不读取、不导出、不保存、不向任何第三方传输这些 Cookie 内容。
- 哔哩哔哩站点及 CDN 对请求的处理适用其自身隐私政策与服务条款。

## 3. 下载与文件处理

- 当你主动点击下载时，视频、音频、字幕或封面会在你的浏览器内拉取/混流，并通过浏览器下载 API 或你选择的本地文件夹保存到你的设备。
- 下载文件仅保存在本机；Bilix 不会上传或分享下载内容。

## 4. 权限用途

- `storage`：保存本地设置与悬浮图标位置。
- `downloads`：将你主动请求的文件保存到本地。
- `offscreen`：在 Chromium 中创建扩展后台文档，完成用户触发的视频拉流、无损混流与文件导出。
- `declarativeNetRequestWithHostAccess`：仅为哔哩哔哩媒体 CDN 请求补充 `Referer` 请求头，确保正常媒体拉取。
- Host 权限与内容脚本仅在哔哩哔哩相关页面及所需 API/媒体 CDN 域名上运行。

## 5. 不进行的操作

- Bilix 不发送弹幕、评论或私信，不修改收藏、稍后再看、账号资料或其他站点数据。
- Bilix 不绕过登录、大会员、付费内容、DRM 或站点风控。
- Bilix 不执行远程托管代码。

## 6. 第三方链接

扩展中的 GitHub Release、GitHub 仓库链接会跳转到 GitHub；GitHub 的数据处理适用 GitHub 自身的隐私政策。

## 7. 未成年人

Bilix 不会有意收集任何人（包括未成年人）的个人信息。

## 8. 政策变更

本政策如有更新，将同步发布到本仓库 `PRIVACY.md` 并更新生效日期。重大变更会在仓库 Release 说明中注明。

## 9. 联系方式

如对本政策或隐私处理有疑问，请通过 GitHub Issues 联系：

https://github.com/zerobiubiu/Bilix/issues

---

## English summary

Bilix is a local browser extension for Bilibili video pages. It does **not** collect, transmit, sell, or share any personal data. Settings are stored locally in `chrome.storage.local`. Network requests go only to Bilibili API/CDN domains to provide read-only video metadata, subtitles, thumbnails, and user-requested downloads using the browser's existing Bilibili session. The extension does not request the `cookies` permission and does not read or export cookies. Downloaded files are saved only on the user's device. Contact: https://github.com/zerobiubiu/Bilix/issues
