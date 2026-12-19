# Features

Everything the modeler does, in the order you work: model, simulate, code, review and deploy. The pages describe VS Code.
The desktop app runs the same extension, and the IntelliJ plugin shares the BPMN and DMN modelers (it does not edit forms).

## Model

- [Canvas and shortcuts](/vscode/features/canvas): what sits where on the canvas, and the keys for the panel,
  simulation and zoom.
- [Editor modes](/vscode/features/modes): switch an editor between View (read-only), Design (engine-neutral) and
  Implement (full Camunda modeler).
- [Working together](/vscode/features/working-together): what the BPMN editor keeps of your work while a co-writer,
  a text editor, an agent or Git changes the file, and how edits made at the same moment are combined.
- [Append menu](/vscode/features/append-menu): add the next element from one searchable popup with BPMN elements
  and element templates.
- [Flow navigation](/vscode/features/flow-navigation): move along sequence flows with Tab, Shift+Tab and Enter.
- [IDs from names](/vscode/features/element-ids): rename IDs like `Activity_0x1y2z3` to `serviceTask_checkStock`
  from the element names, for one element or the whole diagram in one undo step.
- [Element templates](/vscode/features/element-template-chooser): browse, preview and apply Camunda element
  templates.
- [Element template editor](/vscode/features/element-template-editor): build Camunda 7 and 8 templates in a form,
  with the JSON beside it and a live preview.
- [Template marketplace](/vscode/features/template-marketplace): load templates from shared GitHub or GitLab
  repositories or local folders.
- [BPMN plugins](/vscode/features/bpmn-plugins): extend the BPMN editor with bpmn-js plugins from your
  repository, including Camunda Modeler plugins, once you allow them.
- [Add-ons](/vscode/features/add-ons): see the plugins, rule packages, element templates and marketplaces
  of your workspace, allow or revoke code and turn templates on or off.
- [Forms](/vscode/features/form-editing): edit Camunda Forms (`.form`) and test them in a preview.
- [Language support](/vscode/features/language-support): switch the modeler UI language.

## Simulate and check

- [Token simulation](/vscode/features/token-simulation): send tokens through the process to see which paths it
  takes, without an engine.
- [Decision simulation](/vscode/features/decision-simulation): type a decision's inputs and see which
  rule fires, in the DRD and in a decision table.
- [Linting](/vscode/features/linting): check the diagram live with bpmnlint and your own rules.

## Code

- [Jump to code and models](/vscode/features/code-navigation): open the source file behind a task, the model a
  call activity or business rule task refers to, or reuse messages and signals from other models.
- [Inline scripts](/vscode/features/inline-scripting): edit script tasks and listener scripts in a real editor
  tab.

## Review and deploy

- [BPMN diff](/vscode/features/bpmn-diff): compare two versions of a diagram side by side, with changes
  highlighted.
- [BPMN merge](/vscode/features/bpmn-merge) (alpha): resolve a Git conflict in a `.bpmn` file per element,
  then build the result into the file and compare it with both sides.
- [DMN diff](/vscode/features/dmn-diff): compare two versions of a decision model side by side, down to the
  cells of its decision tables.
- [Deployment](/vscode/features/deployment): deploy BPMN and DMN files to Camunda 7 or Camunda 8 and start process
  instances.
