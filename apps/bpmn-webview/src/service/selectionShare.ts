import { EditorSelectionChangedCommand } from "@miragon/bpmn-modeler-shared";

interface SelectingView {
    onSelection(listener: (elementIds: string[]) => void): () => void;
}

interface SelectionChannel {
    postMessage(command: EditorSelectionChangedCommand): void;
}

/** Tells the host what the user selects, across the surfaces a mode switch replaces. */
export class SelectionShare {
    /** The host takes a page that just booted for one with nothing selected. */
    private shared = "[]";

    private stopListening: () => void = () => undefined;

    constructor(private readonly host: SelectionChannel) {}

    shareOf(view: SelectingView | undefined): void {
        this.stopListening();
        this.stopListening = () => undefined;
        if (view) this.stopListening = view.onSelection((ids) => this.tell(ids));
        else this.tell([]);
    }

    private tell(elementIds: readonly string[]): void {
        const latest = JSON.stringify(elementIds);
        if (latest === this.shared) return;
        this.shared = latest;
        this.host.postMessage(new EditorSelectionChangedCommand(elementIds));
    }
}
