# Get started in VS Code

Install the Miragon BPMN Modeler and edit BPMN, DMN and Camunda Form files in a visual editor inside VS Code.
It supports Camunda 7 and Camunda 8, and the Camunda 7 compatible engines Operaton and CIB seven.

## Install

Install the extension from the
[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=miragon-gmbh.vs-code-bpmn-modeler)
or from [Open VSX](https://open-vsx.org/extension/miragon-gmbh/vs-code-bpmn-modeler) (VSCodium, Cursor, Windsurf
and other editors that use Open VSX). From the command line:

```bash
code --install-extension miragon-gmbh.vs-code-bpmn-modeler
```

## Open a file

Open any `.bpmn`, `.dmn` or `.form` file. The matching visual editor opens automatically.

To start from scratch, run **New BPMN Model**, **New DMN Model** or **New Form** from the Command Palette; for BPMN pick
**Camunda 7**, **Camunda 8** or [**Engine-neutral**](/vscode/features/modes#create-an-engine-neutral-file).
**New Element Template** starts a template in the [element template editor](/vscode/features/element-template-editor).

The file can stay open in a text editor beside the visual editor. If the file changes in the very moment you edit the
diagram, for example through that text editor or another tool, the BPMN editor keeps both changes where they touch
different elements. Where they touch the same part, and in the DMN and form editors, the file's change wins: a warning
names the file, and **Show Log** opens the output channel with each edit that was not written. A label or property you were
typing, or a shape you were dragging, that the file's change replaced shows the warning too, as does an edit that
failed. For one such edit the warning names the element and what you typed; edits lost within a second share one
warning. While a warning is open, edits lost in the next 30 seconds raise no new one, and **Show Log** lists them.
While the file's text is not a valid BPMN diagram, for example halfway through an edit in the text editor, or the file
is empty, the diagram stays as it was, read-only, and a banner says why; editing comes back with the next valid text. A label you are typing
stays open and comes back with that text; if you finish it while the diagram is read-only, it is not applied and the
warning names what you typed. [Working together on a model](/vscode/features/working-together) has the details.

## First steps

1. **Pick a mode.** The tabs in the properties panel's header switch between View, Design and Implement. See
   [Editor modes](/vscode/features/modes), and [Canvas and shortcuts](/vscode/features/canvas) for the rest of the
   canvas.
2. **Model.** Use the [append menu](/vscode/features/append-menu) to add the next element, or move along the flow with
   the keyboard ([flow navigation](/vscode/features/flow-navigation)).
3. **Add element templates.** Put template JSON files into `.camunda/element-templates/` next to your diagrams (or in
   any folder up to the workspace root). They show up in the
   [element template chooser](/vscode/features/element-template-chooser) and the append menu.
4. **Try the flow.** Click **Simulate** at the bottom left of the canvas and start a
   [token](/vscode/features/token-simulation).
5. **Deploy.** Open the **Deploy** view from the rocket in the activity bar to deploy to Camunda 7 or Camunda 8. See
   [Deployment](/vscode/features/deployment).

## Change the language

Run **Change Modeler Language** to switch the UI (12 languages). See [Language support](/vscode/features/language-support).

## Commands

Open the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) and search for "Miragon BPMN Modeler".

| Command | Keybinding | What it does |
|---|---|---|
| Toggle Standard Text Editor | `Ctrl+Shift+E` | Switch between the visual editor and the XML |
| Format Diagram | `Shift+Alt+F` | Lay out the open diagram. The key works while a diagram tab is active; in a text tab the key does what VS Code binds it to there (Format Document on Windows and macOS) |
| Undo in Diagram | `Ctrl+Z` | Undo your last change in the open diagram, never someone else's ([Undo](/vscode/features/canvas#undo)) |
| Redo in Diagram | `Ctrl+Shift+Z`, `Ctrl+Y` | Redo it |
| Clean Up Diagram | | List leftovers in the diagram and remove them after you confirm |
| Generate IDs from Names | | Review the IDs the element names give in the Element IDs tab of the Panel, and rename the ones you keep ticked in one undo step ([IDs from names](/vscode/features/element-ids)) |
| Copy Diagram as SVG | | Copy the diagram to the clipboard as SVG |
| Save Diagram as SVG | | Save an SVG file next to the BPMN file |
| Change Modeler Language | | Switch the modeler UI language |
| Change Engine Version | | Change the engine version of the open diagram |
| Migrate All BPMN Diagrams | | Change the engine version of every BPMN diagram in the workspace, except copies in `node_modules`, build output or folders whose name starts with a dot |
| Deploy Diagram | | Deploy the open diagram to the active deployment target |
| Toggle Linting | | Turn [linting](/vscode/features/linting) on or off |
| Toggle Automatic Form Preview | | Turn automatic [linked form previews](/vscode/features/code-navigation#linked-form-previews) on or off |
| Reload Modeler | | Re-read element templates and re-render open diagrams |
| Review Add-ons | | Open the [Add-ons view](/vscode/features/add-ons) on the add-ons that need your review |
| Refresh Add-ons | | Read the [Add-ons view](/vscode/features/add-ons) again, installed packages included |
| Display Logging Information | | Open the modeler log |

The Command Palette offers Format Diagram, Clean Up Diagram, Generate IDs from Names, Copy and Save Diagram as SVG and Generate Script Files for Script Tasks only while a BPMN diagram tab is the active editor. With the XML or a template open beside the diagram, click the diagram first. Reload Modeler works on the diagram you last focused, as long as you can see it. If its tab is behind another one, it asks you to focus it and changes nothing.

## Next steps

- [Configuration](/vscode/configuration): every setting in one table.
- [Features](/vscode/features/): what the modeler can do, step by step.
- [IntelliJ](/intellij/getting-started) or the [desktop app](/standalone/getting-started): the same modeler outside VS Code.
