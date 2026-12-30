# Architecture Decision Records

These living records describe the current architectural decisions of the BPMN
modeler monorepo: the constraints, rationale, rejected alternatives and accepted
costs a contributor needs before changing the design. Coding agents read them
often, so every topic stays small and holds only what the code cannot say. Git
preserves earlier decisions and their evolution.

## Topics

| Record | Owns |
| --- | --- |
| [Architecture and hosts](architecture-and-hosts.md) | Package boundaries, core contexts, the host/core split (core-built text, features built once, listings, focus), shared host caches |
| [Webview protocol and sync](webview-protocol-and-sync.md) | The host/webview seam: private protocol and closed command lists, document sync and the flush reply table, webview bundle and CSP |
| [Telling the user about a lost edit](lost-edit-notices.md) | Write outcomes, the one warning per editor and window, its surface and text, the page's own losses, hosts that show none |
| [Crossing edits](crossing-edits.md) | A page edit made against a replaced revision: where the host merges it, its base, which the page sends, the gate, the conflict rule and the hosts that keep dropping |
| [Routes and labels in a crossing edit](crossing-edit-geometry.md) | The route of a flow both sides re-drew after a move: the order bpmn-js plays them in, the bend rule, the layout port and its one bpmn-js adapter; when a merged label counts as kept |
| [Merging crossing edits per element](element-level-merge.md) | Where the line merge refuses: the merge per element and attribute, the label rule that reproduces bpmn-js or refuses, what it refuses and costs; how only the part of a sync that clashes is dropped |
| [Reading a text for a crossing merge](crossing-edit-reading.md) | The one lexical reading of a text every crossing-merge reader takes: sections hidden, lines as read, markup ids, read once |
| [Crossing edits against designIQ](crossing-edit-soak.md) | The local real-chain soak against designIQ's extension and Live Host: designIQ's code as an input, why it is local, counts checked before they are trusted, what counts as kept |
| [Role folders](role-folders.md) | Hexagonal role folders, the rules that read them, domain imports and placement |
| [Workspace layouts](workspace-layouts.md) | Workspace kinds and where each sort of workspace puts its role folders: feature libraries, the types library, the modeler package |
| [IntelliJ bridge](intellij-bridge.md) | Bun binary, stdio JSON-RPC and protocol contract, process lifecycle and recovery, document causation, host-replicated state |
| [BPMN modeler](bpmn-modeler.md) | Public API and capabilities, surfaces and modes, document identity, mode session and lifecycle |
| [Editing across a re-import](editing-across-reimport.md) | `reloadDiagram` and the view it keeps, the `ImportCarry` seam: panel input, gestures, the label editor and the search pad across an import, the failed-import rule, recovering a command stack after a command throws |
| [Patching a peer's change](peer-change-patch.md) | `reloadDiagram`'s canvas patch instead of a full import: what it compares and writes, added, removed and replaced elements, the export check, held properties the canvas does not draw, what still imports |
| [Marks of an outside change](outside-change-marks.md) | What the BPMN canvas marks after someone else's change: what counts as changed, when a mark goes, why no cap, no author and no trace in the file |
| [Presence of others](peer-presence.md) | How the BPMN canvas shows who else works on the document: designIQ's types, the snapshot message, outlines and names, the list at the top right, colours by palette slot, reading the records of local agents, taking part in a designIQ room |
| [BPMN editor undo](bpmn-editor-undo.md) | The BPMN editor's own undo instead of the document's, the chords the page keeps, its reset hint, the retained page and what a hidden page owes |
| [BPMN modeler kernel](bpmn-modeler-kernel.md) | `createSurface` and its bases, the kernel DI names, the feature and plugin merge, the kernel's default modules |
| [BPMN modeler features](bpmn-modeler-features.md) | Properties panel, themes and locale, linked form previews, transaction boundaries, formatting and cleanup |
| [Canvas corners](canvas-corners.md) | The BPMN canvas's and the DRD's bottom corners and what the top right may hold: re-hosted library controls, the view island's zoom and fit, the zoom keys and the hosts' guard, the bpmn.io watermark |
| [BPMN linting](bpmn-linting.md) | The lint injection contract and tiers, host linting, workspace rule packages: the gate, updates without a reload, asking only when needed |
| [Diff](diff.md) | BPMN and DMN model diff: data libraries and the diff library's folders, navigation order, shared vocabulary and legend, diff panes |
| [Element XML diff](element-xml-diff.md) | One element's XML from both diff versions: what the text holds, the shared selection, steps and resize, the core's request rules and titles, the VS Code group below and IntelliJ's panel |
| [Merge](merge.md) | Three-way BPMN merge: the unpublished library, merge elements, classification, decisions and reference rules, layout side (a pool's lanes from one side), versions merged by hand |
| [Merge build](merge-build.md) | Building the merged file: the shared sources, the parse and prefix map, moving elements and drawings between sides, the checks before it returns, the notes for the reviewer |
| [Merge layout](merge-layout.md) | The merged drawing: broken spots found by geometry, the lanes the build stacks below their pool's lanes, the shapes it brings into their containers or moves off others and when it grows a container or makes room, the flows it re-routes and what a route must keep to, the layout notes |
| [Merge XML editor](merge-xml-editor.md) | The line-wise XML merge of one element in VS Code's merge editor: the internal command, the writable output, the conflict-text prefill, finishing on tab close |
| [Merge view](merge-view.md) | The BPMN merge view in VS Code: opening from Git through its extension's API, the `bpmn-merge:` panes and their identity, where the command shows, the conflict-marker offer, the panes' markers, bar, projections and step lists, hosts |
| [Merge view picking and building](merge-view-picking-and-building.md) | Picks in the core, pad and menu decisions, keyboard commands and their target, badges and outcome cards, building into the working file, overwrite questions, the result comparison |
| [BPMN plugins](bpmn-plugins.md) | bpmn-js plugin format, the `/plugins` loader, discovery, serving from the content-addressed cache, what a plugin can reach |
| [Workspace code allowance](code-allowance.md) | When workspace code may run: the allowance per repository and add-on, approval store, the question flow, host trust |
| [Add-ons](add-ons.md) | The add-on catalog and its view: allow and revoke, page protocol and reveals, brand look, VS Code and IntelliJ placement |
| [Element templates](element-templates.md) | Template preview, template editor and builder, marketplaces, per-user template switches |
| [DMN modeler](dmn-modeler.md) | Separate embeddable package, public API, themes, locale |
| [Form editor](form-editor.md) | Forms inside the VS Code extension, engine version selection, metadata-only edits |
| [Deployment](deployment.md) | Targets, credentials, environment references, execution, freshness ledger, engine reconciliation |
| [Release and publishing](release-and-publishing.md) | Release lines and attribution commits, release PR, npm/Marketplace/Open VSX/Orca publishing, the supported VS Code and IntelliJ versions |
| [Standalone app](standalone-app.md) | Theia and Electron runtime, dependency security overrides, Flatpak Git, built-in languages, Windows packages |
| [Dependencies](dependencies.md) | Private upstream APIs, identity-sensitive bpmn-io pins, TypeScript compilers, vulnerability handling |
| [Linting](linting.md) | Oxlint as the only linter: which rules, exceptions in the config instead of comments, the repo's own rules, a planted violation per rule |
| [Testing](testing.md) | Test environments, fakes and contract suites, test-first for rules, coverage, CI test targets |
| [Mutation testing](mutation-testing.md) | Stryker over every `domain/` folder, the workflow and its stored scores, statistical specs at a small case count |
| [Architecture enforcement](architecture-enforcement.md) | Architecture tests, guarded values, the fitness function report and its functions, architecture review |

## Recording rules

Update or add an ADR in the same change as a significant architectural decision:
package boundaries, public APIs, runtimes, transports, dependencies,
distribution, infrastructure, or a consequential trade-off not apparent from
the code. Routine fixes, naming changes, and dependency bumps without changed
constraints do not need a new decision section.

- **Write the decision, not the code.** A record holds the decision, the
  constraint it puts on future changes, why, the alternatives someone would
  otherwise re-propose, accepted costs and residual risks, and the test or check
  that enforces it. It does not hold how the code works (the code, its specs and
  the skills say that), inventories of classes, methods, messages or files,
  step-by-step flows, measurements, trial results or benchmark tables, per-PR
  history, user-guide content, or lists of proposed future work (use an issue).
  A named type or file is a fine anchor; a paragraph that restates it is not.
  Before adding text, ask what an agent would get wrong without it.
- **Keep topics small.** A topic stays around 300 lines. When a section pushes it
  past that, first cut what the code already says; if the topic still outgrows
  the budget, split off the area that became its own topic and update the table
  above. Update the owning topic rather than adding a file for one feature, but a
  coherent new area, or a topic over budget, gets a file of its own.
- **Keep only the current decision.** Replace superseded text in place, including
  affected context and consequences. Remove completed migration plans and
  obsolete limitations; retain the rationale and alternatives that still explain
  the current choice. Do not append amendment histories or keep superseded
  records alongside their replacements.
- **Give each decision one home.** A change can update several topics. Put
  cross-cutting rules in their owning topic and link to the relevant section
  rather than repeating the rule in every module's record.
- **Use descriptive filenames and section links.** Files live directly under
  `docs/adr/` as `<topic>.md`, without sequence numbers or category directories.
  Keep headings stable where possible, repair incoming links when moving a
  section, and update the table above when adding or changing a topic.
- **Use Context / Decision / Consequences**, with optional Alternatives and topic
  subsections. A topic with more than four sections needs a short contents list.
- **State status and last review date.** `Status: accepted` describes the current
  record; `Last reviewed: YYYY-MM-DD` records the review, not a new decision date
  for all its contents. Clearly mark a proposed section if a choice is still
  pending.
- **Check source and enforcement.** Link the architecture tests or build checks
  that hold the decision. Resolve partial amendments against the current
  implementation; do not invent intent when code and the recorded rationale
  disagree. Identify inferred rationale for review. Retain issue/PR references
  when they provide useful evidence, without making readers reconstruct the
  decision from them.

Consult Git history for superseded choices; the working tree is the current
reference.

## Publication

ADRs are contributor documentation. `docs/.vitepress/config.ts` excludes
`adr/**` from the published site. Do not add these records to its sidebar;
published contributor guides can link to their GitHub source.
