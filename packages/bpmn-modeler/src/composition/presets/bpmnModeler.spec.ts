import { describe, expect, it, vi } from "vitest";
import { NoModelerError } from "@miragon/bpmn-modeler-types";

import { fakeSurface as fakePresetSurface } from "../../__fixtures__/fakeSurface";
import type { ModalSurface } from "../../kernel/port/bpmnSurface";
import type { CreateModelerOptions } from "../../modeler/port/publicApi";
import { BpmnModeler, bpmnModelerOver } from "./bpmnModeler";

const host = document.createElement("div");

function fakeSurface(services: Record<string, unknown> = {}) {
    return fakePresetSurface<ModalSurface>(services);
}

function options(extra: Partial<CreateModelerOptions> = {}): CreateModelerOptions {
    return { engine: "c7", propertiesPanel: { parent: document.createElement("aside") }, ...extra };
}

describe("bpmnModelerOver", () => {
    it("leaves a public constructor that refuses anything but createModeler's surface", () => {
        expect(() => new BpmnModeler(host, options(), {})).toThrow(
            "Create a BpmnModeler with createModeler()",
        );
    });

    it("hands the lint module's ID convention to the element-ID feature", async () => {
        const convention = { pattern: "x" };
        const elementIds = { configure: vi.fn() };
        const { surface } = fakeSurface({ elementIds });

        await bpmnModelerOver(
            host,
            surface,
            options({
                linting: {
                    module: { createElementIdConvention: () => convention },
                } as unknown as CreateModelerOptions["linting"],
            }),
        );

        expect(elementIds.configure).toHaveBeenCalledWith(expect.objectContaining({ convention }));
    });

    it("applies its default transaction-boundary visibility when it attaches", async () => {
        const transactionBoundaryVisibility = { setVisible: vi.fn() };
        const { surface } = fakeSurface({ transactionBoundaryVisibility });

        await bpmnModelerOver(host, surface, options());

        expect(transactionBoundaryVisibility.setVisible).toHaveBeenCalledWith(true);
    });

    it("destroys the surface and rethrows when attaching fails", async () => {
        const error = new Error("convention boom");
        const { surface, destroy } = fakeSurface({ elementIds: { configure: vi.fn() } });

        await expect(
            bpmnModelerOver(
                host,
                surface,
                options({
                    linting: {
                        module: {
                            createElementIdConvention: () => {
                                throw error;
                            },
                        },
                    } as unknown as CreateModelerOptions["linting"],
                }),
            ),
        ).rejects.toBe(error);
        expect(destroy).toHaveBeenCalledOnce();
    });

    it("reports template validation errors until it is destroyed", async () => {
        const onElementTemplatesErrors = vi.fn();
        const { surface, listeners } = fakeSurface({
            elementTemplatesLoader: { setTemplates: vi.fn() },
            elementTemplateOffer: { setHidden: vi.fn() },
        });

        const modeler = await bpmnModelerOver(host, surface, options({ onElementTemplatesErrors }));
        listeners.get("elementTemplates.errors")?.({ errors: ["bad"] });
        modeler.destroy();

        expect(onElementTemplatesErrors).toHaveBeenCalledWith(["bad"]);
        expect(listeners.has("elementTemplates.errors")).toBe(false);
    });
});

describe("BpmnModeler.setSettings", () => {
    it("fans the settings out to the transaction boundaries, favourites and element IDs", async () => {
        const services = {
            transactionBoundaryVisibility: { setVisible: vi.fn() },
            appendMenuOverride: { setFavourites: vi.fn() },
            elementIds: { configure: vi.fn() },
        };
        const modeler = await bpmnModelerOver(host, fakeSurface(services).surface, options());

        modeler.setSettings({
            showTransactionBoundaries: false,
            favouriteBpmnElements: ["bpmn:UserTask"],
            elementIdsFollowName: true,
        });

        expect(services.transactionBoundaryVisibility.setVisible).toHaveBeenCalledWith(false);
        expect(services.appendMenuOverride.setFavourites).toHaveBeenCalledWith(["bpmn:UserTask"]);
        expect(services.elementIds.configure).toHaveBeenLastCalledWith(
            expect.objectContaining({ followName: true }),
        );
    });

    it("throws NoModelerError on a destroyed modeler and keeps nothing", async () => {
        const services = { alignToOrigin: { align: vi.fn() } };
        const modeler = await bpmnModelerOver(host, fakeSurface(services).surface, options());
        modeler.destroy();

        expect(() => modeler.setSettings({ alignToOrigin: true })).toThrow(NoModelerError);
    });

    it("aligns to the origin only when the setting asks for it", async () => {
        const services = { alignToOrigin: { align: vi.fn() } };
        const modeler = await bpmnModelerOver(host, fakeSurface(services).surface, options());

        modeler.alignElementsToOrigin();
        modeler.setSettings({ alignToOrigin: true });
        modeler.alignElementsToOrigin();

        expect(services.alignToOrigin.align).toHaveBeenCalledOnce();
    });
});
