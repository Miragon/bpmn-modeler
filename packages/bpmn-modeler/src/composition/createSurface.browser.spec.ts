import Modeler from "bpmn-js/lib/Modeler";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import NativeCopyPasteModule from "bpmn-js-native-copy-paste";
import { afterEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { NoModelerError } from "@miragon/bpmn-modeler-types";

import { clipboard } from "../clipboard/adapter/in/clipboardFeature";
import { FAR_FROM_ORIGIN_XML, START_EVENT_XML } from "../__fixtures__/bpmnXml";
import { mountWithPanel, removeMounts, wait } from "../testing/surfaceMount";
import type { EditingSurface, ModalSurface, ViewingSurface } from "../kernel/port/bpmnSurface";
import { createSurface } from "./createSurface";
import { modelerBase, viewerBase } from "./surfaceBases";

/**
 * The kernel end to end on real bpmn-js bases, with the smallest feature lists:
 * the presets' own lists stay pinned by `presetModulePins.browser.spec.ts`.
 */

const NATIVE_COPY_PASTE = { id: "nativeCopyPaste", modules: [NativeCopyPasteModule] };

function idsIn(xml: string): string[] {
    return [...xml.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id).sort();
}

afterEach(removeMounts);

describe("createSurface on the modeler base", () => {
    it("loads and exports a diagram and opens bpmn-js's empty diagram without a template", async () => {
        const { container } = mountWithPanel();
        const surface = await createSurface(container, { base: Modeler, features: [] });
        try {
            await surface.loadDiagram(FAR_FROM_ORIGIN_XML);
            expect(idsIn(await surface.exportDiagram())).toEqual(idsIn(FAR_FROM_ORIGIN_XML));

            await surface.newDiagram();
            expect(await surface.exportDiagram()).toContain('id="StartEvent_1"');
            expect(surface.getService("modeling")).toBeDefined();
        } finally {
            surface.destroy();
        }
    });

    it("opens the diagramTemplate slot's XML on newDiagram", async () => {
        const { container } = mountWithPanel();
        const template = {
            id: "template",
            modules: [{ diagramTemplate: ["value", { newDiagramXml: () => START_EVENT_XML }] }],
        };
        const surface = await createSurface(container, { base: Modeler, features: [template] });
        try {
            await surface.newDiagram();

            expect(idsIn(await surface.exportDiagram())).toEqual(idsIn(START_EVENT_XML));
        } finally {
            surface.destroy();
        }
    });

    it("switches the mode, moves the roots' attribute and tells the host once", async () => {
        const { container, panel } = mountWithPanel();
        const onModeChanged = vi.fn();
        const surface = await createSurface(container, {
            base: Modeler,
            features: [],
            mode: "design",
            extraRoots: [panel],
            onModeChanged,
        });
        try {
            expect(container.getAttribute("data-bpmn-mode")).toBe("design");

            surface.setMode("implement");
            surface.setMode("implement");

            expect(onModeChanged).toHaveBeenCalledExactlyOnceWith("implement");
            expect(surface.getMode()).toBe("implement");
            expect(panel.getAttribute("data-bpmn-mode")).toBe("implement");
        } finally {
            surface.destroy();
        }
        expect(container.hasAttribute("data-bpmn-mode")).toBe(false);
    });

    it("returns Escape from an extra root to the canvas", async () => {
        const { container, panel } = mountWithPanel();
        const input = document.createElement("input");
        panel.append(input);
        const surface = await createSurface(container, {
            base: Modeler,
            features: [],
            extraRoots: [panel],
        });
        try {
            await surface.loadDiagram(FAR_FROM_ORIGIN_XML);
            input.focus();

            input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));

            await vi.waitFor(() => expect(surface.getService("canvas").isFocused()).toBe(true));
            // Escape re-focuses once more on the next task; a destroy before it would throw there.
            await wait(0);
        } finally {
            surface.destroy();
        }
    });

    it.each([
        { handleGlobalEscape: true, focusesCanvas: true },
        { handleGlobalEscape: undefined, focusesCanvas: false },
    ])(
        "returns Escape on the page body to the canvas only with handleGlobalEscape ($handleGlobalEscape)",
        async ({ handleGlobalEscape, focusesCanvas }) => {
            const { container } = mountWithPanel();
            const surface = await createSurface(container, {
                base: Modeler,
                features: [],
                handleGlobalEscape,
            });
            try {
                await surface.loadDiagram(FAR_FROM_ORIGIN_XML);
                const canvas = surface.getService<{ isFocused(): boolean }>("canvas");

                document.body.dispatchEvent(
                    new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
                );
                await wait(0);

                expect(canvas.isFocused()).toBe(focusesCanvas);
            } finally {
                surface.destroy();
            }
        },
    );

    it("renders the diagram as SVG", async () => {
        const { container } = mountWithPanel();
        const surface = await createSurface(container, { base: Modeler, features: [] });
        try {
            await surface.loadDiagram(FAR_FROM_ORIGIN_XML);

            const svg = await surface.getDiagramSvg();

            expect(svg).toContain("<svg");
            expect(svg).toContain('data-element-id="Task_1"');
        } finally {
            surface.destroy();
        }
    });

    it("flushes a feature's pending panel input, and is safe without one", async () => {
        const flush = vi.fn();
        const panelInput = {
            id: "panelInput",
            modules: [{ debounceInput: ["value", { hasPending: () => true, flush }] }],
        };
        const { container } = mountWithPanel();
        const bare = await createSurface(container, { base: Modeler, features: [] });
        try {
            expect(bare.hasPendingInput()).toBe(false);
            expect(() => bare.flushPendingInput()).not.toThrow();
        } finally {
            bare.destroy();
        }
        const surface = await createSurface(container, { base: Modeler, features: [panelInput] });
        try {
            expect(surface.hasPendingInput()).toBe(true);

            surface.flushPendingInput();

            expect(flush).toHaveBeenCalledOnce();
        } finally {
            surface.destroy();
        }
    });

    it("patches execCommand for the clipboard feature only while the surface lives", async () => {
        const { container, panel } = mountWithPanel();
        const bridge = { requestClipboard: vi.fn(async () => ""), writeClipboard: vi.fn() };
        const surface = await createSurface(container, {
            base: Modeler,
            features: [NATIVE_COPY_PASTE, clipboard({ bridge })],
            extraRoots: [panel],
        });

        expect(Object.hasOwn(document, "execCommand")).toBe(true);
        surface.destroy();

        expect(Object.hasOwn(document, "execCommand")).toBe(false);
    });

    it("fails the clipboard feature without native copy and paste, naming both", async () => {
        const { container } = mountWithPanel();
        const bridge = { requestClipboard: vi.fn(async () => ""), writeClipboard: vi.fn() };

        await expect(
            createSurface(container, { base: Modeler, features: [clipboard({ bridge })] }),
        ).rejects.toThrow('feature "clipboard" requires "nativeCopyPaste"');
        expect(container.childElementCount).toBe(0);
    });
});

