# Spike #3037, Way 2: apply the local edit again on the page

Read-only survey of origin/main b89919a8f (fetched 2026-12-14). Upstream sources read from the
worktree's node_modules, which match main's pins: bpmn-js 18.33.1, diagram-js 15.30.1,
bpmn-js-properties-panel 5.65.4 (packages/bpmn-modeler/package.json on origin/main).
"Not checked" marks what I did not run or read.

## 1. How a local edit is made and what the page could record

- Every edit is a diagram-js command: `CommandStack.execute(command, context)` pushes an action
  `{ command, context, id }` and runs the handler (node_modules/diagram-js/lib/command/CommandStack.js:176-188).
  Nested commands from a handler's `preExecute`/`postExecute` share the root's `id`
  (CommandStack.js:475-490) and are logged in `_stack` in execution order, so a `preExecute`
  child is logged before its root (CommandStack.js:422-470, 527-533). The root of a user step is
  therefore not "the first action of an id group"; it is the call of `execute` made while no
  execution is open.
- The kernel already wraps `execute`/`undo`/`redo` with a depth counter to find the outermost call
  (packages/bpmn-modeler/src/kernel/service/commandStackRecovery.ts:24-41, wired in
  instanceWiring.ts:47-50). A recorder of root steps fits the same seam.
- The stack is emptied on every `diagram.clear` (CommandStack.js:159-163, default priority), and
  `ImportCarry` captures at priority 2000 before that (packages/bpmn-modeler/src/kernel/service/importCarry.ts:54-56),
  so a carry participant can still read what was done since the last import.
- Contexts hold **object references**, not ids: `element`, `shape(s)`, `connection`, `newParent`,
  `source`, `target`, and for panel edits `moddleElement` plus `properties` that may hold moddle
  objects or whole arrays. A detached old object still carries its `id`, so ids can be read at
  capture time, but moddle children without ids (extension elements, list items) have no address
  in the new tree.
- Handlers leave before-values in the context after execute: `oldLabel`
  (node_modules/bpmn-js/lib/features/label-editing/cmd/UpdateLabelHandler.js:86-88), `oldProperties`
  (bpmn-js/lib/features/modeling/cmd/UpdatePropertiesHandler.js:120,
  UpdateModdlePropertiesHandler.js:46-50), `oldBounds` (diagram-js/.../MoveShapeHandler.js:45,
  ResizeShapeHandler.js:57), `oldWaypoints` (UpdateWaypointsHandler.js:8,
  ReconnectConnectionHandler.js:29-39). The root `elements.move` context keeps only `delta` and
  `closure` (MoveElementsHandler.js:19); the old positions are on the nested `shape.move` contexts.
  A recorder that reads the before-value itself before `execute` avoids walking nested actions.
- Which command a user action issues (checked for these):
  - label editor: `modeling.updateLabel` -> `element.updateLabel` `{ element, newLabel, newBounds }`
    (bpmn-js/lib/features/label-editing/LabelEditingProvider.js:500).
  - panel Name of a flow element: `modeling.updateProperties(element, { name })`
    (bpmn-js-properties-panel/dist/index.esm.js:3607-3611); Name/Id of a referenced object
    (message, error, ...) `element.updateModdleProperties` with `moddleElement` (index.esm.js:15180-15196).
  - panel structural edits: `properties-panel.multi-command-executor` with a list of sub-commands
    (index.esm.js:2013, 59 uses); e.g. a new error replaces `definitions.rootElements` with
    `[...root.get('rootElements'), error]` (index.esm.js:2730-2767).
  - type change: `shape.replace`; the id is kept by `ReplaceElementBehaviour`
    (bpmn-js/lib/features/modeling/behavior/ReplaceElementBehaviour.js:108-109).
  - the page's align-to-origin is a root command `elements.alignToOrigin` that moves every element
    (@bpmn-io/align-to-origin/lib/align-to-origin.js:165-172), run by the page after edits
    (packages/bpmn-modeler/src/composition/presets/bpmnModeler.ts:366-370). A recorder must skip it:
    it is derived, not intent.

