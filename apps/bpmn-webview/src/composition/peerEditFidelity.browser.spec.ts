import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { generateLargeC7Model } from "../../../../scripts/perf/largeBpmnModel.mjs";
import { C7_ORDER_PROCESS_XML } from "../__fixtures__/c7-order-process";
import {
    applyLocalEdit,
    applyPeerEdit,
    type Edit,
    type EditKind,
    isSkipped,
    type OpEffect,
} from "../testing/crossingOps";
import { mulberry32, OP_KINDS } from "../testing/crossingSchedule";
import { changedFacts, elementFacts } from "../testing/modelFacts";
import { modelGraph } from "../testing/modelGraph";
import { unexplained } from "../testing/placementOracle";
import { WebviewUnderTest } from "../testing/webviewUnderTest";
import { bootstrap } from "./bootstrap";

interface Saver {
    saveXML(options: { format: boolean }): Promise<{ xml?: string }>;
    importXML(xml: string): Promise<unknown>;
}

const factsOf = (xml: string) => {
    const facts = elementFacts(xml);
    if (!facts) throw new Error("The text does not parse");
    return facts;
};

/**
 * The facts an edit changed, a new element named by its tag, since bpmn-js
 * picks its flow's id. An external label's bounds are left out: bpmn-js lays
 * the label out again on any change of its element, a text edit keeps them.
 */
function changedBy(before: string, after: string): string[] {
    const [was, is] = [factsOf(before), factsOf(after)];
    return changedFacts(was, is)
        .filter(({ fact }) => fact !== "di.label")
        .map(({ id, fact }) =>
            was.has(id) ? `${id} ${fact}` : `new ${is.get(id)?.get("tag")} ${fact}`,
        )
        .sort();
}

/**
 * The peer's text edits stand for a peer's bpmn-js edits: each changes the
 * facts the same edit in the editor changes, and our editor reads the text
 * back unchanged. A crossing run trusts both.
 */
