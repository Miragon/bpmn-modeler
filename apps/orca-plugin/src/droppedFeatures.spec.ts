import { describe, expect, it, vi } from "vitest";

import {
    droppedFeatureModules,
    droppedFeaturesCheck,
    missingControls,
} from "../scripts/check-dropped-features.mjs";

const KEPT = [
    "/repo/node_modules/bpmn-js/lib/Modeler.js",
    "/repo/node_modules/bpmn-js-properties-panel/dist/index.esm.js",
    "/repo/libs/element-template-chooser/src/templateProperties.ts",
    "/repo/packages/bpmn-modeler/src/elementTemplates/service/elementTemplatesAccessor.ts",
];

function chunk(moduleIds: string[]) {
    return { type: "chunk" as const, moduleIds };
}

function generateBundle(bundle: Record<string, { type: string; moduleIds?: string[] }>) {
    const error = vi.fn((message: string) => {
        throw new Error(message);
    });
    const plugin = droppedFeaturesCheck();
    plugin.generateBundle.call({ error }, {}, bundle);
    return error;
}

describe("Orca's dropped-feature bundle check", () => {
    it.each([
        "/repo/node_modules/bpmn-js-element-templates/dist/index.esm.js",
        "/repo/node_modules/bpmn-js-element-templates/node_modules/uuid/dist/esm-browser/v4.js",
        "/repo/node_modules/@bpmn-io/element-templates-validator/dist/index.js",
        "/repo/node_modules/@bpmn-io/element-template-icon-renderer/dist/index.js",
        "/repo/node_modules/@miragon/create-append-c7/dist/index.js",
        "/repo/node_modules/minisearch/dist/es/index.js",
        "/repo/node_modules/bpmn-js-copy-as-image/dist/index.js",
        "/repo/node_modules/@bpmn-io/svg-to-image/dist/index.js",
        "/repo/node_modules/canvg/dist/index.js",
        "C:\\repo\\node_modules\\canvg\\dist\\index.js",
    ])("flags %s", (id) => {
        expect(droppedFeatureModules([...KEPT, id])).toEqual([id.replaceAll("\\", "/")]);
    });

    it("keeps the light chooser files, the accessor and the panel", () => {
        expect(droppedFeatureModules(KEPT)).toEqual([]);
    });

    it("reports a missing control module, so a bundler change cannot pass silently", () => {
        expect(missingControls(KEPT)).toEqual([]);
        expect(missingControls(KEPT.slice(1))).toEqual(["/node_modules/bpmn-js/lib/Modeler.js"]);
    });

    it("fails the build on a chunk holding a dropped feature's module", () => {
        const offender = "/repo/node_modules/canvg/dist/index.js";

        expect(() =>
            generateBundle({
                "main.js": chunk(KEPT),
                "lazy.js": chunk([offender]),
                "page.css": { type: "asset" },
            }),
        ).toThrow(offender);
    });

    it("passes a bundle without them", () => {
        expect(generateBundle({ "main.js": chunk(KEPT) })).not.toHaveBeenCalled();
    });
});
