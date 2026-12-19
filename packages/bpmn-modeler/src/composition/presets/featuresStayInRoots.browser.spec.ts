// A feature renders only into the roots its client hands over (`surfaceRoots`):
// every node added under the document while a feature builds, takes the
// interactions below and is destroyed lies inside one of them. It cannot see
// document listeners, attribute writes, a stylesheet added to <head> (allowed for
// Vite's lazy CSS and CodeMirror), a node that stays inside but paints past its
// root, or anything only an interaction left out here triggers.
import "../../styles/features/append-menu.css";

import Modeler from "bpmn-js/lib/Modeler";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import { userEvent } from "vitest/browser";
import { afterEach, describe, expect, it, vi } from "vitest";

import { TASK_GATEWAY_SCRIPT_XML } from "../../__fixtures__/bpmnXml";
import { elementTemplates } from "../../elementTemplates/adapter/in/elementTemplatesFeature";
import { camunda7 } from "../../engines/adapter/in/camunda7Feature";
import { camunda8 } from "../../engines/adapter/in/camunda8Feature";
import { inlineScripting } from "../../inlineScripting/adapter/in/inlineScriptingFeature";
import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import type { FeatureEntry } from "../../kernel/port/bpmnSurface";
import { propertiesPanel } from "../../propertiesPanel/adapter/in/propertiesPanelFeature";
import {
    FEATURE_ROWS,
    type FeatureRow,
    READONLY_FEATURE_ROWS,
    stubsFor,
} from "../../testing/featureCatalog";
import {
    afterPaint,
    mountWithPanel,
    removeMounts,
    type SurfaceMount,
} from "../../testing/surfaceMount";
import { createDesigner } from "../createDesigner";
import { createModeler } from "../createModeler";
import { createSurface } from "../createSurface";
import { createViewer } from "../createViewer";
import { designerCapabilities } from "./designerCapabilities";
import { designerFeatures } from "./designerFeatures";
import { modelerFeatures } from "./modelerFeatures";
import { viewerCapabilities } from "./viewerCapabilities";
import { viewerFeatures } from "./viewerFeatures";

/** What a feature puts outside its roots on purpose, by feature id, until its issue moves it inside. */
const KNOWN_ESCAPES: Readonly<Record<string, { issue: string; escapes: readonly string[] }>> = {};

const MENU_POSITION = { x: 320, y: 200 };

// Shaped like a script group, so a page-global lookup that lands here would inject its button.
// It catches the lookup only together with a dropped `requires`; the library spec guards the
// lookup alone.
const DECOY_MARKUP =
    '<div data-group-id="group-CamundaPlatform__Script">' +
    '<div class="bio-properties-panel-group-header-buttons"></div></div>';

const TOGGLES = [".bjsl-icon", ".bts-toggle-mode", ".lint-switch", ".djs-minimap .toggle"];

interface ObservedSurface {
    getService<T = unknown>(name: string): T;
    loadDiagram(xml: string): Promise<unknown>;
    destroy(): void;
}

interface Injector {
    get<T>(name: string, strict: false): T | null;
}

interface Shape {
    id: string;
}

interface PopupMenu {
    registerProvider(
        id: string,
        priority: number,
        provider: { getPopupMenuEntries(): Record<string, never> },
    ): void;
    open(target: unknown, providerId: string, position: typeof MENU_POSITION): void;
    close(): void;
}

function describeNode(node: Node): string {
    if (!(node instanceof Element)) {
        return node.nodeName;
    }
    const firstClass = node.classList[0];
    if (firstClass) {
        return `.${firstClass}`;
    }
    return node.id ? `#${node.id}` : node.tagName.toLowerCase();
}

function isStylesheet(node: Node, parent: Node): boolean {
    return (
        node instanceof HTMLStyleElement ||
        (node instanceof HTMLLinkElement && node.rel === "stylesheet") ||
        (node instanceof Text && parent instanceof HTMLStyleElement)
    );
}

/** Collects, per action, the nodes added outside the roots, from the moment it is created. */
class DocumentWatch {
    readonly escapes: string[] = [];

    private readonly pending: MutationRecord[] = [];

    private readonly escapedNodes: Node[] = [];

    private readonly observer = new MutationObserver((records) => this.pending.push(...records));

    constructor() {
        this.observer.observe(document.documentElement, { childList: true, subtree: true });
    }