describe("a peer's text edits against the same edits in the editor", () => {
    let webview: WebviewUnderTest;
    let saver: Saver;
    let opened: string;

    beforeAll(async () => {
        webview = await WebviewUnderTest.boot(bootstrap, { xml: C7_ORDER_PROCESS_XML });
        saver = webview.surface.get<Saver>("bpmnjs");
        opened = (await saver.saveXML({ format: true })).xml ?? "";
    });

    afterAll(() => {
        webview.dispose();
    });

    const editedInEditor = async (base: string, edit: Edit) => {
        await saver.importXML(base);
        const outcome = applyLocalEdit(webview.surface, edit, mulberry32(1));
        if (isSkipped(outcome)) throw new Error(outcome.skipped);
        return { text: (await saver.saveXML({ format: true })).xml ?? "", effect: outcome };
    };
    const inEditor = async (base: string, edit: Edit) => (await editedInEditor(base, edit)).text;
    const editedAsPeer = (base: string, edit: Edit) => {
        const outcome = applyPeerEdit(base, edit);
        if (isSkipped(outcome)) throw new Error(outcome.skipped);
        return outcome;
    };
    const asPeer = (base: string, edit: Edit) => editedAsPeer(base, edit).text;
    const readBack = async (text: string) => {
        await saver.importXML(text);
        return (await saver.saveXML({ format: true })).xml ?? "";
    };

    const targetsOf = (kind: EditKind, text: string): string[] => {
        const graph = modelGraph(text);
        if (kind === "waypoint") return graph.flows.map((flow) => flow.id);
        if (kind === "replace")
            return graph.nodes.filter((node) => /task$/i.test(node.kind)).map((node) => node.id);
        if (kind === "append")
            return graph.nodes.filter((node) => node.outgoing > 0).map((node) => node.id);
        return graph.nodes.map((node) => node.id);
    };

    it.for(OP_KINDS.filter((kind) => kind !== "remove"))(
        "%s changes the facts the editor's edit changes, on each element it applies to",
        async (kind) => {
            for (const target of targetsOf(kind, opened)) {
                const edit: Edit = { tag: "P1_1", actor: 1, kind, target, dy: -60 };
                const peerText = asPeer(opened, edit);

                expect(changedBy(opened, peerText), `${kind} ${target}`).toEqual(
                    changedBy(opened, await inEditor(opened, edit)),
                );
                expect(
                    changedBy(peerText, await readBack(peerText)),
                    `${kind} ${target} read back`,
                ).toEqual([]);
            }
        },
    );

    it("remove changes the facts the editor's delete of an appended task changes", async () => {
        for (const source of targetsOf("append", opened)) {
            const appended = asPeer(opened, {
                tag: "P1_1",
                actor: 1,
                kind: "append",
                target: source,
                dy: -60,
            });
            const edit: Edit = {
                tag: "P1_2",
                actor: 1,
                kind: "remove",
                target: "Task_P1_1",
                dy: -40,
            };
            const peerText = asPeer(appended, edit);

            expect(changedBy(appended, peerText), source).toEqual(
                changedBy(appended, await inEditor(appended, edit)),
            );
            expect(changedBy(peerText, await readBack(peerText))).toEqual([]);
        }
    });

    it.each([
        [
            "userTask",
            'camunda:assignee="demo" camunda:candidateGroups="team" camunda:formKey="f" implementation="i"',
            ["camunda:assignee", "camunda:candidateGroups", "camunda:formKey", "implementation"],
        ],
        [
            "userTask",
            'camunda:asyncBefore="true" camunda:exclusive="false" camunda:jobPriority="3" startQuantity="2"',
            ["camunda:exclusive", "startQuantity"],
        ],
        [
            "serviceTask",
            'camunda:delegateExpression="#{d}" camunda:resultVariable="r" camunda:asyncAfter="true"',
            [],
        ],
        ["sendTask", 'camunda:type="external" camunda:topic="t" implementation="i"', []],
        ["manualTask", 'camunda:asyncBefore="true" custom:owner="team"', ["custom:owner"]],
    ])(
        "replace drops the attributes the editor's drops, and names them: a %s with %s",
        async (kind, attributes, dropped) => {
            const id = "Task_CheckOrder";
            const typed = await readBack(
                opened
                    .replace(`<bpmn:userTask id="${id}"`, `<bpmn:${kind} id="${id}" ${attributes}`)
                    .replace("</bpmn:userTask>", `</bpmn:${kind}>`)
                    .replace("<bpmn:definitions ", '<bpmn:definitions xmlns:custom="urn:custom" '),
            );
            const edit: Edit = { tag: "L1", actor: 0, kind: "replace", target: id, dy: 0 };
            const inTheEditor = await editedInEditor(typed, edit);
            const peers = editedAsPeer(typed, edit);

            const changes = changedBy(typed, inTheEditor.text);
            expect(changedBy(typed, peers.text)).toEqual(changes);
            expect(changes).toEqual(
                expect.arrayContaining(dropped.map((name) => `${id} attr:${name}`)),
            );
            for (const { text, effect } of [inTheEditor, peers]) {
                expect(unexplainedBy(typed, text, effect)).toEqual([]);
            }
        },
    );

    it("an edit next to a gateway changes only the facts its writes name, its label included", async () => {
        const row = await readBack(generateLargeC7Model({ rows: 1, perRow: 12 }).xml);
        const graph = modelGraph(row);
        const nearGateways = graph.nodes
            .filter((node) => node.kind === "exclusiveGateway")
            .flatMap((node) => [node.id, ...graph.neighbours(node.id)]);
        for (const kind of ["move", "waypoint", "append", "replace", "documentation"] as const) {
            for (const target of targetsOf(kind, row).filter((id) => nearGateways.includes(id))) {
                const edit: Edit = { tag: "L1", actor: 0, kind, target, dy: 60 };
                const { text, effect } = await editedInEditor(row, edit);

                expect(unexplainedBy(row, text, effect), `${kind} ${target}`).toEqual([]);
            }
        }
    });

    // A write wider than the edit hides a change moved into its element from the phantom check.
    it.for([...OP_KINDS.filter((kind) => kind !== "remove"), "removeAndUndo"] as const)(
        "%s in the editor changes only the facts its writes name, on each element it applies to",
        async (kind) => {
            for (const target of targetsOf(kind, opened)) {
                const edit: Edit = { tag: "L1", actor: 0, kind, target, dy: -60 };
                const { text, effect } = await editedInEditor(opened, edit);

                expect(unexplainedBy(opened, text, effect), `${kind} ${target}`).toEqual([]);
            }
        },
    );
});

function unexplainedBy(before: string, after: string, effect: OpEffect): string[] {
    return unexplained(changedFacts(factsOf(before), factsOf(after)), [effect]).map(
        ({ id, fact }) => `${id} ${fact}`,
    );
}
