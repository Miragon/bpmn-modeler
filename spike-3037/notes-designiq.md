# Spike #3037: designIQ's side (read-only)

Read on 2026-12-14. designIQ: `origin/main` 3c55d95 (2026-12-14 23:27), read with `git show origin/main:<path>`
in `<designIQ clone>` (its checkout is the old branch
`soak/main-531-532` and was not touched). Ours: `origin/main` 2c2e685f0. Paths below without a repo
prefix are designIQ's; `bpmn-modeler:` marks ours. Line numbers are those of `origin/main`.

## 1. How the room holds a BPMN model

- One Y.Text per text-shaped file, field `content` (`packages/contracts/src/live.ts:11-12`). BPMN is
  `docShape: "text"` (`packages/notations/index.ts:80-90`); only the board is `"structured"`
  (`packages/notations/index.ts:184`).
- The Live Host is Hocuspocus: a relay plus persistence (SQLite lineage, write-through to the tree), with no
  merge of its own (`apps/live-host/src/server.ts:1-20`, `:31`). Two writers are merged by the Yjs CRDT on
  each client; no server decides.
- Beside the text, the web canvases keep a canvas-write log (`CANVAS_WRITES_KEY`) and a loss-notice map
  (`CANVAS_LOSSES_KEY`) (`packages/contracts/src/live.ts:31-43`) for the #274 repair.
- A structured shape already exists: `ELEMENTS_KEY` = `Y.Map<elementId, Y.Map<attr, value>>`, `META_KEY` a
  flat map; "attribute-level merge: two users editing different attributes of one EXISTING element
  converge"; concurrent creation of one id is whole-element last-writer-wins
  (`packages/contracts/src/live.ts:14-29`). At rest it is the notation codec's canonical text
  (ADR 0006 decision 4, `docs/adr/0006-notation-plugins-and-structured-doc-shape.md:90-103`).

## 2. How each writer writes, and how two writers merge

| Writer | Write | Merge on a crossing | Path:line |
|---|---|---|---|
| designIQ VS Code binding (our document → room) | `updateText`: `lineDiffHunks(prev, next)` with the default `shrink`, so a one-line change shrinks to its changed characters | Refused pull: `mergeTexts(mergeBase, room, doc)` (mergeLines, `sameOnce`, `edgesClash`); on failure `push()`: "the document's text wins whole", the room's change is reverted, nobody told | `apps/vscode/src/live-binding.ts:186-193`, `:229-237`, `:262-279`; header `:26-33`; `packages/live-client/src/text-diff.ts:319-352`, `:362-379`, `:385-391` |
| Web canvas (bpmn-js via `bindBpmn` → `bindModelSync`) | `writeCanvas(lineDiffHunks(base, next, { shrink: false }))`: whole lines, plus a log entry in the same transaction | `mergedEdit` (mergeLines, else context placement); same lines or a merge that breaks the XML gate → "the remote change wins", conflict toast, re-import | `packages/live-client/src/model-sync.ts:1277-1313`, `:511-527`, `:539-555`; `packages/live-client/src/bpmn-sync.ts:1-30` |
| REST/MCP save on the Live Host | `textChange` = `lineDiffHunks(prev, next)` (shrink), behind a content-hash `baseVersion` | caller gets the current content on mismatch | `apps/live-host/src/application/content.ts:24-33`, `:167-176` |
| Our soak's peer | `updateText` "as designIQ's own clients do" | none | `bpmn-modeler: apps/vscode-plugin/test/soak/peer/peer.mjs:2-5, 36-38` |

Concurrent transactions (neither side saw the other) are not merged by any of these functions: Yjs integrates
both. Both delete the same characters (one deletion), both insertions stay. The #274 safety net only sees it
when every writer in the transaction is a canvas write with a log entry (`model-sync.ts:991-1002`); anything
else counts as a foreign change (`:1014-1015`) and is imported as is; a repair stands down after a foreign
change (`:1170-1175`). The VS Code binding writes no log entry (no `CANVAS_WRITES` in `apps/vscode/src`,
grep on origin/main).

### Measured here with designIQ's own `text-diff.ts` and Yjs 13.6.33

Script: `spike-3037/designiq-yjs-experiment.mts` (two Y.Docs, base
line `<bpmn:task id="T" name="Task 1" />`, each side writes, then they sync).

