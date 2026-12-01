import { BpmnModdle } from "bpmn-moddle";
import { describe, expect, it } from "vitest";

import { BPMN_JS_MODDLE_PACKAGES, type ModdlePackageId } from "./moddlePackages";

// The local bpmn-moddle declaration leaves out getPackages.
interface PackageListing {
    getPackages(): ModdlePackageId[];
}

describe("BPMN_JS_MODDLE_PACKAGES", () => {
    it("lists every package bpmn-js's moddle carries, by prefix and URI", () => {
        const packages = (BpmnModdle() as unknown as PackageListing)
            .getPackages()
            .map(({ prefix, uri }) => ({ prefix, uri }));

        expect([...BPMN_JS_MODDLE_PACKAGES].sort(byPrefix)).toEqual(packages.sort(byPrefix));
    });
});

function byPrefix(a: { prefix: string }, b: { prefix: string }): number {
    return a.prefix.localeCompare(b.prefix);
}
