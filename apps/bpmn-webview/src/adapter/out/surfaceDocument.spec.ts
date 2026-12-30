import { describe, expect, it, vi } from "vitest";

import {
    type Command,
    isMessageOfType,
    type MessageOfType,
    type ProtocolMessageType,
    type Query,
} from "@miragon/bpmn-modeler-shared";

import type { SurfaceHandle } from "../../port/surface";
import { fullImportLogLine } from "../../domain/fullImportLog";
import { createSurfaceDocument } from "./surfaceDocument";

const imported = { warnings: [] as unknown[] };

/** How the kernel tells how a reload drew its text: a patch or the full import. */
function kernelReloads() {
    const reloads = {
        lastReload: "imported" as "patched" | "imported",
        droppedSteps: false,
        fullImportReason: undefined as string | undefined,
        redraws: 0,
        async redrawing<R>(reload: () => Promise<R>): Promise<R> {
            reloads.redraws++;
            return reload();
        },
    };
    return {
        reloads,
        getService: (name: string) =>
            name === "injector"
                ? { get: (service: string) => (service === "diagramReloads" ? reloads : null) }
                : undefined,
    };
}

function modelerSurface() {
    return {
        ...kernelReloads(),
        setMode: vi.fn(),
        newDiagram: vi.fn(async () => imported),
        reloadDiagram: vi.fn(async (_xml: string) => imported),
        exportDiagram: vi.fn(async () => "<exported />"),
        alignElementsToOrigin: vi.fn(),
        hasPendingInput: vi.fn(() => false),
        flushPendingInput: vi.fn(),
        viewport: { centerOnElement: vi.fn() },
    };
}

function designerSurface() {
    return {
        ...kernelReloads(),
        newDiagram: vi.fn(async () => imported),
        reloadDiagram: vi.fn(async (_xml: string) => imported),
        exportDiagram: vi.fn(async () => "<designed />"),
        hasPendingInput: vi.fn(() => false),
        flushPendingInput: vi.fn(),
        viewport: { centerOnElement: vi.fn() },
    };
}

function viewerSurface() {
    return {
        getService: () => ({ get: () => null }),
        reloadDiagram: vi.fn(async (_xml: string) => imported),
        exportDiagram: vi.fn(async () => "<viewed />"),
        viewport: { centerOnElement: vi.fn() },
    };
}

function surfaceDocumentOn(
    initialSurface: object | undefined,
    history: { has: boolean } = { has: false },
) {
    const posted: (Command | Query)[] = [];
    let surface = initialSurface;
    const afterImport = vi.fn();
    const hostTextImported = vi.fn();
    const surfaceDocument = createSurfaceDocument(
        { postMessage: (message) => posted.push(message) },
        {
            getSurface: () => surface as unknown as SurfaceHandle,
            afterImport,
            hasUndoHistory: () => history.has,
            hostTextImported,
        },
    );
    return {
        surfaceDocument,
        posted,
        afterImport,
        hostTextImported,
        replaceSurface: (next: object) => {
            surface = next;
        },
    };
}

const postedOfType = <TType extends ProtocolMessageType>(
    posted: (Command | Query)[],
    type: TType,
) => posted.filter((message): message is MessageOfType<TType> => isMessageOfType(message, type));

