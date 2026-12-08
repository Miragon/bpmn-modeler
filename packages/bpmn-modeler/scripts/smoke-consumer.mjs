// Test the installed tarball so workspace aliases cannot hide packaging failures.
import { createRequire } from "node:module";
import { existsSync, writeFileSync } from "node:fs";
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

// The fixtures above load CSS empty. Bundling each published sheet with the loaders the embed docs
// give esbuild clients resolves its url()s as such a client does, so a sheet that needs more fails here.
const DOCUMENTED_ASSET_LOADERS = { ".eot": "file", ".svg": "file" };
const publishedSheets = Object.entries(installedManifest.exports)
    .filter(([subpath]) => subpath.endsWith(".css"))
    .map(([subpath]) => `${PKG}/${subpath.slice(2)}`);
for (const specifier of publishedSheets) {
    try {
        await build({
            stdin: { contents: `import "${specifier}";`, loader: "js", resolveDir: process.cwd() },
            bundle: true,
            platform: "browser",
            outdir: "published-sheets",
            loader: DOCUMENTED_ASSET_LOADERS,
            write: false,
            logLevel: "silent",
        });
    } catch (error) {
        fail(`published sheet ${specifier} did not bundle: ${error.message}`);
    }
}

// The kernel sample clients compose surfaces from `/kernel`, `/features/*` and their sheets alone:
// they install no bpmn-js, and a bundler that drops unused exports leaves out the base a client
// never asks for. Each one resolves to what it reads off the page; smoke-packed-consumer renders it
// in a browser and compares that with the client's `expected`.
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
const KERNEL_CLIENT_C8_XML = KERNEL_CLIENT_XML.replace(
    'targetNamespace="http://bpmn.io/schema/bpmn"',
    'targetNamespace="http://bpmn.io/schema/bpmn" xmlns:modeler="http://camunda.org/schema/modeler/1.0" modeler:executionPlatform="Camunda Cloud" modeler:executionPlatformVersion="8.8.0"',
);
// What kernel.css leaves on the page, read by every client.
const READ_KERNEL_SHEET = `
    function readKernelSheet(canvas) {
        const viewCorner = canvas.querySelector('[data-corner="bottom-right"]');
        const fontFaces = [...document.styleSheets].flatMap((sheet) =>
            [...sheet.cssRules].filter((rule) => rule instanceof CSSFontFaceRule),
        );
        return {
            viewCornerPosition: viewCorner && getComputedStyle(viewCorner).position,
            fitInViewIsland: viewCorner?.querySelector(".view-island > .fit-viewport-button") != null,
            darkPalette: getComputedStyle(canvas).getPropertyValue("--dt-surface-a10").trim() !== "",
            bpmnFont: fontFaces.some((rule) => rule.style.fontFamily.includes("bpmn")),
        };
    }
`;
const KERNEL_SHEET_EXPECTED = {
    viewCornerPosition: "absolute",
    fitInViewIsland: true,
    darkPalette: true,
    bpmnFont: true,
};

const MODELER_INPUTS = ["/bpmn-js/lib/Modeler.js", "/bpmn-js/lib/BaseModeler.js"];
const VIEWER_INPUT = "/bpmn-js/lib/NavigatedViewer.js";
const PACKAGE_CHUNKS = `/${PKG}/dist/chunks/`;
// Packages only the features a client leaves out bring in.
const UNLISTED_FEATURE_PACKAGES = [
    "/bpmn-js-element-templates/",
    "/@bpmn-io/element-templates-validator/",
    "/bpmn-js-copy-as-image/",
    "/canvg/",
    "/camunda-bpmn-moddle/",
    // The lib build inlines the moddle descriptors as chunks named after them.
    `${PACKAGE_CHUNKS}camunda-`,
    "/bpmnlint/",
    "/bpmn-js-bpmnlint/",
];

