import { afterEach, describe, expect, it } from "vitest";

import { createModeler } from "../../composition/createModeler";
import type { BpmnModeler } from "../../composition/presets/bpmnModeler";
import type { SurfacePluginOptions } from "../../composition/presets/surfacePluginOptions";
import type { LostEditReport } from "../../kernel/domain/lostEdit";
import type { SurfaceLossOptions } from "../../kernel/port/surfaceLossOptions";
import type { CreateModelerOptions } from "../../modeler/port/publicApi";
import { START_EVENT_XML } from "../../__fixtures__/bpmnXml";
import { mountWithPanel, removeMounts } from "../../testing/surfaceMount";
import { loadPluginFeatures, type PluginSource } from "./loadPlugins";
import { openWithPluginsOrWithout } from "./openWithPlugins";

const objectUrls: string[] = [];
const modelers: BpmnModeler[] = [];

function scriptUrl(code: string): string {
    const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
    objectUrls.push(url);
    return url;
}

function registering(type: string, plugin: string): string {
    return `(window.plugins = window.plugins || []).push({ type: ${JSON.stringify(type)}, plugin: ${plugin} });`;
}

const IMPORT_BREAKER = `(function () {
  function Breaker(eventBus) {
    eventBus.on('import.parse.start', function () { throw new Error('plugin broke the import'); });
  }
  Breaker.$inject = ['eventBus'];
  ${registering("bpmn.modeler.additionalModules", "{ __init__: ['breaker'], breaker: ['type', Breaker] }")}
})();`;

// Runs a command that throws on every import, as an add-on that fixes up a diagram could.
const COMMAND_BREAKER = `(function () {
  function Breaking() {}
  Breaking.prototype.execute = function () { throw new Error('plugin command broke'); };
  function Fixer(eventBus, commandStack, elementRegistry) {
    commandStack.registerHandler('acme.fix', Breaking);
    eventBus.on('import.done', function () {
      var start = elementRegistry.get('StartEvent_1');
      if (start) { commandStack.execute('acme.fix', { element: start }); }
    });
  }
  Fixer.$inject = ['eventBus', 'commandStack', 'elementRegistry'];
  ${registering("bpmn.modeler.additionalModules", "{ __init__: ['fixer'], fixer: ['type', Fixer] }")}
})();`;

const HEALTHY = registering(
    "bpmn.modeler.additionalModules",
    "{ __init__: ['healthy'], healthy: ['value', { healthy: true }] }",
);

const CAMUNDA_REDEFINED = registering(
    "bpmn.modeler.moddleExtension",
    "{ name: 'Rogue', prefix: 'camunda', uri: 'http://rogue.example/camunda', types: [] }",
);

afterEach(() => {
    for (const modeler of modelers.splice(0)) {
        modeler.destroy();
    }
    removeMounts();
    for (const url of objectUrls.splice(0)) {
        URL.revokeObjectURL(url);
    }
});

async function openWith(sources: readonly PluginSource[], xml: string) {
    const loaded = await loadPluginFeatures(sources);
    const { container, panel } = mountWithPanel();
    const fallbacks: unknown[] = [];
    const warnings: string[] = [];
    const lostEdits: LostEditReport[] = [];
    const opened = await openWithPluginsOrWithout(
        loaded,
        "c7",
        {
            build: ({ plugins, onWarning, onEditLost }) => {
                const options: CreateModelerOptions & SurfacePluginOptions & SurfaceLossOptions = {
                    engine: "c7",
                    propertiesPanel: { parent: panel },
                    plugins,
                    onWarning,
                    onEditLost,
                };
                return createModeler(container, options);
            },
            // As the webview opens a host document in a new surface.
            open: (modeler) => modeler.reloadDiagram(xml),
        },
        {
            onWarning: (line) => warnings.push(line),
            onEditLost: (lost) => lostEdits.push(lost),
            onFallback: (error) => fallbacks.push(error),
        },
    );
    modelers.push(opened.surface);
    return { ...opened, fallbacks, warnings, lostEdits };
}

describe("openWithPluginsOrWithout on the modeler", () => {
    it("opens the diagram without the plugins when one breaks the first import", async () => {
        const { surface, openedWithPlugins, fallbacks } = await openWith(
            [{ name: "breaker", scriptUrl: scriptUrl(IMPORT_BREAKER) }],
            START_EVENT_XML,
        );

        expect(fallbacks).toHaveLength(1);
        expect(String(fallbacks[0])).toContain("plugin broke the import");
        expect(openedWithPlugins).toBe(false);
        expect(() => surface.getService("breaker")).toThrow();
        expect(await surface.exportDiagram()).toContain("StartEvent_1");
    });

    it("keeps the plugins and blames nothing when the diagram fails without them too", async () => {
        const { surface, fallbacks } = await openWith(
            [{ name: "healthy", scriptUrl: scriptUrl(HEALTHY) }],
            "<not-bpmn",
        );

        expect(fallbacks).toEqual([]);
        expect(surface.getService("healthy")).toEqual({ healthy: true });
    });

    it("keeps the surface with the plugins that opened the diagram", async () => {
        const { surface, openedWithPlugins, fallbacks } = await openWith(
            [{ name: "healthy", scriptUrl: scriptUrl(HEALTHY) }],
            START_EVENT_XML,
        );

        expect(openedWithPlugins).toBe(true);
        expect(fallbacks).toEqual([]);
        expect(surface.getService("healthy")).toEqual({ healthy: true });
    });

    it("reports a plugin the kernel drops for redefining the engine's moddle package", async () => {
        const { surface, fallbacks, warnings } = await openWith(
            [
                { name: "rogue", scriptUrl: scriptUrl(CAMUNDA_REDEFINED) },
                { name: "healthy", scriptUrl: scriptUrl(HEALTHY) },
            ],
            START_EVENT_XML,
        );

        expect(warnings).toEqual([
            'plugin "rogue" replaces the moddle prefix "camunda" of the built-in "camunda7"; the surface is built without it',
        ]);
        expect(fallbacks).toEqual([]);
        expect(surface.getService("healthy")).toEqual({ healthy: true });
    });

    it("logs the commands a discarded plugin build stopped and reports no lost edit of its diagram", async () => {
        const { openedWithPlugins, fallbacks, warnings, lostEdits } = await openWith(
            [{ name: "fixer", scriptUrl: scriptUrl(COMMAND_BREAKER) }],
            START_EVENT_XML,
        );

        expect(openedWithPlugins).toBe(false);
        expect(String(fallbacks[0])).toContain("plugin command broke");
        expect(lostEdits).toEqual([]);
        expect(warnings.length).toBeGreaterThan(0);
        expect(warnings.every((line) => line.includes("acme.fix"))).toBe(true);
    });
});