    record(action: string, roots: readonly Node[]): void {
        const records = [...this.pending.splice(0), ...this.observer.takeRecords()];
        for (const record of records) {
            if (this.isContained(record, roots)) {
                continue;
            }
            const [topNode] = record.addedNodes;
            if (topNode) {
                this.escapedNodes.push(...record.addedNodes);
                this.escapes.push(`${action}: ${describeNode(topNode)}`);
            } else {
                this.escapes.push(`${action}: removed ${describeNode(record.removedNodes[0]!)}`);
            }
        }
    }

    stop(): void {
        this.observer.disconnect();
    }

    private isContained(
        { target, addedNodes, removedNodes }: MutationRecord,
        roots: readonly Node[],
    ) {
        const changed = [...addedNodes, ...removedNodes];
        return (
            roots.some((root) => root.contains(target)) ||
            // Left the page with an ancestor before the record was read.
            !target.isConnected ||
            // Inside an escape already counted at its top node.
            this.escapedNodes.some((escaped) => escaped.contains(target)) ||
            // The escape's own removal.
            (addedNodes.length === 0 &&
                [...removedNodes].every((node) => this.escapedNodes.includes(node))) ||
            // Vite injects the CSS of a lazily imported module; CodeMirror mounts its editor styles.
            (document.head.contains(target) && changed.every((node) => isStylesheet(node, target)))
        );
    }
}

function rootsOf(surface: ObservedSurface): readonly HTMLElement[] {
    return surface.getService<readonly HTMLElement[]>("surfaceRoots");
}

function expectedEscapes(featureIds: readonly string[]): string[] {
    return featureIds.flatMap((id) => KNOWN_ESCAPES[id]?.escapes ?? []).sort();
}

function idsOf(features: readonly BpmnFeature[]): string[] {
    return features.map(({ id }) => id);
}

let decoy: HTMLElement | undefined;

const liveSurfaces: ObservedSurface[] = [];

function tracked<S extends ObservedSurface>(surface: S): S {
    liveSurfaces.push(surface);
    return surface;
}

function mountDecoy(): HTMLElement {
    decoy = document.createElement("div");
    decoy.id = "js-properties-panel";
    decoy.innerHTML = DECOY_MARKUP;
    document.body.appendChild(decoy);
    return decoy;
}

interface Scenario {
    readonly watch: DocumentWatch;
    readonly bodyBefore: readonly Element[];
    readonly decoy: HTMLElement;
}

/** Mounts the decoy, then watches the document from before the surface is built. */
function startScenario(): Scenario {
    const decoyNode = mountDecoy();
    return {
        watch: new DocumentWatch(),
        bodyBefore: [...document.body.children],
        decoy: decoyNode,
    };
}

/** Takes every interaction the surface's services offer, records the escapes, then destroys it. */
async function exercise(surface: ObservedSurface, { watch }: Scenario): Promise<void> {
    const roots = rootsOf(surface);
    const injector = surface.getService<Injector>("injector");
    const service = <T>(name: string) => injector.get<T>(name, false);
    const act = async (action: string, run: () => unknown): Promise<void> => {
        await run();
        await afterPaint();
        watch.record(action, roots);
    };

    await act("build", () => undefined);
    await act("load", () => surface.loadDiagram(TASK_GATEWAY_SCRIPT_XML));

    const elementRegistry = surface.getService<{ get(id: string): Shape }>("elementRegistry");
    const task = elementRegistry.get("Task_1");
    const selection = surface.getService<{ select(element: Shape): void }>("selection");
    const eventBus = surface.getService<{ fire(event: string, context?: object): void }>(
        "eventBus",
    );

    await act("select ScriptTask_1", () => selection.select(elementRegistry.get("ScriptTask_1")));
    await act("select Task_1", () => selection.select(task));

    const popupMenu = service<PopupMenu>("popupMenu");
    if (popupMenu) {
        const root = surface.getService<{ getRootElement(): unknown }>("canvas").getRootElement();
        for (const [providerId, target] of [
            ["bpmn-replace", task],
            ["bpmn-append", task],
            ["bpmn-create", root],
        ] as const) {
            // Without a provider `open` throws; an empty one leaves the menu's entries as they are.
            popupMenu.registerProvider(providerId, 1, { getPopupMenuEntries: () => ({}) });
            await act(`open ${providerId}`, () =>
                popupMenu.open(target, providerId, MENU_POSITION),
            );
            await act(`close ${providerId}`, () => popupMenu.close());
        }
    }

    const editorActions = service<{
        isRegistered(action: string): boolean;
        trigger(action: string): void;
    }>("editorActions");
    if (editorActions?.isRegistered("find")) {
        await act("find", () => editorActions.trigger("find"));
        await act("escape find", () => userEvent.keyboard("{Escape}"));
    }

    const directEditing = service<{ activate(element: Shape): void; cancel(): void }>(
        "directEditing",
    );
    if (directEditing) {
        await act("direct editing", () => directEditing.activate(task));
        await act("cancel direct editing", () => directEditing.cancel());
    }

    await act("select template", () => eventBus.fire("elementTemplates.select", { element: task }));
    await act("close template chooser", () =>
        document.querySelector<HTMLElement>(".etc-close-btn")?.click(),
    );

    // A user opens it from a FEEL entry, so only from a panel rendered in a root.
    const renderedPanel = roots
        .map((root) => root.querySelector(".bio-properties-panel"))
        .find((found) => found !== null);
    if (renderedPanel) {
        await act("open FEEL popup", () =>
            eventBus.fire("propertiesPanel.openPopup", {
                element: task,
                entryId: "containment",
                type: "feel",
                value: "",
                label: "Containment",
                onInput: () => undefined,
                sourceElement: renderedPanel,
            }),
        );
        await act("close FEEL popup", () => eventBus.fire("propertiesPanel.closePopup"));
    }

    for (const selector of TOGGLES) {
        const toggle = roots
            .map((root) => root.querySelector<HTMLElement>(selector))
            .find((found) => found !== null);
        if (toggle) {
            await act(`click ${selector}`, () => toggle.click());
        }
    }

    await act("destroy", () => surface.destroy());
    watch.stop();
}

