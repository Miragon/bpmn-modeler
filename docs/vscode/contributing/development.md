# Contributor Guide

- [Prerequisites](#prerequisites)
- [Setup](#setup)
- [Coding agents](#coding-agents)
- [Project Structure](#project-structure)
- [Development Workflow](#development-workflow)
- [Testing & Linting](#testing--linting)
- [Code Style](#code-style)
- [Branching & Commits](#branching--commits)
- [CI/CD](#cicd)
- [Architecture Overview](#architecture-overview)

## Prerequisites

- **Node.js** 22, as pinned in `.nvmrc`
- **corepack on `PATH`** and enabled. `corepack --version` must resolve in the
  shell you run `yarn install` from — the build scripts invoke
  `corepack yarn …` directly. If it prints `command not found` (Volta and a
  few other version managers don't ship a `corepack` shim), install it first:
  ```bash
  npm install -g corepack@latest
  corepack enable
  ```
  Standard Node distributions already include `corepack`; `corepack enable` is
  enough.
- **VS Code**

The webview and docs `dev` scripts (standalone browser preview) use
[`portless`](https://www.npmjs.com/package/portless) to serve each app under a
stable, worktree-aware `https://<worktree>.<app>.localhost` URL — no port
numbers to remember or collide. portless is a pinned dev dependency installed
by `yarn install`, so no global install is required. Yarn only exposes a
workspace's own dependency binaries to its scripts, so every workspace with a
portless `dev` script declares portless itself. The slug is derived by
portless from the git worktree; never hand-build it.

Its HTTPS proxy daemon is a one-time per-machine step (needs `sudo` once):

```bash
npx portless service install
```

Each app keeps the split `dev` / `dev:app` scripts: `dev` is just the portless
entrypoint, and `dev:app` is the real Vite/VitePress command (which non-portless
users can run directly). `portless.json` names the app and points `dev` at
`dev:app` so it doesn't recurse.

## Setup

```bash
yarn install
```

## Coding agents

Claude Code and Codex share the same project instructions and skills:

| Client | Instructions | Skills |
|---|---|---|
| Codex | `AGENTS.md` | `.agents/skills/` |
| Claude Code 2.1.277 or later | `AGENTS.md` | `.claude/skills/`, a Git symlink to `.agents/skills/` |

Both clients read `AGENTS.md` directly. Claude Code reads nothing under
`.agents/`, which is why `.claude/skills/` links there. Edit `AGENTS.md` and
`.agents/skills/` to keep both clients in sync.
Invoke a skill with `/architecture` in Claude Code or
`$architecture` in Codex. The same convention applies to `adr`, `commit`,
`tdd` and the other repository skills.

Claude Code reads `AGENTS.md` only while no `CLAUDE.md`, `.claude/CLAUDE.md`
or `CLAUDE.local.md` exists in the checkout or above it. If you keep personal
instructions in a `CLAUDE.local.md`, set **Project instructions** to
`claude-md-and-agents-md` in `/config`, otherwise Claude Code stops loading
`AGENTS.md`. Run `/context` to see which instruction files a session loaded.

`.claude/settings.json` contains only Claude settings: it pre-approves the
existing Playwright plugin tools. Codex does not read this file.
Keep personal Claude overrides in `.claude/settings.local.json` (gitignored).
When updating an older checkout, move any local Claude overrides from the
former shared agent directory to `.claude/settings.local.json`; `.claude/`
is now a real directory with only its skills symlinked to the shared source.

### Browser tools

Browser testing uses [Microsoft's Playwright MCP server](https://github.com/microsoft/playwright-mcp).
Configure it once for each client you use. Reuse an existing Playwright
installation if it already exposes the browser tools; no duplicate server is
needed. The following user-scoped setup pins the server version and gives each
session an isolated browser profile for worktree use:

```bash
# Claude Code: stored in ~/.claude.json
claude mcp add --scope user playwright -- npx -y @playwright/mcp@0.0.80 --isolated

# Codex: stored in ~/.codex/config.toml
codex mcp add playwright -- npx -y @playwright/mcp@0.0.80 --isolated
```

The repo's Claude permission entries target the existing plugin's tool names;
they do not install a server or pre-approve a separately named `playwright`
server. Use each client's normal tool approval controls for that server.

For team-managed project configuration, Claude uses root `.mcp.json`, while
Codex uses `.codex/config.toml` in a trusted project. This repo documents the
user-scoped setup above and does not install MCP servers during `yarn install`.
See the [Claude MCP reference](https://code.claude.com/docs/en/mcp) and the
[Codex MCP reference](https://developers.openai.com/codex/mcp).

### Verify a new session

1. Restart the client after changing instructions or tool configuration. Ask
   it to summarize the repository instructions: it should identify the shared
   source, `corepack yarn`, the ADR rule, and the commit conventions.
2. Check that all twelve repository skills are available, including `architecture`,
   `commit`, and `bpmn-browser-testing`. Use `/skills` or `$` in Codex and the
   `/` menu in Claude Code. Merely checking the commit skill should not commit
   anything.
3. Run `claude mcp list` or `codex mcp list` and check Playwright's status in
   the session.
4. Start `corepack yarn workspace @miragon/bpmn-modeler-webview serve`, open
   the URL printed by Vite, and ask the agent to take a screenshot and inspect
   the palette with a browser snapshot. Follow any missing-browser installation
   guidance returned by the server.

Browser tool names and prefixes vary by client/plugin. The browser-testing
skill uses the tool schemas available in the session, including the exposed
Playwright-code tool for `page.mouse` interactions.

## Project Structure

This is a Yarn 4 workspace monorepo containing a single VS Code extension (Camunda
Modeler) and its supporting packages:

| Workspace              | Path                  | Description                           |
|------------------------|-----------------------|---------------------------------------|
| `vs-code-bpmn-modeler` | `apps/vscode-plugin` | VS Code extension host (Node/Webpack) |
| `@miragon/bpmn-modeler-webview` | `apps/bpmn-webview`   | BPMN editor UI (Vite/browser)         |
| `@miragon/dmn-modeler-webview`  | `apps/dmn-webview`    | DMN editor UI (Vite/browser)          |
| `@miragon/bpmn-modeler-shared` | `libs/shared`         | Shared message types and utilities    |
| `@miragon/bpmn-modeler-editor-chrome` | `libs/editor-chrome` | Editor page runtime (host channel, panel chrome) |

### Workspace dependencies

Every workspace declares its own runtime and build dependencies in its
own `package.json`. The root `package.json` only carries cross-cutting
tooling (oxlint, prettier, npm-run-all, typescript). This lets CI install
just the tree it needs via `yarn workspaces focus`:

```bash
# Modeler-only tree (no Theia, no native-keymap, no apt-step required)
yarn workspaces focus bpmn-modeler vs-code-bpmn-modeler @miragon/bpmn-modeler-webview \
  @miragon/dmn-modeler-webview @miragon/bpmn-modeler-deployment-webview @miragon/bpmn-modeler-add-ons-webview \
  @miragon/bpmn-modeler-shared @miragon/bpmn-modeler-editor-chrome @miragon/bpmn-modeler-append-menu \
  @miragon/bpmn-modeler-clipboard @miragon/bpmn-modeler-i18n \
  @miragon/bpmn-modeler-element-template-chooser

# Just the docs site
yarn workspaces focus bpmn-modeler docs

# Full repo (needed for the standalone Theia app)
yarn install
```

The standalone app (`apps/standalone`) pulls Theia + `native-keymap`,
whose `node-gyp` postinstall needs `libx11-dev libxkbfile-dev
libsecret-1-dev` on Linux — which is why only the full-install workflow
(`build.yml`) runs the apt-step.

## Development Workflow

### Build

```bash
# Build everything (libs → webviews + plugin in parallel)
yarn build

# Build only the shared libraries
yarn build:libs
```

### Watch mode

```bash
# Rebuild all workspaces on change (feeds the F5 Extension Host)
yarn watch
```

### Docs site

```bash
yarn docs:dev
```

Opens the VitePress docs site in your browser. The site is built on the Miragon docs kit, the npm
package `@miragon/docs-starter`.

### Run the extension in VS Code

1. Open the repository root in VS Code.
2. Run `yarn watch` to start watch mode.
3. Open the **Run and Debug** panel and select **"Run vscode-plugin"**.
4. Press **F5** to launch the Extension Development Host.

To reload the extension host after a change, press **Cmd+R** (macOS) or **Ctrl+R** (
Windows/Linux).

### Target a single workspace

```bash
yarn workspace vs-code-bpmn-modeler build
yarn workspace @miragon/bpmn-modeler-webview build
```

### Preview the BPMN webview in a plain browser

The BPMN webview can run standalone against a mocked VS Code host. This avoids
reloading the Extension Development Host while iterating on webview UI.

```bash
yarn dev:bpmn-webview
```

This launches a Vite dev server via [`portless`](#prerequisites); the URL is
printed to stdout when the server starts.

URL query parameters select what the mock serves. `?mode=` picks the
document, a diff pane or a merge pane: `PREVIEW_MODES` in
`apps/bpmn-webview/src/adapter/out/browserPreview/previewMode.ts` lists the
modes and what each serves, and the browser console prints their URLs at
startup. `?plugins` loads the sample plugins of
`apps/bpmn-webview/src/__fixtures__/mock-plugins.ts` (`?plugins=broken` adds
one that throws), and `&mergeXml=accept` or `&mergeXml=refuse` starts a merge
pane with Merge XML offered (`__fixtures__/mock-merge.ts`).

The diff and merge modes serve two fixture XMLs
(`apps/bpmn-webview/src/__fixtures__/mock-diff.ts`), and the diff modes run
`bpmn-js-differ` on them, so highlights reflect the real differ's output. The
preview host is gated on `NODE_ENV === "development"` and dropped from the
production webview bundle.

## Testing & Linting

```bash
# Run all tests
yarn test

# Run a single test file
yarn test libs/modeler-core/src/kernel/domain/BpmnDocument.spec.ts

# Run every workspace with its coverage thresholds, as CI does
yarn test:coverage

# Type-check one workspace, specs included, as CI does
yarn workspace @miragon/bpmn-modeler-webview typecheck

# Lint
yarn lint
```

CI runs one test job per affected workspace, each failing below the
thresholds in its `vitest.config.ts` or on a type error, specs included (Vitest
itself does not type-check). A new Vitest workspace must be added to
`.github/vitest-targets.json` with a `typecheck` script that covers its specs;
the lint job fails otherwise. On a PR, each leg shows its coverage report in
the job summary of the run.

### VS Code smoke test

`test:vscode` checks the packaged extension in a real desktop VS Code
(`apps/vscode-plugin/test/smoke/`). It is not part of `yarn test`: its Vitest
config is `vitest.smoke.config.ts`, which neither the root multi-project run
nor the workspace's coverage-gated `test` picks up.

**One suite per feature.** Each `<suite>.smoke.test.ts` file is a suite with
its own VS Code window, profile and workspace:

| Suite | Covers |
| --- | --- |
| `bpmn-editor` | Open, direct editing, save, the editor's own undo (after an own edit, an outside change, with the focus in the Problems view, a tab switch, a Deploy view field's own undo, an outside change to a hidden tab, Reload Modeler, a save, and from the palette), fit, modes, the FEEL editor, Copy Diagram as SVG, template icons under the CSP and in View mode |
| `themes` | The BPMN editor, the element template editor and the Add-ons view in Default Light+, Dark+ and High Contrast |
| `element-ids` | Generate IDs from Names with its review panel, and its undo |
| `bpmn-diff` | Compare Selected (BPMN), template icons in both panes, the element XML diff, a Source Control diff |
| `dmn` | The DMN editor and Compare Selected (DMN) down to a decision table |
| `form` | The form editor, its engine platform and version, the input values tab a reload restored |
| `element-templates` | New Element Template, the builder, the template chooser, schema trust, the editor offered on a template's JSON |
| `linked-form-preview` | The preview of a user task's linked form in the BPMN editor |
| `add-ons` | A workspace bpmn-js plugin from its notice to Allow and Revoke, Review Add-ons, the view's fonts |
| `allowance-playground` | The checklist of `resources/allowance-playground/README.md`, one window per row on one profile |
| `merge-view` | The BPMN merge view of a merge, a rebase, a cherry-pick and a stash pop: marks, picks, the build and Git's continue |
| `hidden-diagram` | A diagram behind its script tab: typing reaches the `.bpmn`, an outside change and the typing after it are both kept, a large diagram's page is parked and boots with every edit once shown, a save while it is parked, twenty outside changes and an edit after them, Format Document in the script tab leaving the diagram's layout alone, a deploy to a stub engine and closing the diagram with Save |

**How a run works.**

1. Once per run, `support/globalSetup.ts` packs `dist/apps/vscode-plugin` with
   `vsce package --yarn --no-dependencies` as the publish workflow does, and
   unpacks the VSIX into a temporary folder outside the repository. No
   `node_modules` sits next to the bundle there, so a module webpack did not
   bundle fails the activation as it would for a user. Run `yarn build` first.
   It downloads VS Code with `@vscode/test-electron`: the newest stable release
   that satisfies `engines.vscode`, or `VSCODE_SMOKE_VERSION`. The
   `engines.vscode` floor itself stays covered by the Extension-Host test.
2. `smokeSuite()` (`support/smokeSuite.ts`) starts the suite's window with
   Playwright's Electron driver on a throwaway profile, with the unpacked
   extension as `--extensionDevelopmentPath`. Before every test it brings the
   window back to its start (no editor, picker, panel or notice, the start
   theme) and restores the workspace's files, so a test opens what it needs and
   depends on no test before it. `freshProfile` starts every test on an empty
   profile, for a suite that changes what the extension stores for the user.
   `git` starts the window with Git enabled, for a suite whose workspace holds
   repositories: Git scans the workspace's folders for them only as it starts.
3. A second development extension, the driver in `support/driver/`, acts on
   the window through the VS Code API when the test asks it to: run a command
   by its id, change a setting, close tabs, report the window's state and the
   files Git lists as unmerged (`session.executeCommand`, `openFile`,
   `setSetting`, `unmergedFiles`). Test plumbing goes
   through it: opening a file, closing editors, changing a setting, focusing a
   view. It needs neither the keyboard nor the focus. The driver runs a fixed
   set of operations, never code it is sent; add an operation to
   `extension.cjs` and `vscodeDriver.ts` when plumbing needs one. What is under
   test still runs as a user runs it: a command of the extension from the
   palette (`runCommand`, so its title and `when` clause count), a menu entry
   from its menu, a shortcut by its keys.
4. A failed test leaves `failure-<test>.png` and `failure-<test>.focus.json`
   (whether the window and which document held the keyboard), and the next test
   gets a new window. A stuck window fails one test, not the rest of the file.
   The suite fails any test during which a webview reported a Content Security
   Policy violation.

**Conventions for a test.**

- `expect.poll` waits up to 30 s, as Playwright does for an element; give no
  timeout unless a step needs another one.
- Wait for what the user sees before acting on it. The status bar follows the
  host's document, the webview imports a change a moment later.
- A click on a webview page or a tree that has just rendered can be lost.
  Repeat it until its effect shows, as `clickUntilReported` in the add-ons
  suite does.
- Select a field's text with `selectText()`, not Ctrl/Cmd+A. In a webview that
  shortcut is a VS Code command, which selects a moment later and takes the
  first typed characters with it.
- Leave a webview only once it has loaded. VS Code serves at most 32 resource
  loads at a time for all webviews of one view type, and a webview closed
  while it loads keeps its loads' slots for 30 s
  ([#2535](https://github.com/Miragon/bpmn-modeler/issues/2535)). The BPMN
  bundle keeps one merge view below that; webviews closed one after another
  while they load still reach it, and the next one stays blank. The reset
  between tests waits for this itself; before a tab switch or a reload inside
  a test, wait for what the tab shows or call `session.webviewsLoaded()`.
- Look a webview up again after a tab switch (`editorWebview`): the visible
  frame changes. A BPMN tab keeps its page behind another tab (its hidden frame
  is `vscode.hiddenWebview()`); a DMN or Form tab gets a new one when it comes
  back.
- Click nothing in the window's lower right corner, where a notice can cover
  it.
- The extension starts with the window when the workspace holds a `.bpmn`
  file or a `.json` file under an `element-templates` folder, and otherwise
  with its first editor, view or command. A test of something it contributes
  to a VS Code menu in a workspace without either opens a file of the
  extension first.
- A test leaves a repository of the workspace as it found it: the window's Git
  watches it, and the next test expects it in the same state. To stage or
  commit, copy the repository (the merge-view suite continues a merge that
  way).
- A new suite file is listed in `.github/vscode-smoke-suites.json` with the
  paths that select it; a repo check fails otherwise.

The results go to `test-results/vscode-smoke/<suite>/` (git-ignored, emptied
by the suite on every run): its screenshots, and for a failed test the files
above and VS Code's logs in `vscode-logs/`. The playground suite adds a
screenshot and the window's **bpmn.modeler** output channel lines per row and
`playground.txt`; its file header names the rows it covers.

Run it in a container locally, where no VS Code window opens and nothing takes
the focus:

```bash
corepack yarn workspace vs-code-bpmn-modeler test:vscode:docker
VSCODE_SMOKE_FILTER=merge-view corepack yarn workspace vs-code-bpmn-modeler test:vscode:docker
VSCODE_SMOKE_FILTER="bpmn-diff dmn" corepack yarn workspace vs-code-bpmn-modeler test:vscode:docker
VSCODE_SMOKE_VERSION=1.96.0 corepack yarn workspace vs-code-bpmn-modeler test:vscode:docker
CONTAINER_ENGINE=docker corepack yarn workspace vs-code-bpmn-modeler test:vscode:docker
```

`VSCODE_SMOKE_FILTER` narrows a container run to the suites whose file path
contains one of its words (`form` also matches `linked-form-preview`; name the
file, `form.smoke`, for the one). Without it every suite runs.

The script uses `CONTAINER_ENGINE`, else Podman when it is on `PATH`, else
Docker. A shell alias such as `docker=podman` does not reach the script. On
macOS, start the Podman machine first (`podman machine start`). Once per
`apps/vscode-plugin/test/smoke/Containerfile` it builds the image
`localhost/bpmn-modeler-vscode-smoke:<recipe hash>`: Node 22 on Debian bookworm
with Xvfb, Electron's libraries and the native-module toolchain. Each
run mounts the repository read-only and copies the files Git sees into the
container, uncommitted changes included, without ignored files such as
`node_modules`, `dist` and `.git`. There it runs `yarn install --immutable`,
`yarn build` and the test under `xvfb-run`, then copies `test-results/vscode-smoke/`
back. The host's `node_modules` and `dist` stay as they are. VS Code's download
and Yarn's cache live in the volumes `bpmn-modeler-vscode-smoke-vscode` and
`bpmn-modeler-vscode-smoke-yarn`. The image is built for the host's
architecture, arm64 on Apple silicon, x64 elsewhere. With the image and both
volumes warm, a run of every suite takes about five minutes on an Apple silicon
Mac: about 45 s install, 30 s build, 110 s for the playground suite, 45 s for
the merge view and 80 s for the other nine. The first run also builds the image
and downloads VS Code, a few minutes more.

On the host, the same test opens VS Code windows, which take the focus on
macOS. On Linux, run it under an X server:

```bash
corepack yarn build
corepack yarn workspace vs-code-bpmn-modeler test:vscode
corepack yarn workspace vs-code-bpmn-modeler test:vscode bpmn-editor       # one suite
xvfb-run -a corepack yarn workspace vs-code-bpmn-modeler test:vscode       # Linux
```

VS Code is cached in `~/.cache/bpmn-modeler-vscode-smoke` (`~/Library/Caches/…`
on macOS). Let the first download finish before starting a second run.

In CI, `.github/workflows/vscode-smoke.yml` runs it on `ubuntu-latest` under
`xvfb-run -a`. It is not a required check.

- **A pull request** runs the suites its changed files select.
  `.github/vscode-smoke-suites.json` holds the rules: a file selects the suites
  of the first rule it matches, plus the `baseline` suite, which proves that
  the packaged extension still activates. A file no rule knows selects every
  suite, so a new folder is covered until a rule narrows it. `ignore` lists
  what never reaches the packaged extension (Markdown, specs, spec fixtures).
  A changed suite file selects itself.
- **Main** runs every suite on a push that touches the workflow's paths, so a
  test that landed meets the smoke there.
- **The weekly run** and a manual run (Actions → VS Code smoke → Run workflow,
  optionally with a VS Code version and a list of suites) run every suite
  against the newest stable VS Code.

`.github/scripts/vscode-smoke-plan.mjs` spreads the chosen suites over at most
three jobs by their `seconds` in the registry, because every job pays its own
install and build: a few short suites share one job. Each job uploads
`test-results/vscode-smoke/` as `vscode-smoke-results-<job>` (7 days). The
`vscode-smoke` job is the run's one result.

In CI a failed test runs once more, in a new window. A test that passes only on
its retry is not silent: the run's log, a warning on the pull request and the
job summary name it as flaky. The playground suite does not retry, because a
row's second attempt would start from the allowances its first one stored.

### Crossing simulation

The crossing simulation measures what live sync does to a person's edits
while peers write the same file: a seeded schedule of renames, moves,
appends, documentation, bend points, replaced task types and removes, the
local edits made through bpmn-js in the real BPMN webview, the peers' as
text into an emulated extension host. Each run fails on the collaboration
epic's Stage A criteria: no silent loss, no lost edit of another element, no
peer change reverted, every edit in its own element, the canvas showing the
document, no editor error, and undo reverting only the page's own edits. Loss
counts and the undo figures (imports per minute that cleared the undo
history, the undo steps held at each edit) are reported, not asserted.

Page, host and peers share one browser thread. `loopDelayMs` says how late a
run played its edits and `peerWritesCrossed` how many peer writes each merged
or dropped page write crossed. Where the p90 of that delay is over 500 ms, as
on the 2000-node model, `acceptLatency` and `receiptToImportDoneMs` read "not
measurable", as they would measure the simulation: read latency from the
500-node model.

Four deterministic parts run in every `yarn test` and PR. The real-time part
is skipped unless `VITE_PEER_SIM=1`; run it on an otherwise idle machine:

```bash
VITE_PEER_SIM=1 VITE_PEER_SIM_ONLY='^small-n4-P3s-ours-clustered$' VITE_PEER_SIM_SEEDS=1 \
  corepack yarn workspace @miragon/bpmn-modeler-webview test:crossing
```

`VITE_PEER_SIM_ONLY` picks configurations by name (`<model>-n<people>-P<seconds
between a peer's writes>s-<serializer>`, `-clustered` where people work near
each other), `VITE_PEER_SIM_SEEDS` takes a list or a range (`0-30`), and
`VITE_PEER_SIM_OUT=<folder>` writes each run's result as JSON under
`apps/bpmn-webview`. Each run also logs one `PEER_SIM_RESULT` line. One 60 s
run takes about 70 s; the full list of variables is in the header of
`apps/bpmn-webview/src/composition/peerChangeCrossingSim.browser.spec.ts`.

The route of a flow both sides re-drew after a move is held to one bpmn-js
playing both edits by `derivedRouteOracle.browser.spec.ts`, in every PR run
of the webview's browser specs. `VITE_ROUTE_ORACLE_FUZZ=1000` and
`VITE_ROUTE_ORACLE_SEED=<seed>` widen its fuzz; each model logs a
`ROUTE_ORACLE_SUMMARY` line. The timed and stepped runs hold each route a
merge derived to the same play: a bend counts as kept (`derived` in the
result) where the route is the play's and still holds the bend, which
bpmn-js may drop. Otherwise a local bend is a silent loss;
`mergedWrites.routesOffPlay` names the flow and `bendsDropped` the bend.

Every label a merge writes is judged against one bpmn-js that makes both
edits: displaced where its centre or top lies more than 1 px from where that
bpmn-js lays it, resized where only its size differs, unmatched or missing
where only one of the two holds it, far where it lies more than 20 px from its
element and neither side had it so. The counts are reported, not asserted.
`VITE_PEER_SIM_ONLY='^pairs$'` runs the timing-free pairs of edits instead, on
the models `VITE_PEER_SIM_PAIR_MODELS` names (`small,gateway,lanes,unnamed`;
`small` by default). A seeded fuzz of crossing edits runs the same judge on a
pool with lanes, labels, a gateway and a sub-process, plays every delete
against each edit of what it removes, and plays every pair of property edits
of one element (implementations, decisions, callees and forms with their
version bindings, a script, event definitions) through the element merge. The pairs and the fuzz fail where the
element merge (where the line merge refused the same lines) writes a label
off that play, where a property of an element both sides changed is lost or
mixed without a notice, or where a delete against a change of one element is
written:

```bash
VITE_CROSSING_FUZZ=1 VITE_CROSSING_FUZZ_SEEDS=1-3 \
  corepack yarn workspace @miragon/bpmn-modeler-webview test:crossing
```

The **Crossing simulation** workflow (`.github/workflows/crossing-sim.yml`,
not a required check) runs the clustered small and 500-node configurations
on seeds 1-3, the pairs on the four pair models and the fuzz on seeds 1-3
every night, and the uniform baseline of the small, 500-node and 2000-node
models on seeds 0-30 every Monday, one runner per leg. Its job summary has one
row per configuration, with the loop delay, the peer writes crossed and the
accept latency, then the criteria each failed run missed, then the
labels against bpmn-js per pairs model and strategy and per fuzz seed, then
the element merge's lines (D, S and different elements per pairs model, its
writes, labels and properties per fuzz seed, for the deletes and for the
property edits); the result
files are uploaded as an artifact. Start it by hand
from the Actions tab with your own `only`, `seeds` and `duration-ms`. To
look into a red run, replay its configuration and seed locally with the
command above.

### Real-chain soak with designIQ

`soak:real-chain` checks live sync with designIQ end to end: our packaged
extension and designIQ's extension in one real VS Code, designIQ's Live Host,
and a scripted peer that writes into the same room. It runs locally, on x64 and
arm64, never in CI and not in `yarn test`.

```bash
corepack yarn workspace vs-code-bpmn-modeler soak:real-chain \
  --designiq ../design-iq --designiq-node ~/.nvm/versions/node/v24.21.0/bin/node \
  --state main --state main+531+532 --scenarios all
corepack yarn workspace vs-code-bpmn-modeler soak:real-chain --help
```

**The designIQ state is an input.** `--designiq` is a designIQ checkout;
`--state` says which code to test and repeats for a side-by-side run. `.`
(the default) is the checkout as it is. `<ref>+<pr>+<branch>…` fetches the ref
from `--remote` (default `origin`) and merges the pull requests or branches
into it in a throwaway worktree under the system's temp folder, with signing
off. Nothing is pushed, and the checkout's branches stay as they are. A merge
conflict stops the run with exit code 3. The run needs Docker or podman
(`CONTAINER_ENGINE` picks one). designIQ needs Node 23.6 or newer:
`--designiq-node` or `SOAK_DESIGNIQ_NODE` names it, else the Node that runs
the command is used.

**The model is an input too.** `--fixture order` (the default) is the 4-shape
`test/soak/fixtures/processes/order.bpmn`. `--fixture large-500` generates the
500-node model of `scripts/perf/` (305 KiB, over designIQ's 192 KiB of
design-iq#522) and writes it as our editor does, so our first edit changes
only the lines it means to. Our editor opens it fitted at about 5 %; the
soak zooms to 74 % with the view island's buttons and drags the canvas until
the four tasks of the top-left corner the scenarios act on are shown.

**How a run works.**

1. Per state, on the host: designIQ's install and `package` build the VSIX,
   esbuild bundles the peer (`test/soak/peer/peer.mjs`) against that state's
   live client, and the Live Host starts with `LIVE_AUTH=none` on a port free
   on IPv4 and IPv6, over a fresh copy of `test/soak/fixtures/`.
2. One container of the smoke image (`test/smoke/containerImage.mjs`) builds
   our repository, packs our extension and starts VS Code under Xvfb, one
   window per state, with designIQ's extension and the recorder extension
   (`test/soak/recorder/`) beside ours. The container reaches the Live Host
   through `host.docker.internal` (podman: `host.containers.internal`), and a
   relay makes it `localhost` to VS Code. The peer gets a relay of its own,
   which can hold its connection; the peer syncing through it is the readiness
   check. The image is built for the machine's own
   architecture, so x64 and arm64 need no option.
3. A detector check causes one refused edit, one notice and one "File Modified
   Since" on a scratch file. A detector that misses its own event is printed
   as blind, and the criteria it feeds as not measured.
4. Each try starts from a clean chain: the document equals the room, no tab is
   dirty, and the canvas shows the diagram. The fixture goes back into the room
   at the start of each scenario, before each `undo-after-peer` try, and after
   an unclean start or a try that failed in the harness; otherwise a try starts
   from the room the previous one left. A try acts with the real mouse and
   keyboard, waits until the chain is quiet, and reads the room, the document,
   the tab, the canvas, the notices and the logs. Then one drag of an element
   no scenario moves follows: one that never reaches the room counts as a
   wedge. One that cannot be made (no hit box, something covers the element)
   leaves the try's wedge unprobed. designIQ saves after that drag, outside
   the try's window, so the try reads the renderer log, the document and the
   tab once more: a "File Modified Since" or a dirty tab there counts for
   criterion 7. The summary names why a try started unclean and a save that
   failed since the previous try; a dirty document or tab at the start counts
   for criterion 7 too. A try during which the peer lost its connection to the
   Live Host counts as a harness error.

| Scenario | Does |
| --- | --- |
| `race-band` | Drags a task while the peer renames another, aimed at our write: the refused-pull band of design-iq#521 |
| `drag-across-peer` | Holds a drag while the peer's change is drawn, then drops it; a drop that lands only part of the delta, further or the other way, or off its axis, is a lost edit |
| `label-typing` | Types a label while the peer's change is drawn |
| `panel-typing` | Types in the properties panel; the peer's change is aimed to be drawn inside the panel's 600 ms debounce |
| `panel-list-item-typing` | Types into the name field of our task's first input parameter, inside its list item; the peer renames another task 100 ms after the last key. Then two more keys, a second rename and Backspace |
| `peer-empties` | The peer empties the room, we pan our task clear of the read-only banner and drag it, then the peer restores the room. A drag that reaches the room or is refused without a notice is a finding |
| `undo-after-peer` | A drag, then the peer's change, then Ctrl+Z; then a drag of ours on top and Ctrl+Z again |
| `save` | The peer writes a non-ASCII name whose length changes the file's byte size, we drag and save |
| `same-element-peer-first` | Renames the task the peer renames, one line neither side can merge. A primer change of another task holds the page's import, the peer's rename reaches VS Code, then Enter: the host drops our rename, a forced lost edit |
| `same-element-ours-first` | The same renames, ours first. Even tries hold the peer's relay, so it renames blind while ours reaches the room; odd tries fire the peer's rename at a delay from Enter that a staircase moves toward VS Code's refusal band |
| `wide-edit` | Deletes two unconnected elements with one key while the peer's rename of one of them and of the other's neighbour has reached VS Code: the host tries the edit in parts, keeps one deletion and drops the other with a notice. On `order` no wedge is probed, as the follow-up drag's element is deleted |

On a fixture over 192 KiB designIQ `main` also fails the save after a plain
drag, so the soak does not tell which mechanism of design-iq#522 failed a
save; the summary says so.

**The peer's shown time.** Every scenario that waits for the peer's change
times it from the peer client's write to the change drawn on our canvas: our
page stamps the mutation that draws the label and the next frame after it,
and the offset between the page's clock and the runner's is measured by round
trips before each try. A change not drawn within 3 s counts as not shown and
ranks above every shown one, so the p95 can read "above 3 s". The summary
prints how far the page's clock could be off (half the shortest round trip).
`panel-typing` aims its write from the time it measured between our last key
and the drawing, and calls a try a crossing when the page painted the peer's
change while our whole typed value waited in the debounce and not yet on the
canvas. The summary splits the crossings by what the field showed in that
painted frame: our value, or another one, such as the old name for the frame
before the editor puts our input back; tries.jsonl keeps that value. The panel
is read at the paint, not at the mutation: the mutation can fire mid-import,
before the selection is back, while the panel shows the process. A typed value
that never reaches the room is a lost edit, whatever the field showed.

**A field in a list item.** `panel-list-item-typing` plays criterion 6 for a
field the panel keeps inside a collapsible list item, a C7 input parameter's
name. The fixture has no input parameter, so the first try starts with the
peer adding one to our task, inside that try's window; after a Backspace
deleted the task, the peer writes the fixture back with it. The other
scenarios keep their fixture as it is. A try counts as a finding when the
text of either key run was not in the room once the chain settled, when the
list item was collapsed or the field had lost the focus once the chain
settled after a peer's change, when Backspace deleted the task, or when it
did not edit the field. The focus finding names where the focus went: the
body, where a Backspace does nothing, the canvas, where it deletes the task,
the panel outside the field, or elsewhere. A try whose first keys never
reached the field counts as not made and has no list item finding; once they
did, a room that does not end with every key of the try is a lost edit. Only
the first peer's change enters the shown-time statistics; the second one not
drawn is a finding. The field is read once the chain settled, not at the
paint, and a C8 input mapping, a header, an extension property or a FEEL
field is not played. Run it alone with:

```bash
corepack yarn workspace vs-code-bpmn-modeler soak:real-chain \
  --designiq ../design-iq --scenarios panel-list-item-typing --tries 10
```

An outside change clears the editor's own undo stack, so the first Ctrl+Z of
`undo-after-peer` should take back nothing and show the hint "Undo history was
reset by a change made outside this editor.": the hint shows that key reached
the editor. The second Ctrl+Z must undo our own drag and keep the peer's
change. A try shows that Ctrl+Z kept the peer's change only when both keys
show they arrived; a try in which a key showed nothing, or in which our drag
was not in the room before a key that showed no hint, leaves criterion 4 "not
measured".

**The same element.** Each same-element try records which name won in the
room, in the document and on our canvas, and whether a notice named the
element, and only it. Criterion 3 is met when the peer won in every view and
the user was told, in every crossing of both orders, 100 per order. A forced
loss times its notice from the drop's log line and from Enter; the log line
carries the extension host's clock and the toast the workbench's, each put on
the runner's clock by round trips before the try. Criterion 1 fails on a loss
without a notice, a notice that names nothing or names elements not edited,
and a notice p95 above 1200 ms. That threshold is a proposal: the core alone
waits 1 s before it shows the notice. It needs 100 timed losses.

`race-band` aims the peer's write at our write and corrects the aim from the
offset it measured. Only a try in which designIQ refused a pull says anything
about the band; `--until-band-hits <n> --max-tries <m>` goes on until n such
tries or m tries in all. Criterion 4 needs 100 band hits.

**The summary.** Per state it names the designIQ commit, its base and the
merged pull requests, designIQ's extension version, our commit and version and
the VS Code version. Per scenario it counts edits lost (with a notice, or
silently: in our log only or not even there), peer changes reverted, wedges,
blank canvases, stuck overlays, "File Modified Since", tabs left dirty and the
notices shown, the peer's shown time (median and p95), the panel crossings,
how the held drags dropped, the same element's crossings, winners and
notices, how long the merges of crossing edits took and how they ended, and
why texts were imported in full, then the verdict on criteria 1, 3, 4, 5 and 7 of the epic. What a run
could not see is printed as "not measured", never as 0; a try that failed in
the harness keeps every criterion from reading "met". The merge times
and import reasons come from two info lines of ours, which any session writes
to the **bpmn.modeler** output channel (IntelliJ: `idea.log`), so a user's log
can be read the same way:

```text
order.bpmn: crossing merge took 45.2 ms (attempts 1, units tried 0, gate runs 1, document 312691 characters): merged
The document's text was imported in full: <reason>
```

With two states a side-by-side table follows. Everything lands in
`test-results/real-chain-soak/<run>/`: `summary.txt`, `summary.json`, each
try as a line of `tries.jsonl` (texts over 64 KiB keep only their size,
except in the first three notable tries of each scenario), a screenshot of
each notable try, the Live
Host's log and VS Code's logs. The run removes its container, Live Hosts and
worktrees on exit and on Ctrl+C (`--keep` keeps the worktrees); a later run
removes what a crashed one left. Exit codes: 0 done, 1 harness failure,
2 usage, 3 merge conflict. A finding is in the summary, not in the exit code.

## Performance harness

Large models are generated on demand rather than committed. Everything lives
in `scripts/perf/`; the real-chain soak's `--fixture large-500` generates its
model there too.

### Generate a large model

```bash
yarn perf:gen-model 100 50 > large-5000.bpmn   # rows × perRow flow nodes
```

This produces a flat Camunda 7 process of laid-out chains that mix user tasks,
`asyncAfter` service tasks and gateways. The presets are 500 (`10 50`), 2,000
(`40 50`) and 5,000 (`100 50`) nodes. `largeBpmnModel.mjs` exports the same
generator for scripts and specs, together with counts such as the expected
number of transaction boundaries.

### Benchmark the production webview

```bash
yarn build:libs && yarn build:bpmn-webview
yarn perf:webview                                  # full matrix, 5 runs per cell
yarn perf:webview --sizes 5000 --lint in-page --locales de --runs 3
yarn perf:webview --json results.json              # also write raw samples
```

The bench serves the production bundle from
`dist/webview-staging/bpmn-webview/` and opens it in headless Chromium. It uses
its own host shim, because the dev `PreviewHost` is compiled out of production
builds. Like the real host, it answers each request asynchronously and sends
`LanguageQuery` right after the settings. The file reply (carrying the initial
locale) waits for the model fetch, so the settings, panel-state, template and
lint replies overtake it. The webview holds the replies that act on the diagram
until its initial import has completed.

- **Lint `off`**: the host replies with `BpmnLintDisabledQuery`.
- **Lint `in-page`**: the host replies with a payload-free
  `BpmnlintInPageQuery`, the zero-config VS Code default.

For every cell it prints a Markdown table (median and min–max) with these
columns:

- **Open: busy until**: the time from navigation start to the end of the last
  long task, once the main thread has been quiet for 7 s. The window is longer
  than the longest lint deferral, so a debounced lint pass after the last edit
  is still measured. Deferral time counts towards the metric.
- **Open: longest task**: the longest single main-thread block while opening.
- **Edit burst**: the same two metrics after five real mouse drags on the
  canvas. The canvas is first zoomed in so that the drags hit their elements.

The numbers are a lower bound. They include no host IPC, no JCEF and no
extension-host work, so compare runs only on the same machine. If the webview
never clears its busy state, the run fails and lists the host messages the
shim left unanswered. This usually means the protocol changed and the shim in
`bench-webview.mjs` needs updating.

### Benchmark individual lint rules

```bash
yarn perf:lint                                     # no-overlapping-elements, no-bpmndi
yarn perf:lint --rules label-required --sizes 5000 --runs 10
yarn perf:lint --json results.json                 # also write raw samples
```

The bench runs in Node, without a browser or a build. It parses each preset
model once, then times a single-rule `Linter` pass per run. It prints one
Markdown row per rule, with the median and min–max per model size, plus the
CPU, the core count and the Node version.

Rules resolve through bpmnlint's `NodeResolver`, so `--rules` accepts
bpmnlint's built-in rule names only. Plugin rules such as those in
`@miragon/bpmnlint-plugin-rules` need a different resolver: raw Node cannot
import that ESM bundle because of its extensionless imports.

### Counter spec

`packages/bpmn-modeler/src/largeModelCounters.browser.spec.ts` runs in CI as
part of the Chromium browser project. It opens a generated 2k-node model
through `createModeler`, following the package's in-page lint path, the
webview's external → `startInPageLinting` handback path, and an external path
with host-pushed results.

For open, re-import, an unchanged relint and a five-edit burst, it pins these
counters:

- imports
- full lint rule runs
- transaction-boundary overlays that were added and that are present
- lint overlays that were added and removed

The pinned values record the current behaviour, not targets. A change that
removes redundant work updates the matching value in the same PR, so the
improvement shows up in the diff and a regression fails CI.

## Code Style

| Tool             | Configuration       | Key rules                                           |
|------------------|---------------------|-----------------------------------------------------|
| **EditorConfig** | `.editorconfig`     | 4-space indent, LF line endings, max 89 chars       |
| **Prettier**     | `.prettierrc`       | Double quotes, trailing commas, arrow parens always |
| **Oxlint**       | `.oxlintrc.json`    | Type-aware; exceptions go into the config           |

Prettier and Oxlint are enforced by the lint step in CI. A disable comment fails the
repo checks: an exception is an override in `.oxlintrc.json` with its reason, and a new
rule or exception gets a case in `tools/repo-checks/src/__fixtures__/lintRuleCases.ts`
(why: [Linting](https://github.com/Miragon/bpmn-modeler/blob/main/docs/adr/linting.md)).

## Branching & Commits

### Branching model

```mermaid
gitGraph
    commit
    branch feat/feature2
    checkout feat/feature2
    commit
    checkout main
    branch feat/feature1
    checkout feat/feature1
    commit
    commit
    checkout feat/feature2
    commit
    commit
    checkout main
    merge feat/feature1
    checkout feat/feature2
    merge main
    commit
    checkout main
    merge feat/feature2
```

### Commit messages

Commits and PR titles follow Conventional Commits. PRs are squash-merged, so
the PR title is the commit on `main` that release-please reads. Types, scopes
and the breaking-change marker are in
[CONTRIBUTING.md: Commit Messages](https://github.com/Miragon/bpmn-modeler/blob/main/CONTRIBUTING.md#commit-messages).

## CI/CD

| Workflow            | Trigger                                                  | Purpose                                                                       |
|---------------------|----------------------------------------------------------|-------------------------------------------------------------------------------|
| **Build**           | every push / PR                                          | lint → test → build, full install (apt-step for Theia native modules); when the bridge changes, the rule package gate smoke under the Bun pinned in `apps/modeler-bridge/.bun-version` |
| **VS Code smoke**   | PR touching the extension or what it bundles, weekly, manual | packaged extension in a real VS Code (not a required check)             |
| **Crossing simulation** | nightly, weekly, manual, PR touching it              | the real-time crossing simulation of live sync (not a required check)        |
| **PR Labeler**      | PR opened / updated                                      | auto-labels PRs by changed workspace                                          |
| **Lint PR Title**   | PR opened / edited / updated                             | the PR title is a Conventional Commit                                         |
| **Fitness report**  | every PR                                                 | comments the architecture findings the change adds or removes (not a required check) |
| **release-please**  | push to `main`                                           | keeps the combined Release PR; merging it fans out to the `publish-*` workflows |
| **Deploy Docs**     | push to `main` / PR touching `docs/**`, manual           | Miragon docs-kit check + VitePress build; deploys to GitHub Pages from `main` |

The release lines publish through the `publish-*` workflows. See
[Release process](./release-process) for the operational guide and the
pipeline flow diagram.

## Architecture Overview

The extension is organised **by feature** with plain constructor wiring — no DI
framework. Domain logic, services and the editor-session core
(`EditorSessionStore`, `WebviewMessageRouter`, `EditorSessionLifecycle`) live in
`@miragon/bpmn-modeler-core`; a feature folder here keeps only its VS Code
role folders: `adapter/in/` (commands, providers, webview handlers) and
`adapter/out/` (`VsCode*` port adapters), and a feature reaches another only
through `shared/`.

```
apps/vscode-plugin/src/
  main.ts          # Activation: build shared deps, then call each feature's register()
  composition/     # One register(context, deps) per feature — the wiring root
  shared/          # Cross-feature domain/, port/, adapter/in/ and adapter/out/: VsCode* port adapters, webview HTML, …
  modeler/
    editor-session/  # adapter/in/: generic ModelerEditorController (runs the core EditorSessionLifecycle)
    bpmn/ form/      # adapter/in/ adapter/out/
  deployment/ diff/ scriptTask/ templateMarketplace/        # adapter/in/ adapter/out/
```

The role-folder rules are enforced in CI by
`tools/repo-checks/src/architecture.spec.ts`, and the context isolation by
`apps/vscode-plugin/src/architecture.spec.ts`. See the
[Architecture overview](./architecture-overview) for the full model.

Key design decisions:

- **Echo prevention**: each open editor gets content-aware `ModelerSession` guards that
  block only the matching `onDidChangeTextDocument` echo from an extension write.
- **Element template discovery**: convention-based — no project config file needed.
  Templates are resolved under `<configFolder>/element-templates/` walking up from the
  BPMN file to the workspace root.
- **Webview communication**: `postMessage` with typed message contracts defined in
  `libs/shared`.

See the `architecture` skill (`.agents/skills/architecture/SKILL.md`) for where code belongs and the [architecture overview](./architecture-overview.md) for the diagrams.
