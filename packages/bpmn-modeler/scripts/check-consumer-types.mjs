// Consumer-side type gate (#1505, proposal 2): compile the README usage
// examples against the *installed* package's declarations with a strict tsc
// program, exactly as a TypeScript consumer would. A d.ts roll-up that parses
// but no longer matches the runtime surface (wrong factory arity, missing
// member, broken subpath types) fails here instead of in a consumer's build.
//
// Uses the compiler API rather than a tsconfig + CLI run so the gate is
// unit-testable and the options cannot drift from what is asserted.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";

const PKG = "@miragon/bpmn-modeler";

// One fixture per public entry, mirroring the documented README examples plus
// typed handle use (exportDiagram, reloadDiagram, captureViewState/applyViewState, hidden
// element templates, the command-stack and format subscriptions, the layout and
// cleanup outcomes).
const CONSUMER_FIXTURES = {
    "modeler.ts": `
        import { createModeler, detectEngine } from "${PKG}";
        import type { ElementTemplateRef } from "${PKG}";

        export async function useModeler(
            canvas: HTMLElement,
            panel: HTMLElement,
            xml: string,
        ): Promise<string> {
            const engine = detectEngine(xml) ?? "c7";
            const modeler = await createModeler(canvas, {
                engine,
                propertiesPanel: { parent: panel },
                linting: false,
            });
            await modeler.loadDiagram(xml);
            const hidden: readonly ElementTemplateRef[] = [{ id: "com.example.rest", version: 2 }];
            modeler.setHiddenElementTemplates(hidden);
            const stopChanges: () => void = modeler.onCommandStackChanged(() => undefined);
            const stopFormats = modeler.onFormatted((outcome) => void outcome.status);
            stopChanges();
            stopFormats();
            const state = modeler.captureViewState();
            modeler.applyViewState(state);
            await modeler.reloadDiagram(xml);
            const exported: string = await modeler.exportDiagram();
            modeler.destroy();
            return exported;
        }
    `,
    "designer.ts": `
        import { createDesigner } from "${PKG}/design";
        import type { CleanupOutcome, CleanupStatus, LayoutOutcome } from "${PKG}/design";

        export async function useDesigner(
            canvas: HTMLElement,
            panel: HTMLElement,
            xml: string,
        ): Promise<void> {
            const designer = await createDesigner(canvas, {
                propertiesPanel: { parent: panel },
                theme: "automatic",
            });
            await designer.loadDiagram(xml);
            designer.getService("commandStack");
            designer.onCommandStackChanged(() => undefined)();
            designer.onFormatted((outcome: LayoutOutcome) => void outcome.diagnostics)();
            const formatted: LayoutOutcome = await designer.formatDiagram();
            const cleanup: CleanupOutcome = designer.cleanupDiagram();
            const cleanupStatus: CleanupStatus = cleanup.status;
            void [formatted, cleanup, cleanupStatus];
            designer.destroy();
        }
    `,
    "viewer.ts": `
        import { bpmnElementIdOf, createViewer, type BpmnDiagramElement } from "${PKG}/viewer";

        const task: BpmnDiagramElement = { id: "Task_1", businessObject: { id: "Task_1" } };
        export const taskId: string = bpmnElementIdOf(task);

        export async function useViewer(
            canvas: HTMLElement,
            panel: HTMLElement,
            xml: string,
        ): Promise<string[]> {
            const withPanel = await createViewer(canvas, {
                propertiesPanel: { parent: panel },
            });
            await withPanel.loadDiagram(xml);
            withPanel.selection.onSelectionChanged((ids: string[]) => void ids);
            const selected = withPanel.selection.getSelectedElementIds();
            withPanel.destroy();

            const bare = await createViewer(canvas, { theme: "automatic" });
            bare.destroy();
            return selected;
        }
    `,
    "mode.ts": `
        import { createModeSession, isEditableSurface } from "${PKG}/mode";
        import { createModeler, detectEngine } from "${PKG}";
        import { createViewer } from "${PKG}/viewer";
        import { createDesigner } from "${PKG}/design";

        export async function useModeSession(
            container: HTMLElement,
            panel: HTMLElement,
            xml: string,
        ): Promise<readonly string[]> {
            const session = await createModeSession({
                container,
                engine: detectEngine(xml),
                surfaces: {
                    view: ({ container, theme }) =>
                        createViewer(container, { theme, propertiesPanel: { parent: panel } }),
                    design: ({ container, theme }) =>
                        createDesigner(container, { theme, propertiesPanel: { parent: panel } }),
                    implement: ({ container, theme, mode, engine }) =>
                        createModeler(container, {
                            engine,
                            mode,
                            theme,
                            propertiesPanel: { parent: panel },
                        }),
                },
            });
            await session.getHandle().loadDiagram(xml);
            const handle = session.getHandle();
            if (isEditableSurface(handle)) {
                handle.flushPendingInput();
            }
            return session.availableModes();
        }
    `,
    "diff.ts": `
        import { computeDiff, sideView } from "${PKG}/diff";

        export async function useDiff(beforeXml: string, afterXml: string): Promise<number> {
            const result = await computeDiff(beforeXml, afterXml);
            const after = sideView(result, "after");
            void after.added;
            return result.counts.added;
        }
    `,
    "lint.ts": `
        import { createModeler } from "${PKG}";

        export async function useLint(
            canvas: HTMLElement,
            panel: HTMLElement,
        ): Promise<void> {
            const modeler = await createModeler(canvas, {
                engine: "c8",
                propertiesPanel: { parent: panel },
                linting: { module: await import("${PKG}/lint") },
            });
            modeler.destroy();
        }
    `,
    "plugins.ts": `
        import { createModeler } from "${PKG}";

        export async function usePlugins(
            canvas: HTMLElement,
            panel: HTMLElement,
            scriptUrl: string,
        ): Promise<number> {
            const { buildWithPluginsOrWithout, loadPlugins } = await import("${PKG}/plugins");
            const plugins = await loadPlugins([{ name: "smoke", scriptUrl }]);
            const modeler = await buildWithPluginsOrWithout(
                plugins,
                "c7",
                (modules) =>
                    createModeler(canvas, {
                        engine: "c7",
                        propertiesPanel: { parent: panel },
                        linting: false,
                        ...modules,
                    }),
                (error: unknown) => console.warn(error),
            );
            modeler.destroy();
            return plugins.failures.length;
        }
    `,
    "kernel.ts": `
        import {
            createSurface,
            DIAGRAM_TEMPLATE,
            modelerBase,
            SURFACE_MODE_SERVICE,
            SURFACE_ROOTS,
            viewerBase,
        } from "${PKG}/kernel";
        import type {
            BpmnFeature,
            DiagramTemplate,
            ModalSurface,
            SurfaceModeChangedEvent,
            SurfaceModeService,
            SurfaceRoots,
            ViewingSurface,
        } from "${PKG}/kernel";

        const template: DiagramTemplate = { newDiagramXml: () => "<definitions />" };
        const templateFeature: BpmnFeature = {
            id: "template",
            modules: [{ [DIAGRAM_TEMPLATE]: ["value", template] }],
        };

        export async function useKernel(
            canvas: HTMLElement,
            panel: HTMLElement,
            xml: string,
        ): Promise<string> {
            const viewer: ViewingSurface = await createSurface(canvas, {
                base: viewerBase,
                features: [],
            });
            await viewer.loadDiagram(xml);
            viewer.destroy();

            const modeler: ModalSurface = await createSurface(canvas, {
                base: modelerBase,
                features: [templateFeature],
                extraRoots: [panel],
                mode: "design",
            });
            await modeler.newDiagram();
            const roots: SurfaceRoots = modeler.getService<SurfaceRoots>(SURFACE_ROOTS);
            const changed: SurfaceModeChangedEvent = {
                mode: modeler.getService<SurfaceModeService>(SURFACE_MODE_SERVICE).get(),
            };
            modeler.setMode("implement");
            const exported = await modeler.exportDiagram();
            modeler.destroy();
            return \`\${roots.length} \${changed.mode} \${exported}\`;
        }
    `,
    "kernel-mode.ts": `
        import { createSurface, createSurfaceModeSession, detectEngine, modelerBase, viewerBase } from "${PKG}/kernel";
        import type {
            BpmnSurface,
            DetectedEngine,
            EditingSurface,
            ModalSurface,
            SurfaceModeFactories,
            SurfaceModeSession,
            ViewingSurface,
        } from "${PKG}/kernel";
        import { mountModeStrip, mountModeTabs, type ModeTabs, type SurfaceMode } from "${PKG}/mode";
        import { camunda8 } from "${PKG}/features/camunda8";
        import { propertiesPanel } from "${PKG}/features/properties-panel";

        export async function useKernelModeSession(
            container: HTMLElement,
            panel: HTMLElement,
            stripEl: HTMLElement,
            xml: string,
            save: (xml: string) => void,
        ): Promise<readonly SurfaceMode[]> {
            const surfaces: SurfaceModeFactories = {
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
            };
            const engine: DetectedEngine = detectEngine(xml);
            const session: SurfaceModeSession = await createSurfaceModeSession({
                container,
                engine,
                surfaces,
                onSurfaceCreated: (surface: BpmnSurface) => {
                    if (surface.base === "viewer") {
                        const viewer: ViewingSurface = surface;
                        void viewer;
                    } else if ("setMode" in surface) {
                        const modal: ModalSurface = surface;
                        void modal;
                    } else {
                        const editing: EditingSurface = surface;
                        void editing;
                    }
                },
                beforeDestroy: async () => save(await session.getHandle().exportDiagram()),
            });
            await session.getHandle().loadDiagram(xml);
            const strip = mountModeStrip({
                stripEl,
                modes: session.availableModes(),
                onSelect: (mode) => void session.requestMode(mode),
            });
            strip.render({ mode: session.getMode(), engine, busy: false });
            const tabs: ModeTabs = mountModeTabs({
                tabsEl: panel,
                host: panel,
                modes: session.availableModes(),
                onSelect: (mode) => void session.requestMode(mode),
                onEscape: () => container.focus(),
            });
            tabs.render({ mode: session.getMode(), engine, busy: false });
            session.flushPendingInput();
            return session.availableModes();
        }
    `,
    // Each feature entry rolls up its own copy of the kernel types, so this checks they still fit
    // createSurface from /kernel and one another.
    "features.ts": `
        import type { ClipboardOptions, DefinitionSearchPort, ElementTemplateRef } from "${PKG}";
        import { createSurface, modelerBase, viewerBase } from "${PKG}/kernel";
        import { camunda8, type EngineFeatureOptions } from "${PKG}/features/camunda8";
        import { clipboard } from "${PKG}/features/clipboard";
        import {
            codeLink,
            codeLinkOf,
            type CodeLinkPort,
            type ImplementationEntry,
            type ImplementationKind,
        } from "${PKG}/features/code-link";
        import { definitionSearch } from "${PKG}/features/definition-search";
        import { elementTemplates, elementTemplatesOf } from "${PKG}/features/element-templates";
        import { layout, layoutOf, type LayoutAccessor } from "${PKG}/features/layout";
        import { minimap, type MinimapFeatureOptions } from "${PKG}/features/minimap";
        import { outline } from "${PKG}/features/outline";
        import {
            propertiesPanel,
            type PropertiesPanelFeatureOptions,
        } from "${PKG}/features/properties-panel";
        import { transactionBoundariesOf } from "${PKG}/features/transaction-boundaries";

        export function recordingCodeLinks(opened: string[]): CodeLinkPort {
            return {
                navigateToImplementation(reference: string, kind: ImplementationKind): void {
                    opened.push(\`\${kind} \${reference}\`);
                },
                syncActivities(entries: readonly ImplementationEntry[]): void {
                    opened.push(...entries.map(({ activityId }) => activityId));
                },
            };
        }

        export async function useFeatures(
            canvas: HTMLElement,
            panel: HTMLElement,
            clipboardOptions: ClipboardOptions,
            search: DefinitionSearchPort,
            links: CodeLinkPort,
        ): Promise<string> {
            const engine: EngineFeatureOptions = { engineVersion: "8.8.0" };
            const panelOptions: PropertiesPanelFeatureOptions = { parent: panel, mode: "implement" };
            const map: MinimapFeatureOptions = { open: true };
            const modeler = await createSurface(canvas, {
                base: modelerBase,
                features: [
                    await camunda8(engine),
                    propertiesPanel(panelOptions),
                    await elementTemplates("c8"),
                    definitionSearch(search),
                    clipboard(clipboardOptions),
                    codeLink(links),
                    layout(),
                    minimap(map),
                ],
                extraRoots: [panel],
            });
            await modeler.newDiagram();
            const hidden: readonly ElementTemplateRef[] = [{ id: "com.example.rest", version: 2 }];
            elementTemplatesOf(modeler)?.setHidden(hidden);
            codeLinkOf(modeler)?.applyImplementationStatus({ Task_1: true });
            transactionBoundariesOf(modeler)?.setVisible(false);
            const accessor: LayoutAccessor | undefined = layoutOf(modeler);
            const formatted = await accessor?.formatDiagram();
            const exported = await modeler.exportDiagram();
            modeler.destroy();

            const viewer = await createSurface(canvas, { base: viewerBase, features: [outline()] });
            viewer.destroy();
            return \`\${formatted?.status} \${exported}\`;
        }
    `,
};

