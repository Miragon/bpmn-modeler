import { LoggerPort } from "../../kernel/port/hostPorts";
import { DocumentFlushService } from "./DocumentFlushService";
import { EditorSessionStore } from "./EditorSessionStore";
import { PendingEditsFlush } from "./PendingEditsFlush";

export const PARK_FLUSH_TIMEOUT_MS = 500;

export class HiddenPageParking {
    constructor(
        private readonly store: EditorSessionStore,
        private readonly pendingEdits: Pick<PendingEditsFlush, "flushIntoDocument" | "release">,
        private readonly flushes: Pick<DocumentFlushService, "settled">,
        private readonly render: (editorId: string) => Promise<unknown>,
        private readonly logger: LoggerPort,
    ) {}

    async park(_editorId: string): Promise<void> {}
}
