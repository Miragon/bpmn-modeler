import { lineChanges, mergeTextsByLine, patchText } from "@miragon/bpmn-modeler-shared";
import type ElementRegistry from "diagram-js/lib/core/ElementRegistry";
import type { Shape } from "diagram-js/lib/model/Types";
import { afterEach, describe, expect, it } from "vitest";

import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import { GATEWAY_PAIRS_XML, LANES_PAIRS_XML } from "../__fixtures__/pairModels";
import { edgesTouchTheirShapes, isWellFormed } from "../testing/mergedModel";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

/**
 * Two people edit one element of a model the page wrote, and the line merge
 * joins their texts. A move and a rename of a task change different lines, so
 * they merge, in either order; an event's or gateway's external label carries
 * both edits on its one bounds line, and two moves or two renames clash by
 * construction.
 */

type EditKind = "move" | "rename";

interface Edit {
    readonly kind: EditKind;
    readonly id: string;
    readonly text: string;
}

interface Bpmnjs {
    importXML(xml: string): Promise<{ warnings: unknown[] }>;
    saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
}

interface Modeling {
    moveElements(elements: Shape[], delta: { x: number; y: number }): void;
    updateLabel(element: Shape, text: string): void;
}

interface FlowNodeShape extends Shape {
    businessObject: { name?: string; $instanceOf(type: string): boolean };
}

afterEach(() => {
    WebviewUnderTest.disposeLive();
});

const addedLines = (before: string, after: string) =>
    (lineChanges(before, after) ?? []).flatMap((change) => change.added);

describe("a move and a rename of one element merged by line", () => {
    it.each([
        { model: "small", xml: C7_ORDER_PROCESS_XML, tasks: ["Task_CheckOrder", "Task_ShipOrder"] },
        { model: "gateway", xml: GATEWAY_PAIRS_XML, tasks: ["Task_Fulfil", "Task_Review"] },
        { model: "lanes", xml: LANES_PAIRS_XML, tasks: ["Task_Check", "Task_Ship"] },
    ])(
        "merges only a task's move with its rename in the $model model",
        async ({ xml, tasks }) => {
            const webview = await WebviewUnderTest.boot(bootstrap, { xml });
            const bpmnjs = webview.surface.get<Bpmnjs>("bpmnjs");
            const registry = webview.surface.get<ElementRegistry>("elementRegistry");
            const modeling = webview.surface.get<Modeling>("modeling");
            const exported = async () => (await bpmnjs.saveXML({ format: true })).xml ?? "";
            const opened = await exported();
            const flowNodes = (registry.getAll() as FlowNodeShape[])
                .filter((element) => element.type !== "label")
                .filter((element) => element.businessObject?.$instanceOf("bpmn:FlowNode"))
                .map((element) => element.id)
                .sort();
            const elementCount = registry.getAll().length;

            // Each edit starts from a fresh import: an undo keeps a moved event's label height.
            const edit = async (kind: EditKind, id: string, tag: "L" | "P"): Promise<Edit> => {
                await bpmnjs.importXML(opened);
                const element = registry.get(id) as FlowNodeShape;
                if (kind === "move") {
                    modeling.moveElements([element], { x: 0, y: tag === "L" ? 80 : -80 });
                } else {
                    modeling.updateLabel(element, `${element.businessObject.name ?? ""} [${tag}]`);
                }
                return { kind, id, text: await exported() };
            };
            const editsOf = async (tag: "L" | "P") => {
                const edits: Edit[] = [];
                for (const id of flowNodes) {
                    for (const kind of ["move", "rename"] as const) {
                        edits.push(await edit(kind, id, tag));
                    }
                }
                return edits;
            };
            const local = await editsOf("L");
            const peer = await editsOf("P");

            const keepsBoth = async (ours: Edit, theirs: Edit): Promise<boolean> => {
                const hunks = mergeTextsByLine(opened, theirs.text, ours.text);
                if (!hunks) return false;
                const merged = patchText(theirs.text, hunks);
                const lines = new Set(merged.split("\n"));
                const wanted = [
                    ...addedLines(opened, ours.text),
                    ...addedLines(opened, theirs.text),
                ];
                if (!isWellFormed(merged) || !wanted.every((line) => lines.has(line))) return false;
                const { warnings } = await bpmnjs.importXML(merged);
                return (
                    warnings.length === 0 &&
                    registry.getAll().length === elementCount &&
                    edgesTouchTheirShapes(merged)
                );
            };
            const pairs: string[] = [];
            const merged: string[] = [];
            for (const ours of local) {
                for (const theirs of peer.filter((candidate) => candidate.id === ours.id)) {
                    const pair = `${ours.kind} / ${theirs.kind} ${ours.id}`;
                    pairs.push(pair);
                    if (await keepsBoth(ours, theirs)) merged.push(pair);
                }
            }

            expect(pairs).toHaveLength(flowNodes.length * 4);
            expect(merged).toEqual(
                tasks.flatMap((id) => [`move / rename ${id}`, `rename / move ${id}`]),
            );
        },
        120_000,
    );
});
