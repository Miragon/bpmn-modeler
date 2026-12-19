import { describe, expect, it, vi } from "vitest";
import { cleanupWithoutLayout, formatWithoutLayout } from "@miragon/bpmn-modeler-layout";
import { NoModelerError } from "@miragon/bpmn-modeler-types";

import { fakeSurface } from "../../__fixtures__/fakeSurface";
import type { DesignerOptions } from "../../design/port/publicApi";
import type { EditingSurface } from "../../kernel/port/bpmnSurface";
import { bpmnDesignerOver } from "./bpmnDesigner";

function options(extra: Partial<DesignerOptions> = {}): DesignerOptions {
    return { propertiesPanel: { parent: document.createElement("aside") }, ...extra };
}

function lintingWith(createElementIdConvention: () => unknown): DesignerOptions["linting"] {
    return { module: { createElementIdConvention } } as unknown as DesignerOptions["linting"];
}

describe("bpmnDesignerOver", () => {
    it("pins the favourite elements the options name", async () => {
        const appendMenuOverride = { setFavourites: vi.fn() };
        const { surface } = fakeSurface<EditingSurface>({ appendMenuOverride });

        await bpmnDesignerOver(surface, options({ favouriteBpmnElements: ["bpmn:UserTask"] }));

        expect(appendMenuOverride.setFavourites).toHaveBeenCalledWith(["bpmn:UserTask"]);
    });

    it("leaves the append menu alone without favourites", async () => {
        const appendMenuOverride = { setFavourites: vi.fn() };
        const { surface } = fakeSurface<EditingSurface>({ appendMenuOverride });

        await bpmnDesignerOver(surface, options());

        expect(appendMenuOverride.setFavourites).not.toHaveBeenCalled();
    });

    it("hands the lint module's ID convention to the element-ID feature", async () => {
        const convention = { pattern: "x" };
        const elementIds = { configure: vi.fn() };
        const { surface } = fakeSurface<EditingSurface>({ elementIds });

        await bpmnDesignerOver(
            surface,
            options({
                elementIdSettings: { followName: true },
                linting: lintingWith(() => convention),
            }),
        );

        expect(elementIds.configure).toHaveBeenCalledWith({ followName: true, convention });
    });

    it("prefers the options' ID convention over the lint module's", async () => {
        const own = { pattern: "own" } as unknown as NonNullable<
            DesignerOptions["elementIdSettings"]
        >["convention"];
        const elementIds = { configure: vi.fn() };
        const { surface } = fakeSurface<EditingSurface>({ elementIds });

        await bpmnDesignerOver(
            surface,
            options({
                elementIdSettings: { convention: own },
                linting: lintingWith(() => ({ pattern: "lint" })),
            }),
        );

        expect(elementIds.configure).toHaveBeenCalledWith({ convention: own });
    });

    it("destroys the surface and rethrows when attaching fails", async () => {
        const error = new Error("convention boom");
        const { surface, destroy } = fakeSurface<EditingSurface>({
            elementIds: { configure: vi.fn() },
        });

        await expect(
            bpmnDesignerOver(
                surface,
                options({
                    linting: lintingWith(() => {
                        throw error;
                    }),
                }),
            ),
        ).rejects.toBe(error);
        expect(destroy).toHaveBeenCalledOnce();
    });
});

describe("BpmnDesigner", () => {
    it("saves the exported diagram after an edit, until it is destroyed", async () => {
        const onContentSaved = vi.fn();
        const { surface, listeners } = fakeSurface<EditingSurface>(
            {},
            { exportDiagram: async () => "<definitions />" },
        );
        const designer = await bpmnDesignerOver(surface, options({ onContentSaved }));

        listeners.get("commandStack.changed")?.({});
        await designer.flushContentSaved();
        designer.destroy();

        expect(onContentSaved).toHaveBeenCalledExactlyOnceWith({ xml: "<definitions />" });
        expect(listeners.has("commandStack.changed")).toBe(false);
    });

    it("has nothing to flush without a content listener", async () => {
        const { surface, listeners } = fakeSurface<EditingSurface>();
        const designer = await bpmnDesignerOver(surface, options());

        await expect(designer.flushContentSaved()).resolves.toBeUndefined();
        expect(listeners.has("commandStack.changed")).toBe(false);
    });

    it("pushes lint results to the surface's lint service", async () => {
        const bpmnLintConfig = { applyLintResults: vi.fn() };
        const { surface } = fakeSurface<EditingSurface>({ bpmnLintConfig });
        const designer = await bpmnDesignerOver(surface, options());

        designer.applyLintResults(null);

        expect(bpmnLintConfig.applyLintResults).toHaveBeenCalledWith(null);
    });

    it("warns and does nothing on a lint push without a lint module", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const designer = await bpmnDesignerOver(fakeSurface<EditingSurface>().surface, options());

        designer.applyLintResults(null);

        expect(warn).toHaveBeenCalledWith(
            "applyLintResults ignored: this surface was created without a lint module",
        );
        warn.mockRestore();
    });

    it("answers for the layout and element-ID features a surface was built without", async () => {
        const designer = await bpmnDesignerOver(fakeSurface<EditingSurface>().surface, options());

        await expect(designer.formatDiagram()).resolves.toEqual(formatWithoutLayout());
        expect(designer.cleanupDiagram()).toEqual(cleanupWithoutLayout());
        expect(designer.proposeElementIds()).toEqual({ rows: [] });
        expect(designer.renameElementIds([])).toBe(0);
        expect(designer.onFormatted(vi.fn())()).toBeUndefined();
    });

    it("throws NoModelerError once destroyed", async () => {
        const designer = await bpmnDesignerOver(fakeSurface<EditingSurface>().surface, options());
        designer.destroy();

        expect(() => designer.setFavouriteBpmnElements([])).toThrow(NoModelerError);
    });
});