describe("createSurfaceDocument", () => {
    describe("host document import", () => {
        it("reloads the host XML into the surface, which keeps the user's view", async () => {
            const surface = modelerSurface();
            const { surfaceDocument } = surfaceDocumentOn(surface);

            await surfaceDocument.importDocument("<definitions />");

            expect(surface.reloadDiagram).toHaveBeenCalledExactlyOnceWith("<definitions />");
            expect(surface.newDiagram).not.toHaveBeenCalled();
        });

        // The host sets up a new file before it sends it, so a blank text is an emptied document.
        it.each([
            { name: "an empty text on the modeler", surface: modelerSurface, content: "" },
            { name: "a line break on the designer", surface: designerSurface, content: "\n" },
            { name: "no text on the viewer", surface: viewerSurface, content: undefined },
        ])(
            "rejects $name as an emptied document and leaves the surface alone",
            async ({ surface: create, content }) => {
                const surface = create();
                const { surfaceDocument, afterImport } = surfaceDocumentOn(surface);

                await expect(surfaceDocument.importDocument(content)).rejects.toMatchObject({
                    code: "emptyDocument",
                });

                const surfaceCalls: unknown[] = Object.values(surface)
                    .filter((member) => vi.isMockFunction(member))
                    .flatMap((method): unknown[] => method.mock.calls);
                expect(surfaceCalls).toEqual([]);
                expect(afterImport).not.toHaveBeenCalled();
            },
        );

        it.each([
            {
                name: "a patch of the modeler's canvas",
                surface: modelerSurface,
                drawn: "patched",
                patched: true,
            },
            {
                name: "an import on the modeler",
                surface: modelerSurface,
                drawn: "imported",
                patched: false,
            },
            {
                name: "an import on the viewer, which never patches",
                surface: viewerSurface,
                drawn: undefined,
                patched: false,
            },
        ] as const)("tells the sync of $name", async ({ surface: create, drawn, patched }) => {
            const surface = create();
            const { surfaceDocument } = surfaceDocumentOn(surface);
            surface.reloadDiagram.mockImplementationOnce(async () => {
                if ("reloads" in surface && drawn) surface.reloads.lastReload = drawn;
                return imported;
            });

            await expect(surfaceDocument.importDocument("<definitions />")).resolves.toEqual({
                patched,
            });
        });

        it("tells the page once the host XML is in, so views of the diagram catch up", async () => {
            const surface = modelerSurface();
            const { surfaceDocument, afterImport } = surfaceDocumentOn(surface);

            await surfaceDocument.importDocument("<definitions />");

            expect(afterImport).toHaveBeenCalledOnce();
            expect(afterImport.mock.invocationCallOrder[0]).toBeGreaterThan(
                surface.reloadDiagram.mock.invocationCallOrder[0]!,
            );
        });

        it("reports the undo history before and after a finished import of a host text", async () => {
            const history = { has: true };
            const surface = modelerSurface();
            surface.reloadDiagram.mockImplementationOnce(async () => {
                history.has = false;
                return imported;
            });
            const { surfaceDocument, hostTextImported } = surfaceDocumentOn(surface, history);

            await surfaceDocument.importDocument("<definitions />");

            expect(hostTextImported).toHaveBeenCalledExactlyOnceWith({
                hadHistoryBefore: true,
                importCompleted: true,
                hasHistoryAfter: false,
                historyKept: false,
            });
        });

        it.each([
            { name: "kept every step", droppedSteps: false, historyKept: true },
            { name: "dropped a step", droppedSteps: true, historyKept: false },
        ])("reports a patch that $name", async ({ droppedSteps, historyKept }) => {
            const surface = modelerSurface();
            surface.reloadDiagram.mockImplementationOnce(async () => {
                surface.reloads.lastReload = "patched";
                surface.reloads.droppedSteps = droppedSteps;
                return imported;
            });
            const { surfaceDocument, hostTextImported } = surfaceDocumentOn(surface, { has: true });

            await surfaceDocument.importDocument("<definitions />");

            expect(hostTextImported).toHaveBeenCalledExactlyOnceWith({
                hadHistoryBefore: true,
                importCompleted: true,
                hasHistoryAfter: true,
                historyKept,
            });
        });

        it("reports an import that failed, with the history it left", async () => {
            const surface = modelerSurface();
            surface.reloadDiagram.mockRejectedValueOnce(new Error("unparsable"));
            const { surfaceDocument, hostTextImported } = surfaceDocumentOn(surface, { has: true });

            await expect(surfaceDocument.importDocument("<broken")).rejects.toThrow("unparsable");

            expect(hostTextImported).toHaveBeenCalledExactlyOnceWith({
                hadHistoryBefore: true,
                importCompleted: false,
                hasHistoryAfter: true,
                historyKept: false,
            });
        });

        it("reports no host import for a refresh of the page's own text", async () => {
            const { surfaceDocument, hostTextImported } = surfaceDocumentOn(modelerSurface(), {
                has: true,
            });

            await surfaceDocument.refreshDiagram();

            expect(hostTextImported).not.toHaveBeenCalled();
        });

        it("logs the import warnings to the host", async () => {
            const surface = modelerSurface();
            surface.reloadDiagram.mockResolvedValueOnce({
                warnings: [new Error("unknown attribute")],
            });
            const { surfaceDocument, posted } = surfaceDocumentOn(surface);

            await surfaceDocument.importDocument("<definitions />");

            expect(postedOfType(posted, "LogWarningCommand")).toEqual([
                expect.objectContaining({
                    message: expect.stringMatching(
                        /^Diagram opened with following warnings: [\s\S]*unknown attribute/,
                    ),
                }),
            ]);
        });

        it("logs why a text was imported in full", async () => {
            const surface = modelerSurface();
            surface.reloadDiagram.mockImplementationOnce(async () => {
                surface.reloads.fullImportReason = "the patch threw";
                return imported;
            });
            const { surfaceDocument, posted } = surfaceDocumentOn(surface);

            await surfaceDocument.importDocument("<definitions />");

            expect(posted).toEqual([
                expect.objectContaining({
                    type: "LogInfoCommand",
                    message: fullImportLogLine("the patch threw"),
                }),
            ]);
        });

        it("logs no full import for one that failed, which the page reports itself", async () => {
            const surface = modelerSurface();
            surface.reloads.fullImportReason = "the text is unreadable";
            surface.reloadDiagram.mockRejectedValueOnce(new Error("unparsable"));
            const { surfaceDocument, posted } = surfaceDocumentOn(surface);

            await expect(surfaceDocument.importDocument("<broken")).rejects.toThrow("unparsable");

            expect(posted).toEqual([]);
        });

        it("logs nothing for a clean import", async () => {
            const { surfaceDocument, posted } = surfaceDocumentOn(modelerSurface());

            await surfaceDocument.importDocument("<definitions />");

            expect(posted).toEqual([]);
        });
    });

    describe("export and sync", () => {
        it("exports from the surface that is live at the time", async () => {
            const { surfaceDocument, replaceSurface } = surfaceDocumentOn(modelerSurface());
            replaceSurface(designerSurface());

            await expect(surfaceDocument.exportDocument()).resolves.toBe("<designed />");
        });

        it("aligns the modeler to the origin after a sync", () => {
            const surface = modelerSurface();
            const { surfaceDocument } = surfaceDocumentOn(surface);

            surfaceDocument.afterSync();

            expect(surface.alignElementsToOrigin).toHaveBeenCalledOnce();
        });

        it.each([
            ["designer", designerSurface],
            ["viewer", viewerSurface],
        ])("leaves the %s unaligned after a sync", (_case, makeSurface) => {
            const surface = { ...makeSurface(), alignElementsToOrigin: vi.fn() };
            const { surfaceDocument } = surfaceDocumentOn(surface);

            surfaceDocument.afterSync();

            expect(surface.alignElementsToOrigin).not.toHaveBeenCalled();
        });
    });

    describe("pending panel input", () => {
        it.each([
            ["modeler", modelerSurface],
            ["designer", designerSurface],
        ])("reports the %s's pending panel input", (_case, makeSurface) => {
            const surface = makeSurface();
            surface.hasPendingInput.mockReturnValue(true);
            const { surfaceDocument } = surfaceDocumentOn(surface);

            expect(surfaceDocument.hasPendingInput()).toBe(true);
        });

        it("flushes the panel input of the surface that is live at the time", () => {
            const modeler = modelerSurface();
            const designer = designerSurface();
            const { surfaceDocument, replaceSurface } = surfaceDocumentOn(modeler);
            replaceSurface(designer);

            surfaceDocument.flushPendingInput();

            expect(designer.flushPendingInput).toHaveBeenCalledOnce();
            expect(modeler.flushPendingInput).not.toHaveBeenCalled();
        });

        it("finds no panel input on the readonly viewer", () => {
            const { surfaceDocument } = surfaceDocumentOn(viewerSurface());

            expect(surfaceDocument.hasPendingInput()).toBe(false);
            expect(() => surfaceDocument.flushPendingInput()).not.toThrow();
        });

        // A diff or merge pane has no surface, and an editor has none until its first import.
        it("flushes nothing on a page without a surface", () => {
            const { surfaceDocument } = surfaceDocumentOn(undefined);

            expect(() => surfaceDocument.flushPendingInput()).not.toThrow();
        });
    });

    it("re-imports the exported XML for a diagram refresh, which a patch would not draw anew", async () => {
        const surface = modelerSurface();
        const { surfaceDocument } = surfaceDocumentOn(surface);

        await surfaceDocument.refreshDiagram();

        expect(surface.reloadDiagram).toHaveBeenCalledExactlyOnceWith("<exported />");
        expect(surface.reloads.redraws).toBe(1);
    });

    it("applies the pending panel input before a diagram refresh exports, so its re-import keeps it", async () => {
        const surface = modelerSurface();
        const { surfaceDocument } = surfaceDocumentOn(surface);

        await surfaceDocument.refreshDiagram();

        expect(surface.flushPendingInput).toHaveBeenCalledOnce();
        expect(surface.flushPendingInput.mock.invocationCallOrder[0]).toBeLessThan(
            surface.exportDiagram.mock.invocationCallOrder[0]!,
        );
    });

    it("centres the element on the live surface's viewport", () => {
        const surface = modelerSurface();
        const { surfaceDocument } = surfaceDocumentOn(surface);

        surfaceDocument.centerOnElement("Task_1");

        expect(surface.viewport.centerOnElement).toHaveBeenCalledExactlyOnceWith("Task_1");
    });
});

