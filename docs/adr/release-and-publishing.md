# Release and publishing

- Status: accepted
- Last reviewed: 2026-12-27

## Context

Published packages and IDE hosts have independent version lines but bundle shared
source. Each line's notes must list the changes its users get and no other, and a
package API break must not count as a host break. Releases are cut occasionally
and usually ship every component with pending changes. npm and VS Code
Marketplace publishing need authentication without a standing CI token (Azure
DevOps retires the global PATs the Marketplace accepted on December 1, 2026, and
Open VSX offers the same OIDC exchange). Operational steps are in the
[release guide](../vscode/contributing/release-process.md); version alignment is in
[Dependencies](dependencies.md) and the standalone app's packaging in
[Standalone app](standalone-app.md).

## Contents

- [Release lines and attribution](#release-lines-and-attribution)
- [Release pull request](#release-pull-request)
- [Packing and publishing](#packing-and-publishing)
- [Experimental exports](#experimental-exports)
- [Supported VS Code versions](#supported-vs-code-versions)
- [Supported IntelliJ versions](#supported-intellij-versions)
- [Orca plugin](#orca-plugin)
- [Consequences](#consequences)

## Decision

### Release lines and attribution

No release line watches source code. Release-please stays the version and
changelog engine, but each of the five lines is a `simple` package at
`release/<id>` (`version.txt`, `ATTRIBUTION`), and only the
[sync workflow](../../.github/workflows/sync-release-lines.yml) commits there. Its
changelog (`changelog-path`) and versioned files (`extra-files`) keep their places,
addressed from the repository root with a leading `/`. Tags stay
`<component>-v<version>`. The private root `package.json` is an extra file of
`bpmn-modeler`, as it followed the npm package when that package was the root.

| Line | Ships to |
| --- | --- |
| `bpmn-modeler` | npm `@miragon/bpmn-modeler` |
| `vscode` | VS Code Marketplace, Open VSX, standalone app |
| `intellij` | JetBrains Marketplace |
| `orca` | Miragon/orca-plugins |
| `dmn-modeler` | npm `@miragon/dmn-modeler` |

The [registry](../../.github/release-lines.json) says which paths each line ships,
which files no user receives (specs, tests, fixtures, READMEs) and which workspaces
no line ships. For every first-parent commit pushed to main,
[release-routing.mjs](../../.github/scripts/release-routing.mjs) decides the lines
of a `feat` or `fix` from its merged PR's declaration (below), else from its changed
files, and the sync workflow writes one attribution commit per line group through
[release-lines-sync.mjs](../../.github/scripts/release-lines-sync.mjs), which
holds the command line and the I/O. It changes
`release/<id>/ATTRIBUTION` of each line in the group, and its subject is the
commit's subject plus `[sync <short sha>]`. A breaking `!` stays only on the lines
whose `breaking` globs match a shipped file: the npm package's contract spans its
inlined libraries, a host breaks only through its own folder. `chore`, `docs` and
`refactor` reach no line, and the changelog sections are `feat` and `fix` only, so
a commit of another type that changes `release/<id>/` releases nothing. The sync
skips its own commits and release-please's, writes nothing twice, writes no commit
that leaves the tree unchanged and retries when main moves under it.

The files say what a line bundles, not what it offers: the merge view lives in
`libs/bpmn-merge`, which three lines bundle, but only VS Code opens it. So the PR
author declares the lines under "Ships in" in the PR body: one box per line and
`none` (no released user gets it). Ticked lines win; a ticked line that ships none
of the files is dropped; `none` attributes nothing; nothing ticked falls back to the
files. A ticked line may carry its own changelog subject
(`` `bpmn-modeler` as `fix(viewer): …` ``); lines with the same subject share one
attribution commit. The breaking `!` of every subject comes from the title and the
line's `breaking` globs, never from the wording, so a wording can neither drop a
major bump nor add one. Sync, `reconcile` and the audit read the merged PR's body as
it reads now, so the audit asks only for the ticked lines. The sync finds the PR by
the `(#N)` of the squash subject first, because GitHub may not have linked a
just-pushed commit to its PR yet. A commit without a merged PR follows its files,
and the step summary says so. The declaration is parsed in
[release-declaration.mjs](../../.github/scripts/release-declaration.mjs), the PR
rules in [release-check.mjs](../../.github/scripts/release-check.mjs), both pure;
[github-pull-requests.mjs](../../.github/scripts/github-pull-requests.mjs) is the
one place that reads a PR from GitHub, for the job, the sync and the hook.

The job "Validate release lines" in
[lint-pr-title.yml](../../.github/workflows/lint-pr-title.yml) runs the same rules
on every PR and on every body edit (`release-lines-sync.mjs check --pr`). It fails a
`feat`/`fix` whose files reach two or more lines with nothing ticked, and prints the
boxes to put under the heading: those lines and `none`, unticked, each with its
question (a line's `wiring`). It ticks nothing because a shared library such as
`libs/bpmn-i18n-extras` is in every line's `ships`, so a merge-view feat would come
out ticked for all five lines, and pasting it unchanged would pass. Translation
files still count toward a line: a translation-only fix must reach the lines that
bundle it. The boxes carry no heading, so they replace the template's boxes and
keep its guidance comment. It also fails a ticked line that ships none of the
files; `none` with a line; a breaking `!` whose files hit a line's `breaking` globs
without that line ticked; a per-line subject that is no `feat`/`fix` subject or
whose `!` differs from the title's for that line; a box it cannot read; a second
Ships in section (only the first is read); and any PR but the release PR (its
branch in this repository, not a fork's) that edits an existing line's folder under
`release/**`. A PR that adds a line may create the new line's folder. It runs only
the base branch's code with a read-only token, so it can be required. It reports on
every PR that starts workflows: a PR opened with `GITHUB_TOKEN` (such as
`update-engine-versions.yml`'s) starts none, the same gap the title check has. A
Claude Code `PostToolUse` hook
([ships-in-check.mjs](../../.claude/hooks/ships-in-check.mjs)) runs the check after
`gh pr create` and after a `gh pr edit` of the title or body of an open PR, because
that is the one moment the decision is made: it blocks the undeclared case and asks
Claude to confirm ticked lines by their wiring, which each line names in the
registry (`wiring`). It is one handler on every Bash call, spawned without a shell:
an `if` filter still runs on any `$()` command, and a shell-form path does not
expand in PowerShell. It fails open.

Cost: the author must know the wiring, and a wrong box is a wrong changelog. The
check catches boxes that contradict the files, not boxes that contradict the
wiring; the hook and the `architecture-review` skill ask for that. A body edited
after the merge changes no attribution already written: `reconcile` adds the
attributions of newly ticked lines, and an unticked line is removed only by hand
(see the release process); a section left empty falls back to the files, so the
last line is removed by ticking `none`. `bpmn-modeler`'s breaking glob is `**`, so a
breaking change to any file it bundles must tick it, even when the npm package does
not offer the change.

The specs hold the registry to the builds
([releaseLines.spec.ts](../../tools/repo-checks/src/releaseLines.spec.ts)) and the
registry, release-please configuration, manifest, `version.txt` files and versioned
files to each other
([releasePackages.spec.ts](../../tools/repo-checks/src/releasePackages.spec.ts)).
The [host webview spec](../../tools/repo-checks/src/hostWebviews.spec.ts) keeps the
publish workflows' installs and builds to the webviews each host ships.

Cost: the sync run now carries the notes. A failed or skipped run leaves a change
off its lines, so the
[release attribution check](../../.github/workflows/release-attribution.yml) fails
the release PR when a `feat`/`fix` since a line's last tag lacks its attribution,
and a `reconcile` dispatch of the sync adds what is missing. Every
other PR passes that check at once, so it can be required. release-please pushes
the release PR only when its body changes, which a missing attribution does not,
so a failed sync run re-runs the check; a sync that never ran is caught only by
re-running it before the merge. Only the commit's subject reaches a line: a source
PR's `BEGIN_COMMIT_OVERRIDE`, a `BREAKING CHANGE:` footer and a `Release-As:`
footer do not reach its attribution commits, so a break is marked with `!`.

Rejected: a root component with a blocklist of `exclude-paths`, because
release-please matches them as folder prefixes only, so top-level files such as
`yarn.lock` reached the npm notes, and native routing counted spec files. Path
markers per bundled folder (the previous `BUNDLED_WEBVIEW`/`BUNDLED_LIBS`), because
they copied every shared change into every line that bundles the folder. Labels,
because fork authors cannot set them and they are not in the history
release-please reads. Commit trailers for the declaration, because they depend on
the squash settings. The scope alone, because one scope maps to several lines and
the lines it names are wrong both ways. Rewriting the release PR's notes, because
every push to main regenerates the PR.

### Release pull request

Release-please maintains one combined Release PR for all components
(`separate-pull-requests: false`). Tags, changelogs and manifest entries stay per
component, and a component without releasable changes is absent. Merging it starts
one release run behind one `release-approval` gate and publishes every included
component. With one PR per component, every merge started its own run and approval
and occasional releasers had to work out which PRs to merge and in what order
(#1669).

There is no release order to model: the two npm packages inline their libraries and
do not depend on each other, the hosts build the packages from source at their own
tag through `workspace:` ranges, and every publish job in
[release-please.yml](../../.github/workflows/release-please.yml) waits only for the
release-please and approval jobs. The accepted cost: a single component cannot be
held back, because `Release-As` only overrides a version and release-please has no
per-component skip. That has not been needed so far; separate PRs documented as
order-independent were rejected because they keep one run and one approval per
component.

A breaking change bumps the minor of a line still below `1.0.0`
(`bump-minor-pre-major`), so a `!` on `orca` or `dmn-modeler` never makes it `1.0.0`
by the way; release-please's default would. Going to `1.0.0` is deliberate: a
`release-as` on the line's package in the config, removed after the release (the
footer does not reach the attribution commits). From `1.0.0` on, `!` bumps the
major. The cost: a 0.x minor may break, which semver allows below `1.0.0`.

### Packing and publishing

Pack with `corepack yarn workspace <package> pack`, which rewrites workspace ranges
in the tarball, and publish that tarball with the npm CLI for Trusted
Publishing/OIDC and provenance. Do not use a long-lived CI npm token or Yarn's npm
publisher.

- The [reusable publish workflow](../../.github/workflows/publish-npm-modeler.yml)
  serves both npm packages (workspace, package directory and smoke-test dependency
  inputs). Each package configures its trusted publisher against the same top-level
  `release-please.yml` caller and `npm-registry` environment. Use an OIDC-capable
  npm CLI and `id-token: write`; provenance is a workflow flag, not
  `publishConfig.provenance`, so local bootstrap publishing remains possible.
- A new npm package needs a one-time manual initial publish before its trusted
  publisher can be configured, with a short-lived credential revoked afterwards.
  Real publishing is gated by release approval and the registry environment; manual
  dispatch of a reusable workflow is dry-run-only, and a failed real publish is
  retried through its release-please job. Versions that already exist on npm are
  skipped, so retries are idempotent.
- The VS Code extension publishes with `vsce publish --oidc` (Marketplace Trusted
  Publishing), not a PAT. The publisher's policy names `publish-vscode-modeler.yml`
  and the `vscode-marketplace` environment, and the job and its `release-please.yml`
  caller grant `id-token: write`. Microsoft does not document whether a reusable
  workflow is matched by its own file or its caller, so a manual dispatch with
  `dry-run: false` is the fallback until a release run proves the called-file match.
- Open VSX publishes with `ovsx publish --trusted-publishing`. It matches the
  token's `workflow_ref` (the top-level caller) and allows one trusted publisher per
  extension, so it is registered for `release-please.yml` and the
  `open-vsx-marketplace` environment.
- Validate the packed artifact in scratch consumers before publishing: no
  `workspace:` ranges, resolvable declared exports, appropriate browser entries and
  the Node-safe BPMN diff entry. DMN's smoke bundles its consumer with esbuild
  because its upstream extensionless browser imports do not resolve under bare Node
  ESM; one parameterized workflow keeps the shared logic consistent.
- BPMN's smoke also bundles three kernel sample clients in the hoisted and the nested install and
  renders them in Chromium: a bare viewer on `/kernel`, a Camunda 8 modeler built from
  `/features/*` (properties panel, minimap, grid, append menu, layout) and a viewer with readonly
  features, each with `kernel.css` and its features' sheets. Under nested a client cannot resolve
  bpmn-js itself, so the run proves a kernel client needs no bpmn-js install. Each client's
  bundle must hold the base and the packages of the features it lists and none of those it leaves
  out (a viewer, no `Modeler`). The page must show most features at work: the modeler's Camunda 8
  diagram stamp, a Zeebe panel group in Implement mode, the open minimap, the grid and a formatted
  layout; the viewer's outline and token-simulation toggle. The append menu is checked only
  through its accessor, and drill-down fit only by its bundle. The cost is a Chromium install in
  the build and publish jobs.
- Ship declarations a consumer with the compiler defaults compiles. Each npm package's build runs
  `check:strict-dts` ([published-declarations.mjs](../../.github/scripts/published-declarations.mjs)),
  which compiles every `types` entry of its `exports` on its own with `strict` and
  `skipLibCheck: false`; BPMN's packed-smoke consumer program does the same and counts the
  package's own files only, because bpmn-js's declarations import `didi` without declaring it.
  To pass, API Extractor reads the declarations tsc emits for an inlined library, not the `.ts`
  source it would copy with constructor bodies and initializers: `tsconfig.lib.json` roots each
  library's source so a type-only module is emitted too, and the shared unplugin-dts options point
  the library's paths at the emitted files. The roll-up drops the `declare module` shims for untyped
  dependencies that unplugin-dts appends. **Why:** a strict consumer could not compile any entry
  ([#2224](https://github.com/Miragon/bpmn-modeler/issues/2224)). **Cost:** `tsconfig.lib.json`
  repeats `inlined-libraries.json` (a repo-checks spec pins it), the packed smoke, copied alone,
  keeps its own copy of the consumer options (a spec pins it), a `//` comment on a library's
  public member does not survive the emit and needs `/** */`, and the check adds about 20 seconds
  to the BPMN build.

### Experimental exports

An npm export whose declaration carries `@experimental` (the kernel, the feature factories and
their accessors, decided on [#2217](https://github.com/Miragon/bpmn-modeler/issues/2217)) may
change in a minor release. The presets and every other export keep semver.

- **Stylesheets.** A stylesheet has no declaration to carry the tag, so `kernel.css` and each
  `features/<x>.css` share their JS entry's status: while `/kernel` or `/features/<x>` is
  experimental, moving a rule into, out of or between those sheets ships as a minor release too.
  The surface sheets (`styles.css`, `viewer.css`, `design.css`, `mode.css`, the two themes) keep
  semver.
- **Enforced on the roll-up.** `check-dts` fails when `kernel.d.ts` or a `features/*.d.ts` exports
  a name without `@experimental`, or uses `export *`, `export default` or `export =`, whose names
  the check cannot read. A name a semver entry exports too is exempt: a kernel signature that
  names a root type such as `ThemeMode` inlines its declaration untagged, and if `/kernel` exports
  that name as well, it stays the root's semver type. The check reads the rolled-up declarations
  because they are what ships.
- **Local aliases.** A tag at the source travels with the declaration into every entry that
  inlines it, the root included, and one declaration cannot be experimental in `/kernel` and
  semver in the root. A name that `/kernel` or a `/features/*` entry publishes from a private
  library therefore gets a tagged alias in the package, and the library's declaration stays
  untagged. A root function a kernel client needs gets one under the same name: `/kernel`'s
  `detectEngine` and `DetectedEngine` are tagged declarations of their own, so a kernel client
  detects the engine without the root's bundle. The semver-name exemption would pass an untagged
  re-export, but it exists for root types a kernel signature inlines, not to publish semver
  functions from `/kernel`. The cost: one name with two declarations, which a client that imports
  both entries tells apart with an import alias.
- **Titles.** A PR that changes an experimental export's contract gives the `bpmn-modeler` line a
  `feat` subject without `!` (its title, or that line's own wording under "Ships in", which
  decides the bump) naming the export and the change, so the change ships in a minor release. `fix` is only for a
  change that keeps the contract: it cuts a patch release, which a `~` pin accepts. Never
  `refactor`, which reaches no changelog, and never `!`: `bpmn-modeler`'s `breaking` glob is `**`,
  so `!` would make it a major release.
- **Exit.** The tag comes off an export once its contract has stayed unchanged for two minor
  releases while at least one real client uses the published entry. The PR that removes it is a
  `feat`, so the changelog says the export is now stable.
- **Why:** without a rule the tag is only a comment, and the release tooling would either hide an
  experimental change behind `refactor` or turn it into a major release.
- **Cost:** a client of an experimental export should pin the minor version (`~`) to avoid
  surprises; the changelog is the only place a change is announced.

### Supported VS Code versions

`engines.vscode` is `^1.96.0`, and `@types/vscode` stays on the same minor: the
compiler then rejects an API the oldest supported VS Code lacks, which types above
the engine would let through to users. VS Code installs and updates an extension
only to a release whose `engines.vscode` it satisfies, so a VS Code below the floor
keeps the last compatible release instead of breaking.

The floor is the oldest release that gives a shipped feature an API or a runtime
behaviour it needs, not a release picked for its age or because the types are on it.
It moved from 1.76 to 1.96 because from 1.96 the extension host's global `fetch`
follows the user's proxy settings and the operating system's certificates
(`http.fetchAdditionalSupport`). Deployment and the template marketplace send every
request through it, so on an older VS Code they bypass a corporate proxy and reject
an engine behind an internal CA. No API decided the floor: the extension called
nothing newer than 1.76, and the only newer API a feature needs is the checkbox tree
of 1.80. The runtime at 1.96 is Node 20 and Chromium 128.

Raise the floor again when a release gives a feature such an API or behaviour and
VSCodium, Cursor and Windsurf already ship it, rather than gating the feature on
`vscode.version`. The [Extension-Host test](../../apps/vscode-plugin/test/e2e/.vscode-test.mjs)
runs the floor and the newest stable release; its version and the download list in
[build.yml](../../.github/workflows/build.yml) move with the engine. Accepted cost:
VS Code 1.76 to 1.95, and forks on an older VS Code base, get no further releases.

### Supported IntelliJ versions

`sinceBuild` is 251 (IntelliJ 2025.1, Android Studio Narwhal) with no upper bound. The plugin
builds against that release, and `verifyPlugin` checks the jar against it and a recent one, so an
API the floor lacks fails the [build](../../apps/intellij-plugin/build.gradle.kts). `ideaVersion`,
the verifier's floor IDE and the [CSS target](../../tools/repo-checks/src/hostCssTarget.spec.ts)
move with it. The Marketplace keeps offering an older IDE the last compatible release.

The Kotlin compiler decides the floor. The plugin runs on the IDE's bundled Kotlin stdlib, and
each Kotlin release drops old API levels: 2.5 needs API 2.2 or later. From there the compiler
generates calls to a stdlib class that 2025.1 bundles and 2024.3 lacks. Rejected: staying on
Kotlin 2.4, which only delays the choice; an `-XXLanguage` flag that turns the calls off, which
any Kotlin release can remove; and a floor of 2025.3, which drops two more releases for no gain.

Raise the floor when `verifyPlugin` or the tests fail on it after a Kotlin update, or when a
feature needs a newer platform API. Accepted cost: IntelliJ 2024.2 and 2024.3 and Android Studio
Ladybug and Meerkat get no further releases.

### Orca plugin

Orca builds nothing and installs the files of a pinned commit, so the built plugin
folder has to live in a repository. Every Miragon modeler publishes into one
catalog, [Miragon/orca-plugins](https://github.com/Miragon/orca-plugins), whose
`sources.json` allows this repository to publish `bpmn-modeler`. After release
approval, the [publish workflow](../../.github/workflows/publish-orca-plugin.yml)
builds `apps/orca-plugin/plugin/`, smoke-tests exactly that folder in the newest
Orca and hands it, with the release tag and changelog section in a `release.json`,
to that repository's `publish-plugin` action (pinned to a commit). The action opens
a pull request with the plugin's bytes and one with its catalog entry and
squash-merges each once that repository's `validate` passes, so a release is one
catalog change and one tag there. It authenticates with the release-please GitHub
App, scoped to `miragon/orca-plugins` with `contents: write` and
`pull-requests: write`. A failed publish closes its PR and a re-run retries and
skips bytes already on main; the `orca-plugins-publish` concurrency group
serializes publishes from this repository only. This repository stays free of
build output, and manual dispatch is a dry run.

- release-please bumps `orca-plugin.json` with the workspace's version (the
  [manifest spec](../../apps/orca-plugin/src/manifest.contract.spec.ts) keeps the
  two equal). The line started at `0.1.0`.
- One build writes both editor pages, so shared code ships once. The bundle ships
  unminified with sourcemaps but without the libraries' comments: Orca's listing
  policy forbids only code minified to hide what it does.

## Consequences

Packages keep separate version lines while bundled feature/fix changes reach the
lines that ship them, and everything releases together from one PR and one
approval. The registry is maintained configuration, checked against the builds by
specs rather than inferred from the module graph at release time. npm, VS Code Marketplace and Open VSX
publishing use short-lived identity; package bootstrap and trusted-publisher
registration remain explicit setup steps, and the workflow file name and
environment name are tied to each registry's policy.
