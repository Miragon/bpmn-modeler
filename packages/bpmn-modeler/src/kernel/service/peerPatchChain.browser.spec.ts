import type BpmnJsModeler from "bpmn-js/lib/Modeler";
import { is } from "bpmn-js/lib/util/ModelUtil";
import { afterEach, describe, expect, it } from "vitest";

import c7Fixture from "../../../../../resources/example-process/c7/example-process.bpmn?raw";
import c8Fixture from "../../../../../resources/example-process/c8/restaurant-miranum-c8.bpmn?raw";
import { generateLargeC7Model } from "../../../../../scripts/perf/largeBpmnModel.mjs";
import { createModeler } from "../../composition/createModeler";
import type { BpmnModelerHandle } from "../../modeler/port/publicApi";
import { createDesignIqPeer } from "../../__fixtures__/designIqPeer/designIqPeer";
import { canvasDifferences, canvasSnapshot } from "../../testing/canvasSnapshot";
import { afterPaint, mountWithPanel, removeMounts } from "../../testing/surfaceMount";
import { DIAGRAM_RELOADS } from "../domain/diagramReloadsName";
import type { DiagramReloads } from "./diagramReloads";

/*
 * Thirty consecutive changes of a designIQ-like peer, a plain bpmn-js Modeler
 * with designIQ's sticky extension and no engine package, each one reloaded
 * into our editor. The peer imports the shared text only when it is not its
 * own last export, as designIQ does, so it keeps its own serialization.
 */

/* eslint-disable @typescript-eslint/no-explicit-any -- bpmn-js services, read as the specs read them */
type AnyService = any;

type Engine = "c7" | "c8";
type Source = "ours" | "foreign" | "sticky";

const STEPS = 30;
const TEST_TIMEOUT_MS = 120_000;

const GENERATED_C7 = generateLargeC7Model({ rows: 3, perRow: 12 }).xml;

const opened: BpmnModelerHandle[] = [];
const peers: { peer: BpmnJsModeler; container: HTMLElement }[] = [];

afterEach(async () => {
    await afterPaint();
    for (const modeler of opened.splice(0)) modeler.destroy();
    for (const { peer, container } of peers.splice(0)) {
        peer.destroy();
        container.remove();
    }
    removeMounts();
});

async function openOurs(engine: Engine, xml: string): Promise<BpmnModelerHandle> {
    const { container, panel } = mountWithPanel(1200, 800);
    const modeler = await createModeler(container, {
        engine,
        propertiesPanel: { parent: panel },
        linting: false,
    });
    opened.push(modeler);
    await modeler.loadDiagram(xml);
    return modeler;
}

function openPeer(): BpmnJsModeler {
    const container = document.createElement("div");
    container.style.cssText = "position:absolute;left:-20000px;top:0;width:1200px;height:800px";
    document.body.appendChild(container);
    const peer = createDesignIqPeer(container);
    peers.push({ peer, container });
    return peer;
}

async function ourExportOf(engine: Engine, xml: string): Promise<string> {
    const seed = await openOurs(engine, xml);
    return seed.exportDiagram();
}

/** A designIQ file with one sticky, which its palette created. */
async function withSticky(xml: string): Promise<string> {
    const author = openPeer();
    await author.importXML(xml);
    const sticky = author
        .get<AnyService>("elementFactory")
        .create("shape", { type: "bpmiq:Sticky" });
    const canvas = author.get<AnyService>("canvas");
    author
        .get<AnyService>("modeling")
        .createShape(sticky, { x: 40, y: 40 }, canvas.getRootElement());
    const { xml: written } = await author.saveXML({ format: true });
    return written!;
}

// A text we did not write, and the one we export ourselves, per engine.
const FIXTURES: Record<Engine, { readonly foreign: string; readonly ours: string }> = {
    c7: { foreign: GENERATED_C7, ours: c7Fixture },
    c8: { foreign: c8Fixture, ours: c8Fixture },
};

async function startText(engine: Engine, source: Source): Promise<string> {
    const { foreign, ours } = FIXTURES[engine];
    switch (source) {
        case "ours":
            return ourExportOf(engine, ours);
        case "foreign":
            return foreign;
        case "sticky":
            return withSticky(foreign);
    }
}

