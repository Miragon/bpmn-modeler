import { PropertiesPanelStateQuery } from "@miragon/bpmn-modeler-shared";

import { NotifierPort } from "../../kernel/port/hostPorts";
import { PropertiesPanelStatePort } from "../port/PropertiesPanelStatePort";
import { EditorSessionStore } from "./EditorSessionStore";

/** What a host that keeps no panel choice stores: every panel opens visible, and a toggle lasts as long as its webview. */
const PANEL_ALWAYS_VISIBLE: PropertiesPanelStatePort = {
    getVisibility: () => true,
    setVisibility: () => Promise.resolve(),
};

/**
 * Owns persisted properties-panel visibility and pushes it to the webview, for
 * every modeler editor: each editor passes the port that stores its own default.
 *
 * Reads are synchronous so the webview HTML can be pre-rendered with the
 * correct collapsed state — the async channel push only confirms the value
 * after the webview has booted.
 */
export class PropertiesPanelService {
    /** Whether the host stores the panel choice; without a store every panel opens visible. */
    readonly keepsVisibility: boolean;
    private readonly panelStateRepo: PropertiesPanelStatePort;

    constructor(
        private readonly editorStore: EditorSessionStore,
        panelStateRepo: PropertiesPanelStatePort | undefined,
        private readonly notifier: NotifierPort,
    ) {
        this.keepsVisibility = panelStateRepo !== undefined;
        this.panelStateRepo = panelStateRepo ?? PANEL_ALWAYS_VISIBLE;
    }

    /**
     * Sync read so the webview HTML can be pre-rendered with the correct
     * collapsed state and the panel never flashes visible before
     * {@link sendPropertiesPanelState} delivers the value over the channel.
     */
    getPersistedPanelVisibility(): boolean {
        return this.panelStateRepo.getVisibility();
    }

    async sendPropertiesPanelState(editorId: string): Promise<boolean> {
        try {
            const visible = this.panelStateRepo.getVisibility();
            return await this.editorStore.postMessage(
                editorId,
                new PropertiesPanelStateQuery(visible),
            );
        } catch (error) {
            this.notifier.logError(error as Error);
            return false;
        }
    }

    /**
     * Intentionally does not re-broadcast to other open webviews: each
     * webview is authoritative over its own panel, so hiding it in one
     * side-by-side editor must not close it in its neighbour.
     */
    async setPropertiesPanelVisibility(visible: boolean): Promise<void> {
        try {
            await this.panelStateRepo.setVisibility(visible);
        } catch (error) {
            this.notifier.logError(error as Error);
        }
    }
}
