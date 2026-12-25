# Get started in Orca

Open `.bpmn` and `.dmn` files as diagrams in [Orca](https://www.onorca.dev), right next to the coding agent that
writes them. Every change the agent makes to the file shows up on the canvas, and you can model lightly yourself.

::: info Early version
The Orca plugin is an early version. It views, simulates and lightly models; it does not deploy, jump into code or open forms,
and it may change between releases. See [Limits](#limits) before you rely on it, and
[tell us](https://github.com/Miragon/bpmn-modeler/issues) what you miss.
:::

![The BPMN editor in Orca with the token simulation running](/shots/orca-bpmn-token-simulation.png)

## Install

Open the plugin's page in Orca and press **Install**:
[BPMN & DMN Modeler](https://onorca.dev/plugins/miragon.bpmn-modeler?catalog=https://github.com/miragon/orca-plugins.git).
The first time, Orca asks whether to add the [Miragon plugins catalog](https://github.com/Miragon/orca-plugins),
which also lists the modelers of the Miragon modeler suite. New releases reach you through the same catalog.

You need the Orca desktop app, version 1.4.248 or later.

**Try it** on the plugin's page opens an example process. **+** in the tab bar starts a new process or decision
from an example.

## What you get

| `.bpmn` | `.dmn` |
|---|---|
| Implement (Camunda 7 and 8) or Design mode, chosen by the file | Decision requirements diagram |
| Properties panel | Decision tables, literal and boxed expressions |
| Token simulation | Properties panel |
| Linting | Decision simulation |

Light and dark follow Orca's theme, and the language follows Orca's. The canvas is laid out as in VS Code; see
[Canvas and shortcuts](/vscode/features/canvas).

![A DMN decision table in Orca, with the decision simulation at its bottom left](/shots/orca-dmn-decision-table.png)

- **Live while your agent writes.** An agent's change to the file shows up at once, and what it created or changed in
  a BPMN diagram is [marked](/vscode/features/working-together#what-changed) until you select it. If it writes while you have
  unsaved edits, Orca asks whether to reload or keep yours. While the agent's text is not a valid BPMN diagram, or
  the agent emptied the file, the diagram stays as it was, read-only, and a banner says why; editing comes back with
  the next valid text. A new, empty file opens as a new diagram. A label you
  are typing stays open; if you finish it while the diagram is read-only, it is not applied. See
  [Working together on a model](/vscode/features/working-together) for what else stays and what Orca does not do yet.
- **Undo and save as usual.** The editor keeps its own undo history; a save also takes the value you are still typing
  into the properties panel or a table cell.
- **The mode follows the file.** There is no mode switch: a process that names its Camunda execution platform opens
  in Implement mode, one without opens in Design mode. When your agent adds the execution platform, the open tab
  moves to Implement.
- **Read-only tabs.** An agent transcript or a remote file opens in View mode (BPMN) or locked (DMN).

![Claude Code in Orca adds an out-of-stock path and a parallel invoice to order-fulfilment.bpmn, and the canvas follows each write](/shots/orca-agent-writes.gif)

## Limits

The plugin runs in Orca's sandbox, without file or network access. Everything that needs the rest of your workspace is
left out: jumping to the code or the models a task refers to, element templates, copying the diagram as an image,
form previews, inline script editing, deployment and the Form editor. A task with an applied element template shows
its plain properties, and its template reference stays in the file until the task is replaced. Copy and paste work
within one editor tab only.
Use the [VS Code extension](/vscode/getting-started) for those.

Linting uses the bundled rules for the Camunda version a diagram targets. A `.bpmnlintrc` in your workspace is not read,
because Orca does not tell the plugin where the open file lives
([#2749](https://github.com/Miragon/bpmn-modeler/issues/2749)).

A `.bpmn` or `.dmn` file opened from Orca's changes list shows Orca's text diff, not a diagram diff. As of
13 November 2026, Orca does not hand a diff tab to a plugin editor
([stablyai/orca#39928](https://github.com/stablyai/orca/issues/39928)), so the plugin cannot show the BPMN or DMN diff
yet.
