import { describe, expect, it } from "vitest";

import { collectImplementations } from "./collectImplementations";

interface FakeBusinessObject {
    $type: string;
    $instanceOf(type: string): boolean;
    get(name: string): unknown;
    extensionElements?: { values?: { $type?: string; type?: string }[] };
}

function bo(
    $type: string,
    attrs: Record<string, unknown>,
    supertypes: string[] = [],
): FakeBusinessObject {
    return {
        $type,
        $instanceOf: (type) => type === $type || supertypes.includes(type),
        get: (name) => attrs[name],
        extensionElements: attrs.extensionElements as FakeBusinessObject["extensionElements"],
    };
}

describe("collectImplementations", () => {
    it("collects one entry per implementable task with a resolvable binding", () => {
        const entries = collectImplementations([
            {
                id: "Activity_Charge",
                businessObject: bo("bpmn:ServiceTask", { "camunda:class": "com.example.Charge" }),
            },
            {
                id: "Activity_Mail",
                businessObject: bo("bpmn:SendTask", { "camunda:delegateExpression": "${mailer}" }),
            },
        ]);

        expect(entries).toEqual([
            { activityId: "Activity_Charge", kind: "javaClass", reference: "com.example.Charge" },
            { activityId: "Activity_Mail", kind: "delegateExpression", reference: "${mailer}" },
        ]);
    });

    it("skips non-implementable element types even when they carry attributes", () => {
        const entries = collectImplementations([
            {
                id: "Task_User",
                businessObject: bo("bpmn:UserTask", { "camunda:class": "com.example.X" }),
            },
            { id: "Flow_1", businessObject: bo("bpmn:SequenceFlow", {}) },
            { id: "__implicitroot" },
        ]);

        expect(entries).toEqual([]);
    });

    it("collects a subtype of an implementable task, as bpmn-js reads the type", () => {
        const entries = collectImplementations([
            {
                id: "Activity_Custom",
                businessObject: bo("custom:AuditTask", { "camunda:class": "com.example.Audit" }, [
                    "bpmn:ServiceTask",
                ]),
            },
        ]);

        expect(entries).toEqual([
            { activityId: "Activity_Custom", kind: "javaClass", reference: "com.example.Audit" },
        ]);
    });

    it("skips implementable tasks without a binding", () => {
        const entries = collectImplementations([
            { id: "Activity_Empty", businessObject: bo("bpmn:ServiceTask", {}) },
        ]);

        expect(entries).toEqual([]);
    });

    it("skips elements without an id (the status map is keyed by activity id)", () => {
        const entries = collectImplementations([
            { businessObject: bo("bpmn:ServiceTask", { "camunda:class": "com.example.NoId" }) },
        ]);

        expect(entries).toEqual([]);
    });

    it("reads a C8 zeebe:taskDefinition job type", () => {
        const entries = collectImplementations([
            {
                id: "Activity_Pay",
                businessObject: bo("bpmn:ServiceTask", {
                    extensionElements: {
                        values: [{ $type: "zeebe:TaskDefinition", type: "payment-service" }],
                    },
                }),
            },
        ]);

        expect(entries).toEqual([
            { activityId: "Activity_Pay", kind: "jobType", reference: "payment-service" },
        ]);
    });

    it("sorts entries by activity id so the list is order-stable across calls", () => {
        const entries = collectImplementations([
            {
                id: "Activity_Z",
                businessObject: bo("bpmn:ServiceTask", { "camunda:class": "com.example.Z" }),
            },
            {
                id: "Activity_A",
                businessObject: bo("bpmn:ServiceTask", { "camunda:class": "com.example.A" }),
            },
        ]);

        expect(entries.map((entry) => entry.activityId)).toEqual(["Activity_A", "Activity_Z"]);
    });
});