## 2. Precedent: carries that already re-apply by id after a re-import

All run through `ImportCarry` (`reloadDiagram` -> `carryAcross`, kernelSurface.ts:244-247;
participants in order panel input, gesture, search pad, label editor, kernelSurface.ts:109-118).
Each decides with the same rule shape as Way 2 would: peer wins on the same thing, decided against
a start value.

| Carry | What it re-applies | Address | Peer-wins rule | Cite |
|---|---|---|---|---|
| Panel input | a typed, uncommitted field value, committed as **one normal edit** at the imported revision | element id + field | field's start text vs re-imported text | domain/panelInputAcrossImport.ts:65-90; ADR docs/adr/editing-across-reimport.md:98-127 |
| Label editor | reopens the editor with the typed text | element id (`<id>_label` for external) | label vs the label it opened with | domain/labelEditAcrossImport.ts:38-66; service/labelEditorCarry.ts:86-97; ADR :166-194 |
| Gesture | restarts the drag through its own tool on elements with the same ids; the release edits the new revision | element id | element gone or refuses; waypoint count changed | service/gestureCarry.ts:77-113; domain/dragAcrossImport.ts:17-29; ADR :144-164 |
| List items (panel) | reopens list items | element id + entry id, which is **index based** (`element.id + '-inputParameter-' + index`, index.esm.js:17521) | another element ends the wait | libs/properties-panel/src/viewState/listItemsAcrossImport.ts:24-50 |

The panel input put-back is the nearest precedent: a value the user typed against the old revision
is written again through the panel's own setter after the import, with a per-field three-way check
(start / re-imported / typed). Way 2 is the same rule for edits that were already committed but
not yet confirmed by the host. Gesture and panel input both land on the **fresh** undo stack, so
undo after the import undoes them and nothing of the peer.

## 3. How the page learns that its write crossed

- The page posts `SyncDocumentCommand(content, revisionAtExport)` and gets **no answer**
  (libs/editor-chrome/src/document/service/webviewDocumentSync.ts:213-235; message
  libs/shared/src/protocol/domain/messages.ts:42-51).
- The host checks the revision (libs/modeler-core/src/editorSession/service/EditorDocumentSync.ts:183-201).
  Stale: `CrossingEditMerge.merge` (CrossingEditMerge.ts:42-84). Merged: the core writes it, the
  revision advances (CrossingEditMerge.ts:95-102) and it pushes the merged text as a host file
  (BpmnModelerService.ts:154-162). Refused/stale: a notice on the host
  (domain/droppedEdit.ts:59-72; adapter/in/documentMessageHandlers.ts:31-43). An applied own write
  does not advance the revision (libs/modeler-core/src/editorSession/service/EditorSessionStore.ts:141-146, only on genuine host updates).
- The page sees only pushes: `BpmnFileQuery { content, documentRevision, ... }`
  (libs/shared/src/protocol/domain/modeler.ts:104-175), imported through
  `receiveHostFile` -> `importOnArrival` (apps/bpmn-webview/src/service/documentSession.ts:120-153)
  -> `reloadDiagram` (apps/bpmn-webview/src/adapter/out/surfaceDocument.ts:31,93).
- So the page knows "a newer revision came while I had sent or unsent edits at an older one", but
  **not** whether a given sync was written before the peer's change, merged by the host, or refused.
