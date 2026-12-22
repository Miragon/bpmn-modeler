import { HOLDS_NOTHING, type HeldElements, holdsElements } from "../domain/heldInputAcrossPatch";
import {
    type HeldLabelEdit,
    labelEditAcrossImport,
    type ReimportedLabel,
} from "../domain/labelEditAcrossImport";
import { type ImportOutcome, restoresInputAfter } from "../domain/importOutcome";
import type { LocalInputLoss } from "../domain/localInputLoss";
import type { SelectionManager } from "../port/canvasManagers";
import type { CapturedInput, ImportCarryParticipant } from "./importCarry";
import { readTextAndCaret, writeTextAndCaret } from "./labelEditorText";
import type { LiveServices } from "./surfaceCore";
import { readOpenLabelEditor } from "./upstreamInternals/directEditingInternals";

interface DirectEditing {
    isActive(): boolean;
    activate(element: object): boolean;
    cancel(): void;
}

interface ElementRegistry {
    get(id: string): object | undefined;
}

interface SelectedElements {
    get(): readonly object[];
}

interface LabelEditorServices extends LiveServices {
    readonly selection: SelectionManager;
}

interface HeldEditor extends HeldLabelEdit {
    /** The registry id the editor reopens on; a label's is `<elementId>_label`. */
    readonly shapeId: string;
}

const NOTHING: CapturedInput = {};

/**
 * An open label editor when an import of an outside change clears the diagram:
 * Selection's reset would complete it into the removed element and schedule an
 * echo sync. The editor is cancelled while its element is drawn and reopened,
 * last, on the re-imported element with the same id, with the typed text and caret.
 */
export class LabelEditorCarry implements ImportCarryParticipant {
    // A rejected text no longer clears the diagram, so the editor has nothing to lose to it.
    readonly keptWhileLocked = true;

    constructor(private readonly services: LabelEditorServices) {}

    heldElements(): HeldElements {
        const directEditing = this.services.liveService<DirectEditing>("directEditing");
        if (!directEditing?.isActive()) {
            return HOLDS_NOTHING;
        }
        const { element } = readOpenLabelEditor(directEditing);
        const businessObjectId = element.businessObject?.id;
        const selected = this.services.liveService<SelectedElements>("selection")?.get() ?? [];
        return holdsElements(
            [typeof businessObjectId === "string" ? businessObjectId : element.id],
            // bpmn-js ends the edit on any change of the selection, and a dropped element leaves it.
            selected,
        );
    }

    capture(): CapturedInput {
        const directEditing = this.services.liveService<DirectEditing>("directEditing");
        if (!directEditing?.isActive()) {
            return NOTHING;
        }
        const { element, startText, content } = readOpenLabelEditor(directEditing);
        const businessObjectId = element.businessObject?.id;
        const { text, caret } = readTextAndCaret(content);
        const held: HeldEditor = {
            shapeId: element.id,
            elementId: typeof businessObjectId === "string" ? businessObjectId : element.id,
            startText,
            typedText: text,
            caret,
        };
        directEditing.cancel();
        return { resume: (outcome) => this.resume(held, outcome) };
    }

    private resume(held: HeldEditor, outcome: ImportOutcome): readonly LocalInputLoss[] {
        const directEditing = this.services.liveService<DirectEditing>("directEditing");
        if (!directEditing) {
            return [];
        }
        const decision = labelEditAcrossImport(held, this.reopen(directEditing, held, outcome));
        if (decision.kind === "reopen") {
            writeTextAndCaret(
                readOpenLabelEditor(directEditing).content,
                decision.text,
                decision.caret,
            );
            return [];
        }
        directEditing.cancel();
        this.deselect(held);
        return decision.loss ? [decision.loss] : [];
    }

    // Opens the editor on the re-imported element to read the label it starts from.
    private reopen(
        directEditing: DirectEditing,
        held: HeldEditor,
        outcome: ImportOutcome,
    ): ReimportedLabel {
        if (!restoresInputAfter(outcome)) {
            return { kind: "failed" };
        }
        const registry = this.services.liveService<ElementRegistry>("elementRegistry");
        // bpmn-js draws an external label only for a name, so a cleared name leaves its owner.
        const element = registry?.get(held.shapeId) ?? registry?.get(held.elementId);
        if (!element || !directEditing.activate(element)) {
            return { kind: "gone" };
        }
        return { kind: "found", label: readOpenLabelEditor(directEditing).startText };
    }

    // The canvas takes the focus back once the editor closes, so a key meant for the
    // editor runs a canvas shortcut: Backspace would delete the element just dropped.
    private deselect(held: HeldEditor): void {
        const { selection } = this.services;
        const selected = selection.getSelectedElementIds();
        const kept = selected.filter((id) => id !== held.shapeId && id !== held.elementId);
        if (kept.length < selected.length) {
            selection.selectElementsByIds(kept);
        }
    }
}
