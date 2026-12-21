import { describe, expect, it, vi } from "vitest";

import {
    droppedFeatureModules,
    droppedFeatureStyles,
    droppedFeaturesCheck,
    missingControls,
    missingStyleControls,
} from "../scripts/check-dropped-features.mjs";

const KEPT = [
    "/repo/node_modules/bpmn-js/lib/Modeler.js",
    "/repo/node_modules/bpmn-js-properties-panel/dist/index.esm.js",
    "/repo/libs/element-template-chooser/src/parameterSection.ts",
    "/repo/libs/element-template-chooser/src/adapter/in/components/ParameterSection.tsx",
    "/repo/libs/element-template-chooser/src/domain/translate.ts",
    "/repo/libs/modeler-types/src/elements/domain/elementTemplateProperties.ts",
    "/repo/packages/bpmn-modeler/src/elementTemplates/service/elementTemplatesAccessor.ts",
    "/repo/libs/code-link/src/implementationStatus.ts",
    "/repo/libs/code-link/src/service/implementationStatus.ts",
    "/repo/libs/code-link/src/domain/codeLinkNames.ts",
    "/repo/libs/inline-scripting/src/surface.ts",
    "/repo/libs/inline-scripting/src/service/surfaceScripts.ts",
    "/repo/libs/inline-scripting/src/domain/scriptModel.ts",
];

const KEPT_CSS = [
    ".djs-container { position: relative; }",
    ".bio-properties-panel-header { display: flex; }",
    ".djs-overlay .transaction-boundary { --transaction-boundary-background-color: #335de5; }",
    '.modeler-dark-paint:where([data-bpmn-theme="dark"]) .djs-minimap .map .djs-visual > [style*="fill: white"] { fill: #1e1e1e; }',
    '[data-bpmn-theme="dark"] .bio-properties-panel-select-template-button { cursor: pointer; }',
].join("\n");

const DMN_CSS = [
    ".djs-container { position: relative; }",
    ".bio-properties-panel-header { display: flex; }",
].join("\n");

function chunk(moduleIds: string[]) {
    return { type: "chunk" as const, moduleIds };
}

function stylesheet(source: string | Uint8Array) {
    return { type: "asset" as const, source };
}

function generateBundle(
    bundle: Record<string, { type: string; moduleIds?: string[]; source?: string | Uint8Array }>,
) {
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
        "/repo/libs/code-link/src/index.ts",
        "/repo/libs/code-link/src/composition/createCodeLinkModule.ts",
        "/repo/libs/inline-scripting/src/index.ts",
        "/repo/libs/inline-scripting/src/composition/createInlineScriptingModules.ts",
        "/repo/libs/model-navigation/src/index.ts",
        "/repo/libs/model-navigation/src/composition/createModelNavigationModule.ts",
        "C:\\repo\\libs\\definition-search\\src\\index.ts",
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
                "page.css": stylesheet(KEPT_CSS),
            }),
        ).toThrow(offender);
    });

    it("passes a bundle without them", () => {
        expect(
            generateBundle({ "main.js": chunk(KEPT), "page.css": stylesheet(KEPT_CSS) }),
        ).not.toHaveBeenCalled();
    });
});

describe("Orca's dropped-feature stylesheet check", () => {
    it.each([
        [".bio-properties-panel-remove-template", "element-templates.css"],
        [".etc-overlay-root", "the element-template chooser"],
    ])("flags %s of %s", (sentinel, sheet) => {
        const css = `${KEPT_CSS}\n${sentinel} { display: none; }`;

        expect(droppedFeatureStyles([{ fileName: "shared/bpmn.css", css }])).toEqual([
            `shared/bpmn.css holds ${sentinel} (${sheet})`,
        ]);
    });

    it("keeps the panel's own rules and the dark theme's template button colours", () => {
        expect(droppedFeatureStyles([{ fileName: "shared/bpmn.css", css: KEPT_CSS }])).toEqual([]);
    });

    it("reports a missing control selector, so a renamed or inlined stylesheet cannot pass silently", () => {
        expect(missingStyleControls([KEPT_CSS])).toEqual([]);
        expect(missingStyleControls([".djs-overlay .transaction-boundary {}"])).toEqual([
            '.modeler-dark-paint:where([data-bpmn-theme="dark"]) .djs-minimap',
        ]);
        expect(missingStyleControls([])).toEqual([
            ".transaction-boundary",
            '.modeler-dark-paint:where([data-bpmn-theme="dark"]) .djs-minimap',
        ]);
    });

    it("fails the build when only the DMN sheet is read, so a renamed BPMN sheet cannot pass", () => {
        expect(() =>
            generateBundle({
                "main.js": chunk(KEPT),
                "editor/shared/dmn-x.css": stylesheet(DMN_CSS),
                "editor/shared/bpmn-x.txt": stylesheet(
                    `${KEPT_CSS}\n.bio-properties-panel-remove-template {}`,
                ),
            }),
        ).toThrow("no stylesheet holds .transaction-boundary");
    });

    it("fails the build on an emitted stylesheet holding a dropped sheet's rule", () => {
        const css = new TextEncoder().encode(`${KEPT_CSS}\n.etc-overlay-root { --etc-bg: #fff; }`);

        expect(() =>
            generateBundle({ "main.js": chunk(KEPT), "editor/shared/bpmn-x.css": stylesheet(css) }),
        ).toThrow("editor/shared/bpmn-x.css holds .etc-overlay-root");
    });

    it("fails the build when no emitted stylesheet holds the controls", () => {
        expect(() =>
            generateBundle({
                "main.js": chunk(KEPT),
                "editor/bpmn/index.html": stylesheet(KEPT_CSS),
            }),
        ).toThrow(
            'no stylesheet holds .transaction-boundary, .modeler-dark-paint:where([data-bpmn-theme="dark"]) .djs-minimap',
        );
    });
});
