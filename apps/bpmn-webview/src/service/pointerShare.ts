import { EditorPointerMovedCommand } from "@miragon/bpmn-modeler-shared";

type Pointer = EditorPointerMovedCommand["pointer"];

interface PointingView {
    onPointer(listener: (pointer: Pointer) => void): () => void;
}

interface PointerChannel {
    postMessage(command: EditorPointerMovedCommand): void;
}

/** Tells the host where the user points while it wants to know, across the surfaces a mode switch replaces. */
export class PointerShare {
    private view: PointingView | undefined;

    private isWanted = false;

    private isShared = false;

    private stopListening: (() => void) | undefined;

    constructor(private readonly host: PointerChannel) {}

    shareOf(view: PointingView | undefined): void {
        this.stop();
        this.view = view;
        this.start();
    }

    follow(isWanted: boolean): void {
        if (isWanted === this.isWanted) return;
        this.isWanted = isWanted;
        if (isWanted) this.start();
        else this.stop();
    }

    private start(): void {
        if (!this.isWanted) return;
        this.stopListening = this.view?.onPointer((pointer) => this.tell(pointer));
    }

    private stop(): void {
        this.stopListening?.();
        this.stopListening = undefined;
        if (this.isShared) this.tell(null);
    }

    private tell(pointer: Pointer): void {
        this.isShared = pointer !== null;
        this.host.postMessage(new EditorPointerMovedCommand(pointer));
    }
}
