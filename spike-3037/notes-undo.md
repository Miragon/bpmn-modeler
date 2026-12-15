# Spike #3037, last question: can an undo of the own changes survive a peer's change?

Read on origin/main b89919a8f (2026-12-14), diagram-js 15.30.1, bpmn-js 18.33.1 (`node_modules`, same pins as
main's `package.json:247,263`). Read-only: nothing in the repository was changed, nothing was run.

## 1. How it works today

### Where undo lives

- Ctrl+Z, Ctrl+Shift+Z and Ctrl+Y run bpmn-js's own command stack; the result is written as a normal edit
  and merged like any other (`docs/adr/bpmn-editor-undo.md:15-16`).
- VS Code: the keybinding sends `bpmn-modeler.undoInDiagram` / `redoInDiagram` (`apps/vscode-plugin/package.json:620-635`),
  `EditorHistoryController.takeStep` posts an `EditorHistoryStepQuery` to the page, or runs VS Code's own `undo`
  when no BPMN session is found (`apps/vscode-plugin/src/modeler/bpmn/adapter/in/EditorHistoryController.ts:50-61`).
  The page runs it through `editorActions.trigger(step)` (`apps/bpmn-webview/src/adapter/in/surfaceUndoHistory.ts:38-41`,
  wired at `apps/bpmn-webview/src/composition/bootstrap.ts:259`).
- VS Code's custom editor undo model: the BPMN editor is a `CustomTextEditorProvider`
  (`apps/vscode-plugin/src/modeler/editor-session/adapter/in/ModelerEditorController.ts:64,86-88`), so its document undo
  is the shared `TextDocument`'s, which holds every `applyEdit` (ours, designIQ's, reload from disk) and reverts
  whoever changed last (#2990 body, "Today"). It has no per-origin undo; designIQ cannot keep its edits off it
  (#2990, read in `vscode.d.ts` 1.149, not run). Edit > Undo and the palette's built-in Undo still reach it (#3071,
  ADR :42-46). **Neither way can use VS Code's undo model**: it is per document, not per origin. A switch to
  `CustomEditorProvider` with own undo entries would end the shared `TextDocument` that designIQ edits (not checked
  further; it is out of scope of both ways).

### How an outside change clears the history

1. The host's text reaches `importDocument` (`apps/bpmn-webview/src/adapter/out/surfaceDocument.ts:61-75`), which calls
   `surface.reloadDiagram` -> kernel `reloadDiagram` (`packages/bpmn-modeler/src/kernel/service/kernelSurface.ts:244-248`)
   -> bpmn-js `importXML` -> `diagram.clear`.
2. diagram-js's `CommandStack` listens to `diagram.clear` and `diagram.destroy` and calls `clear(false)`: `_stack`
   emptied, `_stackIdx = -1`, no `changed` event (`node_modules/diagram-js/lib/command/CommandStack.js:159-164,240-247`).
3. The page tells `UndoHistoryNotice.hostTextImported` (`surfaceDocument.ts:68-72`, `bootstrap.ts:225`); the domain
   counts **every completed host import** as a reset whatever the stack holds after it
   (`libs/editor-chrome/src/document/domain/undoHistoryReset.ts:33-43`), and the first empty undo shows the hint once
   (`:46-52`, `libs/editor-chrome/src/document/service/undoHistoryNotice.ts:38-42`).
4. Even without `clear`, the entries could not survive a full import: each action's `context` holds object
   references (shape, business object, `oldParent`), and a full import draws new objects. Reverting a dead context
   mutates objects no longer on the canvas (inferred from the handlers below, not run).

A page re-import of its own text (language change) clears silently (ADR :58-59, `surfaceDocument.ts:90-94`). Any way
that keeps history must also survive that, or keep clearing silently there.

### The three command-stack wrappers (call order on an undo, outermost first)

| # | Wrapper | Wraps | Installed at | Does |
|---|---|---|---|---|
| 1 | page undo hint | `undo`, `redo` | `surfaceUndoHistory.ts:48-61`, from `bootstrap.ts:166` (after the surface is built) | `notice.historyStepRequested(canUndo())`, then the step |
| 2 | editing lock | `execute`, `undo`, `redo` | `packages/bpmn-modeler/src/kernel/service/editingLock.ts:303-323`, from `kernelSurface.ts:200` | refuses outside `duringImport` while locked (`:250-262`) |
| 3 | failed-command recovery | `execute`, `undo`, `redo` | `packages/bpmn-modeler/src/kernel/service/commandStackRecovery.ts:20-42`, from `instanceWiring.ts:47-50` / `kernelSurface.ts:198` | ends an open execution, reports, rethrows |

Each later wrapper binds the previous one, so the order is the install order reversed. A fourth wrapper (an undo
guard, see 3.) must sit between 1 and 2: below the hint (so a refused stale step is not mistaken for "nothing to
undo") and above the lock and the recovery (so a lock still refuses first and a throw in a guarded revert is still
recovered). That ordering is exactly the debt the survey named ("three separate wrappers ... whose order matters",
#2008 Results 2026-12-14).

### What a bpmn-js undo actually does (why a kept stack reverts a peer)

- `undo` takes the top action and reverts every action with the same `id` (one user step = one id group)
  (`CommandStack.js:253-275`); each revert runs `handler.revert(context)` with the context captured at execute
  (`:362-380`).
- **Absolute old values:** `UpdatePropertiesHandler.revert` writes `context.oldProperties` back
  (`node_modules/bpmn-js/lib/features/modeling/cmd/UpdatePropertiesHandler.js:156-176`); so does
  `UpdateModdlePropertiesHandler.revert` (`UpdateModdlePropertiesHandler.js:56-61`). If a peer changed that property
  after our edit, undo writes our pre-edit value over the peer's value: a reverted peer (criterion 9).
- **Relative deltas:** `MoveShapeHandler.revert` sets `x - delta.x` from the current position and restores
  `oldParent` (`node_modules/diagram-js/lib/features/modeling/cmd/MoveShapeHandler.js:92-106`). After a peer's move
  the shape ends neither where we had it nor where the peer put it.
- **Cached context on re-execute:** `UpdatePropertiesHandler.execute` reuses `context.oldProperties` if present
  (`UpdatePropertiesHandler.js:94,120`), `UpdateModdlePropertiesHandler.execute` likewise (`:46,50`),
  `MoveShapeHandler` stores `oldParent`/`oldParentIndex` in the context (`:48-49`). A re-apply that replays an old
  action context would carry stale "before" values.
- **Measured already** (#2989, spike branch `spike-2983/incremental-chain`, unpushed, local):
  `incrementalImport.browser.spec.ts:281-336` keeps the stack across a direct canvas patch; "a local undo after a
  peer's rename erased both edits, and after a peer's move it detached the flows from the shape" (#2989 body,
  "Limits"). `:166-194`: applying the peer's change through modeling puts the peer's change on the local stack, so
  two local undos take back the peer's rename.

### What the host does with an undo's result

The undo's result is a normal page edit (`SyncDocumentCommand`, one per change: `bootstrap.ts:487`), merged by
`CrossingEditMerge` (`libs/modeler-core/src/editorSession/service/CrossingEditMerge.ts:42-80`) through
`mergeCrossingEdit` (`libs/shared/src/textMerge/domain/crossingEdit.ts:45-57`). That only protects a peer change
that **crosses the undo in flight**. A peer change the page **already imported** is in the undo's base revision, so
the host sees no crossing and writes the undo whole: the host cannot catch a revert of an imported peer change.
**Whatever way is chosen, the guard against criterion 9 must sit where the undo is computed.**

## 2. What each way needs for an own undo to survive

### Common core: a guarded ("selective") undo

The only safe rule I see for both ways: an own step may be undone only where what it touched is still what it left.
Per step, keep the **after-state** of what it changed (per element id, and per property for property-level). At
undo: if the current state equals the after-state, revert; otherwise refuse the step (the peer wins, as in criterion
3) and tell the user which element. Redo is symmetric (current must equal the before-state). Per step, all or
nothing: the id group (`CommandStack.js:253-275`) must not be half reverted.

This is how a scoped undo works elsewhere (tldraw/Figma/Yjs undo only the own origin; Yjs's undo manager can be
scoped to one origin, per #3037 "Patterns looked at"). How Yjs resolves an undo of a key a remote overwrote was
not checked.

Structural checks the after-state comparison does not cover by itself (must be in the guard):

| Our step | Peer change since | Naive undo does | Guard |
|---|---|---|---|
| create task | peer connects a flow to it, or attaches a boundary event | removes the shape; the peer's flow dangles or goes too: peer reverted | refuse if anything not created by the step references the element |
| delete task | peer deleted its lane / its flow's other end | restores into a removed parent or onto a missing end: invalid file | refuse if parent or ends are gone |
| rename / property | peer changed the same property | writes our old value over the peer's | current == our after-value |
| rename | peer changed another property of the same element | fine at property level; refused at element level | per property, not per element |
| move | peer moved it too, or moved its container | `-delta` from the peer's position; flows detached (#2989) | current bounds == our after-bounds |
| id change | peer references the old id | `elementRegistry.updateId` back (`UpdatePropertiesHandler.js:171`) | refuse if the id was referenced since (not checked further) |

### Way 2: apply again on the page

Needs the incremental import (#2989): only a direct patch keeps the shape objects alive, so the existing stack
entries keep pointing at the live canvas. A full import (still the fallback for structure, ids, types, re-parenting:
#2989 "Limits") clears the stack as today, so **after any structural peer change the history still ends**.

1. **Re-applied commands land on the stack.** `modeling.*` goes through `commandStack.execute`, which pushes the
   action and cuts the redo tail (`CommandStack.js:528-531`). So the re-applied local edit is undoable, and if its
   context is built fresh its inverse restores the **peer's** value, which is what an undo of our edit should do.
   Conditions:
   - Re-apply from a semantic record (command name, element ids, new values), never by replaying the old action
     context: `oldProperties` and `oldParent` are cached in it (`UpdatePropertiesHandler.js:94`,
     `UpdateModdlePropertiesHandler.js:46`, `MoveShapeHandler.js:48`).
   - With a patch the original entry is still on the stack, so the same edit is there twice: the original (stale
     context) under the re-applied one. Two Ctrl+Z, and the lower one reverts the peer. The original must be removed:
     stack surgery on private `_stack`/`_stackIdx` (`CommandStack.js:124,131`), which belongs behind the kernel's
     `upstreamInternals/commandStackInternals.ts` adapter and its shape test.
   - With a full import the stack is empty, so only the re-applied pending edits are undoable; the older history is
     gone (hint as today).
   - The re-apply must run inside `duringImport` (`editingLock.ts:250-258`) or a lock refuses it, and it fires
     `commandStack.changed`, which sends a sync (intended: the edit reaches the host).
2. **Inverse of an edit whose element the peer changed.** Older own entries (already in the peer's text, so not
   re-applied) keep their original contexts across the patch. Their revert is the stale-value / delta problem above.
   They need the guard as a fourth wrapper on `undo`/`redo`, at the position given in 1.; without it criterion 9
   fails (measured in #2989).
3. **The patch itself must not go through modeling** (it would land the peer's change on our stack: #2989 spec
   `:166-194`). #2989's design already applies it directly.
4. `UndoHistoryReset.afterHostImport` must tell a patch (history kept) from a full import (history reset)
   (`undoHistoryReset.ts:33-43`); `HostImportFacts` has no such field today (`:5-9`).
5. Contract: modeler-api L4 says an import erases the undo history, and the Stage B adapter clears after a patch
   too (#2989 body, last line; contract text not checked). A kept history is then a feature of our own hosts only.

### Way 1: merge on the host

The page still receives the merged text. Two options:

- **1a, history on the page:** identical to Way 2's needs (the incremental patch + the guard), because only a patch
  keeps the stack's objects alive. Way 1 alone (host merge + full import) cannot keep the page's stack.
- **1b, history on the host, undo as a revert merge** ("git revert"): the core keeps per editor, per own step, the
  texts before and after (it already keeps revision texts as crossing bases: `crossingEdit.ts:16-24`,
  `CrossingEditMerge.ts:50,56`). Undo = merge(base = after_i, ours = before_i, theirs = current), the peer winning a
  clash; redo = merge(base = before_i, ours = after_i, theirs = current). It reuses Way 1's merge as is: a second
  caller with no mode switch. Costs:
  - The ADR rejected a history kept in the core (for reopen; #3089, #3090: about 2,500 lines;
    `bpmn-editor-undo.md:84-87`).
  - Every undo is a host round trip plus a full re-import (median ~96 ms at 500 nodes, #2008 Results) plus the merge:
    `libs/bpmn-merge` takes 0.7-0.8 s at 500 nodes in one block (#3037 "What is known already") — too slow for a
    key; the line merge is fast but line-granular (`sameLines` refuses any step whose lines a peer touched).
  - bpmn-merge decides per element, not per property (#3037): undo of our colour after a peer's rename of the same
    task would be refused.
  - The page's own stack and the host's history must agree on what one step is. Today one sync goes out per change
    (`bootstrap.ts:487`); panel input has its own debounce and a running import holds syncs (whether held syncs
    coalesce: not checked).
  - Selection and view after an undo come from the re-import, not from bpmn-js's revert (UX: not checked).
  - Memory: two texts per step, e.g. 281 KB x 2 x 50 steps = 28 MB as UTF-8, about twice as UTF-16 (estimate).

### Comparison

| | Way 2 (or 1a) on the page | 1b on the host |
|---|---|---|
| Survives a non-structural peer change | yes, with #2989 patch + guard | yes |
| Survives a structural peer change | no (full import clears) | yes, if the revert merge resolves |
| Granularity of the guard | per element or property, from live objects | as fine as the merge rule (bpmn-merge: per element) |
| Time per undo | bpmn-js revert, ms (not measured) | round trip + re-import + merge, >= 0.8 s at 500 nodes with bpmn-merge |
| New private-API use | `_stack` surgery (re-apply), `_currentExecution` already adapted | none |
| Rejected before | — | core-kept history (ADR :84-87) |

## 3. What can go wrong (criterion 9 and others)

1. **Undo reverts a peer** (criterion 9): a kept entry with a stale `oldProperties` (measured, #2989), a create
   reverted under a peer's flow, a delete restored over a peer's structural change. The host merge does not catch it
   once the peer's change was imported (section 1, last part).
2. **Double entries** in Way 2 with a patch: the original and the re-applied entry; the lower reverts the peer.
3. **Detached flows / invalid files** from relative reverts (measured, #2989) or restores into removed parents.
4. **Partial step**: one action of an id group passes the guard and another fails; a half revert leaves a
   mixed state. Guard per group, all or nothing.
5. **Redo** after a peer's change: same problems mirrored; `execute` with `redo=true` reuses the context
   (`CommandStack.js:528-531`, `_internalExecute(action, true)` at `:281-300`).
6. **Hint semantics**: today a completed import is always a reset (`undoHistoryReset.ts:33-43`); with a kept history
   a refused step needs its own notice ("X was changed by someone else"), and the reset hint must fire only on a
   full import.
7. **Wrapper order**: a guard installed in the wrong place either refuses after the lock lets it through, or hides a
   stale step from the hint (section 1 table).
8. **Edit > Undo / palette Undo** (#3071) and the Deploy and Add-ons fields (#3127) stay outside both ways: they
   reach the document undo or the diagram, unchanged by this spike.
9. **Contract L4** (Stage B): a kept history contradicts "an import erases the undo history" (#2989; not checked in
   the contract source).

## 4. The smallest prototype that answers the question

Base: the unpushed `spike-2983/incremental-chain` branch (local), which already has `openPair()` (local + peer
bpmn-js in one Chromium), `importIncrementally` with a direct and a modeling strategy, and the undo probes at
`incrementalImport.browser.spec.ts:166-194,281-336`. Nothing merges; it is a spike branch for #3037.

**P1, page, Way 2 / 1a (~350 lines):**
- `guardedUndo(surface)` (~150 lines, spike file): on `elements.changed` of an own execute (not inside an import),
  snapshot the step's dirty elements by id (`CommandStack.js:494-511` fires it with the step's dirty set): business
  object attributes, DI bounds / waypoints, parent id, incoming / outgoing / attachers ids. Wrap `undo`/`redo`
  (outside the kernel's two wrappers): compare current with the step's after-snapshot; equal -> run; else refuse the
  whole id group and record why. Element level first; property level only if the matrix shows element level
  refuses too often.
- Re-apply probe: full-import the peer's text, re-execute our pending edit from a semantic record by id, assert one
  stack entry, fresh `oldProperties`, its undo gives the peer's value.
- Matrix spec (~200 lines), C7, direct patch and full import: ours x peer in {rename/rename same element,
  rename/property other attribute, move/move, move/rename, create/peer connects to it, delete/peer deletes lane,
  different elements}. Per case: undo, then redo. Assert: the peer's change intact (criterion 9: 0 reverts), our edit
  reverted or refused with a reason, export re-imports without warnings, flow ends on their shapes.

**P2, host, Way 1b (~120 lines, plain Vitest, no browser):** text fixtures of the same pairs (the crossing
simulation's pairs can be reused): undo = `mergeCrossingEdit({ base: after, ours: before, theirs: current })`
(`crossingEdit.ts:45`), and the same with `computeMerge`/`buildMerged` from `libs/bpmn-merge` (`libs/bpmn-merge/src/index.ts`)
plus the auto-deciding rule Way 1 builds. Count per pair: undo applied, refused, peer reverted (must be 0), result
opens without warning (import in the P1 harness), and time at 500 / 2000 nodes.

Answer it gives: whether an own undo survives (share of applied vs refused steps per relation), whether any undo
reverts a peer (must be 0 of N), and the time per undo for each way. Out of the prototype: the real VS Code chain,
the hint wording, IntelliJ and Orca (not checked).

## Not checked

- Whether held syncs during an import coalesce several commands into one host revision.
- How Yjs's undo manager handles an undo of a map key a remote overwrote.
- The modeler-api contract text of L4.
- IntelliJ, Orca and Theia undo paths (only VS Code read).
- Undo granularity of panel input (its debounce) under either way.
