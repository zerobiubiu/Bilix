# Extension.js docs, saved for this project

Saved by `extension docs` with Extension.js 4.5.0 on 2026-12-17, from https://extension.js.org/llms-full.txt.
The site documents the latest release. Run `extension docs` again after an upgrade to refresh this folder.
These files are a copy. Edits here are replaced on the next run.

> Build browser extensions for Chrome, Edge, Firefox, and Safari with one modern workflow. Extension.js handles manifest compilation, browser-specific output, reload behavior, and packaging so you can focus on product features.

> ## Agent Instructions
> Extension.js needs Node.js 22.12 or newer; Node.js 18 and 20 do not work. It also runs on Deno 2.5+ and Bun 1.2+.
> The default browser target is chromium and a build lands in dist/<browser>, so dist/chromium by default. extension build writes a zip only when --zip is passed.
> Prefix a manifest key with a browser name when browsers differ. chromium: covers every Chromium-family target and Safari builds read it too. Since 4.1.19 chrome: means Chrome alone and edge: means Edge alone.
> Write one background.service_worker in manifest.json instead of hand-writing per-browser background keys; Extension.js converts it for each browser.
> package.json or deno.json marks the project root, not manifest.json. A config file is optional, and only extension.config.js, .mjs and .cjs are loaded, never .ts.
> The bundler is Rspack, extended through the config hook in extension.config.js. A project needs no separate bundler config file.
> Use --no-browser to skip the browser launch; --no-runner no longer exists and --no-open still launches the browser. Use --output for machine output; --format and --wait-format are deprecated.

## browsers

- [Browser launch flags for Chrome, Firefox, and Edge](browsers/browser-flags.md)
- [Firefox and Gecko runtime preferences setup](browsers/browser-preferences.md)
- [Browser profiles for isolated dev runs](browsers/browser-profile.md)
- [Browsers supported by Extension.js](browsers/browsers-available.md)
- [Targeting Chrome, Edge, Firefox, and Safari](browsers/index.md)
- [Running other browsers from binary path](browsers/running-other-browsers.md)
- [Building Safari extensions with Extension.js](browsers/safari.md)
- [Developing extensions under WSL](browsers/wsl.md)

## commands

- [Build command for production extensions](commands/build.md)
- [Capabilities command for engine handshakes](commands/capabilities.md)
- [Create command to scaffold extension projects](commands/create.md)
- [Dev command for watch mode and live reload](commands/dev.md)
- [Docs command for coding agents](commands/docs.md)
- [Doctor command for diagnosing dev sessions](commands/doctor.md)
- [Eval command for extension contexts](commands/eval.md)
- [Extension.js command guide](commands/index.md)
- [Inspect command for DOM and tab discovery](commands/inspect.md)
- [Install command for managed browser runtimes](commands/install.md)
- [Logs command for reading dev session output](commands/logs.md)
- [Preview command to launch built extensions](commands/preview.md)
- [Publish command for shareable build URLs](commands/publish.md)
- [Reload command for extension contexts](commands/reload.md)
- [Start command for build-and-launch workflow](commands/start.md)
- [Storage command for reading and writing data](commands/storage.md)
- [Uninstall command to remove managed browsers](commands/uninstall.md)

## compare

- [Extension.js vs CRXJS](compare/extension-js-vs-crxjs.md)
- [Extension.js vs Plasmo](compare/extension-js-vs-plasmo.md)
- [Extension.js vs WXT](compare/extension-js-vs-wxt.md)
- [Browser extension framework comparison](compare/index.md)

## concepts

- [JavaScript and TypeScript extension files](concepts/javascript-typescript-browser-extension-files.md)
- [Manifest V3 service workers and permissions](concepts/manifest-v3.md)
- [Reading Extension.js CLI output](concepts/reading-cli-output.md)
- [Session artifacts: where dev state lives](concepts/session-artifacts.md)
- [What is a browser extension?](concepts/what-is-a-browser-extension.md)

## contracts

