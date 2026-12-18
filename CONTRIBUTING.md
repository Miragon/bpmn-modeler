# Contributing to the BPMN Modeler

First off — thank you for taking the time to contribute! Every contribution, big
or small, helps keep this project alive and useful.

This document is for developers: the repository layout, the setup and the
**process** for getting involved. What the modeler does for its users is in the
[README](README.md) and on the [documentation site](https://miragon.github.io/bpmn-modeler/).
For a deep-dive development guide (build system, architecture, testing), see
[`docs/vscode/contributing/development.md`](docs/vscode/contributing/development.md).

## External contributions

We're currently not accepting pull requests from outside the team, and only
collaborators can open one. There are two reasons:

- **Most open issues are already being worked on.** The issues are the team's
  work queue: we file them as we plan, and work often starts soon after, frequently
  with a coding agent, before the issue shows any sign of it. A fix
  from outside would most likely duplicate that work, and one of the two would
  be thrown away.
- **We can't fully review and validate outside changes.** We can't guarantee
  that such a change keeps the project free of bugs, free of security
  vulnerabilities or malicious code, and consistent with requirements that make
  sense for it.

For the same reasons we don't merge fixes from forks either. If you've found a
bug or have an idea, please [open an issue](https://github.com/Miragon/bpmn-modeler/issues/new)
instead. We read every one, and it's the best way to get something onto our
radar. If you have traced a bug to its cause, say where it is in the issue: a
minimal file, the steps and the cause help us more than a patch.

## Table of Contents

- [External contributions](#external-contributions)
- [Code of Conduct](#code-of-conduct)
- [Ways to Contribute](#ways-to-contribute)
- [AI-Assisted Contributions](#ai-assisted-contributions)
- [Reporting Bugs](#reporting-bugs)
- [Suggesting Enhancements](#suggesting-enhancements)
- [Repository Layout](#repository-layout)
- [Development Setup](#development-setup)
- [Pull Request Process](#pull-request-process)
- [Commit Messages](#commit-messages)
- [READMEs and Store Listings](#readmes-and-store-listings)
- [License](#license)

## Code of Conduct

This project and everyone participating in it is governed by our
[Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to
uphold this code.

## Ways to Contribute

- **Report a bug** — open a GitHub issue with the `Bug` type.
- **Suggest a feature** — open a GitHub issue with the `Feature` type.
- **Spot a documentation gap** — open a GitHub issue pointing to it.

## AI-Assisted Contributions

Using an AI assistant to help draft an issue is **allowed and
welcome** — the modeler itself is built with these tools. But:

- **You are accountable for everything you submit.** Read and stand behind every
  line. "The AI wrote it" is not a review, an explanation, or a defence.
- **Low-effort, unvetted AI output will be closed** — issues that restate the
  obvious without a concrete use case. This is about quality and reviewer time,
  not about the tool.
- If an issue is substantially AI-generated, a one-line note to that effect
  helps us calibrate — it is appreciated, not penalised.

## Reporting Bugs

Before opening a bug report, please:

1. Search [existing issues](https://github.com/Miragon/bpmn-modeler/issues)
   to avoid duplicates.
2. Verify you are running the latest version of the VS Code extension, the
   IntelliJ plugin, the desktop app or the Orca plugin.
3. Include the following in your report:
    - The host (VS Code, IntelliJ, desktop app or Orca), its version and your
      operating system
    - The version of the extension, plugin or app
    - The Camunda engine you model for (7 or 8), if any
    - Minimal steps to reproduce
    - Expected vs. actual behavior
    - A minimal `.bpmn` / `.dmn` file if the bug is diagram-specific

## Suggesting Enhancements

Open an issue with the `Feature` type describing:

- The problem you are trying to solve
- Why it matters (use case)
- A proposed solution, if you have one

## Repository Layout

This is a monorepo: one modeler core, delivered by several hosts. Each host has
a `README.md` for its users and a `CONTRIBUTING.md` for its developers.

| Module | What it is | For developers |
|---|---|---|
| [`apps/vscode-plugin`](apps/vscode-plugin/README.md) | The VS Code extension, published to the Visual Studio Marketplace and Open VSX | [Development guide](docs/vscode/contributing/development.md) |
| [`apps/intellij-plugin`](apps/intellij-plugin/README.md) | The IntelliJ plugin, published to the JetBrains Marketplace | [CONTRIBUTING.md](apps/intellij-plugin/CONTRIBUTING.md) |
| [`apps/modeler-bridge`](apps/modeler-bridge/README.md) | The binary that runs the modeler core for the IntelliJ plugin over stdio JSON-RPC | [README.md](apps/modeler-bridge/README.md) |
| [`apps/standalone`](apps/standalone/README.md) | The Theia/Electron desktop app for macOS, Windows and Linux | [CONTRIBUTING.md](apps/standalone/CONTRIBUTING.md) |
| [`apps/orca-plugin`](apps/orca-plugin/README.md) | The Orca plugin for `.bpmn` and `.dmn` files, an early version, published to [Miragon/orca-plugins](https://github.com/Miragon/orca-plugins) | [CONTRIBUTING.md](apps/orca-plugin/CONTRIBUTING.md) |
| [`apps/bpmn-webview`](apps/bpmn-webview/README.md), [`dmn-webview`](apps/dmn-webview/README.md), [`form-webview`](apps/form-webview/README.md), [`deployment-webview`](apps/deployment-webview/README.md), [`add-ons-webview`](apps/add-ons-webview/README.md) | The webviews the hosts embed: the BPMN and DMN canvases, the Camunda Form editor, the deployment sidebar and the Add-ons view | Each README |
| [`packages/bpmn-modeler`](packages/bpmn-modeler/README.md), [`packages/dmn-modeler`](packages/dmn-modeler/README.md) | The modelers as npm libraries | Each README |
| [`libs/`](libs/README.md) | The building blocks the modelers and hosts share | Each README |

Internal modules are not published separately; they are bundled into the hosts.
The architecture decisions behind this layout are in [`docs/adr/`](docs/adr/).

## Development Setup

This section and the [Pull Request Process](#pull-request-process) are for the
team.

### Prerequisites

- **Node.js** 22, as pinned in [`.nvmrc`](.nvmrc)
- [`corepack`](https://nodejs.org/api/corepack.html) **on your `PATH`** and
  enabled. This repo pins Yarn via `packageManager` in `package.json` and the
  build scripts invoke `corepack yarn …` directly, so `corepack --version` must
  resolve in the same shell you run `yarn install` from.

  Some Node version managers do not ship a `corepack` shim — Volta is a known
  example. If `corepack --version` prints `command not found`, install it
  explicitly and then enable it:

  ```bash
  npm install -g corepack@latest
  corepack enable
  ```

  Standard Node distributions already include `corepack`; running
  `corepack enable` once is enough.
- **VS Code**

### Clone and install

```bash
git clone https://github.com/Miragon/bpmn-modeler.git
cd bpmn-modeler
corepack yarn install
corepack yarn prepare   # use the Git hooks in .githooks/
```

Yarn 4 doesn't run `prepare` on install, so run it once per clone.

### Run the Extension Development Host

1. Start watch mode:
   ```bash
   corepack yarn watch
   ```
2. Open the **Run and Debug** panel in VS Code.
3. Select **"Run vscode-plugin"** and press **F5**.

Reload the host after a change with `Cmd+R` (macOS) or `Ctrl+R` (Windows/Linux).

For comprehensive guidance (standalone browser preview, testing, architecture),
see [`docs/vscode/contributing/development.md`](docs/vscode/contributing/development.md).
The IntelliJ plugin, the desktop app and the Orca plugin have their own dev loops
in their `CONTRIBUTING.md`.

## Pull Request Process

1. **Branch off `main`**, named after the change:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. **Start test-first.** A feature or a bug fix begins with a failing spec;
   the `tdd` skill in [`.agents/skills/`](.agents/skills/) walks through it.
   Place the code with the `architecture` skill.
3. **Make your changes**, ensuring:
    - `corepack yarn test` passes; `corepack yarn test:coverage` runs each
      workspace's coverage gate as CI does
    - Code follows the project's style (Prettier, 4-space indent); the
      pre-commit hook formats staged files
    - A new Vitest workspace is listed in
      [`.github/vitest-targets.json`](.github/vitest-targets.json), and a new VS
      Code smoke suite in
      [`.github/vscode-smoke-suites.json`](.github/vscode-smoke-suites.json)
    - Changes that move a package boundary, public API, dependency, or
      protocol have an ADR updated or added in [`docs/adr/`](docs/adr/).
      Update the existing topic and replace superseded text; see the
      [recording rules](docs/adr/README.md#recording-rules). If you work
      with an AI coding agent, the repo-bundled `adr` skill
      (`.agents/skills/adr/`) applies these rules automatically.
4. **Push.** The pre-push hook in [`.githooks/`](.githooks/) (see
   [Clone and install](#clone-and-install)) runs the install check, the Yarn
   constraints, lint, knip and the Vitest target check. Tests and builds run
   in CI.
5. **Open the pull request** against `main` and fill in the
   [template](.github/pull_request_template.md): the issue it closes
   (`Part of #` if it delivers only part), and for a `feat` or `fix` the
   release lines under **Ships in** whose users get the change.
6. **Give it a [Conventional Commits](#commit-messages) title.** PRs are
   squash-merged, so the title is the commit that lands on `main`.
7. **CI must pass** before review: the Build workflow (lint, the affected test
   targets with coverage, typecheck and builds) and the PR title check. The
   fitness report comments on what the change adds to or removes from the
   architecture findings; it doesn't block the merge.
8. Address review feedback by pushing additional commits to your branch — avoid
   force-pushing over published commits unless a maintainer asks.

## Commit Messages

We use [Conventional Commits](https://www.conventionalcommits.org/). The **PR
title** matters most: it becomes the squash commit on `main`, and
release-please reads it for the version bump and the changelog.
[`lint-pr-title.yml`](.github/workflows/lint-pr-title.yml) checks it; no local
hook checks branch commits.

Format: `<type>(<scope>): <subject>`

- **Subject:** imperative present tense, lowercase, no trailing period (`add`,
  not `added`/`adds`). Keep the header under ~72 characters.
- **Type:** a PR title uses `feat` (minor bump), `fix` (patch bump),
  `refactor`, `docs` or `chore`. `style`, `test`, `build`, `ci`, `perf` and
  `revert` are fine on branch commits; fold them into `chore` for the PR title.
- **Scope:** the affected workspace or feature, such as `modeler-core`,
  `bpmn-modeler`, `modeler-bridge`, `bpmn-webview`, `intellij-plugin`,
  `vscode-plugin` or `deps`. Omit it only for a change across the whole repo.
- **Breaking change:** mark it with `!` after the type or scope in the PR
  title. The release lines read only the title, so a `BREAKING CHANGE:` footer
  alone reaches no changelog.

```
feat(modeler-core): merge crossing edits of one element by property
fix(bpmn-webview): keep bpmn:Group transparent in dark mode
chore(eslint): fail on an empty arrow function in a port adapter
docs: rewrite READMEs for users, move package reference to the docs
```

## READMEs and Store Listings

Every README is written for one reader. A host's `README.md` (VS Code, IntelliJ,
desktop, Orca) and the root `README.md` are for its users: what it does, how to
start, what it leaves out, with screenshots. Everything a developer needs (layout,
build, tests, releases) goes into a `CONTRIBUTING.md` next to it, linked from the
README's **Contributing** section. The npm packages' READMEs are for the
developers who embed them, with the full reference on the documentation site
(`docs/embed/`). The libraries' and webviews' READMEs are for contributors.

The store pages take their text from these places:

- **Visual Studio Marketplace and Open VSX:** `apps/vscode-plugin/README.md`
  and its `package.json`, described below.
- **JetBrains Marketplace:** the `<description>` in
  `apps/intellij-plugin/src/main/resources/META-INF/plugin.xml`.
- **Orca's plugin directory:** `name`, `description` and `images` in
  `apps/orca-plugin/orca-plugin.json`, with the images in
  `apps/orca-plugin/images/`.

### Store images

The covers and screenshots of the store pages and READMEs are made with the
`product-shots` skill of the `miragon-brand` plugin
([Miragon/corporate-identity](https://github.com/Miragon/corporate-identity)),
from [`.miragon/product-shots.yaml`](.miragon/product-shots.yaml). That file
names the skill version the images were made with and, per store, the title,
claim, badge and the files to show. The demo files are in
`.miragon/product-shots/order-service/`, and
`.miragon/product-shots/bpmn-modeler-recipe.mjs` says what the VS Code gallery
shows: the properties panel, the token simulation, linting and a DMN decision
table.

| Product | Images in | Made |
|---|---|---|
| `bpmn-vscode` | `docs/public/shots/vscode/` | headless VS Code (`code serve-web`), on the Mac |
| `bpmn-intellij` | `docs/public/shots/intellij/` | IntelliJ IDEA Community in a Linux container |
| `bpmn-orca` | `apps/orca-plugin/images/` | Orca in a Linux container (Podman on the Mac) |

Build first (the VSIX for VS Code, the plugin ZIP with every platform for IntelliJ:
`compile:all` in `apps/modeler-bridge`, then `./gradlew buildPlugin -PbundleAllPlatforms`,
and `apps/orca-plugin/plugin/` for Orca), then
run the skill's `scripts/listing.mjs` from the repository root, as its
`references/listing.md` describes. `--check` checks the images against each
store's limits without taking new ones. When the skill is updated, make the
images again and raise `skillVersion`. The JetBrains Marketplace takes its images
in the plugin's **Media** section, uploaded by hand: the cover first, then the
gallery.

A VS Code Marketplace listing is composed from two sources inside the
extension's workspace (e.g. `apps/vscode-plugin/`):

1. **`README.md`** — rendered as the listing's main content. The
   workspace-local README is bundled into the VSIX by
   `webpack.config.js` via `CopyWebpackPlugin`. **Never** point this copy
   at the root `README.md` — the root file is a repo-level overview and
   does not belong on a product page.
2. **`package.json` fields** — listing metadata: `displayName`,
   `description`, `categories`, `keywords`, `icon`, `badges`, `repository`,
   `homepage`, `galleryBanner`.

To preview a listing locally before publishing:

```bash
corepack yarn build
cd dist/apps/vscode-plugin
npx @vscode/vsce package --no-dependencies --out preview.vsix
```

Open the `.vsix` (it is a zip): the `extension/README.md` inside is exactly
what the Marketplace will render. You can also run
`npx @vscode/vsce ls` from the same directory to list everything bundled.

When introducing a new publishable extension, follow the same pattern:
ship a workspace-local `README.md` and copy it (not the root one) into the
VSIX from that workspace's `webpack.config.js`.

## License

By contributing, you agree that your contributions will be licensed under the
[Apache License 2.0](LICENSE) that covers the project.
