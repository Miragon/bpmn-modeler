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

More keys live with their feature:

- [Flow navigation](/vscode/features/flow-navigation): walk the sequence flows with <kbd>Tab</kbd>, <kbd>Shift</kbd>+<kbd>Tab</kbd> and <kbd>Enter</kbd>, drill into sub-processes, jump to code.
- [Append menu](/vscode/features/append-menu): <kbd>A</kbd> appends the next element.
- [Token simulation](/vscode/features/token-simulation): pause, reset and the log while a simulation runs.

## Next steps

- [Editor modes](/vscode/features/modes): View, Design and Implement.
- [Token simulation](/vscode/features/token-simulation) and [decision simulation](/vscode/features/decision-simulation).