const KERNEL_CLIENTS = {
    "kernel-viewer": {
        contents: `
            import "@miragon/bpmn-modeler/kernel.css";
            import { createSurface, viewerBase } from "@miragon/bpmn-modeler/kernel";
            ${READ_KERNEL_SHEET}
            window.kernelClient = (async () => {
                const canvas = document.querySelector("#canvas");
                const surface = await createSurface(canvas, { base: viewerBase, features: [], theme: "dark" });
                await surface.loadDiagram(${JSON.stringify(KERNEL_CLIENT_XML)});
                return {
                    base: surface.base,
                    taskShapes: canvas.querySelectorAll('[data-element-id="Task_1"] .djs-visual rect').length,
                    ...readKernelSheet(canvas),
                };
            })();
        `,
        expected: { base: "viewer", taskShapes: 1, ...KERNEL_SHEET_EXPECTED },
        bundles: [VIEWER_INPUT],
        bundlesNot: MODELER_INPUTS,
    },
    "feature-modeler": {
        contents: `
            import "@miragon/bpmn-modeler/kernel.css";
            import "@miragon/bpmn-modeler/features/camunda8.css";
            import "@miragon/bpmn-modeler/features/properties-panel.css";
            import "@miragon/bpmn-modeler/features/minimap.css";
            import "@miragon/bpmn-modeler/features/append-menu.css";
            import { createSurface, modelerBase } from "@miragon/bpmn-modeler/kernel";
            import { appendMenu, appendMenuOf } from "@miragon/bpmn-modeler/features/append-menu";
            import { camunda8 } from "@miragon/bpmn-modeler/features/camunda8";
            import { createAppendAnything } from "@miragon/bpmn-modeler/features/create-append-anything";
            import { drilldownFit } from "@miragon/bpmn-modeler/features/drilldown-fit";
            import { grid } from "@miragon/bpmn-modeler/features/grid";
            import { layout, layoutOf } from "@miragon/bpmn-modeler/features/layout";
            import { minimap } from "@miragon/bpmn-modeler/features/minimap";
            import { propertiesPanel } from "@miragon/bpmn-modeler/features/properties-panel";
            ${READ_KERNEL_SHEET}
            window.kernelClient = (async () => {
                const canvas = document.querySelector("#canvas");
                const panel = document.querySelector("#panel");
                const surface = await createSurface(canvas, {
                    base: modelerBase,
                    features: [
                        await camunda8(),
                        propertiesPanel({ parent: panel }),
                        createAppendAnything(),
                        appendMenu(),
                        layout(),
                        minimap({ open: true }),
                        grid(),
                        drilldownFit(),
                    ],
                    extraRoots: [panel],
                    theme: "dark",
                    // Without a mode the panel shows only the engine-neutral Design groups.
                    mode: "implement",
                });
                await surface.newDiagram();
                const formatted = await layoutOf(surface)?.formatDiagram();
                const xml = await surface.exportDiagram();
                surface.selection.selectElementsByIds(["StartEvent_1"]);
                await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
                const panelHeader = panel.querySelector(".bio-properties-panel-header");
                const minimapElement = canvas.querySelector(".djs-minimap");
                return {
                    base: surface.base,
                    camunda8Template: xml.includes('modeler:executionPlatform="Camunda Cloud"'),
                    zeebeModdle: Boolean(surface.getService("moddle").getPackage("zeebe")),
                    panelHeaderDisplay: panelHeader && getComputedStyle(panelHeader).display,
                    zeebePanelGroup: Boolean(panel.querySelector('[data-group-id="group-Zeebe__ExecutionListeners"]')),
                    minimapToggle: Boolean(canvas.querySelector(".view-island > .toggle")),
                    minimapOpen: Boolean(minimapElement?.classList.contains("open")),
                    minimapRight: minimapElement && getComputedStyle(minimapElement).right,
                    gridPattern: Boolean(canvas.querySelector('pattern[id^="djs-grid-pattern-"]')),
                    appendMenu: appendMenuOf(surface) !== undefined,
                    formatted: formatted?.status,
                    ...readKernelSheet(canvas),
                };
            })();
        `,
        expected: {
            base: "modeler",
            camunda8Template: true,
            zeebeModdle: true,
            panelHeaderDisplay: "flex",
            zeebePanelGroup: true,
            minimapToggle: true,
            minimapOpen: true,
            minimapRight: "77px",
            gridPattern: true,
            appendMenu: true,
            formatted: "formatted",
            ...KERNEL_SHEET_EXPECTED,
        },
        bundles: [MODELER_INPUTS[0], "/diagram-js-minimap/", `${PACKAGE_CHUNKS}zeebe-`],
        bundlesNot: [...UNLISTED_FEATURE_PACKAGES, "/bpmn-js-token-simulation/"],
    },
    // The /mode strip and its sheet beside kernel.css, switching kernel surfaces through the strip.
    "kernel-mode": {
        contents: `
            import "@miragon/bpmn-modeler/kernel.css";
            import "@miragon/bpmn-modeler/mode.css";
            import "@miragon/bpmn-modeler/features/camunda8.css";
            import "@miragon/bpmn-modeler/features/properties-panel.css";
            import { createSurface, createSurfaceModeSession, detectEngine, modelerBase, viewerBase } from "@miragon/bpmn-modeler/kernel";
            import { mountModeStrip, mountModeTabs } from "@miragon/bpmn-modeler/mode";
            import { camunda8 } from "@miragon/bpmn-modeler/features/camunda8";
            import { propertiesPanel } from "@miragon/bpmn-modeler/features/properties-panel";
            ${READ_KERNEL_SHEET}
            window.kernelClient = (async () => {
                const canvas = document.querySelector("#canvas");
                const panel = document.querySelector("#panel");
                const transitions = [];
                const xml = ${JSON.stringify(KERNEL_CLIENT_C8_XML)};
                const engine = detectEngine(xml);
                const session = await createSurfaceModeSession({
                    container: canvas,
                    engine,
                    initialMode: "view",
                    theme: "dark",
                    surfaces: {
                        view: ({ container, theme }) =>
                            createSurface(container, { base: viewerBase, features: [], theme }),
                        implement: async ({ container, theme, mode }) =>
                            createSurface(container, {
                                base: modelerBase,
                                features: [await camunda8(), propertiesPanel({ parent: panel })],
                                extraRoots: [panel],
                                theme,
                                mode,
                            }),
                    },
                    onModeChanged: (mode, transition) => transitions.push(mode + " " + transition),
                });
                await session.getHandle().loadDiagram(xml);
                const stripEl = document.createElement("div");
                stripEl.className = "mode-strip";
                canvas.appendChild(stripEl);
                let switched;
                const strip = mountModeStrip({
                    stripEl,
                    host: canvas,
                    modes: session.availableModes(),
                    onSelect: (mode) => {
                        switched = session.requestMode(mode).then(render);
                    },
                });
                const tabsEl = document.createElement("div");
                document.body.appendChild(tabsEl);
                const tabs = mountModeTabs({
                    tabsEl,
                    host: canvas,
                    modes: session.availableModes(),
                    onSelect: (mode) => {
                        switched = session.requestMode(mode).then(render);
                    },
                });
                const render = () => {
                    strip.render({ mode: session.getMode(), engine, busy: false });
                    tabs.render({ mode: session.getMode(), engine, busy: false });
                };
                render();
                const select = async (mode) => {
                    tabsEl.querySelector('.mode-tab[data-mode="' + mode + '"]').click();
                    await switched;
                };
                await select("implement");
                const implementSurface = session.getHandle();
                await select("design");
                const chip = stripEl.querySelector(".mode-chip");
                return {
                    engine,
                    base: session.getHandle().base,
                    sameSurface: session.getHandle() === implementSurface,
                    transitions: transitions.join(", "),
                    surfaceMode: canvas.getAttribute("data-surface-mode"),
                    bpmnMode: canvas.getAttribute("data-bpmn-mode"),
                    canvases: canvas.querySelectorAll(".djs-container").length,
                    stripPosition: getComputedStyle(stripEl).position,
                    chipDisplay: getComputedStyle(chip).display,
                    tabsDisplay: getComputedStyle(tabsEl.querySelector(".mode-tabs")).display,
                    selectedTab: tabsEl.querySelector('[aria-selected="true"]').dataset.mode,
                    ...readKernelSheet(canvas),
                };
            })();
        `,
        expected: {
            engine: "c8",
            base: "modeler",
            sameSurface: true,
            transitions: "implement recreate, design toggle",
            surfaceMode: "design",
            bpmnMode: "design",
            canvases: 1,
            stripPosition: "absolute",
            chipDisplay: "inline-flex",
            tabsDisplay: "flex",
            selectedTab: "design",
            ...KERNEL_SHEET_EXPECTED,
        },
        bundles: [VIEWER_INPUT, MODELER_INPUTS[0], `${PACKAGE_CHUNKS}zeebe-`],
        bundlesNot: [...UNLISTED_FEATURE_PACKAGES, "/bpmn-js-token-simulation/"],
    },
    // Engine detection alone, so a client can pick the session's engine before it loads a base.
    "kernel-engine": {
        contents: `
            import { detectEngine } from "@miragon/bpmn-modeler/kernel";
            window.kernelClient = Promise.resolve({
                c8: detectEngine(${JSON.stringify(KERNEL_CLIENT_C8_XML)}),
                untagged: detectEngine(${JSON.stringify(KERNEL_CLIENT_XML)}) ?? "untagged",
            });
        `,
        expected: { c8: "c8", untagged: "untagged" },
        bundles: [`/${PKG}/dist/kernel.js`],
        bundlesNot: [...MODELER_INPUTS, VIEWER_INPUT, "/diagram-js/"],
        // The root and /design entries bring the i18n tables and more even when tree-shaken.
        bundlesOnly: [`/${PKG}/dist/`],
    },
    "feature-viewer": {
        contents: `
            import "@miragon/bpmn-modeler/kernel.css";
            import "@miragon/bpmn-modeler/features/readonly-token-simulation.css";
            import "@miragon/bpmn-modeler/features/minimap.css";
            import { createSurface, viewerBase } from "@miragon/bpmn-modeler/kernel";
            import { minimap } from "@miragon/bpmn-modeler/features/minimap";
            import { outline } from "@miragon/bpmn-modeler/features/outline";
            import { readonlyTokenSimulation } from "@miragon/bpmn-modeler/features/readonly-token-simulation";
            ${READ_KERNEL_SHEET}
            window.kernelClient = (async () => {
                const canvas = document.querySelector("#canvas");
                const surface = await createSurface(canvas, {
                    base: viewerBase,
                    features: [outline(), readonlyTokenSimulation(), minimap()],
                    theme: "dark",
                });
                await surface.loadDiagram(${JSON.stringify(KERNEL_CLIENT_XML)});
                // bpmn-js draws an outline on selection or hover only.
                surface.selection.selectElementsByIds(["Task_1"]);
                return {
                    base: surface.base,
                    taskOutline: canvas.querySelectorAll('[data-element-id="Task_1"] .djs-outline').length,
                    tokenSimulationToggle: Boolean(canvas.querySelector(".bts-toggle-mode")),
                    minimapToggle: Boolean(canvas.querySelector(".view-island > .toggle")),
                    ...readKernelSheet(canvas),
                };
            })();
        `,
        expected: {
            base: "viewer",
            taskOutline: 1,
            tokenSimulationToggle: true,
            minimapToggle: true,
            ...KERNEL_SHEET_EXPECTED,
        },
        bundles: [VIEWER_INPUT, "/bpmn-js-token-simulation/"],
        bundlesNot: [...MODELER_INPUTS, ...UNLISTED_FEATURE_PACKAGES, `${PACKAGE_CHUNKS}zeebe-`],
    },
};