- Edits made during an import (a resume's included) are held and sent after it, at the imported
  revision (OutboundSync.ts:87-103; webviewDocumentSync.ts:186-206; ADR :84-86). A replay inside the
  resume therefore goes out as a normal write at the new revision without extra plumbing.
- The emulated host already has `crossingEdits: "drop" | "merge"`
  (apps/bpmn-webview/src/testing/hostDocument.ts:37-48), so the crossing simulation can run Way 2
  without the host merge.

### Consequences for Way 2

1. **ABA revert without an acknowledgement.** Our rename x->y is written at N; the peer sees y and
   sets it back to x; the push N+1 shows x. A value check (current == before -> apply) re-applies y
   and reverts the peer (criterion 4). The page needs to know which of its syncs the document held
   before the change: e.g. `BpmnFileQuery` carries the sequence of the last page sync written
   before it (host side: count applied writes in `EditorDocumentSync.sync`). Not present today.
2. **Double handling with the host merge.** If the host merges and the page replays, the result
   converges (`sameOnce` makes the second write `alreadyMerged`, crossingEdit.ts:40-56), at the cost
   of one more import. If the host refuses (`sameLines`) and the page replays a different property,
   the host has already told the user the edit was dropped while the page kept it. Way 2 in a
   product needs the host to stay silent on a stale write of a page that replays (a flag on
   `SyncDocumentCommand`), and the page reports its own drops as `LocalInputLoss` through
   `reportLostEdit` (importCarry.ts:165-177), as the carries do.

## 4. #2989 (incremental import) and libs/bpmn-diff

- #2989 patches renames, moves, resizes and waypoints **directly on the canvas, not through
  modeling**, and falls back to the full import otherwise; a patch clears the undo stack; keeping
  the stack was measured unsafe (an undo after a peer's rename erased both edits). It fires no
  `import.done` (issue text, "Solution in detail"); not checked whether it fires `diagram.clear`
  (no prototype on main). If it does not, `ImportCarry` and a Way 2 participant would not run on a
  patch: Way 2 on top of #2989 needs its own hook there.
- Why re-execute rather than keep the old stack: a kept action's revert uses values captured
  against the old tree; a re-executed command captures fresh `old*` values (see section 1), so its
  undo returns to the peer's state, not to ours-before-the-peer.
- libs/bpmn-diff gives (libs/bpmn-diff/src/index.ts):
  - `computeDiff` -> id lists `added/removed/changed/layoutChanged` (present/domain/diffResult.ts:32-46).
    Element level only, and 393 ms at 2000 nodes per #2989.
  - `elementSnapshots` -> per unit `attributes` by name, `content` (subtree XML without derived
    refs), `layout`, `place`, `parent`, `lanes` (snapshot/domain/elementSnapshot.ts:3-28). That is a
    property-level view for attributes and DI, and an opaque text for child elements.
  - `walkContainment`, `ownAttributeEntries` for a cheap comparer (13.5 ms at 2000 nodes per #2989).
- For Way 2 the before-values come from the command stack, so bpmn-diff is **not needed** for the
  kinds in the prototype. It is needed for the "did the peer touch this element at all" check of a
  delete, and to address children without ids (compare `content` of base and theirs). Cost of
  `elementSnapshots` on 2000 nodes: not checked.

## 5. Edit kinds: re-applicable by id after a full re-import?

"Check" = the per-step peer-wins rule at resume: read the re-imported value by id; equal to our
after-value -> already there, skip; equal to our before-value -> apply through modeling; else the
peer changed it -> drop with a loss; element gone -> drop with a loss.

| Kind | Command | By id after full re-import | Why / caveat |
|---|---|---|---|
| Rename (label editor) | `element.updateLabel` | **Yes** | element or `<id>_label` -> `labelTarget` id; before = `oldLabel`. Replay **without** `newBounds`: they are absolute bounds from the old position (UpdateLabelHandler.js:117-124), and a peer's move of the element would put the label back where it was. An event/gateway rename recomputes the external label bounds; that is not a property the peer set. |
| Rename / property in panel (plain value on the business object) | `element.updateProperties`, `element.updateModdleProperties` with `moddleElement` = the business object or an object with an id | **Yes** for string/number/boolean values | before = `oldProperties`. An `id` change is replayable too (later steps are recorded under the new id). With `elementIdsFollowName` a rename also renames ids: not checked. |
| Move | `elements.move` | **Yes** for shapes and external labels | ids of `shapes`, `newParent`, `newHost`; before = each shape's x/y (and parent). Behaviors re-lay attached flows and lane refs against the peer's diagram, so a peer's explicit waypoints on an attached flow are re-laid out: no property of the moved element is reverted, but a peer waypoint edit can be. Peer moved the same element -> peer wins. |
| Resize | `shape.resize` | **Yes** | before = bounds. `lane.resize` (distributes to siblings) and the space tool (shapes picked against the old diagram, `spaceTool` command) are separate: not in the prototype. |
| Waypoints | `connection.updateWaypoints` (bendpoint, segment) | **Yes**, absolute points | before = `oldWaypoints`. A peer move of an end shape changes the stored waypoints in theirs -> mismatch -> peer wins. `connection.reconnect` by ids of new source/target: yes, same rule on source/target. |
| Label position | `elements.move` on `<id>_label` | **Yes** | label shape id is stable across imports (gesture carry relies on it, ADR :76). |
| Connect two existing shapes | `connection.create` | **Yes, with a fresh business object** | source/target by id; our connection id is unique, so "present" = already there. Replay = `modeling.connect(source, target, { type, id })` via `bpmnFactory`; the old context's connection object belongs to the old tree. |
| Type change | `shape.replace` | **Partly** | id is kept (ReplaceElementBehaviour.js:108-109), but `newData.businessObject` is built against the old tree; replay must re-derive the target (`type`, `eventDefinitionType`, `isExpanded`) and call `bpmnReplace.replaceElement` on the live element. Not in the smallest prototype. |
| Create / append | `shape.create`, `elements.create`, `shape.append` | **Partly** | presence by our new id is a reliable "already there"; parent/source by id. But the created business object (event definitions, template extension elements, `isExpanded`, a sub-process plane `<id>_plane`, a boundary attach, the append's connection with its own id) lives in the old tree and must be rebuilt, e.g. with `moddleCopy.copyElement` as copy-paste does (bpmn-js/lib/features/copy-paste/BpmnCopyPaste.js:51) while keeping the id. Paste (`elements.paste`) generates ids and depends on a clipboard tree: no. |
| Delete | `elements.delete`, `shape.delete` | **Presence yes, safety no** | replaying is easy (delete if present), but behaviors also delete incident flows, including flows the peer just added, and a peer's change to the deleted element would be lost silently. The peer-wins check needs "element and its incident connections unchanged since base": a bpmn-diff `elementSnapshots` compare of base vs theirs for those ids. Not in the smallest prototype. |
| Extension attributes (`camunda:asyncBefore`, `zeebe:modelerTemplate`) | `updateProperties` / `updateModdleProperties` on the business object | **Yes** | plain values on an element with an id. |
| Extension children without id: singleton (`zeebe:TaskDefinition`, `camunda:InputOutput` container) | `updateModdleProperties` with `moddleElement` = the child | **Partly** | address by element id + type when only one child of that type exists; else ambiguous. |
| Extension list items (input/output mappings, headers, properties) | same, or multi-command | **No by id** | items have no id; panel addresses them by index (index.esm.js:17521). A peer's insert shifts the index; a value match on the recorded before-item could relocate, not built. |
| Creating extension elements, root elements (Message, Error, Signal) | `properties-panel.multi-command-executor` with array properties | **No as recorded** | the recorded `properties` hold whole arrays of old-tree objects (`rootElements: [...old, error]`, index.esm.js:2735-2763); replaying them would overwrite the peer's list and mix trees. Needs translation to "add item" intents per entry: out of scope. |
| Align to origin, auto-place, layout follow-ups | `elements.alignToOrigin`, nested | **Do not replay** | derived; they run again on their own. |

Summary: everything that is "set a value of an element that has an id" (name, plain attributes,
bounds, position, waypoints, label) re-applies by id with a per-property peer-wins check. What
creates or deletes structure, or edits children without ids, does not re-apply from the recorded
context: the context holds objects of the replaced tree, and the children have no address.

## 6. Smallest prototype of Way 2 on a full re-import (no #2989, no host change)

Scope: rename (label editor), plain properties (panel), move, resize, waypoints. Everything else
keeps today's path (the host's merge or drop and its notice).

1. `packages/bpmn-modeler/src/kernel/domain/localEditStep.ts` (~90): step union
   `{ kind: "label" | "property" | "move" | "resize" | "waypoints", elementId, key?, before, after }`
   and `localEditAcrossImport(step, reimported) -> apply | alreadyThere | drop{changed|gone}`, with
   bounds and waypoint equality. Pure, specced like labelEditAcrossImport.ts.
2. `kernel/domain/localInputLoss.ts` + lossWording (+~25): a `localEdit` loss kind and its line.
3. `kernel/service/localEditRecorder.ts` (~140): wraps `execute`/`undo`/`redo` at depth 1 next to
   `recoverFromFailedCommands` (instanceWiring.ts:47-50); translates the five whitelisted root
   commands to steps, reading before-values before `execute` and ids from the context; an undo pops,
   a redo pushes back; any other root command marks the window "not replayable" (then today's path
   applies to it).
4. `kernel/service/localEditReplay.ts` (~110): an `ImportCarryParticipant`, first in the list
   (before panel input, so a restored field, a restarted drag and the reopened label editor act on
   the diagram with our edits): `capture()` takes the recorder's steps; `resume(outcome)` drops all
   with a loss on a failed import, else per step reads the live value via `elementRegistry` and runs
   `modeling.updateLabel(el, text)` / `updateProperties` / `moveElements` / `resizeShape` /
   `updateWaypoints`. The commands land on the fresh stack and the sync goes out after the import.
5. Wiring (+~8): kernelSurface.ts:109-118, instanceWiring.ts.
6. Measurement (+~20 in the emulated host): run `peerChangeCrossingSim` with `crossingEdits: "drop"`
   plus an "applied through" sequence on each push so the page replays only syncs the host did not
   write (rules out the ABA revert in the measurement). A same-element pairs run in the browser
   (local edit x peer edit on one element, both kept?) needs a small harness (~120): the existing
   pairs run is offline text merging and cannot exercise a canvas.

Size: ~370-400 production lines, ~300 spec lines, ~140 harness lines: about 800-850 in total.
Above the ~600-line mark, so it should be sized with the user before building (memory
size-before-building). A cut to rename + property + move (~250 production) still answers the
spike's first question (two people, different properties of one element).

## 7. What Way 2 would answer for the spike's questions

- Different properties of one element: kept for the five kinds above by construction (each step is
  checked on its own property). Same property: peer wins and the page reports the drop.
- Undo across a peer's change: replayed steps are new commands on the fresh stack, so Ctrl+Z undoes
  them and returns to the peer's state (their `old*` values are taken at replay). Steps the
  document already held are skipped and therefore **not** undoable; keeping them undoable needs an
  "adopt" command whose revert sets the recorded before-value only while the value is unchanged.
  The undo-reset hint already reads `hasHistoryAfter` (libs/editor-chrome/src/document/domain/undoHistoryReset.ts),
  so a replayed stack would suppress it: not checked end to end.
- Valid BPMN: results are exports of a live modeler where bpmn-js behaviors ran; no text artefacts.
  Import without warnings: not checked.
- Cost: recording is O(1) per command; replay is a few modeling commands per crossing inside the
  import's resume. Not measured. It adds one write round trip per crossing (the replayed edit is a
  new sync at N+1); a peer writing faster than that round trip crosses it again.
- Works in every host and in the Stage B contract adapter, because it lives in the kernel; IntelliJ
  drops crossing edits today (hostDocument.ts:37) and would gain the same. Not checked on IntelliJ.

## 8. Risks

- Needs a protocol addition for a product: an acknowledgement of which page syncs the document held
  (ABA revert, criterion 4) and a host that stays silent on stale writes of a replaying page
  (false "dropped" notices). The prototype can avoid both in the emulated host only.
- Coverage is the set-a-value kinds; create, delete, paste, type change and extension lists keep
  the text merge or the drop. Each new kind needs its own translator, and a new upstream command
  shape silently falls back (whitelist).
- A move re-lays attached flows against the peer's layout, which can overwrite a peer's waypoint
  edit on those flows.
- Ordering inside `ImportCarry`: the replay must run before the other resumes; a replay command
  closes an open label editor if run after it (ADR :170-171).
- #2989's patch path does not go through `diagram.clear` (not checked), so Way 2 needs a second
  hook once the patch lands.
