# Less CSS in browser extensions
Source: https://extension.js.org/docs/languages-and-frameworks/less

Use Less CSS and Less modules across browser extension pages and UI components. Extension.js configures the Rspack preprocessor for .less files.

Use Less CSS across browser extension pages and UI components with a single pipeline that also supports module-scoped styles.

Extension.js detects Less usage, configures the preprocessors in the Rspack build, and supports both `.less` and `.module.less` files in browser extensions.

## When Less is a good fit

* You are migrating an existing Less-based web codebase.
* You want variables and nesting with low migration cost.
* You need module-scoped styles while keeping Less conventions.

## Template examples

### `new-less`

![new-less template screenshot](https://mintcdn.com/extensionjs/etcqPhDg4wwyPkcC/images/examples/newtab-less/screenshot.png?fit=max\&auto=format\&n=etcqPhDg4wwyPkcC\&q=85\&s=4dbd571767c198bb8191fbb7ac918a3b)

Start a new-tab extension with Less support already configured.

```bash npm theme={null}
npx extension@latest create my-extension --template=newtab-less
```

```bash pnpm theme={null}
pnpx extension@latest create my-extension --template=newtab-less
```

```bash yarn 2+ theme={null}
yarn dlx extension@latest create my-extension --template=newtab-less
```

```bash bun theme={null}
bunx extension@latest create my-extension --template=newtab-less
```

```bash deno theme={null}
deno run -A npm:extension@latest create my-extension --template=newtab-less
```

Repository: [extension-js/templates/newtab-less](https://github.com/extension-js/templates/tree/main/examples/newtab-less)

## Usage with an existing extension

Add Less to an existing extension with the steps below.

### Installation

Install the required dependencies:

```bash npm theme={null}
npm install -D less
```

```bash pnpm theme={null}
pnpm add -D less
```

```bash yarn theme={null}
yarn add -D less
```

```bash bun theme={null}
bun add -d less
```

```bash deno theme={null}
deno add -D npm:less
```

### Example usage in an HTML file

In extension pages (popup/options/new tab), import Less through your script entry:

```html theme={null}
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>New Extension</title>
    <script src="./main.ts"></script>
  </head>
  <body>
    <h1 class="title">Hello, Extension.</h1>
  </body>
</html>
```

```ts theme={null}
import "./styles/globals.less";

console.log("Less loaded");
```

### In a `content_script` file

Load the compiled sheet into your shadow root, as the `content-less` template does:

```ts theme={null}
export default function initial() {
  const rootDiv = document.createElement("div");
  rootDiv.setAttribute("data-extension-root", "true");
  rootDiv.style.cssText = "all: initial !important";
  document.body.appendChild(rootDiv);

  const shadowRoot = rootDiv.attachShadow({ mode: "open" });
  const styleElement = document.createElement("style");
  shadowRoot.appendChild(styleElement);

  fetchCSS().then((css) => (styleElement.textContent = css));

  const contentDiv = document.createElement("div");
  contentDiv.className = "content_script";
  shadowRoot.appendChild(contentDiv);

  return () => rootDiv.remove();
}

async function fetchCSS() {
  const cssUrl = new URL("./styles/content.less", import.meta.url);
  const response = await fetch(cssUrl);
  const text = await response.text();
  return response.ok ? text : Promise.reject(text);
}
```

A plain `import "./styles/content.less"` styles nothing in a content script. See [CSS, Sass, and Less](/docs/implementation-guide/css) for every route.

## Less modules in browser extensions

Scope class names locally with Less modules, just like CSS Modules. This prevents global style conflicts by default, which matters in extensions because content scripts run inside a host page's CSS scope.

### `content-less-modules`

![content-less-modules template screenshot](https://mintcdn.com/extensionjs/VCnDd7fX2Nza24SE/images/examples/content-less-modules/screenshot.png?fit=max\&auto=format\&n=VCnDd7fX2Nza24SE\&q=85\&s=b83981ec241b8de1fd6ac771510234b3)

Use Less modules in content scripts when you need scoped styles on injected UI.

```bash npm theme={null}
npx extension@latest create my-extension --template=content-less-modules
```

```bash pnpm theme={null}
pnpx extension@latest create my-extension --template=content-less-modules
```

```bash yarn 2+ theme={null}
yarn dlx extension@latest create my-extension --template=content-less-modules
```

```bash bun theme={null}
bunx extension@latest create my-extension --template=content-less-modules
```

```bash deno theme={null}
deno run -A npm:extension@latest create my-extension --template=content-less-modules
```

Repository: [extension-js/templates/content-less-modules](https://github.com/extension-js/templates/tree/main/examples/content-less-modules)

## Using Less modules in an existing extension

To enable Less modules, rename your `.less` files to include `.module.less`. This enables automatic local scoping of class names.

```diff theme={null}
- myStyles.less
+ myStyles.module.less
```

### Example usage

After renaming your Less file, you can import it into your scripts:

```ts theme={null}
import styles from "./styles/myStyles.module.less";

const element = document.createElement("h1");
element.className = styles.primary;
element.innerText = "Hello, Extension!";
document.body.appendChild(element);
```

## React/Preact example usage

To use Less modules in React or Preact, import your Less module and apply styles as you would in any component:

```jsx theme={null}
import styles from "./styles/myStyles.module.less";

export default function MyComponent() {
  return <h1 className={styles.primary}>Hello, Extension!</h1>;
}
```

## Vue example usage

In Vue, prefer single-file component (SFC) styles with `lang="less"` and `module`:

```vue theme={null}
<template>
  <h1 :class="$style.primary">Hello, Extension!</h1>
</template>

<style lang="less" module>
@import "./styles/myStyles.module.less";
</style>
```

## Svelte example usage

In Svelte, import Less module mappings and apply classes:

```svelte theme={null}
<script>
  import styles from "./styles/myStyles.module.less";
</script>

<h1 class={styles.primary}>Hello, Extension!</h1>
```

## Behavior notes

* In extension page contexts, `.module.less` exports class maps as expected.
* In content scripts, Extension.js emits styles as CSS assets and injects them as stylesheets into the page.
* If the `less` package is not installed, `extension dev` warns and copies the raw Less source into the output CSS, so those surfaces render unstyled until you install it yourself. From 4.4.3, `extension build` fails instead and names the command that installs it.
* From the release after 4.1.41, a `type` that your config sets for these files is not applied, see [CSS](/docs/implementation-guide/css).

## About the `less` post-install warning

With some package managers, installing a project that uses Less can surface a
notice that build scripts for `less` were not run (pnpm prints
`Ignored build scripts: less` and asks you to approve them). This is expected
and **safe to ignore**. Extension.js compiles Less through its own bundler
pipeline, so it does not rely on Less's optional post-install step (which only
sets up Playwright inside Less's own repository and is a no-op for consumers).
Your `.less` and `.module.less` files build and hot-reload the same either way.

Scaffolded projects do not ship a `pnpm.ignoredBuiltDependencies` key, so a
pnpm install of a Less template shows the notice like any other project. npm and
yarn run the script by default and print nothing.

If you hit the notice, you have two equivalent ways to silence it:

* **Skip it (recommended)**: add `pnpm.ignoredBuiltDependencies: ["less"]` to
  your `package.json`. This acknowledges the script without running the no-op.
* **Run it**: run `pnpm approve-builds` and select `less`, or add
  `pnpm.onlyBuiltDependencies: ["less"]`. Harmless, just unnecessary.

Either way there is no functional difference for typical Extension.js projects.

## Next steps

* Learn more about [CSS Modules](/docs/languages-and-frameworks/css-modules).
* Configure [PostCSS](/docs/integrations/postcss) in your extension.

## Video walkthrough

[Extension.js: Content Less template](https://www.youtube-nocookie.com/embed/VGssDbxBeMM?rel=0)
