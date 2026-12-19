import { describe, expect, it } from "vitest";

import { editorKindOf, registrationOf } from "./sessionRegistration";

describe("editorKindOf", () => {
    it.each(["bpmn", "dmn"] as const)("takes the kind the host names (%s)", (kind) => {
        expect(editorKindOf(kind)).toBe(kind);
    });

    it("takes a register that names no kind for a BPMN editor", () => {
        expect(editorKindOf(undefined)).toBe("bpmn");
    });

    it.each(["form", "BPMN", ""])("knows no other kind (%j)", (kind) => {
        expect(editorKindOf(kind)).toBeUndefined();
    });
});

describe("registrationOf", () => {
    const bpmnSession = { sessionId: 7, kind: "bpmn" } as const;

    it("opens an editor the bridge does not hold", () => {
        expect(registrationOf(undefined, bpmnSession)).toBe("open");
    });

    it("re-seeds the same session of the same kind, as after a bridge restart", () => {
        expect(registrationOf(bpmnSession, { sessionId: 7, kind: "bpmn" })).toBe("reseed");
    });

    it.each([
        ["another session", { sessionId: 8, kind: "bpmn" }],
        ["the same session as another kind", { sessionId: 7, kind: "dmn" }],
        ["a register without a session", { sessionId: undefined, kind: "bpmn" }],
    ] as const)("replaces the held editor for %s", (_case, requested) => {
        expect(registrationOf(bpmnSession, requested)).toBe("replace");
    });

    it("replaces a held editor that had no session", () => {
        expect(registrationOf({ kind: "bpmn" }, bpmnSession)).toBe("replace");
    });
});