async function expectContained(
    surface: ObservedSurface,
    mount: SurfaceMount,
    scenario: Scenario,
    featureIds: readonly string[],
): Promise<void> {
    const roots = rootsOf(surface);
    expect(roots).toHaveLength(2);
    expect(roots[0]).toBe(mount.container);
    expect(roots[1]).toBe(mount.panel);

    await exercise(surface, scenario);

    expect([...scenario.watch.escapes].sort()).toEqual(expectedEscapes(featureIds));
    expect(scenario.decoy.innerHTML).toBe(DECOY_MARKUP);
    expect(
        [...document.body.children]
            .filter((child) => !scenario.bodyBefore.includes(child))
            .map(describeNode),
    ).toEqual([]);
}

const labelled = (rows: readonly FeatureRow[]) => rows.map((row) => [row.label, row] as const);

const scriptingPort = () => ({ openScriptEditor: vi.fn(), scriptSourceChanged: vi.fn() });

const COMBINATIONS: readonly (readonly [
    string,
    (mount: SurfaceMount) => readonly FeatureEntry[],
])[] = [
    [
        "camunda7 with the properties panel",
        ({ panel }) => [camunda7(), propertiesPanel({ parent: panel })],
    ],
    [
        "camunda8 with the properties panel",
        ({ panel }) => [camunda8(), propertiesPanel({ parent: panel })],
    ],
    [
        "camunda7 with the properties panel and inline scripting",
        ({ panel }) => [
            camunda7(),
            propertiesPanel({ parent: panel }),
            inlineScripting(scriptingPort()),
        ],
    ],
];

afterEach(() => {
    for (const surface of liveSurfaces.splice(0)) {
        surface.destroy();
    }
    removeMounts();
    decoy?.remove();
    decoy = undefined;
});