const installStrategy = process.argv[2];
if (installStrategy === "nested") {
    try {
        require.resolve("bpmn-js/package.json");
        fail("the nested consumer resolves bpmn-js itself, so the kernel clients prove nothing");
    } catch (error) {
        if (error.code !== "MODULE_NOT_FOUND") throw error;
    }
}

for (const [name, { contents, expected, bundles, bundlesNot, bundlesOnly }] of Object.entries(
    KERNEL_CLIENTS,
)) {
    const outdir = `kernel-clients/${name}`;
    let client;
    try {
        client = await build({
            stdin: { contents, loader: "js", resolveDir: process.cwd(), sourcefile: `${name}.js` },
            bundle: true,
            platform: "browser",
            format: "iife",
            target: "es2021",
            outdir,
            entryNames: "index",
            // kernel.css names the bpmn font's legacy files beside it.
            loader: DOCUMENTED_ASSET_LOADERS,
            metafile: true,
            logLevel: "silent",
        });
    } catch (error) {
        fail(`the ${name} client did not bundle: ${error.message}`);
    }
    const inputs = Object.values(client.metafile.outputs).flatMap((output) =>
        Object.entries(output.inputs)
            .filter(([, input]) => input.bytesInOutput > 0)
            .map(([path]) => path),
    );
    const unwanted = inputs.filter((path) => bundlesNot.some((part) => path.includes(part)));
    if (unwanted.length > 0) {
        fail(`the ${name} client bundles what it never asked for: ${unwanted.join(", ")}`);
    }
    const foreign = bundlesOnly
        ? inputs.filter(
              (path) => path !== `${name}.js` && !bundlesOnly.some((part) => path.includes(part)),
          )
        : [];
    if (foreign.length > 0) {
        fail(
            `the ${name} client bundles more than ${bundlesOnly.join(", ")}: ${foreign.join(", ")}`,
        );
    }
    const missing = bundles.filter((part) => !inputs.some((path) => path.includes(part)));
    if (missing.length > 0) {
        fail(`the ${name} client bundles no ${missing.join(", ")}, so its checks read nothing`);
    }
    writeFileSync(`${outdir}/expected.json`, `${JSON.stringify(expected, null, 2)}\n`);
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
    `smoke-consumer: installed ${PKG}@${installedManifest.version} resolves every subpath, bundles ${publishedSheets.length} sheets with their assets, ${Object.keys(BROWSER_FIXTURES).length} browser consumers and ${Object.keys(KERNEL_CLIENTS).length} kernel clients with only the bases and features they list, type-checks ${checkedFixtures} fixtures, and ./diff runs.`,
);
