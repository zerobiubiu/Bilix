# Svelte for browser extensions
Source: https://extension.js.org/docs/languages-and-frameworks/svelte

Build extension UIs with Svelte components. Extension.js auto-configures .svelte file resolution, loader setup, and aliases from your dependencies.

Build extension UIs with Svelte components while keeping Extension.js in charge of the framework wiring.

Extension.js detects Svelte from your project dependencies and configures `.svelte` resolution, loader setup, and Svelte client aliases automatically.

## When Svelte is a good fit

* You want a smaller runtime for popup, options, sidebar, or new-tab UIs.
* You prefer component-first authoring with concise syntax.
* You want a framework option that works for both extension pages and content-script UI mounts.

## Template examples

### `new-svelte`

![new-svelte template screenshot](https://mintcdn.com/extensionjs/etcqPhDg4wwyPkcC/images/examples/newtab-svelte/screenshot.png?fit=max\&auto=format\&n=etcqPhDg4wwyPkcC\&q=85\&s=5d530239aa0e90e3956a0c6d857efba4)

Use the Svelte starter when you want a framework-first extension UI with minimal setup.

```bash npm theme={null}
npx extension@latest create my-extension --template=newtab-svelte
```

```bash pnpm theme={null}
pnpx extension@latest create my-extension --template=newtab-svelte
```

```bash yarn 2+ theme={null}
yarn dlx extension@latest create my-extension --template=newtab-svelte
```

```bash bun theme={null}
bunx extension@latest create my-extension --template=newtab-svelte
```

```bash deno theme={null}
deno run -A npm:extension@latest create my-extension --template=newtab-svelte
```

Repository: [extension-js/templates/newtab-svelte](https://github.com/extension-js/templates/tree/main/examples/newtab-svelte)

### `content-svelte`

![content-svelte template screenshot](https://mintcdn.com/extensionjs/VCnDd7fX2Nza24SE/images/examples/content-svelte/screenshot.png?fit=max\&auto=format\&n=VCnDd7fX2Nza24SE\&q=85\&s=e22068b8e59673c5abd68cfbec2eda46)

Inject Svelte components into web pages through content scripts.

```bash npm theme={null}
npx extension@latest create my-extension --template=content-svelte
```

```bash pnpm theme={null}
pnpx extension@latest create my-extension --template=content-svelte
```

```bash yarn 2+ theme={null}
yarn dlx extension@latest create my-extension --template=content-svelte
```

```bash bun theme={null}
bunx extension@latest create my-extension --template=content-svelte
```

```bash deno theme={null}
deno run -A npm:extension@latest create my-extension --template=content-svelte
```

Repository: [extension-js/templates/content-svelte](https://github.com/extension-js/templates/tree/main/examples/content-svelte)

## Usage with an existing extension

Install Svelte:

```bash npm theme={null}
npm install svelte
```

```bash pnpm theme={null}
pnpm add svelte
```

```bash yarn theme={null}
yarn add svelte
```

```bash bun theme={null}
bun add svelte
```

```bash deno theme={null}
deno add npm:svelte
```

Extension.js compiles `.svelte` files with the compiler that your own `svelte` brings, so `svelte` is the only package to install. You do not need `svelte-loader`. When your project lists it, Extension.js compiles with your copy. Add `typescript` when you want type checking in your editor.

## Development behavior

When Extension.js detects Svelte, it:

* Enables `.svelte` file resolution.
* Configures the Svelte loader in the JS framework pipeline, with hot reload enabled in development so edited components update without a full page reload.
* Applies Svelte client aliases (for example, `svelte`, `svelte/store`, and `svelte/reactivity`).

When `svelte` is missing, the build error names the install command for the package manager that your project uses.

From 4.4.3, a `.svelte` file in a project that does not install `svelte` fails the build with "The svelte package isn't installed in this project." and the command that installs it. Earlier releases failed with `JavaScript parse error: Unexpected token '<'`.

## Usage examples

### In an extension page

```html theme={null}
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Svelte Extension</title>
  </head>
  <body>
    <div id="app"></div>
  </body>
  <script src="./main.ts"></script>
</html>
```

```ts theme={null}
import {mount} from "svelte";
import App from "./App.svelte";

mount(App, {
  target: document.getElementById("app")!,
});
```

Extension.js targets Svelte 5. The Svelte 4 class API (`new App(...)` and `app.$destroy()`)
throws `component_api_invalid_new` on the version the templates install.

### In a `content_script` file

For content scripts, create a mount node and return a cleanup function from your default export. This lets Extension.js remount safely in development:

```ts theme={null}
import {mount, unmount} from "svelte";
import App from "./App.svelte";

export default function main() {
  const target = document.createElement("div");
  target.id = "extension-root";
  document.body.appendChild(target);

  const app = mount(App, {target});

  return () => {
    unmount(app);
    target.remove();
  };
}
```

From the release after 4.1.39, a component `<style>` block applies in a content script. Where it lands depends on the `css` option of the Svelte compiler:

* **Default setting.** Extension.js compiles the block as a separate stylesheet. The build adds it to the document in a `<style>` element, so it does not reach a shadow root.
* **`css: "injected"`.** The compiled component carries its own styles, and Svelte 5 adds them when the component mounts. A component that you mount inside a shadow root gets its `<style>` element in that root. Any other component gets it in the document `<head>`.

Extension.js reads Svelte loader options from a `svelte.loader.js` file at the project root. Set the option under `compilerOptions`:

```js theme={null}
export default {
  compilerOptions: {
    css: "injected",
  },
};
```

The file can also be named `svelte.loader.mjs`, `svelte.loader.ts`, or `svelte.loader.mts`. From the release after 4.2.0, a loader options file that throws while it loads stops the build with `E_CONFIG_LOAD`. The message names the file and the reason.

From 4.5.0, the compiler and the runtime both come from the `svelte` that your project installs, so they always match. Earlier releases shipped a compiler of their own. When it differed from the `svelte` of your project, the runtime followed the compiler and a warning with the code `W_MANAGED_DEP_CONFLICT` said so.

That warning can still appear when your project lists a `svelte-loader` that resolves another `svelte`. Remove `svelte-loader` to fix it.

## Best practices

* Keep Svelte components focused on UI and move browser API orchestration to dedicated modules.
* In content scripts, always return cleanup so remount behavior stays predictable.
* Use Svelte for extension pages first, then expand to content-script UI once the feature boundary is clear.

## Next steps

* Learn more about [TypeScript support](/docs/languages-and-frameworks/typescript).
* Review the content-script contract in [Content scripts](/docs/implementation-guide/content-scripts).

## Video walkthrough

[Extension.js: Svelte HMR](https://www.youtube-nocookie.com/embed/g01ymrVUPQY?rel=0)

## See the template run

[Extension.js: Content Svelte template](https://www.youtube-nocookie.com/embed/g6-GZ6_Rn38?rel=0)
