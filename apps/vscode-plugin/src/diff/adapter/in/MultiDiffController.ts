import { commands, ExtensionContext, TabInputTextDiff, Uri, window } from "vscode";

import {
    DiagramDiffChoice,
    diagramDiffChoices,
    diagramDiffOffer,
    DiffFileExtension,
    NO_DIAGRAM_DIFF_IN_COMPARISON_TEXT,
    NotifierPort,
    PickerPort,
} from "@miragon/bpmn-modeler-core";
import type { DiffController } from "./DiffController";

export const OPEN_DIAGRAM_DIFF_COMMAND = "bpmn-modeler.openDiagramDiff";

/** Whether the active editor is a multi diff editor that compares a diagram, for the button's `when`. */
export const MULTI_DIFF_SHOWS_DIAGRAMS_KEY = "bpmn-modeler.multiDiffShowsDiagrams";

type DiagramDiffOpener = Pick<DiffController, "extension" | "openScmDiff">;

interface ComparedUris {
    readonly before: Uri;
    readonly after: Uri;
}

interface ComparedDiagram extends ComparedUris {
    readonly choice: DiagramDiffChoice;
}

/**
 * Opens a diagram of VS Code's multi diff editor in the diagram diff.
 *
 * Git's "Compare with…" in the Source Control graph, and "Open Changes" on a group,
 * show every file of the comparison in one multi diff editor, which renders
 * each as a text diff and never resolves a custom editor. Its menus and its tab
 * input are proposed API, so the editor title button reads the stable tab's
 * runtime `textDiffs` (only pairs with both versions) and opens the chosen
 * diagram's versions with `vscode.diff`, which the diagram diff resolves.
 */
export class MultiDiffController {
    private readonly diffs: ReadonlyMap<DiffFileExtension, DiagramDiffOpener>;

    private showsDiagrams: boolean | undefined;

    constructor(
        diffs: readonly DiagramDiffOpener[],
        private readonly notifier: NotifierPort,
        private readonly picker: PickerPort,
    ) {
        this.diffs = new Map(diffs.map((diff) => [diff.extension, diff]));
    }

    register(context: ExtensionContext): void {
        context.subscriptions.push(
            commands.registerCommand(OPEN_DIAGRAM_DIFF_COMMAND, this.openDiagramDiff, this),
            window.tabGroups.onDidChangeTabs(() => this.updateContextKey()),
            window.tabGroups.onDidChangeTabGroups(() => this.updateContextKey()),
        );
        this.updateContextKey();
    }

    async openDiagramDiff(): Promise<void> {
        const diagrams = this.activeDiagrams();
        const offer = diagramDiffOffer(diagrams.map(({ choice }) => choice));
        if (offer.kind === "none") {
            this.notifier.showInfo(NO_DIAGRAM_DIFF_IN_COMPARISON_TEXT);
            return;
        }
        const after =
            offer.kind === "single" ? offer.after : await this.picker.choose(offer.prompt);
        const diagram = diagrams.find(({ choice }) => choice.after === after);
        if (!diagram) {
            return;
        }
        await this.diffs.get(diagram.choice.extension)?.openScmDiff(diagram.before, diagram.after);
    }

    private activeDiagrams(): ComparedDiagram[] {
        const compared = comparedUrisOf(window.tabGroups.activeTabGroup.activeTab?.input);
        const byAfter = new Map(compared.map((pair) => [pair.after.toString(), pair]));
        const choices = diagramDiffChoices(
            compared.map(({ before, after }) => ({
                before: before.toString(),
                after: after.toString(),
                path: after.path,
            })),
            [...this.diffs.keys()],
        );
        return choices.map((choice) => ({ ...byAfter.get(choice.after)!, choice }));
    }

    private updateContextKey(): void {
        const showsDiagrams = this.activeDiagrams().length > 0;
        if (showsDiagrams === this.showsDiagrams) {
            return;
        }
        this.showsDiagrams = showsDiagrams;
        void commands.executeCommand("setContext", MULTI_DIFF_SHOWS_DIAGRAMS_KEY, showsDiagrams);
    }
}

// VS Code's `TabInputTextMultiDiff` is proposed API, but its instances reach every extension.
function comparedUrisOf(input: unknown): ComparedUris[] {
    const textDiffs: unknown = (input as { textDiffs?: unknown } | undefined)?.textDiffs;
    if (!Array.isArray(textDiffs)) {
        return [];
    }
    return textDiffs
        .filter((diff): diff is TabInputTextDiff => diff instanceof TabInputTextDiff)
        .map(({ original, modified }) => ({ before: original, after: modified }));
}