describe("a destroyed surface", () => {
    it.each([
        { label: "viewer", options: { base: NavigatedViewer, features: [] } },
        {
            label: "modal modeler",
            options: { base: Modeler, features: [], mode: "design" as const },
        },
    ])("on the $label base enumerates without throwing", async ({ options }) => {
        const { container } = mountWithPanel();
        const surface = await createSurface(container, options);
        const other = await createSurface(mountWithPanel().container, options);
        surface.destroy();
        try {
            expect(() => ({ ...surface })).not.toThrow();
            expect(() => JSON.stringify(surface)).not.toThrow();
            expect(surface).not.toBe(other);
        } finally {
            other.destroy();
        }
    });

    it("still throws NoModelerError when a manager is read", async () => {
        const surface = await createSurface(mountWithPanel().container, {
            base: Modeler,
            features: [],
        });
        surface.destroy();

        expect(() => surface.viewport).toThrow(NoModelerError);
        expect(() => surface.selection).toThrow(NoModelerError);
        expect(() => surface.rootElement).toThrow(NoModelerError);
    });
});

describe("createSurface with plugins", () => {
    const BPMN_URI = "http://www.omg.org/spec/BPMN/20100524/MODEL";
    const ENGINE = {
        id: "engine",
        modules: [],
        moddleExtensions: {
            acme: { name: "Acme", prefix: "acme", uri: "http://acme/1", types: [] },
        },
    };

    async function surfaceWithPlugin(moddle: Record<string, object>) {
        const { container } = mountWithPanel();
        const onWarning = vi.fn();
        const surface = await createSurface(container, {
            base: Modeler,
            features: [ENGINE],
            plugins: [{ id: "rogue", modules: [], moddleExtensions: moddle }],
            onWarning,
        });
        return { surface, onWarning };
    }

    function packageUri(surface: EditingSurface, prefix: string): string | undefined {
        const moddle = surface.getService<{
            getPackage(prefix: string): { uri: string } | undefined;
        }>("moddle");
        return moddle.getPackage(prefix)?.uri;
    }

    it("drops a plugin that redefines bpmn-js's bpmn package and keeps bpmn-js's", async () => {
        const { surface, onWarning } = await surfaceWithPlugin({
            bpmn: { name: "Rogue", prefix: "bpmn", uri: "http://rogue/bpmn", types: [] },
        });
        try {
            expect(packageUri(surface, "bpmn")).toBe(BPMN_URI);
            expect(onWarning).toHaveBeenCalledExactlyOnceWith(
                'plugin "rogue" replaces the moddle prefix "bpmn" of bpmn-js; the surface is built without it',
            );
        } finally {
            surface.destroy();
        }
    });

    it("drops a plugin that reuses a built-in's URI instead of failing the surface", async () => {
        const { surface, onWarning } = await surfaceWithPlugin({
            mine: { name: "Mine", prefix: "mine", uri: "http://acme/1", types: [] },
        });
        try {
            expect(packageUri(surface, "acme")).toBe("http://acme/1");
            expect(packageUri(surface, "mine")).toBeUndefined();
            expect(onWarning).toHaveBeenCalledExactlyOnceWith(
                'plugin "rogue" reuses the moddle URI "http://acme/1" of the built-in "engine"; the surface is built without it',
            );
        } finally {
            surface.destroy();
        }
    });
});

