# Canvas corners

- Status: accepted
- Last reviewed: 2026-12-25

## Context

The BPMN canvas and the DRD carry controls over the diagram: Simulate and the lint chip, the minimap,
zoom and fit. Every host and every embedder gets them, so they live in the packages, not in a host.
The themes and the island look are in [BPMN modeler features](bpmn-modeler-features.md#themes-and-locale);
the DI names the corners use are in [BPMN modeler kernel](bpmn-modeler-kernel.md#kernel-di-names).

## Decision

### Two corners inside the canvas

The bottom-left and bottom-right corners are kernel defaults, built in `libs/modeler-browser` and
reused by the DRD, inside the canvas container, so no host builds chrome and an exported SVG holds
none of it. The bottom right is the container's last child: Tab runs palette, bottom left, bottom
right. Features re-host the libraries' own controls instead of copying them: token simulation's
toggle becomes Simulate, bpmnlint's summary button the counts of the lint chip, and
diagram-js-minimap's toggle a tool of the view island. The vendors' keys, events, texts and state
stay theirs, so a library update reaches them. The chip shows only the switch and the counts;
opening the host's problems view is #2959. The icons are Lucide nodes copied into the library, not
a dependency, so the packages ship them with Lucide's notice and not the whole set.

### The top right

No control stands there. The list of peers without an outline ([Presence of others](peer-presence.md))
appears below the row of the panel's edge button while it has an entry, takes no click and leaves
nothing behind. Token simulation's log docks over it.

### Token simulation's controls

Token simulation's other chrome is the exception to re-hosting: its palette, speed bar, scopes,
notifications, log and 4px frame are hidden, and the package draws its own controls, as
slidev-addon-diagram-js does: a toolbar island beside Stop (▶/❚❚, reset, ½×/1×/2×, log), a log
docked at the right with one row per step in its instance's colour, and a 2px frame. They read the
run from the plugin's events and act through its services, so its tokens, pads and keys stay its
own. The plugin's chrome stacked three layers above Simulate and put a palette in the top-left
corner the canvas keeps free; its log named instances by scope ids. The cost: the package depends
on the plugin's event names and service shapes, which a plugin update can change, the choice of
which instances to show is gone, and so are pause points.

### Zoom

Buttons and keys step through the design system's fixed levels between 20 % and 400 %; the wheel
keeps diagram-js's own zoom, since half steps on the wheel are a separate change. Fit leaves the
bottom row clear for every caller (`fitViewport()`, the drill-down fit, the DRD), so a fitted diagram
never sits under the islands.

The bpmn.io watermark must stay fully visible and unobstructed (the bpmn-js licence), so it keeps
the corner, centred on the islands' row, and the view island stands left of it; the open minimap's
map opens right above the island. Stacking the watermark above the island made it read as part of
the zoom controls, and hiding it while the map is open, as the prototype does, would break the
licence. The cost: the view island is not flush with the corner the bottom-left island mirrors.

### Zoom keys

The keys go through diagram-js's keyboard above its own bindings, so a press acts once, a surface
built with `keyboard.bind: false` has none, and no public zoom API was added. The command modifier
is ⌘ on macOS and Ctrl elsewhere, never both: ⌃- and ⌃⇧- are VS Code's Go Back and Go Forward on
macOS. The 0 and the 1 go by key position, so every layout has them. The tooltips and
`aria-keyshortcuts` name the keys only while the keyboard is bound.

VS Code and Theia forward a keydown that reaches the frame's window to the workbench, which zooms
the whole window. Our hosts install `installZoomKeyGuard` (`libs/editor-chrome`): after the canvas
had the key, it swallows zoom in and out on their way to the window, in a field too. The reset chord
is also the IDE's "Focus Primary Side Bar", so the guard keeps it only where the canvas took it;
Orca, whose browser resets the page with it, keeps it everywhere. ⇧1 is never swallowed, so a field
types "!", and the guard stands aside while a modal dialog is open.

IntelliJ may take ⌘+, ⌘− and ⌘0 before JCEF. Its shells mark `<html>` with
`data-zoom-key-hints="off"`, so the tooltips there name only ⇧1, which reaches the page; the buttons
stay. Whether the zoom chords reach the canvas there was not checked with `intellij:run`; forwarding
them like undo (`HostEditorAction`) is the fallback if they never arrive.

## Consequences

- The published packages' canvas changes for every embedder: the fit button moved from the top right
  into the view island, and the watermark sits above it.
- With the canvas focused, the reset chord zooms the canvas and the IDE's "Focus Primary Side Bar"
  does not run; from the panel or the page it does.
- An embedder's page keeps its own zoom keys only while focus is outside the canvas.
- The open minimap's map stands higher than the design system's 64px, above the watermark.
- `lifecycleContract.browser.spec.ts` holds the corners' DOM and Tab order; the corners' browser
  specs hold their geometry, the watermark and the keys.
