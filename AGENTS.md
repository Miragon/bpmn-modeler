# Agent Instructions

Rules for AI coding agents in this repository: VS Code, IntelliJ and Theia
hosts and an Orca plugin for BPMN, DMN and Camunda Form modeling, built with
**Yarn 4 workspaces**. This file holds only what the code and the skills do not say.

## Skills

The skills in `.agents/skills/` carry the detail: `architecture` (where code
belongs, package boundaries, ports), `architecture-review` (a branch or PR
against the fitness function report), `tdd`, `adr`, `commit`, `bpmn-js`,
`vscode-custom-editors`, `vscode-webviews`, `vscode-ux-guidelines`,
`intellij-plugin`, `i18n-translate` and `bpmn-browser-testing`. Invoke them
with `/skill-name` in Claude Code or `$skill-name` in Codex.

`AGENTS.md` is the only instruction file: Codex and Claude Code (2.1.277 or
later) both read it directly. `.claude/skills/` links to `.agents/skills/`
because Claude Code does not read `.agents/`. `.claude/settings.json`
configures Claude only. Browser tool setup for both clients is in
`docs/vscode/contributing/development.md` (Coding agents).

## Rules

- New features and bug fixes start test-first with the `tdd` skill.
- Place code with the `architecture` skill. Workspace aliases live in
  `tsconfig.base.json`.
- When a bug is one of a class (several senders, states or paths with the same
  weakness), propose the design change that removes the class before fixing
  the one symptom, and offer both as separate, ordered steps. Ask which
  assumption the bug breaks and who else relies on it. A fix that keeps state
  outside the single source of truth (such as the text document) is a warning
  sign: it tends to open new loss paths elsewhere. Watch for the class
  yourself: when bugs keep turning up in the same area or state within one
  session or one workflow run, or a fix needs a follow-up fix, stop and
  analyse the design before the next fix. With ultracode on (Claude Code),
  the session runs that analysis as a workflow on its own (readers per
  subsystem, then a judge panel of design options) and presents its result
  before fixing on. A workflow that finds or fixes bugs groups its findings
  by the assumption they break and returns a shared class as a design
  question instead of fixing each member.
- A change that moves a package boundary, public API, dependency, protocol or
  another hard-to-reverse choice updates or adds an ADR in `docs/adr/` in the
  same PR. Update the owning topic first and replace superseded text; Git
  preserves history. Keep records to the decision, its reason and its cost, not
  how the code works; a topic stays around 300 lines, then it is trimmed or
  split. Use the `adr` skill. ADRs are contributor-facing and not published on
  the VitePress site.
- A new Vitest workspace is listed in `.github/vitest-targets.json`;
  `.github/scripts/check-vitest-targets.mjs` fails the lint job and pre-push
  otherwise.
- A new VS Code smoke suite (`apps/vscode-plugin/test/smoke/<suite>.smoke.test.ts`)
  is listed in `.github/vscode-smoke-suites.json` with the paths that select it;
  a repo check fails otherwise. Its conventions are in
  `docs/vscode/contributing/development.md` (VS Code smoke test).
- A `feat`/`fix` PR ticks the lines under "Ships in" whose users get the
  change, judged by wiring (does that host or package offer it?), not by the
  files a line bundles. A hook in `.claude/settings.json` checks it after
  `gh pr create` and `gh pr edit`.
- Judge a spike, experiment or measured change against today's baseline
  (`origin/main`, measured the same way), not against absolute targets alone.
  A clear improvement is never a no-go for missing an absolute line; a no-go
  needs a regression against today or a new kind of damage, such as an edit
  lost without a notice. A verdict leads with what changes against today.
- Assign an issue to yourself when you start work on it
  (`gh issue edit <n> --add-assignee @me`), so the board shows it in progress.
- No inline lint disable comment: change the code, or add an override with its
  reason to `.oxlintrc.json` and a case to
  `tools/repo-checks/src/__fixtures__/lintRuleCases.ts`. A repo check fails on a
  comment and on an override without a case.
- VS Code settings use the `miragon.bpmnModeler` namespace (for example
  `miragon.bpmnModeler.language`), never the legacy `miragon.camundaModeler`
  prefix.

## Commands

Use `corepack yarn` as the package manager.

