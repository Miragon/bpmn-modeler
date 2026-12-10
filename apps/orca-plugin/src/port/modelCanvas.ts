import type { UnreadableCause } from "@miragon/bpmn-modeler-editor-chrome";

/** Whether a text was shown, and if not, whether the text or the editor was at fault. */
export type CanvasImport =
    | { readonly kind: "imported" }
    | { readonly kind: "unreadable"; readonly cause: UnreadableCause }
    | { readonly kind: "failed" };

/** A modeler that shows one document and reports the person's edits to it. */
export interface ModelCanvas {
    importText(text: string): Promise<CanvasImport>;
    exportText(): Promise<string>;
    /** Applies input a properties-panel field or table cell still holds back. */
    applyPendingInput(): void;
    /** A change on the canvas's command stack; an import never fires it. */
    onEdit(listener: () => void): () => void;
}
