# Stylelint for browser extension CSS
Source: https://extension.js.org/docs/integrations/stylelint

Catch CSS issues early and keep stylesheet quality consistent across browser extension surfaces. Stylelint runs via scripts or CI alongside Extension.js builds.

Keep stylesheet quality consistent across extension surfaces and catch CSS issues early. Stylelint runs through scripts or continuous integration (CI), not through the Extension.js dev/build pipeline.

## When Stylelint is a good fit

* You maintain shared CSS/Sass/Less across multiple extension surfaces.
* You want style-quality checks before pull requests merge.
* You need consistent stylesheet conventions in team workflows.

## Stylelint capabilities

| Capability | What it gives you |
| - | - |
| CSS quality checks | Catch invalid patterns and enforce style conventions |
| Preprocessor support | Lint CSS, Sass, and Less in one workflow |
| Script and CI integration | Run style checks before merge and release |
| Formatter alignment | Combine with Prettier to reduce style-tool conflicts |

## Template examples

### Stylelint configuration template

Preconfigured setup for style linting.

![new-config-stylelint screenshot](https://mintcdn.com/extensionjs/etcqPhDg4wwyPkcC/images/examples/newtab-config-stylelint/screenshot.png?fit=max\&auto=format\&n=etcqPhDg4wwyPkcC\&q=85\&s=01ffaa19694f94142698a6d6365c3da0)

```bash npm theme={null}
npx extension@latest create my-extension --template=newtab-config-stylelint
```

```bash pnpm theme={null}
pnpx extension@latest create my-extension --template=newtab-config-stylelint
```

```bash yarn 2+ theme={null}
yarn dlx extension@latest create my-extension --template=newtab-config-stylelint
```

```bash bun theme={null}
bunx extension@latest create my-extension --template=newtab-config-stylelint
```

```bash deno theme={null}
deno run -A npm:extension@latest create my-extension --template=newtab-config-stylelint
```

Repository: [examples/newtab-config-stylelint](https://github.com/extension-js/templates/tree/main/examples/newtab-config-stylelint)

## Usage with an existing extension

Install Stylelint dependencies:

```bash npm theme={null}
npm install -D stylelint stylelint-config-standard-scss
```

```bash pnpm theme={null}
pnpm add -D stylelint stylelint-config-standard-scss
```

```bash yarn theme={null}
yarn add -D stylelint stylelint-config-standard-scss
```

```bash bun theme={null}
bun add -d stylelint stylelint-config-standard-scss
```

```bash deno theme={null}
deno add -D npm:stylelint npm:stylelint-config-standard-scss
```

### Stylelint configuration

Create a Stylelint configuration file at the project root (for example, `.stylelintrc.json`):

```json theme={null}
{
  "extends": "stylelint-config-standard-scss",
  "rules": {
    "color-no-invalid-hex": true,
    "block-no-empty": true
  }
}
```

### Run Stylelint

```bash npm theme={null}
npm run lint:styles
```

```bash pnpm theme={null}
pnpm lint:styles
```

```bash yarn theme={null}
yarn lint:styles
```

```bash bun theme={null}
bun run lint:styles
```

```bash deno theme={null}
deno task lint:styles
```

If you do not have a script yet:

```bash npm theme={null}
npx stylelint '**/*.{css,scss,sass,less}'
```

```bash pnpm theme={null}
pnpm exec stylelint '**/*.{css,scss,sass,less}'
```

```bash yarn theme={null}
yarn stylelint '**/*.{css,scss,sass,less}'
```

```bash bun theme={null}
bunx stylelint '**/*.{css,scss,sass,less}'
```

```bash deno theme={null}
deno run -A npm:stylelint '**/*.{css,scss,sass,less}'
```

## Integration with Prettier

Integrate Stylelint with Prettier to format and lint your styles together. Install the following dependencies:

```bash npm theme={null}
npm install -D stylelint-prettier prettier
```

```bash pnpm theme={null}
pnpm add -D stylelint-prettier prettier
```

```bash yarn theme={null}
yarn add -D stylelint-prettier prettier
```

```bash bun theme={null}
bun add -d stylelint-prettier prettier
```

```bash deno theme={null}
deno add -D npm:stylelint-prettier npm:prettier
```

Then, update your `.stylelintrc.json` file to include Prettier:

```json theme={null}
{
  "extends": [
    "stylelint-config-standard-scss",
    "stylelint-prettier/recommended"
  ]
}
```

This keeps style formatting and linting concerns aligned.

## Best practices

* Keep a dedicated `lint:styles` command and run it in CI.
* Use one shared configuration across extension packages in monorepos.
* Pair Stylelint and Prettier so style formatting stays deterministic.

## Detection notes

Extension.js does not read Stylelint configuration and does not inject Stylelint into the build pipeline. Run Stylelint yourself through your own scripts.

## Next steps

* Learn how to integrate [Prettier](/docs/integrations/prettier) into your formatting workflow.
* Configure [PostCSS](/docs/integrations/postcss) for stylesheet transforms.

## Video walkthrough

[Extension.js: New Tab Config Stylelint template](https://www.youtube-nocookie.com/embed/3DVh7oDKFxo?rel=0)
