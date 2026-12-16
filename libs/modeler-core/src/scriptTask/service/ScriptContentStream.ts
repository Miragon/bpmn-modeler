import { UpdateScriptContentQuery } from "@miragon/bpmn-modeler-shared";
import { AsyncDebounced, asyncDebounce, serializeAsync } from "@miragon/bpmn-modeler-types";

import { EditorSessionStore } from "../../editorSession/service/EditorSessionStore";
import { LoggerPort } from "../../kernel/port/hostPorts";
import { OpenScriptTab } from "../domain/OpenScriptTabs";

/** How long edits in a script tab coalesce before one streams into the webview model. */
export const SCRIPT_STREAM_DEBOUNCE_MS = 300;

/** Where a tab's edit went: to a page that syncs it itself, or to the core to write it. */
export interface ScriptEditDelivery {
    taken(tabPath: string, content: string): void;
    notTaken(tabPath: string, tab: OpenScriptTab, content: string): Promise<void>;
}

type ContentSender = AsyncDebounced<(tab: OpenScriptTab, content: string) => Promise<void>>;

/**
 * Streams the edits of each open script tab into its editor's webview model.
 * A burst of typing becomes one `UpdateScriptContentQuery`, and with it one
 * export of the whole diagram, instead of one per keystroke. An edit no page
 * takes goes to the core instead. A tab's edits go one after the other, so
 * each is checked against what the one before left. A tab is keyed by its tab
 * path, as in `OpenScriptTabs`.
 */
export class ScriptContentStream {
    private readonly senders = new Map<string, ContentSender>();
    /** Per tab path: the newest edit on its way, behind any earlier one. */
    private readonly sending = new Map<string, Promise<void>>();

    constructor(
        private readonly store: EditorSessionStore,
        private readonly logger: LoggerPort,
        private readonly delivery: ScriptEditDelivery,
    ) {}

    push(tabPath: string, tab: OpenScriptTab, content: string): void {
        void this.senderOf(tabPath)(tab, content);
    }

    /** Drops the tab's pending edit, as a model-side change overwrote the tab. */
    cancel(tabPath: string): void {
        this.senders.get(tabPath)?.cancel();
    }

    /** Streams the tab's pending edit now; resolves once a page took it or the core is done with it. */
    async flush(tabPath: string): Promise<void> {
        await this.senders.get(tabPath)?.flush();
    }

    /** Resolves once the edits of the tab already on their way reached a page or the core is done with them. */
    sent(tabPath: string): Promise<void> {
        return this.sending.get(tabPath) ?? Promise.resolve();
    }

    /** Whether an edit of the tab waits or is on its way. */
    pending(tabPath: string): boolean {
        return this.senders.get(tabPath)?.pending() ?? false;
    }

    /** Drops the tab's pending edit and forgets the tab. */
    stop(tabPath: string): void {
        this.cancel(tabPath);
        this.senders.delete(tabPath);
        this.sending.delete(tabPath);
    }

    private senderOf(tabPath: string): ContentSender {
        let sender = this.senders.get(tabPath);
        if (!sender) {
            const send = serializeAsync((tab: OpenScriptTab, content: string) =>
                this.send(tabPath, tab, content),
            );
            sender = asyncDebounce(
                (tab: OpenScriptTab, content: string) => this.onItsWay(tabPath, send(tab, content)),
                SCRIPT_STREAM_DEBOUNCE_MS,
            );
            this.senders.set(tabPath, sender);
        }
        return sender;
    }

    private onItsWay(tabPath: string, sending: Promise<void>): Promise<void> {
        this.sending.set(tabPath, sending);
        const done = (): void => {
            if (this.sending.get(tabPath) === sending) this.sending.delete(tabPath);
        };
        sending.then(done, done);
        return sending;
    }

    private async send(tabPath: string, tab: OpenScriptTab, content: string): Promise<void> {
        const { editorId, elementId, kind, listenerIndex } = tab;
        try {
            const outcome = await this.store.postEdit(
                editorId,
                new UpdateScriptContentQuery(elementId, kind, listenerIndex, content),
            );
            if (outcome === "sent") {
                this.delivery.taken(tabPath, content);
                return;
            }
        } catch (error) {
            this.logger.logError(error as Error);
        }
        await this.delivery.notTaken(tabPath, tab, content);
    }
}
