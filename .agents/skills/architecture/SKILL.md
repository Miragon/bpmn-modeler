---
name: architecture
description: Architecture and code-placement guide for the modeler packages, libraries, webviews and the VS Code, IntelliJ and Theia hosts. Use when deciding where code belongs or changing package boundaries, ports, editor sessions, host features or architecture tests.
---

# Modeler architecture

Locate the owning layer before changing code. The
[architecture overview](../../../docs/vscode/contributing/architecture-overview.md)
provides platform and editor-flow diagrams. Paths below are repository-relative;
verify details against source because older guides and ADRs may be outdated.

## Place the change

| Concern                                                                                           | Owner and starting point                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Embeddable BPMN behavior and public API                                                           | `packages/bpmn-modeler/src/`; start with `index.ts` and `modeler/port/publicApi.ts`. Viewer, designer, mode-session, diff, and lint have separate subpaths, each an entry directly in `src/`.                                                                                                                                                                                                                                                                     |
| Embeddable DMN behavior and public API                                                            | `packages/dmn-modeler/src/`; start with `index.ts` and `modeler/port/publicApi.ts`.                                                                                                                                                                                                                                                                                                                                                                               |
| Reusable browser features                                                                         | Feature libraries under `libs/`, composed by the modeler packages.                                                                                                                                                                                                                                                                                                                                                                                                |
| Public-facing types and pure rules browser code shares with the core or across browser workspaces | `libs/modeler-types`, compiled without the DOM; keep the surface suitable for publication. A private document-sync rule goes to `libs/shared` instead.                                                                                                                                                                                                                                                                                                            |
| DOM widgets and helpers both modeler packages and the webviews share                              | `libs/modeler-browser`; their types and rules stay in `libs/modeler-types`.                                                                                                                                                                                                                                                                                                                                                                                       |
| Private messages and private document-sync rules                                                  | `libs/shared/src/`, compiled without the DOM: messages in `protocol/domain/` (base/sync in `messages.ts`, feature payloads in their own files), surface command tables and shell attributes in `surfaces/domain/`, flush rules in `flush/domain/`, the line merge of a document text in `textMerge/domain/` (the merge that lays a crossed route through `textMerge/port/`, in `textMerge/service/`, exported from the impure `/crossingEdit` entry), brand mode in `theme/domain/`. A pure rule the core and browser code share goes to `libs/modeler-types` only when it is a concept worth publishing; a document-sync rule stays here.                                                                                                                                                                                 |
| Editor page runtime and webview chrome                                                            | `libs/editor-chrome/src/`; host channel in `host/`, document sync in `document/`, `mountPanelChrome` and the properties-panel chrome in `panel/`, the theme adapter in `theme/`.                                                                                                                                                                                                                                                                                  |
| Host-independent domain logic and services                                                        | Feature folders in `libs/modeler-core/src/`, with the shared vocabulary in `kernel/` and the editor-session core in `editorSession/`; consumers use its `index.ts`.                                                                                                                                                                                                                                                                                               |
| IDE protocol-to-modeler adaptation                                                                | `apps/bpmn-webview/src/composition/bootstrap.ts` and the adapters and services it wires, `apps/dmn-webview/src/composition/bootstrap.ts`.                                                                                                                                                                                                                                                                                                                         |
| Form editing and deployment UI                                                                    | `apps/form-webview`; `apps/deployment-webview`, whose markup lives in `src/adapter/in/formTemplate.ts`.                                                                                                                                                                                                                                                                                                                                                           |
| Add-ons view UI                                                                                   | `apps/add-ons-webview`: the reducer `src/domain/viewState.ts` and the view's rules beside it (`listSections.ts`, `catalogFilter.ts`, `catalogSelection.ts`, `listContent.ts`), the view's own words in `src/domain/chromeTexts.ts`, the DOM in `src/adapter/in/addOnsView.ts` and its parts (`toolbar.ts`, `listView.ts`, `detailView.ts`, `emptyStates.ts`); the catalog, its texts and the protocol adapter (`AddOnViewMessages`) live in the core's `addOns/`. |
| A webview's browser-preview host                                                                  | Beside its `adapter/out/host.ts`, never in it: `host.ts` only picks the real or the preview host, and the preview host answers each feature from its own module in `adapter/out/browserPreview/`, as in `apps/bpmn-webview`.                                                                                                                                                                                                                                      |
| Host integration and lifecycle                                                                    | `apps/vscode-plugin/src/main.ts` and `src/composition/`; `apps/modeler-bridge/src/server.ts` and `src/composition/` (`bridge.ts`); Kotlin host in `apps/intellij-plugin`.                                                                                                                                                                                                                                                                                         |

