import { describe, expect, it } from "vitest";

import { heldOnceKind } from "./oneProperty";

describe("heldOnceKind", () => {
    it.each<[string, string | undefined]>([
        ["messageEventDefinition", "eventDefinition"],
        ["timerEventDefinition", "eventDefinition"],
        ["multiInstanceLoopCharacteristics", "loopCharacteristics"],
        ["standardLoopCharacteristics", "loopCharacteristics"],
        ["timeDate", "timer"],
        ["timeCycle", "timer"],
        ["timeDuration", "timer"],
        ["extensionElements", "extensionElements"],
        ["documentation", "documentation"],
        ["conditionExpression", "conditionExpression"],
        ["script", "script"],
        ["completionCondition", "completionCondition"],
        ["loopCardinality", "loopCardinality"],
        ["task", undefined],
        ["outgoing", undefined],
        ["flowNodeRef", undefined],
        ["property", undefined],
        ["formField", undefined],
        ["overtimeDate", undefined],
        ["timeDateOffset", undefined],
    ])("reads %s as %s", (localName, kind) => {
        expect(heldOnceKind(localName)).toBe(kind);
    });
});
