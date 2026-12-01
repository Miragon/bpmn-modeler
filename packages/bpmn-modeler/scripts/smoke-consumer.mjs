// Test the installed tarball so workspace aliases cannot hide packaging failures.
import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build, version as esbuildVersion } from "esbuild";

const PKG = "@miragon/bpmn-modeler";
const require = createRequire(import.meta.url);

function fail(message) {
    console.error(`smoke-consumer: ${message}`);
    process.exit(1);
}

const installedManifest = require(`${PKG}/package.json`);
for (const field of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
]) {
    for (const [name, range] of Object.entries(installedManifest[field] ?? {})) {
        if (typeof range === "string" && range.startsWith("workspace:")) {
            fail(`installed manifest still carries a workspace range: ${field}.${name} = ${range}`);
        }
    }
}

// Resolve browser entries without importing them: they require the DOM.
const installedRoot = dirname(require.resolve(`${PKG}/package.json`));
for (const [subpath, target] of Object.entries(installedManifest.exports)) {
    const specifier = subpath === "." ? PKG : `${PKG}/${subpath.slice(2)}`;
    let resolved;
    try {
        resolved = import.meta.resolve(specifier);
    } catch (error) {
        fail(`exports subpath ${subpath} did not resolve: ${error.message}`);
    }
    if (!existsSync(fileURLToPath(resolved))) {
        fail(`exports subpath ${subpath} resolved to a missing file: ${resolved}`);
    }
    // Resolution follows only the `import` condition, so check the declarations too.
    for (const [condition, file] of Object.entries(typeof target === "object" ? target : {})) {
        if (!existsSync(resolve(installedRoot, file))) {
            fail(`exports subpath ${subpath} names a missing ${condition} file: ${file}`);
        }
    }
}

// Retain factory calls so bundling exercises each surface's actual dependency graph.
if (esbuildVersion !== "0.28.2") {
    fail(`expected esbuild 0.28.2, found ${esbuildVersion}`);
}

const BROWSER_FIXTURES = {
    "modeler-c7": `
        import "@miragon/bpmn-modeler/styles.css";
        import { createModeler } from "@miragon/bpmn-modeler";
        const canvas = document.querySelector("#canvas");
        const panel = document.querySelector("#panel");
        void createModeler(canvas, { engine: "c7", propertiesPanel: { parent: panel }, linting: false });
    `,
    "modeler-c8": `
        import "@miragon/bpmn-modeler/styles.css";
        import { createModeler } from "@miragon/bpmn-modeler";
        const canvas = document.querySelector("#canvas");
        const panel = document.querySelector("#panel");
        void createModeler(canvas, { engine: "c8", propertiesPanel: { parent: panel }, linting: false });
    `,
    "design": `
        import "@miragon/bpmn-modeler/design.css";
        import { createDesigner } from "@miragon/bpmn-modeler/design";
        const canvas = document.querySelector("#canvas");
        const panel = document.querySelector("#panel");
        void createDesigner(canvas, { propertiesPanel: { parent: panel }, linting: false });
    `,
    "modeler-with-plugins": `
        import "@miragon/bpmn-modeler/styles.css";
        import { createModeler } from "@miragon/bpmn-modeler";
        import { buildWithPluginsOrWithout, loadPlugins } from "@miragon/bpmn-modeler/plugins";
        const canvas = document.querySelector("#canvas");
        const panel = document.querySelector("#panel");
        void loadPlugins([{ name: "smoke", scriptUrl: "./plugin.js" }]).then((plugins) =>
            buildWithPluginsOrWithout(
                plugins,
                "c7",
                (modules) => createModeler(canvas, { engine: "c7", propertiesPanel: { parent: panel }, linting: false, ...modules }),
                () => undefined,
            ),
        );
    `,
    "viewer-with-panel": `
        import "@miragon/bpmn-modeler/viewer.css";
        import { createViewer } from "@miragon/bpmn-modeler/viewer";
        const canvas = document.querySelector("#canvas");
        const panel = document.querySelector("#panel");
        void createViewer(canvas, { propertiesPanel: { parent: panel } });
    `,
    "viewer-without-panel": `
        import "@miragon/bpmn-modeler/viewer.css";
        import { createViewer } from "@miragon/bpmn-modeler/viewer";
        const canvas = document.querySelector("#canvas");
        void createViewer(canvas);
    `,
};

for (const [name, contents] of Object.entries(BROWSER_FIXTURES)) {
    try {
        await build({
            stdin: { contents, loader: "js", resolveDir: process.cwd(), sourcefile: `${name}.js` },
            bundle: true,
            platform: "browser",
            format: "esm",
            target: "es2021",
            treeShaking: false,
            write: false,
            logLevel: "silent",
            loader: {
                ".css": "empty",
                ".less": "empty",
                ".sass": "empty",
                ".scss": "empty",
            },
        });
    } catch (error) {
        fail(`browser fixture ${name} did not bundle: ${error.message}`);
    }
}

