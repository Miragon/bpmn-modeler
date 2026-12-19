# Token simulation

Play a process on the canvas: start a token and watch which path it takes, without deploying to an engine.

<figure class="shot"><img src="/shots/token-simulation.png" alt="A token simulation run to its end: Stop and its toolbar at the bottom left, the simulation log at the right lists every step"><figcaption>A finished run with the log open.</figcaption></figure>

Token simulation uses [bpmn-js-token-simulation](https://github.com/bpmn-io/bpmn-js-token-simulation) and works in
every [mode](/vscode/features/modes): View, Design and Implement. It is engine-neutral, so it ignores Camunda
implementation details such as job types or expressions.

## Run a simulation

1. Click **Simulate** at the bottom left of the canvas. It turns into **Stop**, a toolbar appears beside it, a thin
   blue frame lines the canvas, and editing is locked until you click **Stop**.
2. Click ▶ in the toolbar, or the play button on a start event. A token starts and runs along the sequence flows.
3. At an exclusive or inclusive gateway, click the button on the gateway to choose the outgoing flow the next token
   takes.
4. Click the button on a waiting event (for example a message or timer catch event) to trigger it.

## Controls

| Control | Where | What it does |
|---|---|---|
| ▶ / ❚❚ | Toolbar beside Stop | Start at the start event; while a token runs, pause and continue. Paused, the frame turns grey |
| Reset | Toolbar | Remove all tokens and start over |
| ½× · 1× · 2× | Toolbar | Animation speed, one step per click |
| Log | Toolbar | Open the simulation log at the right: one row per step, numbered, in the colour of its token's instance |

In Design and Implement, the keyboard works too: `T` switches simulation on and off, `Space` pauses, `R` resets,
`L` opens the log and `Esc` closes it. The other canvas keys are in [Canvas and shortcuts](/vscode/features/canvas).

## Limits

- When you switch simulation on, elements it does not support get a warning marker.
- The simulation does not evaluate conditions or call your code. You decide the path at each gateway.
- On a Camunda 7 or Camunda 8 model, a simulation survives a switch between Design and Implement, but not a switch that rebuilds the
  editor (for example to or from View).

## Next steps

- [Linting](/vscode/features/linting): check the model against rules while you edit.
- [Editor modes](/vscode/features/modes): View, Design and Implement.
- [Jump to code and models](/vscode/features/code-navigation): from a task to the code behind it.
