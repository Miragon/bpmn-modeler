# Canvas and shortcuts

Find your way around the BPMN and DMN canvas: what sits where, and the keys that reach it.

<figure class="shot"><img src="/shots/canvas.png" alt="The order fulfilment process in Implement mode: the palette on the left, the properties panel with its mode tabs on the right, Simulate and the lint chip at the bottom left, minimap, zoom and fit at the bottom right"><figcaption>The palette on the left, the panel on the right, the canvas tools in the bottom corners.</figcaption></figure>

## Layout

| Where | BPMN | DMN |
|---|---|---|
| Left | The palette: hand, lasso, space and connect tools, then the elements | The same palette in the decision requirements diagram (DRD) |
| Right | The properties panel. Its header holds the [mode tabs](/vscode/features/modes) (in VS Code and the desktop app; IntelliJ and Orca have none) and the button that collapses it; a collapsed panel leaves a button at the canvas's top right | The properties panel. With nothing selected it shows the definitions' name and ID |
| Bottom left | **Simulate** for [token simulation](/vscode/features/token-simulation) and the [linting](/vscode/features/linting) chip with the error and warning counts | **Simulate** for [decision simulation](/vscode/features/decision-simulation), in the DRD and a decision table |
| Bottom right | Minimap, zoom out, the zoom level, zoom in and fit | In the DRD: zoom out, the zoom level, zoom in and fit, without a minimap. A decision table has none |
| Top left of a decision view | | **View DRD:** with the model's name, which leads back to the DRD and selects the decision |

Click the zoom level to go back to 100%. The dot on the fit button shows whether the canvas has the keyboard focus.

## Keys

The keys act while the canvas has the focus, unless the row says otherwise.

| Key | What it does | Where |
|---|---|---|
| <kbd>P</kbd> | Move the focus into the properties panel, opening it first if it is collapsed | BPMN; DMN only in the DRD |
| <kbd>Shift</kbd>+<kbd>P</kbd> | Show or hide the properties panel | Anywhere in the editor but a text field; DMN only in the DRD |
| <kbd>T</kbd> | Switch the simulation on and off | BPMN in Design and Implement, and the DRD; not in View mode or a decision table |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>+</kbd> | Zoom in | BPMN and DRD |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>−</kbd> | Zoom out | BPMN and DRD |
| <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>0</kbd> | Zoom to 100% | BPMN and DRD |
| <kbd>Shift</kbd>+<kbd>1</kbd> | Fit the diagram into the canvas | BPMN and DRD |

The zoom keys step through fixed levels between 20% and 400%; the mouse wheel zooms freely. In VS Code, the
desktop app and Orca they zoom the diagram, not the window. IntelliJ keeps them for the IDE, so use the buttons there.

## Undo

In the BPMN editor, <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Z</kbd> undoes only what you changed in this editor, and
<kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> or <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Y</kbd> redoes it. A
change from outside the editor, such as another person in a live session, a text editor beside it or Git, never comes
undone this way. **Edit > Undo** and **Edit > Redo** in the menu bar, the Command Palette's own **Undo** and **Redo**,
and **Undo in Diagram** and **Redo in Diagram** do the same.

- A change from outside that adds, removes, replaces, renames, moves or resizes elements, bends flows or changes what
  the canvas does not draw, such as documentation, an input mapping, a condition, a script or an attribute like
  **Asynchronous before**, keeps those of your steps that change nothing it changed (the same name, field, position or
  size, or a flow at a moved element) and put nothing into or out of a changed sub-process, pool or task. A step that
  created, deleted, replaced, moved or resized an element goes when the change adds something to that element or takes
  something from it, such as a flow or a task inside it. So does a step on an element whose sub-process, or on a
  boundary event whose task, the change replaced. A change of what the canvas draws, such as a loop marker or a
  default flow, clears the history. A step that goes takes every older undo step, or every later redo step, with it.
  This holds too in a file with an attribute its element's type does not know, such as an assignee on a service task.
  Any other change from outside clears the history. The first undo or redo that then finds nothing says so once, at
  the bottom of the canvas.
- Switching to another tab and back keeps the history. **Reload Modeler**, Reload Window, a change to the BPMN
  add-ons the editor runs and, in the desktop app, moving the tab to another area clear it, and the first empty undo
  says that.
- Closing the tab ends the history. If you changed the diagram there, the first undo or redo that finds nothing after
  you open the file again says so, until the window reloads. After Reload Window or a restart, the reopened file starts
  with an empty history and no message.
- In a text field, the key undoes your typing in that field, also in the **Deploy** and **Add-ons** views. In the
  properties panel it undoes the diagram, and in VS Code so it does in a field of another extension's view in the side
  bar or panel.
- In VS Code, **Edit > Undo** and the Command Palette's **Undo** act on the diagram even with the focus in a text field
  outside the editor, such as the Search box, or in the Explorer. Use the keys there for their own undo.
- In VS Code, the keys act on the diagram also with the focus elsewhere, such as the Problems view or the Outline; in
  the desktop app they do nothing there. Only in the VS Code Explorer do they undo a file operation and, with none
  left, the file's last change, whoever made it. With `explorer.enableUndo` turned off, they act on the diagram there
  too.

The DMN and form editors keep VS Code's undo of the file.

More keys live with their feature:

- [Flow navigation](/vscode/features/flow-navigation): walk the sequence flows with <kbd>Tab</kbd>, <kbd>Shift</kbd>+<kbd>Tab</kbd> and <kbd>Enter</kbd>, drill into sub-processes, jump to code.
- [Append menu](/vscode/features/append-menu): <kbd>A</kbd> appends the next element.
- [Token simulation](/vscode/features/token-simulation): pause, reset and the log while a simulation runs.

## Next steps

- [Editor modes](/vscode/features/modes): View, Design and Implement.
- [Token simulation](/vscode/features/token-simulation) and [decision simulation](/vscode/features/decision-simulation).
