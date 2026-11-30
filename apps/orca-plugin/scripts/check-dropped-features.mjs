// Orca's Implement list leaves out element templates and copy as image. This fails the build
// when a JavaScript module of their libraries, or of one only they pull in, reaches Orca's bundle.
// It reads the module ids of JavaScript chunks rather than text, because the sourcemaps still name
// the libraries in comments. It cannot see CSS: the template stylesheets still ship (#2836).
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
// Modules every Orca build holds; without them the check no longer reads this bundler's output.
const CONTROLS = [
    "/node_modules/bpmn-js/lib/Modeler.js",
    "/node_modules/bpmn-js-properties-panel/",
];

const posix = (id) => id.replaceAll("\\", "/");

export function droppedFeatureModules(moduleIds) {
    return moduleIds
        .map(posix)
        .filter((id) => DROPPED_PACKAGES.some((name) => id.includes(`/node_modules/${name}/`)));
}

export function missingControls(moduleIds) {
    const ids = moduleIds.map(posix);
    return CONTROLS.filter((control) => !ids.some((id) => id.includes(control)));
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
        },
    };
}
