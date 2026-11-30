import { describe, expect, it, vi } from "vitest";

vi.mock("@theia/core/lib/browser/shell/native-tab-drag-service", () => ({
    NativeTabDragService: class {
        readonly startedDrags: unknown[] = [];

        startDrag(_event: DragEvent, _tabBar: unknown, title: { owner: unknown }): void {
            this.startedDrags.push(title.owner);
        }
    },
}));

vi.mock("@theia/core/lib/browser/secondary-window-handler", () => ({
    extractSecondaryWindow: (widget: { secondaryWindow?: Window }) => widget.secondaryWindow,
}));

import { ModelerNativeTabDragService } from "./modeler-native-tab-drag-service";

function widget(viewType: string, extension: string, secondaryWindow?: Window) {
    return {
        element: {},
        isDisposed: false,
        resource: { toString: () => `file:///process.${extension}` },
        secondaryWindow,
        viewType,
    };
}

function startDrag(owner: unknown) {
    const service = new ModelerNativeTabDragService();
    const event = { preventDefault: vi.fn() } as unknown as DragEvent;
    service.startDrag(event, {} as never, { owner } as never, {} as never);
    return {
        event,
        startedDrags: (service as unknown as { startedDrags: unknown[] }).startedDrags,
    };
}

describe("ModelerNativeTabDragService", () => {
    it.each([
        ["bpmn-modeler.bpmn", "bpmn"],
        ["bpmn-modeler.dmn", "dmn"],
    ])("keeps a %s tab in its secondary window", (viewType, extension) => {
        const { event, startedDrags } = startDrag(widget(viewType, extension, {} as Window));

        expect(event.preventDefault).toHaveBeenCalledOnce();
        expect(startedDrags).toEqual([]);
    });

    it("drags a modeler tab in the main window", () => {
        const owner = widget("bpmn-modeler.bpmn", "bpmn");

        const { event, startedDrags } = startDrag(owner);

        expect(event.preventDefault).not.toHaveBeenCalled();
        expect(startedDrags).toEqual([owner]);
    });

    it("drags other tabs out of a secondary window", () => {
        const owner = widget("text-editor", "txt", {} as Window);

        const { event, startedDrags } = startDrag(owner);

        expect(event.preventDefault).not.toHaveBeenCalled();
        expect(startedDrags).toEqual([owner]);
    });
});
