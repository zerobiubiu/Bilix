# React for browser extensions
Source: https://extension.js.org/docs/languages-and-frameworks/react

Build browser extension UIs with React using Extension.js. Get auto-configured JSX transforms, aliases, and fast refresh during development.

Extension.js detects React from your project dependencies and configures JSX/TSX transforms, React module aliases, and fast-refresh support for development automatically.

## When React is a good fit

* You are building rich UI surfaces like popup, options, sidebar, or new tab.
* You want component reuse across extension pages and content-script UI mounts.
* You already use React in web projects and want the same development model in extensions.

## Template examples

### `new-react`

![new-react template screenshot](https://mintcdn.com/extensionjs/etcqPhDg4wwyPkcC/images/examples/newtab-react/screenshot.png?fit=max\&auto=format\&n=etcqPhDg4wwyPkcC\&q=85\&s=9403c8f39160cb9b7d524271ba5d4525)

Build a React new-tab experience with a ready-to-run project structure.

```bash npm theme={null}
npx extension@latest create my-extension --template=newtab-react
```

```bash pnpm theme={null}
pnpx extension@latest create my-extension --template=newtab-react
```

```bash yarn 2+ theme={null}
yarn dlx extension@latest create my-extension --template=newtab-react
```

```bash bun theme={null}
bunx extension@latest create my-extension --template=newtab-react
```

```bash deno theme={null}
deno run -A npm:extension@latest create my-extension --template=newtab-react
```

Repository: [extension-js/templates/newtab-react](https://github.com/extension-js/templates/tree/main/examples/newtab-react)

### `content-react`

![content-react template screenshot](https://mintcdn.com/extensionjs/VCnDd7fX2Nza24SE/images/examples/content-react/screenshot.png?fit=max\&auto=format\&n=VCnDd7fX2Nza24SE\&q=85\&s=a0b8694d3a7dfdbb38944a1a7c183c58)

Inject React UI into existing pages with a content-script-first setup.

```bash npm theme={null}
npx extension@latest create my-extension --template=content-react
```

```bash pnpm theme={null}
pnpx extension@latest create my-extension --template=content-react
```

```bash yarn 2+ theme={null}
yarn dlx extension@latest create my-extension --template=content-react
```

```bash bun theme={null}
bunx extension@latest create my-extension --template=content-react
```

```bash deno theme={null}
deno run -A npm:extension@latest create my-extension --template=content-react
```

Repository: [extension-js/templates/content-react](https://github.com/extension-js/templates/tree/main/examples/content-react)

### `new-react-router`

![new-react-router template screenshot](https://mintcdn.com/extensionjs/etcqPhDg4wwyPkcC/images/examples/newtab-react-router/screenshot.png?fit=max\&auto=format\&n=etcqPhDg4wwyPkcC\&q=85\&s=3782fe989c78570a923ffb95951d15f3)

React extension with client-side routing using React Router.

```bash npm theme={null}
npx extension@latest create my-extension --template=newtab-react-router
```

```bash pnpm theme={null}
pnpx extension@latest create my-extension --template=newtab-react-router
```

```bash yarn 2+ theme={null}
yarn dlx extension@latest create my-extension --template=newtab-react-router
```

```bash bun theme={null}
bunx extension@latest create my-extension --template=newtab-react-router
```

```bash deno theme={null}
deno run -A npm:extension@latest create my-extension --template=newtab-react-router
```

Repository: [extension-js/templates/newtab-react-router](https://github.com/extension-js/templates/tree/main/examples/newtab-react-router)

## Usage with an existing extension

Add React to an existing extension with the steps below.

### Installation

Install React runtime dependencies:

```bash npm theme={null}
npm install react react-dom
```

```bash pnpm theme={null}
pnpm add react react-dom
```

```bash yarn theme={null}
yarn add react react-dom
```

```bash bun theme={null}
bun add react react-dom
```

```bash deno theme={null}
deno add npm:react npm:react-dom
```

If you use TypeScript, also install React type packages:

```bash npm theme={null}
npm install -D @types/react @types/react-dom
```

```bash pnpm theme={null}
pnpm add -D @types/react @types/react-dom
```

```bash yarn theme={null}
yarn add -D @types/react @types/react-dom
```

```bash bun theme={null}
bun add -d @types/react @types/react-dom
```

```bash deno theme={null}
deno add -D npm:@types/react npm:@types/react-dom
```

The React integration also uses optional packages such as `react-refresh` and `@rspack/plugin-react-refresh`. Both ship as dependencies of `extension-develop`, so a healthy install already resolves them. When one cannot be resolved, the build fails to start and the error names the packages to install. The install command in the error is phrased for the package manager that your project uses.

### Configuration

Common React file patterns:

* JavaScript: `*.jsx`
* TypeScript: `*.tsx`

## Development behavior

In development mode, Extension.js enables React refresh integration when it detects React.

* Extension.js uses `react-refresh` and `@rspack/plugin-react-refresh` for refresh behavior.
* If the refresh packages cannot be resolved from your project or from `extension-develop`, the build fails to start and prints that install command. Extension.js does not install them for you and does not ask for a restart.
* Extension.js applies React aliases to keep a single React/runtime instance in your bundle.

## Usage examples

### In a new tab extension

Example page entry:

```html theme={null}
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>New Extension</title>
  </head>
  <body>
    <noscript>You need to enable JavaScript to run this extension.</noscript>
    <div id="root"></div>
  </body>
  <script src="./index.tsx"></script>
</html>
```

```tsx theme={null}
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";

const root = ReactDOM.createRoot(document.getElementById("root"));

root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
```

```tsx theme={null}
export default function App() {
  return <h1>Hello, Extension!</h1>;
}
```

### In a `content_script` file

For content scripts, render React inside a shadow root, and load the stylesheet into that root:

```tsx theme={null}
import ReactDOM from "react-dom/client";
import App from "./App";

export default function initial() {
  const rootDiv = document.createElement("div");
  rootDiv.setAttribute("data-extension-root", "true");
  rootDiv.style.cssText = "all: initial !important";
  document.body.appendChild(rootDiv);

  const shadowRoot = rootDiv.attachShadow({ mode: "open" });
  const styleElement = document.createElement("style");
  shadowRoot.appendChild(styleElement);

  fetchCSS().then((css) => (styleElement.textContent = css));

  const container = document.createElement("div");
  shadowRoot.appendChild(container);

  const root = ReactDOM.createRoot(container);
  root.render(<App />);

  return () => {
    root.unmount();
    rootDiv.remove();
  };
}

async function fetchCSS() {
  const cssUrl = new URL("./content.css", import.meta.url);
  const response = await fetch(cssUrl);
  const text = await response.text();
  return response.ok ? text : Promise.reject(text);
}
```

A plain `import "./content.css"` styles nothing in a content script. See [CSS, Sass, and Less](/docs/implementation-guide/css) for every route.

## Next steps

* Start from the [React template](/docs/getting-started/templates) (`--template=react`) when you want a sidebar panel plus a content script.
* Learn more about [TypeScript support](/docs/languages-and-frameworks/typescript).
* Explore how Extension.js handles [Sass modules](/docs/languages-and-frameworks/sass).

## Video walkthrough

[Extension.js: React HMR](https://www.youtube-nocookie.com/embed/Y5lJfxntH9k?rel=0)

## See the template run

[Extension.js: Content React template](https://www.youtube-nocookie.com/embed/oGNhj9k4bNs?rel=0)
