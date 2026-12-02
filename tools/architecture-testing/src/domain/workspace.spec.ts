import { describe, expect, it } from "vitest";

import { workspaceOfSpecifier } from "./workspace";

describe("workspaceOfSpecifier", () => {
    const workspaces = [
        { name: "@miragon/bpmn-modeler", dir: "packages/bpmn-modeler" },
        { name: "@miragon/bpmn-modeler-core", dir: "libs/modeler-core" },
    ];

    it.each([
        { specifier: "@miragon/bpmn-modeler", dir: "packages/bpmn-modeler" },
        { specifier: "@miragon/bpmn-modeler/design", dir: "packages/bpmn-modeler" },
        { specifier: "@miragon/bpmn-modeler-core", dir: "libs/modeler-core" },
        { specifier: "@miragon/bpmn-modeler-core/testing", dir: "libs/modeler-core" },
    ])("maps $specifier to $dir", ({ specifier, dir }) => {
        expect(workspaceOfSpecifier(specifier, workspaces)?.dir).toBe(dir);
    });

    it.each(["@miragon/bpmn-modeler-shared", "bpmn-js", "./bpmn-modeler"])(
        "maps %s to no workspace",
        (specifier) => {
            expect(workspaceOfSpecifier(specifier, workspaces)).toBeUndefined();
        },
    );
});
