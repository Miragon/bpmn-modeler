import { describe, expect, it, vi } from "vitest";

import { inlineScriptingOf } from "./inlineScriptingAccessor";

function surfaceWith(services: Record<string, unknown>) {
    const injector = { get: (name: string) => services[name] ?? null };
    return { getService: <T>() => injector as T };
}

const scriptTask = {
    id: "Task_1",
    type: "bpmn:ScriptTask",
    businessObject: {
        $type: "bpmn:ScriptTask",
        scriptFormat: "javascript",
        script: "return 1;",
        get: () => undefined,
    },
};

describe("inlineScriptingOf", () => {
    it("is undefined on a surface built without inline scripting", () => {
        expect(inlineScriptingOf(surfaceWith({}))).toBeUndefined();
    });

    it("hands the host's open script editors to the surface's store", () => {
        const set = vi.fn();
        const refs = [{ elementId: "Task_1", kind: "script-task" as const }];

        inlineScriptingOf(surfaceWith({ openScriptEditorsStore: { set } }))?.applyOpenScriptEditors(
            refs as never,
        );

        expect(set).toHaveBeenCalledExactlyOnceWith(refs);
    });

    it("lists the inline script tasks of the diagram", () => {
        const scripting = inlineScriptingOf(
            surfaceWith({
                openScriptEditorsStore: { set: vi.fn() },
                elementRegistry: { getAll: () => [scriptTask], get: () => scriptTask },
            }),
        );

        expect(scripting?.collectScriptTasks()).toEqual([
            { elementId: "Task_1", scriptFormat: "javascript", content: "return 1;" },
        ]);
    });

    it("writes one script field as one modeling step and reports a missing element", () => {
        const updateModdleProperties = vi.fn();
        const scripting = inlineScriptingOf(
            surfaceWith({
                openScriptEditorsStore: { set: vi.fn() },
                elementRegistry: {
                    getAll: () => [scriptTask],
                    get: (id: string) => (id === "Task_1" ? scriptTask : undefined),
                },
                modeling: { updateModdleProperties },
            }),
        );

        expect(
            scripting?.writeScriptField(
                { elementId: "Task_1", kind: "script-task", listenerIndex: undefined },
                "content",
                "return 2;",
            ),
        ).toBe("written");
        expect(updateModdleProperties).toHaveBeenCalledOnce();
        expect(
            scripting?.writeScriptField(
                { elementId: "Missing", kind: "script-task", listenerIndex: undefined },
                "content",
                "x",
            ),
        ).toBe("elementNotFound");
    });
});
