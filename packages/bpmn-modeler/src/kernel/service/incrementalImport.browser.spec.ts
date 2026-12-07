import { BpmnModdle } from "bpmn-moddle";
import camundaDescriptor from "camunda-bpmn-moddle/resources/camunda.json";
import zeebeDescriptor from "zeebe-bpmn-moddle/resources/zeebe.json";
import { afterEach, describe, expect, it } from "vitest";

import { generateLargeC7Model } from "../../../../../scripts/perf/largeBpmnModel.mjs";
import { createModeler } from "../../composition/createModeler";
import type { BpmnModeler } from "../../composition/presets/bpmnModeler";
import { afterPaint, mountWithPanel, removeMounts } from "../../testing/surfaceMount";
import { exportSynchronously, importIncrementally } from "./incrementalImport";

/*
 * SPIKE #2983 (not for merge): evidence for the incremental import of a peer's
 * rename or move. The "peer" is a second modeler of the same composition that
 * edits through modeling and exports, as another instance of our editor does.
 * Every finding is printed as one `SPIKE_EVIDENCE` line.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type AnyService = any;

const SMALL = generateLargeC7Model({ rows: 2, perRow: 12 });
const TEST_TIMEOUT_MS = 60_000;

const opened: BpmnModeler[] = [];

afterEach(async () => {
    await afterPaint();
    for (const modeler of opened.splice(0)) modeler.destroy();
    removeMounts();
});

function report(name: string, value: unknown): void {
    console.log(`SPIKE_EVIDENCE ${JSON.stringify({ name, value })}`);
}

async function openModeler(xml: string): Promise<BpmnModeler> {
    const { container, panel } = mountWithPanel(1200, 800);
    const modeler = await createModeler(container, {
        engine: "c7",
        propertiesPanel: { parent: panel },
        linting: false,
    });
    opened.push(modeler);
    await modeler.loadDiagram(xml);
    return modeler;
}

/** The document as our editor writes it, opened by a local editor and a peer. */
async function openPair() {
    const seed = await openModeler(SMALL.xml);
    const documentText = await seed.exportDiagram();
    const local = await openModeler(documentText);
    const peer = await openModeler(documentText);
    return { documentText, local, peer };
}

function service(modeler: BpmnModeler, name: string): AnyService {
    return modeler.getService(name);
}

function element(modeler: BpmnModeler, id: string): AnyService {
    return service(modeler, "elementRegistry").get(id);
}

function drawnText(modeler: BpmnModeler, id: string): string {
    return service(modeler, "elementRegistry").getGraphics(id)?.textContent ?? "";
}