describe("createSurface without the model's engine feature", () => {
    const C8_XML = START_EVENT_XML.replace(
        "<bpmn:definitions ",
        '<bpmn:definitions xmlns:modeler="http://camunda.org/schema/modeler/1.0" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.8.0" ',
    );

    it("warns once, through onWarning, when a tagged model's engine package is missing", async () => {
        const { container } = mountWithPanel();
        const onWarning = vi.fn();
        const surface = await createSurface(container, { base: Modeler, features: [], onWarning });
        try {
            await surface.loadDiagram(C8_XML);
            await surface.reloadDiagram(C8_XML);

            expect(onWarning).toHaveBeenCalledOnce();
            expect(onWarning.mock.calls[0]?.[0]).toContain("this model targets Camunda 8");
        } finally {
            surface.destroy();
        }
    });

    it("warns once for each engine a surface meets", async () => {
        const { container } = mountWithPanel();
        const onWarning = vi.fn();
        const C7_XML = C8_XML.replace("Camunda Cloud", "Camunda Platform").replace(
            "8.8.0",
            "7.24.0",
        );
        const surface = await createSurface(container, { base: Modeler, features: [], onWarning });
        try {
            await surface.loadDiagram(C7_XML);
            await surface.loadDiagram(C8_XML);
            await surface.loadDiagram(C7_XML);

            expect(onWarning.mock.calls.map(([message]) => String(message).slice(0, 36))).toEqual([
                "this model targets Camunda 7, but th",
                "this model targets Camunda 8, but th",
            ]);
        } finally {
            surface.destroy();
        }
    });

    it("stays quiet on a viewer base, which needs no engine package to keep the properties", async () => {
        const { container } = mountWithPanel();
        const onWarning = vi.fn();
        const surface = await createSurface(container, {
            base: NavigatedViewer,
            features: [],
            onWarning,
        });
        try {
            await surface.loadDiagram(C8_XML);

            expect(onWarning).not.toHaveBeenCalled();
        } finally {
            surface.destroy();
        }
    });

    it("stays quiet for a client that turns the report off, as the presets do", async () => {
        const { container } = mountWithPanel();
        const onWarning = vi.fn();
        const surface = await createSurface(container, {
            base: Modeler,
            features: [],
            onWarning,
            reportMissingEngineModdle: false,
        });
        try {
            await surface.loadDiagram(C8_XML);

            expect(onWarning).not.toHaveBeenCalled();
        } finally {
            surface.destroy();
        }
    });
});

