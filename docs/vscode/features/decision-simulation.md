# Decision simulation

Try a decision on the canvas: type the inputs and see which rule fires and what it returns, without
deploying to an engine. It works in the decision requirements diagram (DRD) and in a decision table.

Decision simulation uses [dmn-js-simulation](https://www.npmjs.com/package/@emaarco/dmn-js-simulation).

## Simulate a decision

1. Click **Simulate** at the bottom left of the DRD or of a decision table. The simulation is off until
   you do.
2. Type the inputs into the row that opens next to the button. The result updates as you type; there is
   no Run button.
   - In a decision table, the row shows the result, the rule that produced it, and marks that rule in
     the table.
   - In the DRD, the row holds the input data. Every decision that fires shows its result as a badge
     and gets a coloured outline.
3. Click **Reset** (the circular arrow) to clear the inputs.
4. Click **Stop**, or press `Escape` in the row, to switch the simulation off. Your inputs stay for the
   next time.

In the DRD, `T` on the canvas switches the simulation on and off. A decision table has no shortcut for
it; use the button.

The simulation stays on when you move between the DRD and a decision table.

## Limits

- Literal and boxed expressions cannot be simulated; the button is hidden there.
- A DRD needs at least one decision and one input data; until then the button is hidden.
- The simulation evaluates the rules in the editor. It does not call your code or an engine.

## Next steps

- [DMN diff](/vscode/features/dmn-diff): compare two versions of a `.dmn` file.
- [Token simulation](/vscode/features/token-simulation): play a BPMN process on the canvas.