describe("SPIKE #2983 incremental import", () => {
    it(
        "our own export is a fixed point; the generator's text is not in our format",
        async () => {
            const seed = await openModeler(SMALL.xml);
            const documentText = await seed.exportDiagram();
            await seed.reloadDiagram(documentText);
            const again = await seed.exportDiagram();
            const synchronous = exportSynchronously(service(seed, "bpmnjs"));
            report("round trip", {
                exportIsFixedPoint: again === documentText,
                syncExportEqualsSaveXML: synchronous === documentText,
                generatorTextEqualsExport: SMALL.xml === documentText,
                moddlePackages: service(seed, "moddle")
                    .getPackages()
                    .map((pkg: { prefix: string }) => pkg.prefix),
            });
            expect(again).toBe(documentText);
            expect(synchronous).toBe(documentText);
        },
        TEST_TIMEOUT_MS,
    );

    it(
        "patches a peer's rename of a task and of a gateway with an external label",
        async () => {
            const { local, peer } = await openPair();

            service(peer, "modeling").updateLabel(element(peer, "user_0_4"), "Peer rename");
            const taskRename = await importIncrementally(local, await peer.exportDiagram());

            const gatewayLabelBefore = { ...element(local, "gw_0_5").label };
            service(peer, "modeling").updateLabel(
                element(peer, "gw_0_5"),
                "A much longer gateway question that wraps?",
            );
            const gatewayRename = await importIncrementally(local, await peer.exportDiagram());
            const localLabel = element(local, "gw_0_5").label;
            const peerLabel = element(peer, "gw_0_5").label;

            report("rename", {
                task: taskRename,
                taskDrawn: drawnText(local, "user_0_4"),
                gateway: gatewayRename,
                gatewayDrawn: drawnText(local, "gw_0_5_label"),
                gatewayLabelBefore: pick(gatewayLabelBefore),
                gatewayLabelLocal: pick(localLabel),
                gatewayLabelPeer: pick(peerLabel),
            });
            expect(taskRename.result).toBe("patched");
            expect(gatewayRename.result).toBe("patched");
            expect(drawnText(local, "user_0_4")).toContain("Peer");
            expect(pick(localLabel)).toEqual(pick(peerLabel));
        },
        TEST_TIMEOUT_MS,
    );

    it(
        "patches a peer's move of a task and of a gateway, connections and label included",
        async () => {
            const { local, peer } = await openPair();

            service(peer, "modeling").moveElements([element(peer, "svc_0_3")], { x: 0, y: 60 });
            const taskMove = await importIncrementally(local, await peer.exportDiagram());

            service(peer, "modeling").moveElements([element(peer, "gw_0_5")], { x: 20, y: -50 });
            const gatewayMove = await importIncrementally(local, await peer.exportDiagram());

            const shapeOf = (modeler: BpmnModeler, id: string) => pick(element(modeler, id));
            const transformOf = (modeler: BpmnModeler, id: string) =>
                service(modeler, "elementRegistry").getGraphics(id).getAttribute("transform");
            report("move", {
                task: taskMove,
                gateway: gatewayMove,
                localTask: shapeOf(local, "svc_0_3"),
                peerTask: shapeOf(peer, "svc_0_3"),
                localTaskTransform: transformOf(local, "svc_0_3"),
                localFlow: element(local, "f_0_2").waypoints,
                peerFlow: element(peer, "f_0_2").waypoints,
                localGatewayLabel: shapeOf(local, "gw_0_5_label"),
                peerGatewayLabel: shapeOf(peer, "gw_0_5_label"),
            });
            expect(taskMove.result).toBe("patched");
            expect(gatewayMove.result).toBe("patched");
            expect(shapeOf(local, "svc_0_3")).toEqual(shapeOf(peer, "svc_0_3"));
            expect(element(local, "f_0_2").waypoints).toEqual(
                element(peer, "f_0_2").waypoints.map(({ x, y }: { x: number; y: number }) => ({
                    x,
                    y,
                })),
            );
            expect(shapeOf(local, "gw_0_5_label")).toEqual(shapeOf(peer, "gw_0_5_label"));
        },
        TEST_TIMEOUT_MS,
    );

    it(
        "applying through modeling: same bytes, but the peer's change lands on the local undo stack",
        async () => {
            const { local, peer } = await openPair();
            const original = element(local, "user_0_4").businessObject.name;

            service(peer, "modeling").updateLabel(element(peer, "user_0_4"), "Peer rename");
            const rename = await importIncrementally(local, await peer.exportDiagram(), {
                strategy: "modeling",
            });
            service(peer, "modeling").moveElements([element(peer, "svc_0_3")], { x: 0, y: 60 });
            const move = await importIncrementally(local, await peer.exportDiagram(), {
                strategy: "modeling",
            });
            const commandStack = service(local, "commandStack");
            const canUndo = commandStack.canUndo();
            commandStack.undo();
            commandStack.undo();
            report("modeling strategy", {
                rename,
                move,
                canUndoAfterPatch: canUndo,
                nameAfterTwoLocalUndos: element(local, "user_0_4").businessObject.name,
                originalName: original,
            });
            expect(rename.result).toBe("patched");
        },
        TEST_TIMEOUT_MS,
    );

    it(
        "falls back to the full import on an added element",
        async () => {
            const { local, peer } = await openPair();
            service(peer, "modeling").appendShape(
                element(peer, "end_0"),
                { type: "bpmn:Task" },
                { x: 2100, y: 120 },
            );
            const outcome = await importIncrementally(local, await peer.exportDiagram());
            report("structural", outcome);
            expect(outcome.result).toBe("fallback");
            expect(await local.exportDiagram()).toBe(await peer.exportDiagram());
        },
        TEST_TIMEOUT_MS,
    );

    it(
        "what breaks the byte comparison",
        async () => {
            const { local, peer } = await openPair();
            service(peer, "modeling").updateLabel(element(peer, "user_0_4"), "Peer rename");
            const ours = await peer.exportDiagram();

            const plain = BpmnModdle();
            const { rootElement: plainDefinitions } = await plain.fromXML(ours);
            const plainText = (await (plain as AnyService).toXML(plainDefinitions, { format: true }))
                .xml as string;

            const withEngines = BpmnModdle({ camunda: camundaDescriptor, zeebe: zeebeDescriptor });
            const { rootElement: engineDefinitions } = await withEngines.fromXML(ours);
            const engineText = (
                await (withEngines as AnyService).toXML(engineDefinitions, { format: true })
            ).xml as string;

            const sameEngine = BpmnModdle({ camunda: camundaDescriptor });
            const { rootElement: camundaDefinitions } = await sameEngine.fromXML(ours);
            const camundaText = (
                await (sameEngine as AnyService).toXML(camundaDefinitions, { format: true })
            ).xml as string;

            const unformatted = (
                await (sameEngine as AnyService).toXML(camundaDefinitions, { format: false })
            ).xml as string;
            const crlf = ours.replace(/\n/g, "\r\n");
            const attributeOrder = ours.replace(
                /<bpmn:userTask id="user_0_6" name="([^"]*)"/,
                '<bpmn:userTask name="$1" id="user_0_6"',
            );
            const namespaceOrder = ours.replace(
                / xmlns:camunda="http:\/\/camunda.org\/schema\/1.0\/bpmn"(.*?)>/,
                '$1 xmlns:camunda="http://camunda.org/schema/1.0/bpmn">',
            );

            const variants: Record<string, string> = {
                "bpmn-moddle without engine packages": plainText,
                "bpmn-moddle with camunda and zeebe": engineText,
                "bpmn-moddle with camunda only": camundaText,
                "our serializer, format: false": unformatted,
                "CRLF line endings": crlf,
                "attribute order (name before id)": attributeOrder,
                "namespace declaration order": namespaceOrder,
            };
            const results: Record<string, unknown> = {};
            for (const [name, text] of Object.entries(variants)) {
                let outcome: unknown;
                try {
                    outcome = await importIncrementally(local, text);
                } catch (error) {
                    outcome = { fullImportFailed: String(error).slice(0, 300) };
                }
                results[name] = {
                    textEqualsOurs: text === ours,
                    differingLines: differingLines(ours, text),
                    outcome,
                };
                // Put the local editor back on our own text before the next variant.
                await local.reloadDiagram(ours);
            }
            report("byte comparison", results);
            expect(results).toBeDefined();
        },
        TEST_TIMEOUT_MS,
    );

    it(
        "undo stack: a full import clears it, a direct patch keeps entries that then revert stale values",
        async () => {
            const { documentText, local, peer } = await openPair();
            const commandStack = service(local, "commandStack");
            const modeling = service(local, "modeling");
            const original = element(local, "user_0_4").businessObject.name;

            // Full import.
            modeling.updateLabel(element(local, "user_0_4"), "Local rename");
            const canUndoBeforeImport = commandStack.canUndo();
            await local.reloadDiagram(documentText);
            const canUndoAfterImport = commandStack.canUndo();

            // Direct patch over a local rename of the same element.
            modeling.updateLabel(element(local, "user_0_4"), "Local rename");
            service(peer, "modeling").updateLabel(element(peer, "user_0_4"), "Peer rename");
            const renamePatch = await importIncrementally(local, await peer.exportDiagram());
            const canUndoAfterPatch = commandStack.canUndo();
            commandStack.undo();
            const nameAfterUndo = element(local, "user_0_4").businessObject.name;

            // Direct patch over a local move of the same element.
            await local.reloadDiagram(documentText);
            await peer.reloadDiagram(documentText);
            const start = pick(element(local, "svc_0_3"));
            modeling.moveElements([element(local, "svc_0_3")], { x: 0, y: 60 });
            service(peer, "modeling").moveElements([element(peer, "svc_0_3")], { x: 0, y: -60 });
            const movePatch = await importIncrementally(local, await peer.exportDiagram());
            const afterPatch = pick(element(local, "svc_0_3"));
            commandStack.undo();
            const afterUndo = pick(element(local, "svc_0_3"));
            const incomingFlow = element(local, "f_0_2").waypoints;
            const outgoingFlow = element(local, "f_0_3").waypoints;

            report("undo", {
                fullImport: { canUndoBeforeImport, canUndoAfterImport },
                renameOverLocalRename: {
                    patch: renamePatch.result,
                    canUndoAfterPatch,
                    nameAfterLocalUndo: nameAfterUndo,
                    original,
                },
                moveOverLocalMove: {
                    patch: movePatch.result,
                    start,
                    afterPatch,
                    afterUndo,
                    incomingFlowEnd: incomingFlow[incomingFlow.length - 1],
                    outgoingFlowStart: outgoingFlow[0],
                },
            });
            expect(canUndoAfterImport).toBe(false);
        },
        TEST_TIMEOUT_MS,
    );

    it(
        "selection, viewbox and an open label editor across a patch and across a full import",
        async () => {
            const scenario = async (
                path: "direct patch" | "modeling patch" | "full import",
                editedId: string,
            ) => {
                const { local, peer } = await openPair();
                const canvas = service(local, "canvas");
                const selection = service(local, "selection");
                const directEditing = service(local, "directEditing");
                const commandStack = service(local, "commandStack");
                canvas.viewbox({ x: 150, y: 20, width: 900, height: 600 });
                const selected = element(local, "svc_0_1");
                selection.select(selected);
                directEditing.activate(element(local, editedId));
                directEditing._textbox.content.innerText = "Typed by me";
                const viewboxBefore = pickViewbox(canvas.viewbox());

                service(peer, "modeling").updateLabel(element(peer, "user_0_2"), "Peer rename");
                const incoming = await peer.exportDiagram();
                let outcome: unknown;
                if (path === "full import") {
                    await local.reloadDiagram(incoming);
                    outcome = "full import";
                } else {
                    outcome = await importIncrementally(local, incoming, {
                        strategy: path === "direct patch" ? "direct" : "modeling",
                    });
                }
                const state = {
                    path,
                    editedId,
                    outcome,
                    selectedIds: selection.get().map((item: { id: string }) => item.id),
                    sameSelectedObject: selection.get()[0] === selected,
                    viewboxBefore,
                    viewboxAfter: pickViewbox(canvas.viewbox()),
                    editorActive: directEditing.isActive(),
                    editorValue: directEditing.isActive() ? directEditing.getValue() : undefined,
                    editedNameAfter: element(local, editedId).businessObject.name,
                    canUndo: commandStack.canUndo(),
                };
                if (directEditing.isActive()) {
                    directEditing.complete();
                }
                return {
                    ...state,
                    editedNameAfterComplete: element(local, editedId).businessObject.name,
                };
            };
            const results = [];
            for (const path of ["direct patch", "modeling patch", "full import"] as const) {
                results.push(await scenario(path, "user_0_6"));
                results.push(await scenario(path, "user_0_2"));
                await afterPaint();
                for (const modeler of opened.splice(0)) modeler.destroy();
                removeMounts();
            }
            report("view and label editor", results);
            expect(results).toHaveLength(6);
        },
        TEST_TIMEOUT_MS,
    );
});

function pick(shape: AnyService) {
    return { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
}

function pickViewbox(viewbox: AnyService) {
    return {
        x: Math.round(viewbox.x),
        y: Math.round(viewbox.y),
        width: Math.round(viewbox.width),
        height: Math.round(viewbox.height),
    };
}

function differingLines(left: string, right: string): { count: number; first?: unknown } {
    const leftLines = left.split(/\r?\n/);
    const rightLines = right.split(/\r?\n/);
    let count = Math.abs(leftLines.length - rightLines.length);
    let first: unknown;
    for (let index = 0; index < Math.min(leftLines.length, rightLines.length); index++) {
        if (leftLines[index] !== rightLines[index]) {
            count++;
            first ??= { line: index + 1, ours: leftLines[index], theirs: rightLines[index] };
        }
    }
    return { count, first };
}