A workspace's `domain/` is its pure core: decisions, state transitions, display
logic, texts and message tables; it calls no port and holds no handle. A
decision goes into the owning feature's `domain/`, or into `libs/modeler-types`
when browser code applies the same rule, test-first with the
[tdd](../tdd/SKILL.md) skill. The BPMN element model of diff and merge lives in
`bpmn-diff` and `bpmn-merge`, where the rich domain model is built; the
document-level rules only the core applies (engine and version detection,
migration, the process to deploy) stay in `kernel/domain/BpmnDocument.ts`
([placement](../../../docs/adr/role-folders.md#placement)).

A service orchestrates; a rule lives in `domain/`, named after the rule it
decides (for example `isModeAvailable(mode, engine)`, not `check` or
`validate`).

Before you write a condition, a comparison, a filter or a read before and
after a call outside the home of the value it reads, name the fact it decides.
That holds in a composition root, diagram-js wiring and host-API glue such as
Kotlin UI too. If a value, an entity or a library result you already hold
could answer it, the answer belongs on it, in the workspace that declares it:
add it there first (a method, or a field of what a domain or library call
returns), with a failing spec. A port is no home for it: each of its adapters
would repeat the answer. Any code may act on an answer
(`if (decision.kind === "confirm")`); only the rule's home works one out.

A service that grows usually holds a rule in the wrong home. The
`size-and-complexity` fitness function reports each file's code lines and
highest complexity with their trend; `hotspots` ranks the files that are large
and change often. Both leave out a module that runs no code, and both are leads
to read, not limits: message classes, or a long table beside a helper or built
by a call, run code and are large but hold no rule.

A value set (auth types, theme modes, languages) has one home. Every other use
imports it. A model or value set that a `libs/shared` message carries between
the core and browser code lives in `libs/modeler-types`, which both import,
because `shared` cannot import the core or a feature library
([protocol copies](../../../docs/adr/architecture-and-hosts.md#package-boundaries)).
A TypeScript copy pinned with `expectTypeOf<Copy>().toEqualTypeOf<Home>()`, as
`DeploymentTargetService.spec.ts` pins `AuthTypePayload` to `TargetAuthType`,
predates that rule: it moves to `modeler-types` the next time its type changes,
and a new copy gets no pin. A pin stays only for a copy that cannot import any
home. A copy outside TypeScript (a
manifest, a JSON schema, Kotlin) is pinned by a spec that reads it and compares
it with the home's runtime list, as `apps/vscode-plugin/src/manifest.contract.spec.ts`
pins the languages and the default modes, and `deploymentTargetsSchema.spec.ts`
the schema's engines and auth types. A Kotlin test reads the home's file, as
`ModelerSettingsStoreTest` reads `COLOR_THEMES`:
`apps/intellij-plugin/build.gradle.kts` passes the file to `tasks.test` as a
declared input, and the `intellij-plugin` filter in
`.github/workflows/build.yml` lists it, or a PR that changes only the home
skips the Kotlin job. `tools/repo-checks/src/kotlinTestInputs.spec.ts` fails
when the filter misses an input. A home that has only a type gets that list as
a readonly tuple its type derives from (`TARGET_AUTH_TYPES`), not as a second
spelling. A type a published package re-exports from an inlined library, such
as `Engine`, cannot derive from an `as const` list: the package's declaration
roll-up (API Extractor) reads the library's source and fails on it. Its list is
typed as the home instead, and a spec checks that it names every value, as
`engine.spec.ts` checks `ENGINES` against the `Record<Engine, …>` tables. A pin
is a fix, not an exception. The `repeated-value-sets` fitness function reports
every set written in two or more files that no `expectTypeOf` pin links; a copy
a branch adds shows as new. A copy that drifts from its home shows as resolved,
not new: a resolved set is a fix only where its copies are gone, import their
home or are pinned to it.

A rule written as code or as a type has one home too. Another workspace imports
the function or the type, from `libs/modeler-types` when browser code and the
core both need it. A type that restates another's members derives from it
(`Pick`, `extends`, an indexed access), and statements two functions of a
workspace share become one function. A copy that cannot import its home is held
equal: a type by the `expectTypeOf` pin above, code by one spec helper that the
specs of both sides call at their top level, as both `NodeInstalledPackages`
specs call `describeInstalledPackagesContract`, or by a spec that runs the
home's cases against the copy beside its type pins, as
`modeler-flush-reply.spec.ts` does. The `clone-detection` fitness function
reports function bodies and restated type members that are equal in two
workspaces, equal type aliases in two files and runs of three statements that
two files of one workspace share; it sets a group aside whose files such a pin
or helper links. It reads no specs or test folders, and about every second open
row is a coincidence, one shape for separate rules: read both sides before you
merge them. A parameter type that names a few members of the type it is called
with is no copy, the compiler checks it. A copy that drifts shows as resolved,
not new.

The core builds every user-visible text, and a host renders it: prompts, status
views, notifications and their buttons. A text a host would write goes into the
owning feature's `domain/` with a builder, as `tokenPromptFor` builds the token
prompt, so both hosts show the same words. Only two kinds of text stay in the
host: its chrome, such as VS Code's "Reload Window" button, and messages about
its own failure, such as the bridge process dying. The `host-text` fitness
function reports every literal with two words in host code: a file that imports
`vscode`, a class outside the core that implements a core interface, or a Kotlin
file in `src/main/kotlin` that imports `com.intellij`, so IntelliJ's dialogs,
actions and settings page count too. A text a branch adds shows as new. It also
lists host chrome and technical strings (CSS classes, scripts; tags and HTML
shells count no words); judge each, and leave the host's own text where it is.
Log and error text is not read: TypeScript logs through the `log…` members of
the core's `LoggerPort`, Kotlin through a value declared from IntelliJ's
`Logger.getInstance(…)`, `logger<T>()` or `fileLogger()`, or through an
imported `thisLogger()`, and a developer message goes in `new Error(…)`, in
the arguments of a call a Kotlin `throw` raises, or in the lambda after the
parentheses of `require`, `check`, `requireNotNull` or `checkNotNull`. A
text handed to a logger named any other way, such as `console` or an object
named `logger`, is reported.

A generated file is marked `linguist-generated` in the root `.gitattributes`.
`change-coupling` and `missed-partner` do not read it, and GitHub collapses it
in a diff; a pattern that matches no tracked file fails
`generatedFiles.spec.ts`. Without the mark, a generated file and its generator
show as coupled pairs.
The add-ons webview is not host code, so the fitness function does not read it:
its chrome (section and status labels, empty texts, screen-reader summaries) has
one home, `apps/add-ons-webview/src/domain/chromeTexts.ts`, and every other text
comes from the core's model.

A port the core reads back from has a contract suite in the core's test kit
once a second adapter meets it, and every adapter of the port runs it, the
in-memory fake included. An adapter is a class that implements the port or
that production code hands over where the port is expected, inside the core
too, or a host's object literal handed over that way. A suite is a function
exported from
`@miragon/bpmn-modeler-core/testing` that takes a factory of the adapter, or of
a fixture that holds it, and runs the rules the core relies on (sorting, path
spelling, the dismissal value), not one adapter's quirks;
`describeWorkspaceContract` is the model. A port whose methods only return
`void` or `Promise<void>` renders and needs none, unless the core reads its
value back through another port: then the suite's fixture pairs it with that
reader, as `describeLintingPreferenceContract` pairs `LintingPreferencePort`
with `SettingsPort.getLintingEnabled`. A strategy the core chooses between,
such as the engine clients, needs none either. The `contract-suites`
fitness function lists every adapter of a core port whose specs do not import
it and call a suite of that port; it sets ports with one adapter and
render-only ports aside in collapsed groups, and a new adapter of a port with a
suite shows as new until its spec runs the suite. It reads only types, so it
sets a port read back through another port aside as render-only until that
port has a suite.

## Preserve the boundaries

- Let applications consume packages and libraries, and packages consume reusable
  libraries. Keep libraries independent of applications and modeler packages.
  Private browser libraries are inlined into published packages; upstream stacks
  remain npm dependencies.
- Keep `modeler-core`, `shared` and `editor-chrome` out of published browser code. Put protocol
  adaptation in webview bootstraps. `modeler-types` holds publishable concepts
  and the pure rules browser code shares with the core, such as script-surface
  addressing, the XML comment and CDATA scan and process-variable extraction,
  and compiles without the DOM; shared DOM widgets go to `modeler-browser`;
  the editor page chrome (`mountPanelChrome`) and host-theme adaptation belong
  in `editor-chrome`, which published code cannot import either.
- Add host-independent logic to the core's feature-oriented `domain/` and
  `service/` folders. Reach host facilities through ports and editor handles.
  Cross-cutting host ports live in the core's `kernel/port/hostPorts.ts`; a
  port one feature owns lives in that feature's `port/`, which holds only
  types (interfaces, type aliases, type-only re-exports), and the prompts it
  asks are built in its `domain/`, the marketplace's masked token prompt
  (`tokenPrompt.ts`) and its add question and remove choice
  (`marketplacePrompts.ts`) included. A host only renders a
  prompt in its own layout and returns the answer; the core reads it, takes a
  blank token for no token, and checks an entered location and asks again. A
  fact that differs per host, such as where a scope is saved, reaches the core
  as a typed value (`SettingsPlace`), never as host-built prose. Wire concrete
  adapters in the applications using constructor composition.
- Preserve factory/handle API compatibility and package exports. Supply optional
  BPMN capabilities through ports; keep linting injectable and browser themes
  container-scoped. Use feature barrels for cross-feature access.

Check `architecture.spec.ts` in both modeler packages, `libs/modeler-core/src`,
`libs/bpmn-merge/src`, `libs/bpmn-diff/src`, `libs/dmn-diff/src`, `libs/modeler-types/src`,
`apps/vscode-plugin/src` and `tools/repo-checks/src`, plus root `eslint.config.cjs`. All specs read sources through the shared engine
`@miragon/architecture-testing` (`tools/architecture-testing`). Package gates
protect import direction and theme isolation. Core checks reject VS Code and
transitive host-module imports (the core is still not browser-safe) and context isolation
through `kernel/` (which imports nothing outside itself but
`@miragon/bpmn-modeler-types` and npm) and `editorSession/`
(which imports only `kernel/`) against known exceptions that may only shrink.
Every workspace's `domain/` imports only pure modules (rule 13; the core's has no
`path`: `kernel/domain/posixPath.ts` holds its posix functions, pinned to Node
by a parity spec). A module is pure, whatever its workspace's kind, when no file it reaches sits
in `port/`, `service/`, `adapter/`, `composition/` or `testing/` or imports a Node built-in,
`vscode` or `electron`, and its workspace's compiler program loads no DOM lib;
`readModulePurity` decides it from structure. A library may therefore get role
folders, and its entry stays pure while it re-exports only `domain/`. The core's
domain imports pure modules directly, values included, instead of pinning a copy
of their types. Which modules are pure today is in
[domain imports](../../../docs/adr/role-folders.md#domain-imports). VS Code
checks that a context reaches another only through `shared/`. The repo-level
spec bans import cycles in and between every workspace and a dependency on a
less stable workspace, and applies the role-folder rules below. A fitness
function that can fire on correct code, each dynamic one and a static one such
as host text or a size limit, plugs into `corepack yarn fitness`
(`tools/repo-checks/src/fitness/`), which reports new and existing findings and
never fails a build
([ADR](../../../docs/adr/architecture-enforcement.md#architecture-erosion)).

A webview posts only the commands of its surface list in `libs/shared`, and
narrows its host channel to that list. A new webview surface registers in
`WEBVIEW_SURFACE_COMMAND_TYPES` (`webviewSurfaces.ts`) and gets a row in each
host's surface coverage. `tools/repo-checks/src/webviewCommands.spec.ts`
type-checks every app program (`tsconfig.app.json`) that constructs
`HostApiImpl`, whatever its directory is called, and fails on a constructed
command that is on no list.

## Put each file in its role folder

Each workspace declares its kind in the `"architecture"` field of its
`package.json`: `hexagonal` (core, merge, diff, DMN diff, types, protocol and browser libraries, the BPMN
and DMN modeler packages, VS Code host, bridge, webviews, template builder, the
clipboard, flow navigation, layout, element ID, model navigation, code-link, inline scripting,
element template chooser, append menu and definition search libraries, `tools/repo-checks`,
`tools/architecture-testing`) or `flat` (`bpmn-i18n-extras`, the properties panel fork,
`docs` and `apps/standalone`). A new workspace declares
one too. Only a `hexagonal` workspace has role folders; the first one in a file's
path is its role. A feature library puts diagram-js modules in `adapter/in/` and
the `XLike` slices a `service/` calls in `port/`
([feature library layout](../../../docs/adr/workspace-layouts.md#feature-library-layout)):

```
<context>/
  domain/        pure core: decisions, state transitions, display logic, texts and message tables
  port/          types only: interfaces the services call
  service/       orchestration, session participants included
  adapter/in/    calls into the workspace: commands, message handlers, UI
  adapter/out/   implements a port: VS Code, Node, HTTP
  composition/   wiring (at the root in a host, per context in the core)
testing/         the test kit
index.ts         an entry: a file directly in src/
features/x.ts    an entry too: a file directly in src/features/, one per published features/* subpath
```

`tools/repo-checks/src/architecture.spec.ts` blocks on these, and reads no
file or type name:

1. Every file sits in a role folder or is an entry.
2. `domain/` imports only `domain/`.
3. `port/` imports only `domain/` and `port/`.
4. `service/` imports no `adapter/`, `composition/`, `testing/` or entry.
5. Only `adapter/in/`, `service/`, `composition/`, `testing/` and entries
   import a service.
6. `adapter/in/` and `adapter/out/` never import each other.
7. Only `adapter/`, `composition/` and entries import `vscode`, `electron`
   or a Node built-in other than `path` (`isHostModule`).
8. Only `composition/` and entries import `composition/`.
9. Only `testing/` imports `testing/`; nothing imports an entry.
10. A `port/` file declares only types: no `const`, function, class, enum,
    namespace, `export default`, value export, `import … =` or other
    statement. Re-export an interface with `export type`. Rule 10 keeps its
    own exception list in the same spec; neither a role exception
    nor `convention-coverage` covers it.
11. A `domain/` file declares no async function and uses no `await` or
    `for await`; the call it would wait on belongs to a service.
12. A `domain/` file of any workspace names no global only the DOM declares
    (`document`, `KeyboardEvent`). One Node declares too (`URL`) passes only
    where the config loads Node's types: core, bridge, VS Code, template
    builder, modeler package, repo-checks; not webviews, merge, diff, types.
13. A `domain/` file of any workspace imports no package but a pure module
    (above), type-only imports included; `DOMAIN_IMPORT_EXCEPTIONS` is
    empty.

An object that holds or calls a port (a store, a session with handles) stays
in `service/`, and its decisions move to `domain/` as values it asks for. An
entity that belongs in `domain/` refers to host objects by a uri or an id,
never by handle.

In a webview the UI, its markup and the router for the host's queries are
`adapter/in/`, the host channel and the modeler-library wrappers
`adapter/out/`, the channel's type, the state it persists and the ports a
session calls `port/`, a session that syncs with the host through injected
handles `service/`, pure rules `domain/`, the bootstrap `composition/`, and
`main.ts` the entry.

The merge library has no `port/` or `adapter/`: a file goes into a stage
(`kernel`, `classify`, `decide`, `sources`, `build`, `project`) with `domain/`
and `service/` inside, and a stage imports only `kernel/` and the stages before
it, `build` and `project` not each other. A consumer's `domain/` imports
`@miragon/bpmn-modeler-merge/domain`, never the root entry
([stages](../../../docs/adr/merge.md#stages)).

The diff library is laid out the same way, in folders by concept: `moddle`
(loader, parse result, element model) and `present` (what a pane reads of a
result) import no other folder, `parse` imports `moddle`, `compare` imports
`moddle`, `parse` and `present`, `snapshot` imports `moddle`, `parse` and
`compare`. A pure
importer, a `domain/` file or a library whose entry must stay pure, imports
`@miragon/bpmn-modeler-diff/domain`
([library folders](../../../docs/adr/diff.md#library-folders)).

The types library has folders by concept too (`engine`, `documents`,
`geometry`, `lint`, `merge`, `scripting`, `surface`, `diff`, `elements`,
`references`), with `domain/` inside; only `lifecycle/` (the debounces and the
disposable store) is `service/`, so its root entry is not pure. A `domain/` file
in any workspace imports `@miragon/bpmn-modeler-types/domain`, never the root
entry ([README](../../../libs/modeler-types/README.md#layout)).

The BPMN modeler package keeps its subpath entries directly in `src/`
(`index.ts`, `diff.ts`, `lint.ts`, `viewer.ts`, `design.ts`, `mode.ts`,
`plugins.ts`), and each `/features/*` entry in `src/features/<kebab>.ts`.
`kernel/` is the one kernel and imports nothing outside itself
but `@miragon/bpmn-modeler-types`, `@miragon/bpmn-modeler-browser`, the diff
library's pure `/domain` entry and npm
(`kernelImportViolations`, which the package and core specs share):
`KernelSurface` and `SurfaceCore` in `service/`, the surface handles, the
managers' interfaces, `CoreModelerServices` and the types of what the kernel
DI names hold in `port/`, `BpmnFeature`, the pure feature merge, the four
kernel DI name constants and the vocabulary features meet on (`ThemeMode`,
`ELEMENT_POPUP_MENUS`, `ViewState`) in `domain/`, and the focus and fit-button modules in `adapter/in/`. Each
feature (`modeler`, `design`, `viewer`, `diff`, `bpmnlint`, `clipboard`,
`modeSession`, …) has role folders, with diagram-js and bpmn-js modules, DOM UI
and a factory returning a `BpmnFeature` in `adapter/in/`; `composition/` holds
`createSurface`, the kernel's default modules, the presets and the module
lists. A feature gets from the package only the kernel DI names
(`surfaceMode`, `surfaceRoots`, `debounceInput`, `diagramTemplate`) and what
`kernel/` exports, never another feature, `composition/`, `testing/`, an
entry or the package's own name (package spec), renders only into `surfaceRoots`
(`featuresStayInRoots` spec; exceptions keyed to issues there), imports no host
module, `@miragon/bpmn-modeler-shared` or `@miragon/bpmn-modeler-editor-chrome`, type-only included (package spec), and
declares what another feature must provide in `requires`; a helper it shares
with the kernel goes into `@miragon/bpmn-modeler-browser`. The kernel looks up
no feature's DI name either (package spec): a host reaches a feature only
through the typed accessor in the feature's `service/` (`layoutOf(surface)`,
`lintOf(surface)`), which returns `undefined` without the feature and wraps the
feature's library helpers or its service
([kernel](../../../docs/adr/bpmn-modeler-kernel.md#kernel-di-names)). A type or
constant two features share goes into `kernel/domain/`,
not into one of them, or into
`libs/modeler-types` when `libs/properties-panel` or the core needs it too (the
mode type and the `surface.mode.changed` event name) or it reads with the
engine detection there (`ExecutionPlatformAttributes`). In this package a
`port/` file holds a contract: one a host or an embedder supplies, one a preset
in `composition/` supplies to a feature's service (`CreatePreviewModeler`), or a
handle type a host calls, whose implementation stays in `service/` (a package
exception to the role table above). A surface is the folder with a `port/publicApi.ts` (`modeler`, `design`,
`viewer`, `modeSession`, `templatePreview`); that file also carries its
surface's option and factory types, so a surface alone may name another
folder's `port/` and `domain/` types, type-only. The package keeps no known
exception
([modeler package layout](../../../docs/adr/workspace-layouts.md#modeler-package-layout)).

A `flat` workspace holds no role folder (same spec). ESLint
bans `() => {}` in `adapter/` (`eslint.config.cjs`). The repo-level spec's role
exceptions are empty; a new one lists a pair of files and names the change that
removes it.

A class that implements a port sits in `adapter/out/` or `testing/`. No spec
blocks this; the `convention-coverage` fitness function reports it. It skips a
class that only its own workspace's services build, for that workspace's
ports, when no service takes such a port as a parameter: it reads one as a
handle a host calls. The skip holds in every hexagonal workspace, although the
role table allows such a handle only as this package's exception above. It runs rules 1 to 9 without exceptions, so what an exception excuses shows
as remaining work. The rules and the reasons are in the
[ADR](../../../docs/adr/role-folders.md).

## Trace host and session behavior

VS Code runs the core in-process. Standalone loads that extension through
Theia/Electron, with shell customizations in `libs/standalone-extension`.
IntelliJ renders BPMN and DMN in JCEF, relaying messages through a Bun stdio JSON-RPC
bridge running the core. Mirrors provide synchronous reads of host-owned state.
Check wiring before assuming feature parity:
VS Code registers BPMN, DMN, and Forms, while IntelliJ's bridge registers BPMN and DMN.

For new host functionality, update the core port and affected adapters, and
wire handlers in composition. Inspect the bridge protocol
in `apps/modeler-bridge/src/protocol/domain/` when the RPC surface changes;
its Host→Core handlers are the tables in `<context>/adapter/in/`.

Commands travel webview → host; Queries travel host → webview. For synchronization
changes, trace the webview bootstrap, core modeling service, host document
adapter, and shared flush protocol together. Preserve document authority,
revision checks, own-write echo suppression, and save/close flushing.
`EditorSessionStore` owns editor registration; `WebviewMessageRouter` dispatches
commands. The core `EditorSessionLifecycle` runs every editor session on both
hosts (VS Code's generic `ModelerEditorController` serves all three editor
formats through it); add lifecycle concerns through participants and release
their resources on disposal. The store, router and lifecycle live in the core's
`editorSession/service/`. Diff panes have separate coordination.

## Go deeper and validate

Consult only the specialist guidance needed for the task:

- [tdd](../tdd/SKILL.md): failing spec first, each rule in one pure home.
- [architecture-review](../architecture-review/SKILL.md): review a branch or PR against the fitness function report.
- [bpmn-js](../bpmn-js/SKILL.md): DI modules and diagram interactions.
- [vscode-webviews](../vscode-webviews/SKILL.md) and [vscode-custom-editors](../vscode-custom-editors/SKILL.md): transport, document sync, and lifecycle.
- [intellij-plugin](../intellij-plugin/SKILL.md): bridge contracts, Gradle, and JCEF.
- [i18n-translate](../i18n-translate/SKILL.md): external translations and the local overlay.
- [vscode-ux-guidelines](../vscode-ux-guidelines/SKILL.md) and [bpmn-browser-testing](../bpmn-browser-testing/SKILL.md): host feedback and interactive validation.

Use `corepack yarn` and the owning workspace's checks, including relevant
architecture tests. Consult [adr](../adr/SKILL.md) for public API, dependency,
package-boundary, or protocol changes; update the existing topic in
[docs/adr](../../../docs/adr/README.md), replacing superseded decisions.