| Case | Result |
|---|---|
| rename vs rename, both `updateText` (VS Code binding vs soak peer) | `name="Ours 0Peer 0"`; with the client ids swapped `name="Peer 0Ours 0"` |
| `Task 2` vs `Task 3` (shared prefix) | `name="Task 23"`, the shape of "Ours 22" in design-iq#571 |
| VS Code (`updateText`, shrink) vs web canvas (whole line) | `<bpmn:process …>Ours 0` + `name="Peer 0"`: our name lands as stray text inside the process |
| two web canvases (whole lines) | both task lines, duplicate id `T`: what #274 detects and repairs |
| rename vs a new attribute on the same line, both `updateText` | `name="Ours 0" camunda:asyncBefore="true"`: both kept |
| Y.Map: name vs name + another attribute | one name wins whole (the higher client id in both orders), the other attribute is kept; no event says a value was overwritten |

This reproduces criterion 3's 109 mixed names exactly. The third row (VS Code vs a real web canvas) was not in
the soak, whose peer is a plain `updateText` client. I expect bpmn-moddle to warn about the stray text on
import (not checked) and our rename to be lost without a notice on either side.

## 3. Why ours first fails, step by step

Ours first means our page's write reaches VS Code's document first.

1. Our host writes the rename at the current revision: no crossing for us (`bpmn-modeler:
   libs/modeler-core/src/editorSession/service/CrossingEditMerge.ts:70-83` merges only an edit made against
   an older revision, against the document's current text).
2. designIQ's binding pushes the document to the room (`live-binding.ts:84-87`, `:186-193`).
3. a. 109 of 139: the peer's rename was already on its way. Yjs integrates both character insertions: a
   mixed name in the room, then in the document via the binding's pull, then on our page as an outside
   change. No function on any side sees three texts, so nobody is told (#2008 Results, row 3; design-iq#571).
   b. 30 of 139: the peer's change reached the room first, but VS Code refused the binding's pull because
   our write changed the document first. `mergeTexts` clashes on the line and `push()` writes the document
   over the room. The peer's rename is reverted and that peer is not told (`live-binding.ts:265-279`).

In both cases the crossing is decided outside our host and page. Our side only gets the result, as an
ordinary later outside change.

## 4. Answer: does Way 1 or Way 2 fix criterion 3 when we are first?

**No. Ours first needs designIQ to change.**

- Way 1 (merge on the host) runs only when the page's edit is based on a revision the document has left
  (`CrossingEditMerge.ts:42-58`). In ours first it never runs, and the peer's text never reaches VS Code as
  a third text.
- Way 2 (apply again on the page) re-applies a pending local edit after a peer's import. In ours first our
  edit is no longer pending: it was written and confirmed. The page later imports "Ours 0Peer 0" as the
  peer's change.
- No shape of our write helps. The binding re-diffs whatever we write (`updateText` → `lineDiffHunks` with
  shrink), so a whole-line or per-property write from our host reaches the room as changed characters
  anyway.
- Guessing on our side is unsafe. Our host could suspect a mixed value, such as an outside change to the
  property we just wrote whose new value contains ours. But "Task 23" and "4Peer 4" have no reliable
  inverse, and a corrective write would be one more crossing that reverts a peer.

Way 1 and Way 2 do help the peer-first order: a merged result is a normal document change, and the binding
carries it to the room (`live-binding.ts:186-193`). The room may move again in that window, and then the
same Yjs character merge applies.

## 5. What designIQ would need to accept for Way 1 or Way 2 to reach everyone in the room

The options run from small to large. The first two give "one wins whole, the loser is told" (criterion 3).
Only the last two give "both kept per property" to the whole room.

| # | designIQ change | Fixes | Cost / limit |
|---|---|---|---|
| D1 | Failure rule of the binding's merge: on a clash the room wins and the document follows, or the reverted side is told (already listed as an open item in #2008) | the 30 "document wins whole" | `live-binding.ts:271-279`. Our side then sees an outside change that resets our property. To tell our user, our host or page needs a rule such as "an outside change set back a property of our last write", which is a small use of `libs/bpmn-diff` (not built). |
| D2 | The VS Code binding writes whole lines (`shrink: false`) and a canvas-write log entry, so the #274 overlap detection and repair also cover VS Code; the loss notice (`CANVAS_LOSSES_KEY`) is shown in VS Code by designIQ's extension | the 109 mixed names, becoming one winner plus a notice | `text-diff.ts:331`, `model-sync.ts:991-1021`, `:1133-1206`. The binding has no canvas export to repair with, so it must stand down or push the document. A rename against another attribute on the same line, which character-merges cleanly today (experiment row 5), becomes a conflict. Still line level. |
| D3 | A pluggable notation three-way merge: designIQ calls a BPMN merge (Way 1's rule as a pure package we publish) where it merges today: `mergeTexts` in the binding and `mergedEdit` in model-sync | same-element crossings that pass through a client's merge function, for VS Code and the web | `live-binding.ts:233`, `model-sync.ts:511-527`. It does not reach the concurrent transactions Yjs integrates itself (the 109): no client function sees those. So it needs D2 beside it, and a new dependency from designIQ on our merge (size and parse cost measured on #3037: 0.7–3.1 s for `libs/bpmn-merge`). |
| D4 | BPMN as a structured room: element map plus a BPMN codec. This is the "shared element map" question #3037 gives designIQ; `docs/platform-concept.md:371-373` already names it as v2 ("commandStack events into a Y.Map model … the engineering is substantial") | all text artefacts at the source; different properties of one element merge for everyone | See below. |

### What D4 would change, and what it would need from us

- **Gained:** no mixed names and no stray text. Different attributes of one element merge in every client
  (experiment row 6). The canvas could apply a peer's element change through the modeling API (Way 2
  turned around: the peer's change, not ours, is applied by id), and a `Y.UndoManager` scoped to one origin
  makes undo across a peer's change possible.
- **Not gained:** the same property is last-writer-wins, decided by Yjs client id, not by time, and
  silently (experiment row 6). Criterion 3's "the user is told" still needs a designIQ notice, for example
  by comparing a key's value after a remote transaction with one's own concurrent write. Granularity is a
  design choice with silent losses: bounds as one value or x/y separately (a move against a move could
  mix x and y), extension elements whole (two different input mappings would then be last-writer-wins and
  one lost) or per child. The codec's property granularity must match the per-property rule Way 1 uses.
- **Needs in designIQ:**
  - A BPMN codec. The at-rest text must stay what bpmn-js exports, because git, the validator and VS Code
    read it (ADR 0006 `:90-103`), and designIQ serializes as we do (#2008).
  - A two-way VS Code lane. Today a structured room is read-only in VS Code (ADR 0006 amendment
    `:209-216`; `apps/vscode/src/structured-room.ts:1-12`; `apps/vscode/src/extension.ts:36-39`,
    `:627-629`), so with BPMN on today's structured lane our editor would become read-only through
    designIQ.
  - An element-wise write against the writer's own base. `reconcileSnapshot` brings the room to `next`
    whole and deletes elements and attributes the writer has not seen (`packages/live-client/src/structured.ts:63-99`).
    Fed by a VS Code document that lags the room, it would revert peers.
- **What designIQ would accept from us:** the change between two BPMN texts as element-id and property
  operations (what `libs/bpmn-diff` computes), or the codec itself, built on our model reading. Our plugin
  keeps seeing only a TextDocument (#2008, "Our plugin only sees a text document"), so designIQ's VS Code
  extension would run that differ on each document change: document text → ops on the maps, and maps →
  canonical text → document. A side channel between the two extensions is the alternative; it couples them
  and was not looked at.

### Stage B note (web app mounts our modeler)

Every contract modeler runs on `model-sync` (`packages/live-client/src/miragon-sync.ts:1-40`). Its crossing
rule is line merge or give way (`model-sync.ts:1277-1313`). For Way 2 to apply in designIQ's web app,
`model-sync` would have to hand the crossing to the modeler (import the peer's text, let the modeler apply
its pending operation again, then export) instead of `mergedEdit`. That is a contract extension. Not checked:
whether `@miragon/modeler-api` 2.0.0 has a hook for it. #2008 says the contract's text-merge export is out
(#2214).

## Not checked

- Real-chain behaviour with a real web canvas as the peer (VS Code shrink vs canvas whole line): only the
  experiment above. Whether bpmn-moddle warns on the stray text was not run.
- Whether design-iq has an issue or plan for BPMN on the structured shape beyond `platform-concept.md:371-373`
  and `:442` (M4 "v2 options"): issue search found #126 (dark launch, closed) and #274, nothing BPMN-specific.
- design-iq#571 has no comment from the maintainer (0 comments on 2026-12-14).
- The board renderer's own store (in Miragon/modeler-suite) and whether it tells about LWW losses.
