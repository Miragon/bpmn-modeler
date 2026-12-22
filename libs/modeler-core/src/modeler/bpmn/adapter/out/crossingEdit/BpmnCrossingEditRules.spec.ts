import { describe, expect, it } from "vitest";

import { BpmnDocument } from "../../../../../kernel/domain/BpmnDocument";
import type { BpmnTextParserPort } from "../../../port/bpmnPorts";
import { ModdleBpmnTextParser } from "../moddle/ModdleBpmnTextParser";
import { BpmnCrossingEditRules } from "./BpmnCrossingEditRules";

const C7 = BpmnDocument.empty("c7", "7.22.0").xml;

function withProcess(body: string, definitions = C7): string {
    const start = '<bpmn:startEvent id="StartEvent_1" />';
    return definitions.replace(start, `${start}\n${body}`);
}

const TASK_T = '<bpmn:task id="Task_T" name="T" />';
const TASK_A = '<bpmn:task id="Task_A" name="A" />';
const FLOW_TO_T = '<bpmn:sequenceFlow id="Flow_1" sourceRef="Task_A" targetRef="Task_T" />';

const mergeOf = (text: string, routesNotDerived: readonly string[] = []) =>
    ({ kind: "merged", text, routesNotDerived, routesDerived: [] }) as const;

const documented = (text: string) =>
    `<bpmn:task id="Task_A" name="A">\n<bpmn:documentation>${text}</bpmn:documentation>\n</bpmn:task>`;

/** The real parser, with the texts it parsed in order. */
class RecordingParser implements BpmnTextParserPort {
    readonly parsed: string[] = [];
    private readonly parser = new ModdleBpmnTextParser();

    parse(...[text, engine]: Parameters<BpmnTextParserPort["parse"]>) {
        this.parsed.push(text);
        return this.parser.parse(text, engine);
    }
}

describe("BpmnCrossingEditRules", () => {
    const rules = new BpmnCrossingEditRules(new ModdleBpmnTextParser());

    it("admits a merged diagram that parses cleanly", async () => {
        const theirs = withProcess(`${TASK_A}\n${TASK_T}`);
        const merged = withProcess(`${TASK_A}\n${TASK_T}\n${FLOW_TO_T}`);

        expect(
            await rules.admitMerged(mergeOf(merged), { base: theirs, ours: merged, theirs }),
        ).toBe("admitted");
    });

    it("refuses a flow to a task a peer deleted meanwhile", async () => {
        const ours = withProcess(`${TASK_A}\n${TASK_T}\n${FLOW_TO_T}`);
        const theirs = withProcess(TASK_A);
        const merged = withProcess(`${TASK_A}\n${FLOW_TO_T}`);

        expect(await rules.admitMerged(mergeOf(merged), { base: theirs, ours, theirs })).toBe(
            "invalidMerge",
        );
    });

    it("admits a warning the document already had", async () => {
        const theirs = withProcess(`${TASK_A}\n${FLOW_TO_T}`);
        const merged = withProcess(`${TASK_A.replace('"A"', '"A2"')}\n${FLOW_TO_T}`);

        expect(
            await rules.admitMerged(mergeOf(merged), { base: theirs, ours: merged, theirs }),
        ).toBe("admitted");
    });

    it("refuses a merge that changes the engine", async () => {
        const theirs = withProcess(TASK_A);
        const merged = withProcess(TASK_A, BpmnDocument.empty("c8", "8.8.0").xml);

        expect(
            await rules.admitMerged(mergeOf(merged), { base: theirs, ours: merged, theirs }),
        ).toBe("invalidMerge");
    });

    it("says the document cannot be read when its own text does not parse", async () => {
        const theirs = withProcess(TASK_A).slice(0, -40);
        const merged = theirs.replace('"A"', '"A2"');

        expect(
            await rules.admitMerged(mergeOf(merged), {
                base: theirs,
                ours: withProcess(TASK_A),
                theirs,
            }),
        ).toBe("unreadableDocument");
    });

    it("refuses a merge that holds a route it could not derive", async () => {
        const theirs = withProcess(`${TASK_A}\n${TASK_T}`);
        const merged = withProcess(`${TASK_A}\n${TASK_T}\n${FLOW_TO_T}`);

        expect(
            await rules.admitMerged(mergeOf(merged, ["Flow_1"]), {
                base: theirs,
                ours: merged,
                theirs,
            }),
        ).toBe("invalidMerge");
    });

    it("names both sides' change of one documentation before a route it could not derive", async () => {
        const base = withProcess(TASK_A);
        const ours = withProcess(documented("ours"));
        const theirs = withProcess(documented("theirs"));
        const merged = withProcess(
            `<bpmn:task id="Task_A" name="A">\n<bpmn:documentation>ours</bpmn:documentation>\n<bpmn:documentation>theirs</bpmn:documentation>\n</bpmn:task>`,
        );

        expect(await rules.admitMerged(mergeOf(merged, ["Flow_1"]), { base, ours, theirs })).toBe(
            "sameProperty",
        );
    });

    describe("on a merged text that is not clean, parses the page's text only where it decides", () => {
        const base = withProcess(TASK_A);
        const unreadable = base.slice(0, -40);
        const named = (text: string) => text.replace('"A"', '"A2"');
        const warned = withProcess(`${TASK_A}\n${FLOW_TO_T}`);
        const twoFlows = `${FLOW_TO_T}\n${FLOW_TO_T.replace("Flow_1", "Flow_2")}`;
        const warnedTwice = withProcess(`${TASK_A}\n${twoFlows}`);

        it.each([
            {
                name: "the document is rejected",
                sides: { ours: base, theirs: unreadable },
                merged: named(unreadable),
                verdict: "unreadableDocument",
                parsed: ["merged", "theirs"],
            },
            {
                name: "the merged text is rejected",
                sides: { ours: base, theirs: base },
                merged: named(unreadable),
                verdict: "invalidMerge",
                parsed: ["merged", "theirs"],
            },
            {
                name: "the document has the warning",
                sides: { ours: named(warned), theirs: warned },
                merged: named(warned),
                verdict: "admitted",
                parsed: ["merged", "theirs"],
            },
            {
                name: "only the page's text has the warning",
                sides: { ours: warned, theirs: named(base) },
                merged: named(warned),
                verdict: "admitted",
                parsed: ["merged", "theirs", "ours"],
            },
            {
                name: "the merged text has the warning once more than either side",
                sides: { ours: warned, theirs: warned },
                merged: warnedTwice,
                verdict: "invalidMerge",
                parsed: ["merged", "theirs", "ours"],
            },
        ])("$name: $verdict", async ({ sides, merged, verdict, parsed }) => {
            const parser = new RecordingParser();
            const texts = { merged, ...sides } as Record<string, string>;

            expect(
                await new BpmnCrossingEditRules(parser).admitMerged(mergeOf(merged), {
                    base,
                    ...sides,
                }),
            ).toBe(verdict);
            expect(parser.parsed).toEqual(parsed.map((side) => texts[side]));
        });
    });

    it("names the elements an edit changed", () => {
        const base = withProcess(TASK_A);

        expect(rules.elementsEditedBetween(base, base.replace('name="A"', 'name="Check"'))).toEqual(
            [{ elementId: "Task_A", elementName: "A" }],
        );
    });
});
