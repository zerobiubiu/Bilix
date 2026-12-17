# Working on this extension

This is a browser extension built with [Extension.js](https://extension.js.org). `src/manifest.json` is the source of truth: Extension.js compiles the files it names, so there is no bundler config to add.

## Commands

- `bun install` comes first. Then `bun run dev` opens a browser with the extension, reloads it on every edit and runs until stopped.
- `bun run build` writes a production build to `dist/chromium`.
- `bunx extension build --browser=chrome,firefox --zip` writes a ZIP file for each store to `dist/`.

## Run and check it without opening a window

1. Run `bunx extension doctor`. If a dev session is already running, use it and go to step 3.
2. Otherwise start `bunx extension dev --allow-control` as a background process with `EXTENSION_HEADLESS=1` in its environment. To compile without any browser, use `--no-browser` instead.
3. Run `bunx extension dev --wait --output json`. It starts nothing: it waits for that session to be ready, prints the result and exits. For a browser other than Chromium, pass the same `--browser` to every command.
4. Read runtime errors with `bunx extension logs --level=error`. In an extension that runs code, `--allow-control` also allows `bunx extension storage get`, and `bunx extension open popup` (or `options`) when the manifest declares one.
5. Stop the background process you started when you finish.

## Rules

- Prefix a manifest key to limit it to some browsers, for example `"chromium:side_panel"` beside `"firefox:sidebar_action"`. `chromium:` covers Chromium-based browsers and Safari, `chrome:` and `edge:` only that one browser.
- Never run the extension on a person's own browser profile: do not pass `--profile`, and leave the profile to Extension.js.
- Never edit `dist/`. Change the source and build again.
- `bunx extension docs` saves the Extension.js docs into the project. Online, start at https://extension.js.org/llms.txt.

<!-- extension-js-docs:start -->
## Extension.js docs

This project builds a browser extension with Extension.js 4.5.0. Its docs are saved in `.extension-js-docs/`, and `.extension-js-docs/README.md` lists every page.
Read the matching page before you change the manifest, `extension.config.js` or a build, dev or publish command.
Run `extension docs` to refresh the folder after an upgrade.
<!-- extension-js-docs:end -->

## 项目工程约束

- 包管理器固定为 Bun（`bun install` / `bun run` / `bunx`），不混用 npm、pnpm 或 yarn；Extension.js CLI 默认运行在 Node.js 22.12+ 上，不强制使用 `--bun`。
- 若需要 `extension.config`，文件名必须为 `.js` / `.mjs` / `.cjs`，绝不能使用 `.ts`。
- 通过 CLI 驱动自动化或运行态调试前，先执行 `bunx extension@latest capabilities` 校验当前能力契约。
- 每次代码变更后必须通过 `bun run build` 与 `bun run typecheck` 两项校验。

## B 站站点适配规程

- 开发或修改任何 B 站页面交互前，**必须先阅读 `docs/bilibili-surface.md`**；该文件是当前站点事实基线（含探测日期、样本 URL 与 `[实测]` / `[参考]` / `[待实测]` 标记）。
- 遇到未记录的选择器、播放器方法或接口字段，**严禁猜测**：优先查阅 `.refs/` 对应目录（`.refs/bewlycat`、`.refs/bilibili-evolved`；`.refs/bilibili-api-collect` 已归档且正文已清空，仅作历史警示），并通过 `@extension.dev/mcp` 或受控浏览器在真实页面探活确认后，同步更新 `docs/bilibili-surface.md`（写明日期、样本 URL 与实测结果）。
- `.refs/` 仅作只读架构与事实参考，**严禁直接整文件拷贝第三方实现到 `src/`**；`.refs/` 已加入 `.gitignore`，不得提交。