describe("createSurface on the viewer base", () => {
    it("loads and exports a diagram, offers no editing and mounts the fit button last", async () => {
        const { container } = mountWithPanel();
        const surface = await createSurface(container, { base: NavigatedViewer, features: [] });
        try {
            await surface.loadDiagram(FAR_FROM_ORIGIN_XML);

            expect(idsIn(await surface.exportDiagram())).toEqual(idsIn(FAR_FROM_ORIGIN_XML));
            expect(() => surface.getService("modeling")).toThrow(/No provider for "modeling"/);
            expect("newDiagram" in surface).toBe(false);
            expect(container.querySelector(".djs-container")?.lastElementChild?.className).toBe(
                "fit-viewport-button",
            );
        } finally {
            surface.destroy();
        }
    });

    it("builds through a lazy import of the base", async () => {
        const { container } = mountWithPanel();
        const surface = await createSurface(container, {
            base: () => import("bpmn-js/lib/NavigatedViewer"),
            features: [],
        });
        try {
            expect(surface.base).toBe("viewer");
            await surface.loadDiagram(START_EVENT_XML);
        } finally {
            surface.destroy();
        }
    });
});

describe("createSurface on the published base loaders", () => {
    it("builds a viewer through viewerBase", async () => {
        const { container } = mountWithPanel();
        const surface = await createSurface(container, { base: viewerBase, features: [] });
        try {
            await surface.loadDiagram(START_EVENT_XML);

            expect(surface.base).toBe("viewer");
            expect("newDiagram" in surface).toBe(false);
        } finally {
            surface.destroy();
        }
    });

    it("builds an editing surface through modelerBase", async () => {
        const { container } = mountWithPanel();
        const surface = await createSurface(container, { base: modelerBase, features: [] });
        try {
            await surface.newDiagram();

            expect(surface.base).toBe("modeler");
            expect(await surface.exportDiagram()).toContain("bpmn:startEvent");
        } finally {
            surface.destroy();
        }
    });
});

describe("createSurface types", () => {
    it("picks the surface kind from the base and the mode", () => {
        const container = document.createElement("div");
        type Built<T> = T extends Promise<infer S> ? S : never;
        const _modal = () =>
            createSurface(container, { base: Modeler, features: [], mode: "design" });
        const _editing = () => createSurface(container, { base: Modeler, features: [] });
        const _viewing = () => createSurface(container, { base: NavigatedViewer, features: [] });
        const _lazyEditing = () => createSurface(container, { base: modelerBase, features: [] });
        const _lazyViewing = () => createSurface(container, { base: viewerBase, features: [] });

        expectTypeOf<Built<ReturnType<typeof _modal>>>().toEqualTypeOf<ModalSurface>();
        expectTypeOf<Built<ReturnType<typeof _editing>>>().toEqualTypeOf<EditingSurface>();
        expectTypeOf<Built<ReturnType<typeof _viewing>>>().toEqualTypeOf<ViewingSurface>();
        expectTypeOf<Built<ReturnType<typeof _lazyEditing>>>().toEqualTypeOf<EditingSurface>();
        expectTypeOf<Built<ReturnType<typeof _lazyViewing>>>().toEqualTypeOf<ViewingSurface>();
    });
});
