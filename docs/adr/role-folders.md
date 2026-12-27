# Role folders

- Status: accepted
- Last reviewed: 2026-12-25

## Context

A fitness function reads folders, imports and types, never a file or type name.
A folder therefore has to state the role a file is meant to have, and its
imports show the role it has. The convention is hexagonal (ports and adapters),
applied to every workspace that declares it.

## Decision

Each workspace declares a kind; [workspace layouts](workspace-layouts.md) lists the kinds
and where each sort of workspace puts its role folders.

### Roles and rules

In a `hexagonal` workspace the first role folder in a file's path is its role
and the path before it is its context (`modeler/bpmn/service/x.ts` is the
`service/` of context `modeler/bpmn`). The layout below a role folder is free.
A file directly in `src/` is an entry (`index.ts`, `main.ts`), and so is a file
directly in the entry folder `src/features/` (`ENTRY_FOLDERS` in `roleFolders.ts`),
one per published `features/*` subpath, so a package with many subpaths keeps its
root readable. A file deeper in `features/` is placed by its role folder. The name
holds in every `hexagonal` workspace, like a role folder's, so no manifest lists it;
the cost is that rule 1 no longer reports a module misplaced directly in any
`src/features/`, only rule 9 at its importers.
Technology gets no role folder; it shows in the imports.

| Folder | Holds |
| --- | --- |
| `domain/` | the workspace's pure core: decisions, state transitions, display logic, texts and message tables; it calls no port and holds no handle |
| `port/` | types only: interfaces that services and inbound adapters call and outbound adapters implement |
| `service/` | orchestration, including the core's editor-session participants |
| `adapter/in/` | calls into the workspace: commands, webview and RPC message handlers, UI |
| `adapter/out/` | implementations of a port: VS Code, Node, HTTP clients |
| `composition/` | wiring: at the workspace root in a host, `<context>/composition/` in the core |
| `testing/` | the test kit |

Every rule blocks, because each is static: rules 1 to 9 read only folders and imports,
rules 10 and 11 the syntax of a `port/` and a `domain/` file, 12 its symbols, 13 its imports:

1. Every file sits in a role folder or is an entry.
2. `domain/` imports only `domain/`, so the domain decides and does not call
   out through a port.
3. `port/` imports only `domain/` and `port/`.
4. `service/` imports no `adapter/`, `composition/`, `testing/` or entry.
5. Only `adapter/in/`, `service/`, `composition/`, `testing/` and entries import
   a service; an entry may re-export one (the core's barrel is how hosts reach
   its services).
6. `adapter/in/` and `adapter/out/` never import each other, in any context.
7. Only `adapter/`, `composition/` and entries import a host module
   (`vscode`, `electron` or a Node built-in other than `path`).
8. Only `composition/` and entries import `composition/`.
9. Only `testing/` imports `testing/`, and nothing imports an entry.
10. A `port/` file declares only types: interfaces, type aliases and type-only
    exports. The value types, errors and pure functions a port names stay in
    `domain/`, so the domain never imports a port. The check reads syntax and
    resolves no re-export, so a re-exported interface says `export type`. A factory
    is a function type, so it stays a port; an interfaces-only rule would move the
    webview channel types out of `port/`. The guard keeps its own exception list,
    so a role exception does not excuse a port file.
11. A `domain/` file declares no async function and uses no `await` or
    `for await`: a domain that waits, waits on something outside it, and that
    call belongs to a service. It sits beside rule 10 in the repo-level spec, not
    in the lint config, because that spec knows each workspace's kind; the adapter override
    is in the lint config only because `no-empty-function` already said it. A function that
    returns a promise without `async` is not read.
12. A `domain/` file of any workspace names no global only the DOM declares (`document`,
    `KeyboardEvent`), resolved by symbol, not a drifting name list, in the TypeScript 6 JS
    API program of the first config, root first, that compiles it; preact adds the DOM to
    every such program, but the native build of merge, diff and types stays DOM-free. Its
    `types` decide: the core, bridge, VS Code plugin, template builder, modeler package and
    repo-checks load Node's, so a global Node declares too (`URL`, `console`) passes; in the
    webviews and merge, diff and types it is reported.