```bash
corepack yarn install           # Install dependencies
corepack yarn build             # Build everything (libs → webviews + plugin)
corepack yarn watch             # F5 Extension Host: webviews rebuild to disk
corepack yarn test              # Every Vitest project, no coverage
corepack yarn test:coverage     # Each workspace's `test`: coverage + thresholds as in CI
corepack yarn lint
corepack yarn fitness           # Fitness function report against the merge base; --format json

corepack yarn test libs/modeler-core/src/kernel/domain/BpmnDocument.spec.ts  # One spec
corepack yarn workspace @miragon/bpmn-modeler-core test                      # One workspace with its coverage gate
corepack yarn workspace vs-code-bpmn-modeler build                           # One workspace build

corepack yarn intellij:run      # Build webview/bridge artefacts, launch a sandbox IntelliJ
corepack yarn intellij:build    # Refresh the artefacts only, after a webview change
corepack yarn intellij:test:ui:docker  # IntelliJ UI tests (Starter + Driver) in a real IDE, in a container; not part of `test`
corepack yarn workspace @miragon/bpmn-modeler-standalone dev   # Theia/Electron app, full chain
corepack yarn workspace vs-code-bpmn-modeler test:vscode:docker  # Packaged extension in a real VS Code, in a container; not part of `test`
corepack yarn workspace @miragon/bpmn-modeler-orca test:e2e      # Orca plugin: build, then both editors in Chromium under Orca's frame CSP
corepack yarn workspace @miragon/bpmn-modeler-orca test:orca:docker  # Orca plugin in a real Orca, in a container; not part of `test`
corepack yarn workspace @miragon/bpmn-modeler-standalone test:smoke:docker  # Packaged Linux app: opens, New BPMN Model, in a container
```

`watch` writes bundles to disk because the extension host reads them through
`webview.asWebviewUri`; a dev server does not work there. A webview's `serve`
and `dev` scripts are browser previews (see the `bpmn-browser-testing`
skill). The IntelliJ dev loop is in `apps/intellij-plugin/CONTRIBUTING.md`.

## Commit Conventions

Commits follow [Conventional Commits](https://www.conventionalcommits.org/).
PRs are squash-merged, so the **PR title** is the commit that lands on `main`
and the line release-please reads. CI validates it (`lint-pr-title.yml`); no
local hook checks commits. Use the `commit` skill to create one.

**Format:** `<type>(<scope>): <subject>`

- **Subject:** imperative present tense, lowercase, no trailing period
  (`add`, not `added`/`adds`). Keep the header under ~72 characters.
- **Types:** a PR title uses one of `feat` (minor bump), `fix` (patch bump),
  `refactor`, `docs`, `chore`. `style`, `test`, `build`, `ci`, `perf` and
  `revert` are fine on branch commits; fold them into `chore` for the PR title.
- **Scope:** the affected workspace or feature, as in the history: for example
  `modeler-core`, `bpmn-modeler`, `modeler-bridge`, `bpmn-webview`,
  `intellij-plugin`, `vscode-plugin`, `deps`. Omit it only for a genuinely
  repo-wide change.
- **Body/footer:** optional. Explain the *why* when the subject does not.
  Reference PRs/issues in the footer (`(#1056)`). Mark a breaking change with
  `!` after the type/scope in the PR title: the release lines read only the
  title, so a `BREAKING CHANGE:` footer alone reaches no changelog.

Examples from the history:

```
fix(bpmn-webview): keep bpmn:Group transparent in dark mode (#1056)
fix(modeler-bridge): detach the dispose listener when its subscription is disposed (#2091)
chore(eslint): fail on an empty arrow function in a port adapter (#2092)
```

## Comment Style

Prefer clean code over comments. Write the minimum: no comment for what
the code already says, only a short one to *add* a non-obvious *why*: a
hidden constraint, an invariant the types can't express, the bug behind
this shape. If there's nothing to add, add nothing.

- Never restate the signature or narrate what the code does.
- When you do comment, be brief and precise, usually one line.
- Don't reference PRs, tickets, or callers; that belongs in git history.

## Deployment Webview (Single-Source Markup)

The deployment form's DOM lives only in
`apps/deployment-webview/src/adapter/in/formTemplate.ts` (`FORM_TEMPLATE`),
which `src/composition/bootstrap.ts` injects into `#app`. The host shells
(`apps/deployment-webview/index.html`,
`apps/vscode-plugin/src/deployment/adapter/in/DeploymentWebviewHtml.ts`,
IntelliJ's `WebviewServer.kt`) ship an empty `<div id="app"></div>`. Edit form
markup only in `formTemplate.ts`. The add-ons webview's shells ship an empty
`#app` too; its DOM is built from the core's model in
`apps/add-ons-webview/src/adapter/in/addOnsView.ts`.
The BPMN and DMN editor shells ship an empty `#app` as well;
`mountPanelChrome` (`libs/editor-chrome/src/panel/adapter/in/panelChrome.ts`) builds the canvas,
divider and properties panel, styled by `panelChrome.css` beside it.
