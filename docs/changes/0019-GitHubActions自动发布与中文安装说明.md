# GitHub Actions 自动发布、中文简介与 CRX 安装说明

> 状态：已执行（2026-12-18）
> 影响范围：`.github/workflows/release.yml`、`.gitignore`、`extension-env.d.ts`、`README.md`、`package.json`、GitHub 仓库 About、GitHub Actions Secret `CRX_PRIVATE_KEY`

## 背景

1. GitHub 仓库 About 与 `package.json` 描述仍为英文，需要统一为简体中文。
2. 需要配置 GitHub Actions 在打标签时自动完成测试、构建、CRX3 签名打包与 GitHub Release 发布。
3. 用户实测在 Chrome 安装自签名 CRX 后出现“该扩展程序未列在 Chrome 应用商店中”且扩展无法启动，需要明确原因与可靠安装方案并写入 README。

## 方案

- **中文简介**：通过 `gh repo edit` 将 GitHub About 改为简体中文；`package.json` 的 `description` 同步改为简体中文；工作流名称与步骤说明均使用中文。
- **自动发布工作流** `.github/workflows/release.yml`：
  - 触发条件：推送 `v*` 标签或手动 `workflow_dispatch`；权限 `contents: write`。
  - 流程：安装 Bun 1.4.5 / Node 22 → `bun install --frozen-lockfile` → 校验 `src/manifest.json` 与 `package.json` 版本一致（标签触发时校验 `v<version>` 标签）→ `typecheck` → `bun test` → `extension build --browser=chrome --zip` → 从 Secret `CRX_PRIVATE_KEY`（Base64 私钥）恢复 `.crx-key/bilix.pem` → `bun run package:crx` → 整理 `Bilix-v<version>-chrome.crx`、`Bilix-v<version>-chrome.zip`、`SHA256SUMS.txt` → 上传工作流 Artifact。
  - 仅标签触发时执行 GitHub Release：若 Release 已存在则 `gh release upload --clobber` 覆盖资产，否则 `gh release create --generate-notes --latest`；手动触发仅构建并上传 Artifact。
  - 签名私钥已通过 `gh secret set CRX_PRIVATE_KEY` 写入仓库加密 Secret；私钥仍只保存在本地 `.crx-key/bilix.pem`（`.gitignore` 忽略）。
- **修复 CI 全新检出类型检查**：`extension-env.d.ts` 原被 `.gitignore` 忽略，CI 全新检出后缺少 `chrome` 类型导致 `tsc` 失败；将其纳入版本控制并移出 `.gitignore`，本地与 CI 均可直接执行 `bun run typecheck`。
- **README 安装与 FAQ 更新**：
  - 将“从 ZIP 解压加载”调整为 Chrome / Edge 推荐安装方式（方式一），CRX 作为方式二并保留自签名说明。
  - 新增“常见问题：安装 CRX 后提示未列在 Chrome 应用商店中或扩展无法启动”的排查章节，说明这是浏览器对非商店扩展的安全限制，给出卸载后解压加载、保留目录、刷新页面等固定步骤；企业内网可通过 `ExtensionInstallForcelist` + HTTPS 自托管 CRX/`update.xml`，或上架 Chrome Web Store（可设为未列出）。
  - 补充 GitHub Actions 自动打包发布流程与 `CRX_PRIVATE_KEY` Secret 配置命令。

## 实施改动文件

| 文件 | 改动 |
| --- | --- |
| `.github/workflows/release.yml` | 新增自动构建、CRX3 签名打包、Artifact 与 Release 发布工作流 |
| `.gitignore`、`extension-env.d.ts` | 取消忽略并将 Extension.js 类型声明纳入仓库，修复全新检出 `tsc` |
| `README.md` | 中文安装顺序调整、CRX 无法启动 FAQ、Actions 发版说明 |
| `package.json` | `description` 改为简体中文 |
| GitHub 仓库设置 | About 改为简体中文；新增加密 Secret `CRX_PRIVATE_KEY` |
| `docs/changes/0019-GitHubActions自动发布与中文安装说明.md` | 本变更记录 |

## 执行验证记录

- 执行环境：Windows 10.0.26300；Bun 1.4.5；Node v26.15.1；GitHub Actions `ubuntu-latest`。
- 工作流 YAML 语法校验：使用 `js-yaml` 解析通过（workflow 名 `构建并发布扩展`，任务 `build-and-release`）。
- 仓库 Secret 校验：`gh secret list` 显示 `CRX_PRIVATE_KEY` 已配置（不输出私钥内容）。
- GitHub Actions 手动触发验证（`workflow_dispatch`，run `50124424616`）：
  - 结果：**全部成功**（耗时约 21 秒）；
  - 已通过步骤：检出代码、安装 Bun 1.4.5 / Node 22、冻结锁文件安装、版本校验、`tsc --noEmit`、`bun test`、Chrome 扩展构建与 ZIP、写入 CRX 签名私钥、CRX3 打包与校验和生成、上传构建产物；
  - `发布 GitHub Release` 步骤在手动触发下按预期跳过；标签触发时执行 Release 创建/更新逻辑。
  - 下载 CI Artifact 校验：CRX 216,167 bytes（SHA-256 `723379c6318526e29d1235259bca6addcb774cdd1dc1d5ae9184b7b5c1f23c77`）、ZIP 215,574 bytes（SHA-256 `a277016b91d042bf9f6ddf9dae8b4679b077fe73b914d51c47f7a878a9a4c3de`），与本机及 v1.0.0 Release 资产完全一致。
- 远端仓库核对：About 描述已为简体中文；`main` 已推送；工作流文件与 `extension-env.d.ts` 已提交。

## 已知限制

- 本次通过 `workflow_dispatch` 验证了构建、测试、CRX 签名与 Artifact 上传；标签触发后的 `gh release create/upload` 分支未通过新建正式标签重复触发（避免覆盖已有 `v1.0.0` 标签）。下次按 `v<version>` 推送标签时会自动执行发布分支。
- 自签名 CRX 仍受浏览器策略限制：Chrome / Edge 稳定版可能禁用非商店 CRX，README 已将“ZIP 解压加载”列为推荐安装方式。
- 仓库 Secret `CRX_PRIVATE_KEY` 对应私钥保存在本机 `.crx-key/bilix.pem`，需妥善备份；丢失后无法保持同一扩展 ID。