interface Targets {
    readonly rename: readonly string[];
    readonly move: readonly string[];
}

function targetsOf(registry: AnyService): Targets {
    const shapes: AnyService[] = registry.filter(
        (element: AnyService) =>
            !element.labelTarget && !element.waypoints && element.parent && element.businessObject,
    );
    const isTask = (element: AnyService) =>
        is(element, "bpmn:Activity") && !is(element, "bpmn:SubProcess");
    const ids = (list: AnyService[]) => list.map((element) => element.id as string).sort();
    return {
        rename: ids(
            shapes.filter(
                (element) =>
                    isTask(element) ||
                    ((is(element, "bpmn:Gateway") || is(element, "bpmn:Event")) &&
                        element.label &&
                        element.businessObject.name),
            ),
        ),
        move: ids(
            shapes.filter(
                (element) =>
                    isTask(element) ||
                    is(element, "bpmn:Gateway") ||
                    (is(element, "bpmn:Event") && !is(element, "bpmn:BoundaryEvent")),
            ),
        ),
    };
}

/** One change through the peer's own modeling: renames on odd steps, moves on even ones. */
function changeOnPeer(peer: BpmnJsModeler, targets: Targets, step: number): string {
    const registry = peer.get<AnyService>("elementRegistry");
    const modeling = peer.get<AnyService>("modeling");
    if (step % 2 === 1) {
        const id = targets.rename[(step * 7) % targets.rename.length];
        const text =
            step % 3 === 0 ? `Peer step ${step}, long enough to wrap its label?` : `Peer ${step}`;
        modeling.updateLabel(registry.get(id), text);
        return `rename ${id}`;
    }
    const id = targets.move[(step * 5 + 3) % targets.move.length];
    const delta = { x: 0, y: Math.floor(step / 2) % 2 === 0 ? 30 : -30 };
    modeling.moveElements([registry.get(id)], delta);
    return `move ${id}`;
}

async function ourSerialization(ours: BpmnModelerHandle, text: string): Promise<string> {
    const moddle = ours.getService<AnyService>("moddle");
    const { rootElement } = await moddle.fromXML(text, "bpmn:Definitions");
    return (await moddle.toXML(rootElement, { format: true })).xml;
}

describe("thirty changes of a designIQ-like peer", () => {
    it.each<{ engine: Engine; source: Source }>([
        { engine: "c7", source: "ours" },
        { engine: "c7", source: "foreign" },
        { engine: "c7", source: "sticky" },
        { engine: "c8", source: "ours" },
        { engine: "c8", source: "foreign" },
        { engine: "c8", source: "sticky" },
    ])(
        "patch after the first change: $engine, $source file",
        async ({ engine, source }) => {
            const start = await startText(engine, source);
            const ours = await openOurs(engine, start);
            const peer = openPeer();
            await peer.importXML(start);
            const targets = targetsOf(peer.get("elementRegistry"));
            const reloads = ours.getService<DiagramReloads>(DIAGRAM_RELOADS);
            const fresh = await openOurs(engine, start);
            const steps: string[] = [];
            const mismatches: string[] = [];
            const divergences: string[] = [];

            for (let step = 1; step <= STEPS; step++) {
                const change = changeOnPeer(peer, targets, step);
                const { xml: shared } = await peer.saveXML({ format: true });
                await ours.reloadDiagram(shared!);
                steps.push(`${step} ${change}: ${reloads.lastReload}`);
                if ((await ours.exportDiagram()) !== (await ourSerialization(ours, shared!))) {
                    mismatches.push(`${step} ${change}`);
                }
                if (reloads.lastReload === "patched") {
                    await fresh.loadDiagram(shared!);
                    const differences = canvasDifferences(
                        canvasSnapshot(ours),
                        canvasSnapshot(fresh),
                    );
                    divergences.push(...differences.map((line) => `${step} ${change}: ${line}`));
                }
            }

            expect(mismatches).toEqual([]);
            expect(divergences).toEqual([]);
            expect(steps.slice(1).filter((line) => !line.endsWith("patched"))).toEqual([]);
        },
        TEST_TIMEOUT_MS,
    );
});
