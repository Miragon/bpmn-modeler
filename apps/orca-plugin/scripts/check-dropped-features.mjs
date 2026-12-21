// Orca leaves out element templates, copy as image and the host capabilities (code links, inline
// scripting, model navigation, definition search). This fails the build when a JavaScript module of their libraries, or of one only they
// pull in, reaches Orca's bundle, or when an emitted stylesheet holds a rule of their sheets. It reads the module ids of JavaScript
// chunks rather than text, because the sourcemaps still name the libraries in comments.
const DROPPED_PACKAGES = [
    // element templates
    "bpmn-js-element-templates",
    "@bpmn-io/element-templates-validator",
    "@bpmn-io/element-template-icon-renderer",
    "@miragon/create-append-c7",
    "minisearch",
    // copy as image
    "bpmn-js-copy-as-image",
    "@bpmn-io/svg-to-image",
    "canvg",
];
// The barrels of the host capabilities' workspace libraries: every feature factory imports one.
// The module that holds a moved factory is named too, so the check does not rest on the bundler
// keeping a barrel that only re-exports in the module ids.
// The modeler facade's surface glue (implementationStatus, the inline-scripting surface entry) may stay.
const DROPPED_WORKSPACE_MODULES = [
    "libs/code-link/src/index.ts",
    "libs/code-link/src/composition/createCodeLinkModule.ts",
    "libs/inline-scripting/src/index.ts",
    "libs/inline-scripting/src/composition/createInlineScriptingModules.ts",
    "libs/model-navigation/src/index.ts",
    "libs/model-navigation/src/composition/createModelNavigationModule.ts",
    "libs/definition-search/src/index.ts",
];
// Modules every Orca build holds; without them the check no longer reads this bundler's output.
const CONTROLS = [
    "/node_modules/bpmn-js/lib/Modeler.js",
    "/node_modules/bpmn-js-properties-panel/",
];

// Each by a selector only that sheet declares.
const DROPPED_STYLESHEETS = [
    { sentinel: ".bio-properties-panel-remove-template", sheet: "element-templates.css" },
    { sentinel: ".etc-overlay-root", sheet: "the element-template chooser" },
];
// Declared only by the BPMN theme sheets that sit next to the dropped ones, so a BPMN stylesheet the
// check stops reading fails it; the DMN and lint sheets hold the panel and canvas selectors too.
// The minimap's dark paint reads as gateDarkPaint (vite.shared.ts) writes it.
const STYLE_CONTROLS = [
    ".transaction-boundary",
    '.modeler-dark-paint:where([data-bpmn-theme="dark"]) .djs-minimap',
];

const posix = (id) => id.replaceAll("\\", "/");

export function droppedFeatureModules(moduleIds) {
    return moduleIds
        .map(posix)
        .filter(
            (id) =>
                DROPPED_PACKAGES.some((name) => id.includes(`/node_modules/${name}/`)) ||
                DROPPED_WORKSPACE_MODULES.some((path) => id.endsWith(`/${path}`)),
        );
}

export function missingControls(moduleIds) {
    const ids = moduleIds.map(posix);
    return CONTROLS.filter((control) => !ids.some((id) => id.includes(control)));
}

export function droppedFeatureStyles(stylesheets) {
    return stylesheets.flatMap(({ fileName, css }) =>
        DROPPED_STYLESHEETS.filter(({ sentinel }) => css.includes(sentinel)).map(
            ({ sentinel, sheet }) => `${fileName} holds ${sentinel} (${sheet})`,
        ),
    );
}

export function missingStyleControls(cssTexts) {
    return STYLE_CONTROLS.filter((control) => !cssTexts.some((css) => css.includes(control)));
}

function emittedStylesheets(bundle) {
    return Object.entries(bundle)
        .filter(([fileName, output]) => output.type === "asset" && fileName.endsWith(".css"))
        .map(([fileName, { source }]) => ({
            fileName,
            css: typeof source === "string" ? source : new TextDecoder().decode(source),
        }));
}

export function droppedFeaturesCheck() {
    return {
        name: "orca-dropped-features",
        generateBundle(_options, bundle) {
            const moduleIds = Object.values(bundle)
                .filter((output) => output.type === "chunk")
                .flatMap((chunk) => chunk.moduleIds);
            const missing = missingControls(moduleIds);
            if (missing.length > 0) {
                this.error(
                    `the bundle holds none of ${missing.join(", ")}; update this check's signal`,
                );
            }
            const offenders = [...new Set(droppedFeatureModules(moduleIds))];
            if (offenders.length > 0) {
                this.error(
                    `Orca's bundle holds modules of a dropped feature:\n  ${offenders.join("\n  ")}`,
                );
            }
            const stylesheets = emittedStylesheets(bundle);
            const missingStyles = missingStyleControls(stylesheets.map(({ css }) => css));
            if (missingStyles.length > 0) {
                this.error(
                    `no stylesheet holds ${missingStyles.join(", ")}; update this check's signal`,
                );
            }
            const styleOffenders = droppedFeatureStyles(stylesheets);
            if (styleOffenders.length > 0) {
                this.error(
                    `Orca's stylesheets hold rules of a dropped feature:\n  ${styleOffenders.join("\n  ")}`,
                );
            }
        },
    };
}