const INSTALLED_PACKAGE_DIRECTORY = /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)\//;

// bpmn-js's declarations import didi, which it does not declare, so a nested install fails there;
// the gate answers for this package's declarations only.
function isNotInADependency({ file }) {
    const installedPackage = file?.fileName.match(INSTALLED_PACKAGE_DIRECTORY)?.[1];
    return installedPackage === undefined || installedPackage === PKG;
}

export const STRICT_CONSUMER_OPTIONS = {
    strict: true,
    // The compiler default, so the package's own declarations are checked too.
    skipLibCheck: false,
    noEmit: true,
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    // The exports map is types/import-only, so classic node resolution would miss every subpath.
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    lib: ["lib.es2022.d.ts", "lib.dom.d.ts", "lib.dom.iterable.d.ts"],
    types: [],
};

export function checkConsumerTypes({ consumerDir, fixtures = CONSUMER_FIXTURES }) {
    const fixtureDir = join(resolve(consumerDir), "consumer-type-fixtures");
    rmSync(fixtureDir, { recursive: true, force: true });
    mkdirSync(fixtureDir, { recursive: true });

    const rootNames = [];
    for (const [name, source] of Object.entries(fixtures)) {
        const filePath = join(fixtureDir, name);
        writeFileSync(filePath, source);
        rootNames.push(filePath);
    }

    try {
        const program = ts.createProgram(rootNames, STRICT_CONSUMER_OPTIONS);
        const diagnostics = ts.getPreEmitDiagnostics(program).filter(isNotInADependency);
        if (diagnostics.length > 0) {
            const formatted = ts.formatDiagnostics(diagnostics, {
                getCanonicalFileName: (fileName) => fileName,
                getCurrentDirectory: () => fixtureDir,
                getNewLine: () => "\n",
            });
            throw new Error(`consumer program failed to type-check:\n${formatted}`);
        }
    } finally {
        rmSync(fixtureDir, { recursive: true, force: true });
    }

    return { checkedFixtures: rootNames.length };
}