13. A `domain/` file of any workspace imports no package but a pure module, type-only
    imports included ([domain imports](#domain-imports)).

Rule 6 follows `adapters.dontDependOnEachOther` of Hombergs' buckpal by direction rather
than per adapter, because one technology spans contexts here.

### Domain imports

Every workspace's `domain/` imports `domain/` (rule 2) and a pure module, value imports
included (rule 13, in the repo-level spec). Purity is decided per imported module, whatever
the kind of its workspace. A module is pure when no file it reaches sits in a `port/`,
`service/`, `adapter/`, `composition/` or `testing/` folder, none imports a platform module (a
host module of rule 7, or `path`), and the program the native compiler builds from its
workspace's tsconfig, and from each config it references, holds no DOM lib file. Imports are
followed to the file, through relative imports and the `tsconfig.base.json` aliases, into any
workspace. The program holds every file the module reaches, so a DOM-free module of another
workspace keeps it pure, and it shows the DOM however it came in: the `lib`, the default lib,
or a `/// <reference lib="dom" />` in a declaration it loads, as preact's JSX types do once a
`.tsx` file is in it. `readModulePurity` (`tools/architecture-testing`) decides it from
structure; no list names a package.

Pure today: the entry of `shared` and the `/domain` entries of the core, diff, merge, types and
architecture-testing libraries, not their root entries or the DMN diff's, which re-export `service/` modules,
nor `shared`'s `/crossingEdit` entry, which re-exports the merge service that takes a route layout
([routes](crossing-edit-geometry.md#placement)). The core's
(`@miragon/bpmn-modeler-core/domain`) holds what the bridge's and VS Code's `domain/` files use;
its lib config leaves the DOM out; its spec config, outside the core's `references`, keeps it.
`shared` compiles without the DOM since its page runtime moved to `editor-chrome`, so a `domain/`
file may import the protocol (`Query`, `Command`) and the core's merge-view rules can move from
`diff/service/` to `domain/` (#2780). Not pure: `editor-chrome` and `modeler-browser` (widgets
and no rule, so no `domain/`; its rules live in `modeler-types`), which compile with the DOM.
The core's domain imports no `path` either: it computes workspace paths with
`kernel/domain/posixPath.ts`, the five `path.posix` functions it used, so its domain modules
reach no platform module. A copy of Node's normalisation drifts unless checked, so a parity spec
compares each function with `node:path` over a table of edge cases and every path of up to five
characters, `relative` over absolute pairs, reading a relative input from `/`, as the domain has no working directory.

- **Why:** a pinned copy of a pure library's type (`StageRefusal` of the merge
  library's `MergeRefusal`) only hid that the core speaks that library's language,
  and a hand-kept package list drifts (#2049).
- **Cost:** the core's domain depends on those libraries' APIs, so a change there
  breaks the domain at compile time. The DOM half holds only while each workspace
  with a pure module runs its own no-DOM compile (`build`, its Vitest target's
  typecheck) in CI, specs included, since the referenced spec config is read too, and it reads the native compiler that compile uses:
  TypeScript 6 loads preact's JSX runtime, and with it the DOM, into every program
  under the base config's `jsx` options. Each workspace that owns an imported
  module costs one compiler run; a config the compiler refuses, or no tsconfig, reads as
  the DOM. The DOM is read per workspace, so a library whose `service/` needs the
  DOM makes its `domain/` impure too. A workspace import no alias resolves cannot
  be followed and reads as impure. An npm package is a leaf that is not followed,
  and Node globals (`process`, `Buffer`) have no import to read.
- **Kind:** not read, and that is what lets the libraries get role folders
  (decided 2026-11-23): the logic libraries, which do no I/O, get feature or stage folders
  with `domain/` (pure core) and `service/` (orchestration) inside, no `port/` or `adapter/`;
  `modeler-browser` renders DOM, so its widgets sit in `adapter/in/` as a webview's do.
  `bpmn-merge` ([stages](merge.md#stages)), `bpmn-diff` and `dmn-diff`
  ([library folders](diff.md#library-folders)) and `modeler-types`
  ([types library folders](workspace-layouts.md#types-library-folders)) have them. An
  entry that re-exports only `domain/` stays pure, and so does every library that
  imports it; an entry that re-exports a `service/` is not, so a pure importer then
  imports a domain-only entry by subpath, which needs a `tsconfig.base.json` alias to
  be followed. The importer need not be a `domain/` file: `modeler-types`'
  `engine.ts` does because the merge's domain entry reaches it.
- **Scope:** every workspace, in the repo-level spec. `DOMAIN_IMPORT_EXCEPTIONS` is empty; it
  would key an exception by file.

### Placement

- The BPMN element model of diff and merge lives in `bpmn-diff` and
  `bpmn-merge`, and the BPMN rules browser code shares with the core in
  `modeler-types` ([domain imports](#domain-imports)). The document-level rules
  only the core applies stay in its `kernel/domain/BpmnDocument.ts`: engine and
  version detection, new-model scaffolds, migration stamping and the process to
  deploy. A rich domain model stays the goal and is built in the libraries
  (#2562, B4 and B6).
  - **Why:** a classification on 2026-11-23
    ([#2562](https://github.com/Miragon/bpmn-modeler/issues/2562#issuecomment-7105424934))
    found few `domain/` files that hold rules about BPMN; most hold display
    logic, message glue, editor state, policy and tables. The hexagon pays at the host seam (core ports with host
    adapters, fakes and contract suites), not through a rich domain.
  - **Cost:** the name still reads as a domain model, so the table above, not
    the name, says what a `domain/` holds.
- The core's session participants are in-core reactions that
  `EditorSessionLifecycle` drives, so they sit in `service/`.
- An object that holds or calls a port, such as a store or a session with
  handles, stays in `service/`; its decisions move to `domain/` as values it asks
  for. An entity that belongs in `domain/` refers to host objects by identity, a
  uri or an id, never by handle.
- Webviews: UI, markup and the router for the host's queries are `adapter/in/`;
  the host channel and the modeler-library wrappers `adapter/out/`; reducers and
  pure rules `domain/`; the bootstrap `composition/`. The host channel's type
  and the persisted state are `port/`, so UI and host adapter share them without
  importing each other. A document session that syncs the modeler with the host
  through injected handles is `service/`.
- The bridge serves host RPC through handler tables in
  `<context>/adapter/in/`, plain maps from method to handler bound to the `Rpc`
  peer by `composition/bindHandlers`, so no handler imports the transport. Out
  adapters that mirror host state implement a port the handlers take, so a
  handler keeps its order against the core (settings applied before a session's
  participants run).
- A library that does no I/O, such as `bpmn-merge`, `bpmn-diff` and `modeler-types`, has only `domain/`
  and `service/`: the hexagonal rules fit it unchanged, as those for ports, adapters and
  composition find nothing to read. What awaits a parse or a write sits in `service/`
  (rule 11), the rules it applies in `domain/`; the merge and diff libraries still keep some
  beside their parse ([stages](merge.md#stages), [library folders](diff.md#library-folders)).
- The template builder library keeps the engines' data in `domain/catalog/` and the rules
  over it in the rest of `domain/`; its own spec checks that the catalog holds no rule and
  that only `adapter/in/` imports Preact or a stylesheet.

### Migration

Every `hexagonal` workspace sits in role folders and the role exceptions are empty. A move
that cannot split a file lists that pair of files as a `KnownException` naming the change that
removes it; the stale-exception check drops it once it no longer matches. The
`convention-coverage` fitness function runs the same rules without exceptions
and so reports what the list excuses as remaining work
([architecture enforcement](architecture-enforcement.md#fitness-functions)).

## Alternatives rejected

- Hombergs nests `port/` and `service/` under `application/`; the flat variant
  keeps the roles with one folder less and no rule needs the grouping.
- Evans keeps repository interfaces in the domain; a role folder inside another
  makes the role ambiguous by path and rule 2 needs `domain/` and `port/` apart.
- `session/` as a role would split one application layer in two without a rule
  that tells them apart.
- The test kit in `adapter/out/`: `createTestHost` wires services, which rule 5
  forbids there, so `testing/` is a role.
- Detecting a port by type would flag a correct helper that implements none; the
  folder states the role and `convention-coverage` reports a port implemented
  outside `adapter/out/` and `testing/`.
- Only type imports from pure libraries: their functions are as pure as their
  types, so the domain would reach them through a service for nothing.
- Purity per workspace kind, a `flat` precondition: a library that gets role
  folders would turn impure, with every library that imports it, and the core's
  domain imports of them would fail.
- The DOM per module, such as a DOM-free subpath of `modeler-types`: a module has
  no compiler of its own, so its DOM-freeness would rest on whichever DOM-free
  workspace happens to import it.
- The tsconfig `lib` as proof of no DOM: a `/// <reference lib="dom" />` in any
  declaration the program loads adds it back, and preact's JSX types carry one.
- A domain interface for a handle that the port re-exports: the domain would call
  a host object through it, the call out that rule 2 exists to prevent.

## Enforcement

[Repo-level architecture spec](../../tools/repo-checks/src/architecture.spec.ts) (`RULES_BY_KIND`
applied to every workspace of that kind, rules 10 to 13), the [core
spec](../../libs/modeler-core/src/architecture.spec.ts) (contexts, kernel imports), the [merge
library's spec](../../libs/bpmn-merge/src/architecture.spec.ts) (stages), the [diff library's
spec](../../libs/bpmn-diff/src/architecture.spec.ts) (folders), the [DMN diff library's
spec](../../libs/dmn-diff/src/architecture.spec.ts) (folders), the [types library's
spec](../../libs/modeler-types/src/architecture.spec.ts) (folders), the [modeler package's
spec](../../packages/bpmn-modeler/src/architecture.spec.ts) (kernel imports, subpath gates) and the
lint override that bans an empty function in an adapter (`**/src/**/adapter/**`, #2053).
