# Patching a peer's change

- Status: accepted
- Last reviewed: 2026-12-30

## Context

A re-import draws every element again (0.7 s at 2000 nodes, 2.1 s at 5000, for one rename),
moves the user's label editor, drag and panel input to new objects and empties the undo history.
Most outside changes in a live session touch a few elements. How a full import keeps the user's
input is in [Editing across a re-import](editing-across-reimport.md); which undo steps survive a
patch is in [BPMN editor undo](bpmn-editor-undo.md).

## Decision

### Patching the canvas

`reloadDiagram` first tries a patch (`PeerPatch`,
[#2989](https://github.com/Miragon/bpmn-modeler/issues/2989)): it compares the guard's parse with
the live definitions over the diff library's `walkContainment` (`comparePeerChange`,
`kernel/domain/peerChange.ts`), not `computeDiff`, which builds a whole diff model for one rename.
Names, geometry, the order of lists, properties the canvas does not draw and added, removed or
replaced elements (both below) are written into the live elements (`CanvasPatch`), not through
`modeling`, which would put the peer's change on our undo stack and sync it back as our edit. The
patch then exports and is kept only when the export equals the moddle's own serialization of the
parsed text, byte for byte: both come from our serializer, which writes LF, so a CR left is one the
parse kept inside a value. Anything else takes the full import with the guard's parse, as before.
`loadDiagram`, `newDiagram`, the viewer and a language refresh (`redrawDiagram`, which needs every
label translated again) always import.

- **Our serialization, not the peer's.** A peer that writes its own format patches. So does one
  that leaves out an exclusive gateway's `isMarkerVisible`: bpmn-js's import adds it, and the patch
  adds it to the text's DI before it compares (`markAsDrawn`).
- **A text the parse warns about** (an attribute its type does not define, an unresolved
  reference) patches too and hands the parse's warnings on: the import reads the same parse, and a
  change to such an attribute is a held property (below). Refused, one such text made every later
  reload a full import, since every later text keeps it.
- **Undo.** A patch keeps the steps that hold nothing the peer changed, by the aspects of the edits
  it applies (a changed property by its keys, below) and the labels it placed anew
  (`PatchCascade`), and drops the rest without `commandStack.changed`
  ([BPMN editor undo](bpmn-editor-undo.md)).
- **Held input.** Each carry participant names the elements its input acts on (`heldElements`) and
  the ones it remembers besides ([what a holder remembers](#what-a-holder-remembers)). A change
  that touches the first or drops one of the second, or input on an element it cannot name, takes
  the full import with the carry: `elements.changed` would render the panel field anew or move the
  dragged shape under the pointer. An open search pad and a create or paste drag count as unknown,
  since diagram-js closes the pad and cancels a create on any `elements.changed`. Input on other
  elements stays as it is. A script open in a tab holds only what its element holds
  (`ScriptTabHolding`): a change of that imports, a rename or move of the element patches. Patched,
  the page's report of the script crossed the tab's keystrokes otherwise than an import's and the
  tab took the older script, losing keystrokes, in 2 of 3 loaded runs of `peerChangeScript`.
- **Events.** A patch fires `elements.changed` and, once kept, `diagram.patched`
  (`DIAGRAM_PATCHED`, exported), but no `diagram.clear`, `import.done` or `commandStack.changed`:
  a faked `import.done` would have its listeners read the whole diagram again, the cost the patch
  saves, and turn the panel to the root; `commandStack.changed` would have the content-saved
  notifier write the peer's text back as our edit and cancel an open label editor. So
  `diagram.patched` is the one hook, and a listener that keeps something derived from the diagram
  on an import renews it there too: the layouter drops an in-flight format, the script tab's
  watcher reports a script and the code link map sends the implementations (a patched script the
  open tab did not hear of would be written back over by its next keystroke), the element
  templates and the linter read the engine version again, and the variable resolver of both
  engines drops its cache through its own `variables.changed`, which nothing else in the bundle
  listens to (`VariableResolverPatch`). The architecture test fails on an `import.done` or
  `diagram.clear` listener in the package or a library that does not listen to `diagram.patched`
  either, unless it says why a patch cannot change what it keeps: a carry, the viewport, the DI
  order the patch hands `FileDiOrdering.rememberFileOrder` itself, or `elements.changed`, which
  it follows. A plugin outside the bundle that renews state only on an import misses a patch, a
  change to the plugin contract. One gap stays: the panel reads the variables it suggests in a
  FEEL field (`withVariableContext`) on `commandStack.changed` only, so after a patch they are
  stale until the next edit or selection; suggestions only, nothing is written.
- **As the import draws it.** The export check reads the model, not the canvas, so where the import
  draws from the text the patch repeats its rule (`canvasPatchInternals`, pinned in
  `upstreamShape`) or refuses: it places external labels as the import does (`importedLabel`) and
  puts the text's label DI back after `elements.changed` (`keepingLabelDi`). It docks each
  connection it reshaped, and each one that ends at an element it moved, resized or drew anew, by
  calling bpmn-js's own `ImportDockingFix` (`dockAsImported`): no text holds a docking, so
  undocked, the user's next layout would start at the border instead of the centre. A reordered
  list of drawn elements, which a move inside lanes produces in bpmn-js, is drawn in the order the
  import would add the elements, recorded by the guard's dry run (`ImportWalk`), not
  re-implemented; it sorts every parent's children, attachers and connections and every element's
  lanes, and puts each label beside its element, since a command may leave one in another parent.
  A name that adds or drops an external label draws or removes it. It refuses a name or a
  reordered list nothing draws, which no `elements.changed` would announce to the panel or lint; a
  data store whose centre crossed its pool's border; and an edge with fewer than two waypoints.
  The specs compare each patched canvas with a fresh import (`canvasSnapshot`, dockings included),
  on every root.

### Added, removed and replaced elements

A peer's added, removed or retyped element, and one moved to another container or between other
ends, patches ([#3235](https://github.com/Miragon/bpmn-modeler/issues/3235)). The patch pairs every
element of the text with its live twin by id and type (`peerTwinsOf`), creates the missing ones
with the live moddle and then draws by comparison (`CanvasRebuild`): it drops a drawn element whose
business object, DI or container is not the one the import's walk of the text names, and has
bpmn-js's own `bpmnImporter.add` draw what the canvas then lacks, in walk order. What stays keeps
its shape; its ends and host move on to the new ones.

- **The importer draws, not we.** A drawing path of our own would drift from the import with every
  bpmn-js release. What bpmn-js does around an import is repeated: drilldown buttons, claimed ids,
  `isMarkerVisible` (`structuralPatchInternals`, pinned in `upstreamShape`). An element it will not
  draw, such as a flow to a task without a shape, imports; the import warns of it, no error is
  reported.
- **Link check.** The export comparison cannot see a wrong link: a DI element without a `$parent`
  or a flow whose source is a dropped shape exports alike, and bpmn-js's next command loses the
  element. So the patched definitions are compared with the text once more, `$parent` and
  references included, and must show no difference (`patchLinksHold`), and every drawn or rewired
  element, its ends and its host must be there and be the ones the registry holds.
- **Imports on purpose.** A root element nothing shows, added or removed (a pool's process is
  shown); a process that becomes a collaboration or back; the loss of the plane the user looks at
  or of a sub-process around it, whose name bpmn-js's breadcrumbs keep; input held on a touched
  element, what it hangs on or its container, or that remembers a dropped one; content of an
  unknown namespace in a new element; an unresolved reference; anything that throws.
- **Drawn from inside.** The shape of a collapsed event sub-process shows the trigger of the start
  event on its plane, so it is drawn again with its plane's content.
- **Selection.** The element that replaces a selected one is selected. A context pad open on a
  dropped one closes, since it would place itself on a shape that is gone.
- **Token simulation** starts over when the patch draws or drops an element, as around an import:
  its tokens and pads hang on elements that may be gone.
- **Rejected:** carrying the command stack across the full import. It leaves the import's block and
  rewrites pointers inside private command contexts, where no check can prove that none is missed.

### What a holder remembers

An undo step, a drag and a label editor keep elements as objects. Under the same id, an element the
patch draws anew is another object, and what still leads to the old one writes into nothing: an
event slid along its host would go back to the shape that is gone, stay behind when the host moves
and leave a dangling `attachedToRef` when the host is deleted. So an id never says that an element
is unchanged. **A holder counts for every element it names, not only for those it changes**, and one
the patch drops is a conflict:

- a step: also its container and its host, and what an element or a value it puts back refers to (a
  compensation event's activity), so the trim drops it;
- a drag: everything its context and payload name (a flow's other end, the element it hovers over,
  the selection it gives back); a label editor: the whole selection, since bpmn-js ends the edit
  when any selected element goes. Both import, with the carry.

A new holder names its elements by `namedIn`. What only follows an object without writing through
it is keyed by the object: the drilldown fit fits a plane drawn anew as one never visited.

### What an element holds but does not draw

Documentation, extension elements, a condition, a script and an attribute are one class: a
business-object property the import does not read to build the canvas
([#3234](https://github.com/Miragon/bpmn-modeler/issues/3234)). The patch takes every such
property generically, not one listed property after another, so a property nobody listed (a
plugin's extension, a future bpmn-js attribute) patches too. `comparePeerChange` compares every
typed property and foreign attribute of each pair of elements with a key, as the serializer
writes it (unset, default and empty are the same), and hands the incoming value over:

- **Identity where references point.** An element with a key in the value is taken as its live
  twin: a reference (`default`, `messageRef`) stays one, a contained element moves under its new
  owner. An element without a key becomes a copy the live moddle creates, never the parsed object,
  since a refused patch hands the guard's parse to the full import. Nothing can reference an
  element without an id, so nothing points into a replaced one.
- **Drawn or not.** What the import reads to build the canvas is a closed list (`IMPORT_READS`:
  containers and their lists, the ends of a connection, a host, a participant's process, lane
  membership, a group's category value); a changed end, host, process or category value draws the
  element anew (above). Everything else the canvas patch decides by drawing: before any rename or
  move it renders each element that shows the changed one, and each drawn element the old or new
  value references (a gateway's `default` is drawn on its flow), into a detached group, and refuses
  when that differs from the live drawing. A
  compensation or loop marker, a condition on an activity's flow, a default flow or a
  non-interrupting border therefore still imports, and so would a renderer plugin's icon. A list
  of drawn properties instead would miss a plugin's renderer and every property bpmn-js starts to
  draw later.
- **Shown by.** A property belongs to its element and, for one the canvas does not show by itself
  (an event definition, an extension element with an id), to the nearest element above that it
  does (`ownersOf`), which gets `elements.changed` so the panel and lint hear of it. A property of
  an element nothing draws (a message, a process in a pool, the definitions) imports, as its
  rename does.
- **Undo.** Each changed key is the peer's aspect: the property, the type of every element
  without an id its old or new value holds, and the key of each list above the element up to the
  one that shows it. The patch puts a copy in place of each element without an id, so every step
  inside one is stale, an attribute a redo would add included; a step names a change inside one by
  the property under its type (`bpmn:Documentation.text`) and by the type, under the nearest
  element with an id. The properties panel and the script editor create such elements without a
  `$parent`; the owner of a step on one is found where the command's element contains it. Matching
  by type under the owner is coarser than by element: our edit of one input parameter is dropped
  when the peer changed another.
- **Left to the export check.** DI attributes besides bounds, waypoints and labels (a colour),
  elements no package types and namespace declarations.

Why: in the crossing simulation's default mix, documentation alone took 96 of 268 full imports.

Costs: a second way onto the canvas that must agree with the import, held by the export check, the
repeated rules and the drawing comparison, not proven; a changed property renders its elements once
more; comparing every property of every pair left the patch's time unchanged (about 0.27 s at 2000
nodes, 0.77 s at 5000); a text that then imports pays the check (about 20 % at 2000 nodes); a
reorder or a structural change sorts every element's lists, and the latter is compared twice; a
structural change refused only by the export check has dropped and drawn its elements for nothing,
about a quarter more than the import alone, so what is known to fail there is refused in the
comparison (a colour set beside an added element) or put right before it (`markAsDrawn`), and a
colour taken away, an element no package types and a namespace remain; the patch rests on more of
bpmn-js's private surface, where a mismatch imports; a refused patch has already changed the
canvas, which the import replaces; the kernel imports the diff library's pure entry.

## Consequences and enforcement

`peerChange.spec.ts`, `heldInputAcrossPatch.spec.ts`, `undoAcrossPatch.spec.ts`,
`peerPatch.browser.spec.ts` (each patched canvas against a fresh import by `canvasSnapshot`,
drawings included, on every root), `structuralPatch.browser.spec.ts` (added, removed and replaced
elements, and a planted broken link), `structuralHistory.browser.spec.ts` (seeded random edits,
peers and undos), `undoAcrossPatch.browser.spec.ts`, `undoAcrossPatchPool.browser.spec.ts`,
`patchedDocking.browser.spec.ts` (our next move after a patch laid as after an import) and the
designIQ-like peer's thirty changes in
`peerPatchChain.browser.spec.ts` hold the patch; the gated `peerPatchBench.browser.spec.ts`
measures its cost. The rules repeated from bpmn-js's import are pinned by the
[upstream-shape test](../../packages/bpmn-modeler/src/upstreamShape.browser.spec.ts). The BPMN
page logs why a text was not patched, which [the soak](crossing-edit-soak.md) counts per reason.
