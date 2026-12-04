import { describe, expect, it, vi } from "vitest";

import type { PreviewModeler } from "../port/previewModeler";
import { templatePreviewWith } from "./templatePreview";

function fakeModeler(): PreviewModeler {
    return {
        newDiagram: vi.fn(async () => {
            throw new Error("not needed here");
        }),
        getService: vi.fn(() => ({ registerProvider: vi.fn() })),
        setTheme: vi.fn(),
        setContrast: vi.fn(),
        destroy: vi.fn(),
        setElementTemplates: vi.fn(),
    } as unknown as PreviewModeler;
}

describe("templatePreviewWith", () => {
    it("applies a theme and contrast switched while it builds the modeler", async () => {
        const modeler = fakeModeler();
        let finishBuild!: (built: PreviewModeler) => void;
        let buildStarted!: () => void;
        const building = new Promise<void>((resolve) => (buildStarted = resolve));
        const preview = templatePreviewWith(
            () => {
                buildStarted();
                return new Promise((resolve) => (finishBuild = resolve));
            },
            document.createElement("div"),
            { theme: "light", contrast: "normal" },
        );

        const shown = preview.show({}, "c7");
        await building;
        preview.setTheme("dark");
        preview.setContrast("high");
        finishBuild(modeler);
        await shown.catch(() => undefined);

        expect(modeler.setTheme).toHaveBeenLastCalledWith("dark");
        expect(modeler.setContrast).toHaveBeenLastCalledWith("high");
        preview.destroy();
    });
});
