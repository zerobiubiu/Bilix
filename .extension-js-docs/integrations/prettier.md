# Prettier for browser extensions
Source: https://extension.js.org/docs/integrations/prettier

Keep formatting consistent across your browser extension codebase with Prettier. Runs from scripts, editor plugins, and CI outside the Extension.js pipeline.

Keep formatting consistent across the extension codebase with minimal manual effort. Prettier runs from scripts, editor integration, and continuous integration (CI). It does not run inside the Extension.js build pipeline.

## When Prettier is a good fit

* You want deterministic formatting in local and CI workflows.
* You are onboarding contributors and need low-friction style consistency.
* You want ESLint to focus on correctness while Prettier handles formatting.

## Prettier capabilities

| Capability | What it gives you |
| - | - |
| Consistent formatting | One shared style for JS, TS, JSON, CSS, and Markdown |
| Script and editor workflow | Format on save locally and enforce in CI |
| Lint conflict reduction | Pair with `eslint-config-prettier` to avoid rule overlap |
| Low-maintenance defaults | Adopt a stable baseline with minimal configuration |

## Template examples

### Prettier configuration template

Preconfigured formatter setup for new projects.

![new-config-prettier screenshot](https://mintcdn.com/extensionjs/etcqPhDg4wwyPkcC/images/examples/newtab-config-prettier/screenshot.png?fit=max\&auto=format\&n=etcqPhDg4wwyPkcC\&q=85\&s=ae963dff61548c7e1da7a5370e1ede79)

```bash npm theme={null}
npx extension@latest create my-extension --template=newtab-config-prettier
```

```bash pnpm theme={null}
pnpx extension@latest create my-extension --template=newtab-config-prettier
```

```bash yarn 2+ theme={null}
yarn dlx extension@latest create my-extension --template=newtab-config-prettier
```

```bash bun theme={null}
bunx extension@latest create my-extension --template=newtab-config-prettier
```

```bash deno theme={null}
deno run -A npm:extension@latest create my-extension --template=newtab-config-prettier
```

Repository: [examples/newtab-config-prettier](https://github.com/extension-js/templates/tree/main/examples/newtab-config-prettier)

## Usage with an existing extension

Install Prettier:

```bash npm theme={null}
npm install -D prettier
```

```bash pnpm theme={null}
pnpm add -D prettier
```

```bash yarn theme={null}
yarn add -D prettier
```

```bash bun theme={null}
bun add -d prettier
```

```bash deno theme={null}
deno add -D npm:prettier
```

Create a configuration file (for example, `.prettierrc`):

```json theme={null}
{
  "semi": false,
  "singleQuote": true,
  "trailingComma": "none",
  "printWidth": 80,
  "tabWidth": 2,
  "arrowParens": "always"
}
```

Run Prettier from scripts or manually:

```bash npm theme={null}
npm run format
```

```bash pnpm theme={null}
pnpm format
```

```bash yarn theme={null}
yarn format
```

```bash bun theme={null}
bun run format
```

```bash deno theme={null}
deno task format
```

If no format script exists yet:

```bash npm theme={null}
npx prettier --write .
```

```bash pnpm theme={null}
pnpm exec prettier --write .
```

```bash yarn theme={null}
yarn prettier --write .
```

```bash bun theme={null}
bunx prettier --write .
```

```bash deno theme={null}
deno run -A npm:prettier --write .
```

## Integration with ESLint

To avoid formatting-rule conflicts in ESLint, install:

```bash npm theme={null}
npm install -D eslint-config-prettier
```

```bash pnpm theme={null}
pnpm add -D eslint-config-prettier
```

```bash yarn theme={null}
yarn add -D eslint-config-prettier
```

```bash bun theme={null}
bun add -d eslint-config-prettier
```

```bash deno theme={null}
deno add -D npm:eslint-config-prettier
```

Then add `eslint-config-prettier` in your ESLint configuration chain so ESLint defers formatting concerns to Prettier.

## Best practices

* Keep formatting automatic in editor and CI, not manual.
* Use `--check` in CI and `--write` locally.
* Format staged files pre-commit in larger repositories.

## Next steps

* Learn how to configure [ESLint](/docs/integrations/eslint).
* Add stylesheet linting with [Stylelint](/docs/integrations/stylelint).

## Video walkthrough

[Extension.js: New Tab Config Prettier template](https://www.youtube-nocookie.com/embed/JnNNaUzefTg?rel=0)
