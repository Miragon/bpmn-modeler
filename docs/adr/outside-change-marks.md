# Marks of an outside change

- Status: accepted
- Last reviewed: 2026-12-30

## Context

A co-writer's or an agent's change redraws the open BPMN diagram without saying what changed, so in a
large model it goes unnoticed. How such a text reaches the canvas is in
[Patching a peer's change](peer-change-patch.md) and
[Editing across a re-import](editing-across-reimport.md).

## Decision

Every element that a `reloadDiagram` text creates or changes is marked until the user selects or edits
it ([#3029](https://github.com/Miragon/bpmn-modeler/issues/3029)). The feature `outsideChangeMarks` lives
once in the package, on the modeler and the designer, so every host has it. The kernel compares and
`diagramReloads` tells its listeners, since only the kernel holds the shown definitions before the patch
or the import changes them.

- **The shown diagram against the incoming text**, not the last text against the new one: a text merged
  with our edit then marks only the other side's part. A text that says what the canvas shows marks
  nothing.
- **Our own edit is no outside change, also where a text lacks it.** When a merge outlasts the hold
  ([Document sync](webview-protocol-and-sync.md#document-sync-and-flush)), the canvas shows the peer's
  text without our edit first and the merged one after. Both differ from the canvas in our elements, so
  an element is left out when we edited it and the text has it as our own text had it: the text the
  edits were made on where it takes them off the canvas, our export at the sync it names where it brings
  them back. The page hands these texts to the
  reload through `unpublished-editing`; the public `reloadDiagram(xml)` is unchanged.
  - *We edited it* is part of the rule: a peer's change set back to its old value equals our text too.
  - A revert of our settled edit and a clash the peer won are still marked, since the text then differs
    from ours.
  - Gaps, marked as before: an element we edited both before and after the first text was shown, as the
    merge equals neither export and the marks compare whole elements; and a merge that a further outside
    change overtakes during its write, as that text does not name our sync yet.
  - *Each import counts on its own*, as an export made after the first text lacks the earlier edit.
  - The page keeps eight texts since the last import and as many for each of the last three whose edits
    are off the canvas, since a host settles a plain write without a word and each text is a whole
    document. Where one is gone it marks as before.
  - Rejected: comparing with our last edit alone, which hides a real revert.
- **A comparison of its own.** `comparePeerChange` answers how to write a change into the live model and
  gives up where the full import must run; the marks must tell every text apart. `outsideChangeBetween`
  shares its reading of a property (`sameValue`, `stored`) and not its result. It runs on every reload,
  patched or imported.
- **The element the user would look at.** A change nothing draws counts for the element that shows it (a
  timer for its event, a process for its pool), a label for its element, a connected flow for itself and
  not for its ends, a new element for itself and not for its container. What bpmn-js or another writer only
  spells otherwise (`isMarkerVisible`, a DI id) is no change.
- **Page state only.** A canvas marker and an outline reach neither the export, the sync, the undo stack,
  the diff nor the merge view.
- **Seen when selected or edited.** Our command clears the mark of what it changed, an undo included. A
  change that reaches the selected element is marked too and goes once the selection moves. The
  selection changes a reload makes by itself clear nothing.
- **No author, one look.** Our hosts do not know who wrote a text. Presence, which names people, is
  [a feature of its own](peer-presence.md).
- **Every outside text counts**, the user's own in a text editor and a Git checkout included: the page
  cannot tell them from an agent's write. The BPMN editor's undo runs its own command stack
  ([BPMN editor undo](bpmn-editor-undo.md)) and so marks nothing; an undo in a text editor beside it does.
- **Not colour alone, and no stroke of BPMN's.** A dashed outline outside the shape and a halo on a
  connection: dashes on the shape itself would read as a non-interrupting event or a message flow.
- **A removed shape** leaves a dotted outline on the plane that held it. It cannot be selected, so the
  user's next click, selection or edit on that plane takes it away, though not within four seconds: a
  click in the moment of the change was not meant for it. A removed connection shows nothing, since its
  line would cross what is still there.

Rejected: marks and ghosts that go after a time, which a user looking elsewhere misses; an attribute in the file, which would reach
every co-writer; and a cap on the number of marks, since a change that marks nothing looks like no change.
Select All clears them.

Costs: one more walk over both models per reload. Where a text takes our edits off or brings them back, a
parse of it and two parses and walks per import they belong to; they run after the redraw in tasks of
their own, as before it they kept our edit off the canvas for longer, so the marks of that text follow it
a moment later. Our own texts in the page's memory, eight while no merge is slow and 32 at most. An
automatic layout by someone else marks nearly everything; a change inside a collapsed sub-process does
not show on the closed shape; a surface built anew, as Orca does when a file changes its mode, starts
without marks; and one importing a text past the surface (`importXML`) tells no listener.

## Consequences and enforcement

`outsideChange.spec.ts` holds what counts as changed, `ownEdits.spec.ts` and `ownTexts.spec.ts` what our own
edits explain, `crossingEditStaysShown.browser.spec.ts` both texts of a slow merge,
`outsideChangeMarks.browser.spec.ts` the marks across patches and imports, their clearing, the look in
both themes and an export equal to an unmarked one's.
