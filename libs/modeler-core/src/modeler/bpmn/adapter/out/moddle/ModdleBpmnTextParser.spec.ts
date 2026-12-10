import { describe, expect, it } from "vitest";

import { BpmnDocument } from "../../../../../kernel/domain/BpmnDocument";
import { ModdleBpmnTextParser } from "./ModdleBpmnTextParser";

const TASK = '<bpmn:task id="Task_A" name="A" />';

function diagram(body: string, definitions = BpmnDocument.empty("c7", "7.22.0").xml): string {
    return definitions.replace(/<bpmn:process ([^>]*)\/>|<bpmn:process ([^>]*)>/, (match) =>
        match.endsWith("/>") ? `${match.slice(0, -2)}>${body}</bpmn:process>` : `${match}${body}`,
    );
}

describe("ModdleBpmnTextParser", () => {
    const parser = new ModdleBpmnTextParser();

    it("parses a diagram without warnings", async () => {
        expect(await parser.parse(diagram(TASK), "c7")).toEqual({ kind: "parsed", warnings: [] });
    });

    it("parses a dangling reference with a warning, as bpmn-moddle does", async () => {
        const flow = '<bpmn:sequenceFlow id="Flow_1" sourceRef="Task_A" targetRef="Task_Gone" />';

        expect(await parser.parse(diagram(TASK + flow), "c7")).toEqual({
            kind: "parsed",
            warnings: ["unresolved reference <Task_Gone>"],
        });
    });

    it("warns of a duplicate id with where it was found", async () => {
        const parse = await parser.parse(diagram(TASK + TASK), "c7");

        expect(parse.kind === "parsed" && parse.warnings).toEqual([
            expect.stringMatching(/duplicate ID <Task_A>/),
        ]);
    });

    it("rejects a text that is not well-formed", async () => {
        expect(await parser.parse(diagram(TASK).slice(0, -30), "c7")).toEqual({
            kind: "rejected",
        });
    });

    it.each([
        ["Camunda 7", "c7" as const, "7.22.0", '<bpmn:userTask id="U" camunda:assignee="me" />'],
        [
            "Camunda 8",
            "c8" as const,
            "8.8.0",
            '<bpmn:userTask id="U"><bpmn:extensionElements><zeebe:assignmentDefinition assignee="me" /></bpmn:extensionElements></bpmn:userTask>',
        ],
    ])("reads %s attributes with its engine's descriptor", async (_engine, engine, version, body) => {
        const xml = diagram(body, BpmnDocument.empty(engine, version).xml);

        expect(await parser.parse(xml, engine)).toEqual({ kind: "parsed", warnings: [] });
    });
});