- [Control bridge wire contract](contracts/control-bridge.md)
- [Extension.js CLI error codes (E_* reference)](contracts/error-codes.md)
- [Machine contracts overview](contracts/index.md)
- [Lifecycle stream for dev sessions](contracts/lifecycle-stream.md)
- [ready.json session contract](contracts/ready-json.md)
- [Result envelope (schema 1)](contracts/result-envelope.md)

## debugging

- [Debug a browser extension from the terminal](debugging/index.md)
- [Manifest refusals: why Chromium won't load](debugging/manifest-refusals.md)
- [Source maps for extension debugging](debugging/source-maps.md)
- [Trigger toolbar actions and commands](debugging/trigger-actions-and-commands.md)

## features

- [Browser-specific manifest fields](features/browser-specific-fields.md)
- [Browser and framework compatibility matrix](features/compatibility-matrix.md)
- [Cross-browser extension development](features/cross-browser-compatibility.md)
- [Environment variables in browser extensions](features/environment-variables.md)
- [Extension config (extension.config.js)](features/extension-configuration.md)
- [Extension.js features overview](features/index.md)
- [Module aliases and import resolution](features/module-aliases.md)
- [Multi-platform builds for Chrome and Firefox](features/multi-platform-builds.md)
- [Predictable path resolution](features/path-resolution.md)
- [Page reload and hot module replacement (HMR)](features/reload-and-hmr.md)
- [Rspack configuration in extension.config.js](features/rspack-configuration.md)
- [Special folders for pages and scripts](features/special-folders.md)
- [Telemetry and privacy controls](features/telemetry-and-privacy.md)

## getting-started

- [Create your first browser extension](getting-started/create-your-first-extension.md)
- [Get started with Extension.js samples](getting-started/immediately.md)
- [Getting started with Extension.js](getting-started/index.md)
- [Extension templates for React, Vue, and more](getting-started/templates.md)

## implementation-guide

- [Background scripts and MV3 service workers](implementation-guide/background.md)
- [Content scripts with HMR and manifest entries](implementation-guide/content-scripts.md)
- [CORS and cross-origin requests](implementation-guide/cross-origin-requests.md)
- [CSS, Sass, and Less in browser extensions](implementation-guide/css.md)
- [HTML entrypoints for extension pages](implementation-guide/html.md)
- [Extension icons and manifest declarations](implementation-guide/icons.md)
- [Extension implementation guide](implementation-guide/index.md)
- [Inject scripts at runtime](implementation-guide/inject-scripts.md)
- [JavaScript and TypeScript in extensions](implementation-guide/javascript.md)
- [JSON resources in extensions](implementation-guide/json.md)
- [Lazy loading heavy libraries in extensions](implementation-guide/lazy-loading.md)
- [Locales and internationalization](implementation-guide/locales.md)
- [Manifest.json compilation and output](implementation-guide/manifest-json.md)
- [Message passing between extension contexts](implementation-guide/messaging.md)
- [Native messaging with local applications](implementation-guide/native-messaging.md)
- [Offscreen documents in Manifest V3](implementation-guide/offscreen-documents.md)
- [Permissions and host permissions](implementation-guide/permissions-and-host-permissions.md)
- [Popup sizing: dimensions and CSS patterns](implementation-guide/popup-sizing.md)
- [Sandbox pages and the sandbox manifest key](implementation-guide/sandbox-pages.md)
- [Shadow DOM in content scripts](implementation-guide/shadow-dom.md)
- [Side panel and sidebar in Chrome and Firefox](implementation-guide/side-panel.md)
- [Extension storage: local, sync, and managed](implementation-guide/storage.md)
- [The tabs API in development and production](implementation-guide/tabs.md)
- [Browser themes in Extension.js](implementation-guide/themes.md)
- [Make an extension file readable by a web page](implementation-guide/web-accessible-resources.md)
- [Web Workers in a content script](implementation-guide/web-workers.md)

## integrations

- [Babel integration for custom transforms](integrations/babel.md)
- [Biome for browser extensions](integrations/biome.md)
- [Chrome DevTools MCP with Extension.js](integrations/chrome-devtools-mcp.md)
- [ESLint integration for code quality](integrations/eslint.md)
- [extension.dev MCP server](integrations/extension-mcp.md)
- [Integrations for Tailwind, ESLint, and more](integrations/index.md)
- [PostCSS in browser extensions](integrations/postcss.md)
- [Prettier for browser extensions](integrations/prettier.md)
- [shadcn/ui components in extensions](integrations/shadcnui.md)
- [Stylelint for browser extension CSS](integrations/stylelint.md)
- [Tailwind CSS in browser extensions](integrations/tailwindcss.md)
- [UnoCSS in browser extensions](integrations/unocss.md)

## languages-and-frameworks

- [Bun projects with Extension.js](languages-and-frameworks/bun.md)
- [CSS Modules in browser extensions](languages-and-frameworks/css-modules.md)
- [Deno projects with Extension.js](languages-and-frameworks/deno.md)
- [ECMAScript modules in extensions](languages-and-frameworks/ecmascript-modules.md)
- [Types for the chrome and browser APIs](languages-and-frameworks/extension-api-types.md)
- [Languages and frameworks guide](languages-and-frameworks/index.md)
- [Less CSS in browser extensions](languages-and-frameworks/less.md)
- [Node APIs in browser extensions](languages-and-frameworks/node.md)
- [Preact for browser extensions](languages-and-frameworks/preact.md)
- [React for browser extensions](languages-and-frameworks/react.md)
- [Sass and SCSS Modules in browser extensions](languages-and-frameworks/sass.md)
- [Svelte for browser extensions](languages-and-frameworks/svelte.md)
- [TypeScript for browser extensions](languages-and-frameworks/typescript.md)
- [Vue.js for browser extensions](languages-and-frameworks/vue.md)
- [WebAssembly in browser extensions](languages-and-frameworks/webassembly.md)

## migrate

- [Fix CRXJS Content script fileName undefined](migrate/crxjs-content-script-filename-undefined.md)
- [Migrate from CRXJS to Extension.js](migrate/from-crxjs.md)
- [Migrate from Plasmo to Extension.js](migrate/from-plasmo.md)
- [Migrate from webpack or Vite](migrate/from-webpack-or-vite.md)
- [Migrate from WXT to Extension.js](migrate/from-wxt.md)

## overview

- [AI access via MCP and llms.txt](ai-access.md)
- [Extension.js hall of fame and contributors](hall-of-fame.md)
- [What is Extension.js? An introduction](index.md)
- [The Extension.js pledge](pledge.md)
- [Extension.js roadmap](roadmap.md)

## publishing

- [Get your Chrome Web Store credentials](publishing/chrome-credentials.md)
- [Get your Edge Add-ons credentials](publishing/edge-credentials.md)
- [Get your Firefox Add-ons credentials](publishing/firefox-credentials.md)
- [Publish to the browser stores](publishing/index.md)
- [Package an extension for store upload](publishing/package-for-the-stores.md)

## workflows

- [Build an ad blocker](workflows/build-an-ad-blocker.md)
- [CI templates for extension builds](workflows/ci-templates.md)
- [Develop in a dev container or Codespace](workflows/dev-containers.md)
- [Dev mode update and reload behavior](workflows/dev-update-behavior.md)
- [Driving the CLI from an AI agent](workflows/driving-the-cli.md)
- [Global CLI flags for all commands](workflows/global-flags.md)
- [Extension development workflows](workflows/index.md)
- [Intercept network requests](workflows/intercept-network-requests.md)
- [Manage downloads](workflows/manage-downloads.md)
- [Extension performance playbook](workflows/performance-playbook.md)
- [Playwright E2E testing for extensions](workflows/playwright-e2e.md)
- [Record the screen](workflows/record-the-screen.md)
- [Route traffic through a proxy](workflows/route-traffic-through-a-proxy.md)
- [Extension security checklist](workflows/security-checklist.md)
- [Send analytics from your extension](workflows/send-analytics-events.md)
- [Store metadata in one STORE.md file](workflows/store-metadata.md)
- [Troubleshooting Extension.js issues](workflows/troubleshooting.md)