// The kernel sample client builds a viewer through `/kernel` alone: it installs no bpmn-js, and
// a bundler that drops unused exports leaves `modelerBase`'s Modeler out. smoke-packed-consumer
// renders the output in a browser.
const KERNEL_CLIENT_XML = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" id="Defs_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:task id="Task_1" name="Kernel" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram_1">
    <bpmndi:BPMNPlane id="Plane_1" bpmnElement="Process_1">
      <bpmndi:BPMNShape id="Task_1_di" bpmnElement="Task_1">
        <dc:Bounds x="100" y="100" width="100" height="80" />
      </bpmndi:BPMNShape>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`;
const KERNEL_CLIENT = `
    import "@miragon/bpmn-modeler/kernel.css";
    import { createSurface, viewerBase } from "@miragon/bpmn-modeler/kernel";
    const xml = ${JSON.stringify(KERNEL_CLIENT_XML)};
    window.kernelClient = (async () => {
        const canvas = document.querySelector("#canvas");
        const surface = await createSurface(canvas, { base: viewerBase, features: [], theme: "dark" });
        await surface.loadDiagram(xml);
        return surface.base;
    })();
`;
const MODELER_INPUTS = ["/bpmn-js/lib/Modeler.js", "/bpmn-js/lib/BaseModeler.js"];
const VIEWER_INPUT = "/bpmn-js/lib/NavigatedViewer.js";

const installStrategy = process.argv[2];
if (installStrategy === "nested") {
    try {
        require.resolve("bpmn-js/package.json");
        fail("the nested consumer resolves bpmn-js itself, so the kernel client proves nothing");
    } catch (error) {
        if (error.code !== "MODULE_NOT_FOUND") throw error;
    }
}

let kernelClient;
try {
    kernelClient = await build({
        stdin: {
            contents: KERNEL_CLIENT,
            loader: "js",
            resolveDir: process.cwd(),
            sourcefile: "kernel-client.js",
        },
        bundle: true,
        platform: "browser",
        format: "iife",
        target: "es2021",
        outdir: "kernel-client",
        entryNames: "index",
        // kernel.css names the bpmn font's legacy files beside it.
        loader: { ".eot": "file", ".svg": "file" },
        metafile: true,
        logLevel: "silent",
    });
} catch (error) {
    fail(`the kernel client did not bundle: ${error.message}`);
}
const kernelClientInputs = Object.values(kernelClient.metafile.outputs).flatMap((output) =>
    Object.entries(output.inputs)
        .filter(([, input]) => input.bytesInOutput > 0)
        .map(([path]) => path),
);
const bundledModeler = kernelClientInputs.filter((path) =>
    MODELER_INPUTS.some((suffix) => path.endsWith(suffix)),
);
if (bundledModeler.length > 0) {
    fail(`the viewer-only kernel client bundles the Modeler: ${bundledModeler.join(", ")}`);
}
if (!kernelClientInputs.some((path) => path.endsWith(VIEWER_INPUT))) {
    fail("the kernel client bundles no NavigatedViewer, so its Modeler check reads nothing");
}

const { computeDiff, sideView } = await import(`${PKG}/diff`);

const BEFORE = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:custom="urn:custom" id="Defs_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:startEvent id="StartEvent_1" />
    <bpmn:serviceTask id="ExecutionTask_1" camunda:class="OldDelegate">
      <bpmn:extensionElements><zeebe:taskDefinition type="old-job" /></bpmn:extensionElements>
    </bpmn:serviceTask>
    <bpmn:task id="CustomTask_1" custom:value="old" />
  </bpmn:process>
</bpmn:definitions>`;

const AFTER = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:camunda="http://camunda.org/schema/1.0/bpmn" xmlns:zeebe="http://camunda.org/schema/zeebe/1.0" xmlns:custom="urn:custom" id="Defs_1" targetNamespace="http://bpmn.io/schema/bpmn">
  <bpmn:process id="Process_1" isExecutable="false">
    <bpmn:startEvent id="StartEvent_1" />
    <bpmn:serviceTask id="ExecutionTask_1" camunda:class="NewDelegate">
      <bpmn:extensionElements><zeebe:taskDefinition type="new-job" /></bpmn:extensionElements>
    </bpmn:serviceTask>
    <bpmn:task id="CustomTask_1" custom:value="new" />
    <bpmn:task id="Task_1" />
  </bpmn:process>
</bpmn:definitions>`;

const result = await computeDiff(BEFORE, AFTER);
if (!result.added.includes("Task_1")) fail("expected the added Task_1 in computeDiff result.added");
if (!result.changed.includes("ExecutionTask_1")) fail("expected execution properties to change");
if (!result.changed.includes("CustomTask_1")) fail("expected the custom attribute to change");
const after = sideView(result, "after");
if (!after.added.includes("Task_1")) fail("sideView(after).added should carry Task_1");

let checkedFixtures;
try {
    const { checkConsumerTypes } = await import("./check-consumer-types.mjs");
    ({ checkedFixtures } = checkConsumerTypes({ consumerDir: process.cwd() }));
} catch (error) {
    fail(`consumer type-check failed: ${error.message}`);
}

console.log(
    `smoke-consumer: installed ${PKG}@${installedManifest.version} resolves every subpath, bundles ${Object.keys(BROWSER_FIXTURES).length} browser consumers and a Modeler-free kernel client, type-checks ${checkedFixtures} fixtures, and ./diff runs.`,
);
