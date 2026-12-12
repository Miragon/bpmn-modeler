import { describe, expect, it, vi } from "vitest";

import { PropertiesPanelStateQuery } from "@miragon/bpmn-modeler-shared";

import { createTestHost } from "../../testing";
import { PropertiesPanelService } from "./PropertiesPanelService";

function createService() {
    const host = createTestHost();
    const editor = host.openEditor("/work/diagram.bpmn");
    const service = new PropertiesPanelService(
        host.store,
        host.propertiesPanelState,
        host.notifier,
    );
    return { service, host, editor };
}

describe("PropertiesPanelService.getPersistedPanelVisibility", () => {
    it("returns the repository value synchronously", () => {
        const { service, host } = createService();
        host.propertiesPanelState.visible = false;

        expect(service.getPersistedPanelVisibility()).toBe(false);
    });
});

describe("PropertiesPanelService.sendPropertiesPanelState", () => {
    it("posts the persisted visibility to the webview", async () => {
        const { service, host, editor } = createService();
        host.propertiesPanelState.visible = false;

        const result = await service.sendPropertiesPanelState(editor.id);

        expect(result).toBe(true);
        const [msg] = editor.posted;
        expect(msg).toBeInstanceOf(PropertiesPanelStateQuery);
        expect((msg as PropertiesPanelStateQuery).visible).toBe(false);
    });

    it("returns false when the webview rejects the post", async () => {
        const { service, editor } = createService();
        vi.spyOn(editor, "postMessage").mockResolvedValue(false);

        expect(await service.sendPropertiesPanelState(editor.id)).toBe(false);
    });

    it("logs and returns false when posting throws", async () => {
        const { service, host, editor } = createService();
        editor.page = "unloaded";

        const result = await service.sendPropertiesPanelState(editor.id);

        expect(result).toBe(false);
        expect(host.notifier.logged("error")).toEqual([
            expect.stringContaining("Error: The active editor is hidden.\n"),
        ]);
    });
});

describe("PropertiesPanelService.setPropertiesPanelVisibility", () => {
    it("delegates to the repository", async () => {
        const { service, host } = createService();

        await service.setPropertiesPanelVisibility(false);

        expect(host.propertiesPanelState.visible).toBe(false);
    });

    it("swallows and logs a persistence failure", async () => {
        const { service, host } = createService();
        const writeFailed = new Error("state write failed");
        vi.spyOn(host.propertiesPanelState, "setVisibility").mockRejectedValue(writeFailed);

        await expect(service.setPropertiesPanelVisibility(true)).resolves.toBeUndefined();
        expect(host.notifier.logged("error")).toEqual([writeFailed.stack]);
    });
});

describe("PropertiesPanelService for a host without a panel store", () => {
    function createWithoutStore() {
        const host = createTestHost();
        const editor = host.openEditor("/work/decision.dmn");
        return {
            service: new PropertiesPanelService(host.store, undefined, host.notifier),
            editor,
        };
    }

    it("keeps no visibility, while a host with a store keeps it", () => {
        expect(createWithoutStore().service.keepsVisibility).toBe(false);
        expect(createService().service.keepsVisibility).toBe(true);
    });

    it("opens every panel visible", async () => {
        const { service, editor } = createWithoutStore();

        expect(service.getPersistedPanelVisibility()).toBe(true);
        await service.sendPropertiesPanelState(editor.id);
        expect((editor.posted[0] as PropertiesPanelStateQuery).visible).toBe(true);
    });
});