describe("the known escapes", () => {
    it("each name the issue that removes it", () => {
        expect(
            Object.entries(KNOWN_ESCAPES)
                .filter(([, { issue }]) => !/^#\d+$/.test(issue))
                .map(([id]) => id),
        ).toEqual([]);
    });
});

describe("each feature stays in its surface's roots", () => {
    it.each(labelled(FEATURE_ROWS))("%s", async (_label, { build }) => {
        const mount = mountWithPanel();
        const scenario = startScenario();
        const feature = await build(mount);

        const surface = tracked(
            await createSurface(mount.container, {
                base: Modeler,
                features: [stubsFor(feature, mount), feature],
                extraRoots: [mount.panel],
            }),
        );

        await expectContained(surface, mount, scenario, [feature.id]);
    });

    it.each(labelled(READONLY_FEATURE_ROWS))("%s on the viewer base", async (_label, { build }) => {
        const mount = mountWithPanel();
        const scenario = startScenario();
        const feature = await build(mount);

        const surface = tracked(
            await createSurface(mount.container, {
                base: NavigatedViewer,
                features: [stubsFor(feature, mount), feature],
                extraRoots: [mount.panel],
            }),
        );

        await expectContained(surface, mount, scenario, [feature.id]);
    });

    it.each(COMBINATIONS)("%s", async (_label, featuresFor) => {
        const mount = mountWithPanel();
        const scenario = startScenario();
        const features = await Promise.all(featuresFor(mount));

        const surface = tracked(
            await createSurface(mount.container, {
                base: Modeler,
                features,
                extraRoots: [mount.panel],
            }),
        );

        await expectContained(surface, mount, scenario, idsOf(features));
    });
});

describe("each preset stays in its roots", () => {
    it.each(["c7", "c8"] as const)("the %s modeler", async (engine) => {
        const mount = mountWithPanel();
        const options = {
            engine,
            mode: "implement" as const,
            propertiesPanel: { parent: mount.panel },
            capabilities: { scripting: scriptingPort() },
        };
        const featureIds = idsOf(await Promise.all(modelerFeatures(mount.container, options)));
        const scenario = startScenario();

        const modeler = tracked(await createModeler(mount.container, options));

        await expectContained(modeler, mount, scenario, featureIds);
    });

    it("the designer", async () => {
        const mount = mountWithPanel();
        const options = { propertiesPanel: { parent: mount.panel } };
        const featureIds = idsOf(
            await Promise.all(
                designerFeatures(mount.container, options, designerCapabilities(options)),
            ),
        );
        const scenario = startScenario();

        const designer = tracked(await createDesigner(mount.container, options));

        await expectContained(designer, mount, scenario, featureIds);
    });

    it("the viewer", async () => {
        const mount = mountWithPanel();
        const options = { propertiesPanel: { parent: mount.panel } };
        const featureIds = idsOf(
            viewerFeatures(mount.container, options, viewerCapabilities(options)),
        );
        const scenario = startScenario();

        const viewer = tracked(await createViewer(mount.container, options));

        await expectContained(viewer, mount, scenario, featureIds);
    });
});

function liesWithin(inner: DOMRect, outer: DOMRect) {
    return {
        left: inner.left >= outer.left,
        top: inner.top >= outer.top,
        right: inner.right <= outer.right,
        bottom: inner.bottom <= outer.bottom,
    };
}

const WITHIN = { left: true, top: true, right: true, bottom: true };

describe("the append menu", () => {
    it.each(["bpmn-append", "bpmn-create"] as const)(
        "catches clicks only over its surface's container in the %s menu",
        async (providerId) => {
            // Smaller than the viewport, so a viewport-wide click-away shows.
            const mount = mountWithPanel(320, 240);
            const modeler = tracked(
                await createModeler(mount.container, {
                    engine: "c7",
                    propertiesPanel: { parent: mount.panel },
                }),
            );
            await modeler.loadDiagram(TASK_GATEWAY_SCRIPT_XML);
            // The initial fit moves the viewbox, which closes an open menu.
            await afterPaint();
            const target =
                providerId === "bpmn-append"
                    ? modeler
                          .getService<{ get(id: string): Shape }>("elementRegistry")
                          .get("Task_1")
                    : modeler.getService("canvas").getRootElement();
            modeler.getService<PopupMenu>("popupMenu").open(target, providerId, MENU_POSITION);
            await afterPaint();

            const clickAway = document.querySelector<HTMLElement>(".am-click-away");
            expect(clickAway).not.toBeNull();
            expect(mount.container.contains(clickAway)).toBe(true);
            expect(
                liesWithin(
                    clickAway!.getBoundingClientRect(),
                    mount.container.getBoundingClientRect(),
                ),
            ).toEqual(WITHIN);
        },
    );
});

describe("the template chooser", () => {
    async function openChooser(): Promise<{ mount: SurfaceMount; overlay: HTMLElement | null }> {
        // Smaller than the viewport, so a viewport-wide overlay shows.
        const mount = mountWithPanel(320, 240);
        const feature = await elementTemplates("c8");
        const surface = tracked(
            await createSurface(mount.container, {
                base: Modeler,
                features: [stubsFor(feature, mount), feature],
                extraRoots: [mount.panel],
            }),
        );
        await surface.loadDiagram(TASK_GATEWAY_SCRIPT_XML);
        const task = surface
            .getService<{ get(id: string): Shape }>("elementRegistry")
            .get("Task_1");
        surface.getService("eventBus").fire("elementTemplates.select", { element: task });
        await afterPaint();
        return { mount, overlay: document.querySelector<HTMLElement>(".etc-overlay-root") };
    }

    it("mounts its overlay inside its surface's container", async () => {
        const { mount, overlay } = await openChooser();

        expect(overlay).not.toBeNull();
        expect(mount.container.contains(overlay)).toBe(true);
    });

    it("covers only its surface's container", async () => {
        const { mount, overlay } = await openChooser();
        expect(
            liesWithin(overlay!.getBoundingClientRect(), mount.container.getBoundingClientRect()),
        ).toEqual(WITHIN);
    });
});