describe("createSurfaceDocument canRead", () => {
    const VALID = "<bpmn:definitions />";

    /** A surface whose own import guard gives `verdict` for every text. */
    function surfaceWithGuard(verdict: "accepted" | "rejected") {
        const guard = { inspect: vi.fn(async () => ({ kind: verdict })) };
        return { surface: { ...viewerSurface(), getService: vi.fn(() => guard) }, guard };
    }

    it.each([
        { verdict: "accepted", readable: true },
        { verdict: "rejected", readable: false },
    ] as const)(
        "reads a text its guard $verdict as readable: $readable",
        async ({ verdict, readable }) => {
            const { surface, guard } = surfaceWithGuard(verdict);

            await expect(surfaceDocumentOn(surface).surfaceDocument.canRead(VALID)).resolves.toBe(
                readable,
            );
            expect(guard.inspect).toHaveBeenCalledExactlyOnceWith(VALID);
            expect(surface.reloadDiagram).not.toHaveBeenCalled();
        },
    );

    it("reads a blank text as unreadable without asking: it has nothing to draw", async () => {
        const { surface, guard } = surfaceWithGuard("accepted");

        await expect(surfaceDocumentOn(surface).surfaceDocument.canRead("  ")).resolves.toBe(false);
        expect(guard.inspect).not.toHaveBeenCalled();
    });

    it("reads a text as readable when the surface cannot be asked, as before the check", async () => {
        const surface = {
            ...viewerSurface(),
            getService: vi.fn(() => {
                throw new Error("Modeler is not initialized!");
            }),
        };

        await expect(surfaceDocumentOn(surface).surfaceDocument.canRead(VALID)).resolves.toBe(true);
    });
});
