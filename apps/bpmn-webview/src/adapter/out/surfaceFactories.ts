import type {
    BpmnModelerHandle,
    ClipboardOptions,
    CreateModelerOptions,
    ModelerCapabilities,
    ModelerMode,
} from "@miragon/bpmn-modeler";
import type { BpmnDesignerHandle, DesignerOptions } from "@miragon/bpmn-modeler/design";
import type { SurfaceFactories } from "@miragon/bpmn-modeler/mode";
import type { LostEditReport, SurfaceLossOptions } from "@miragon/bpmn-modeler/unpublished";
import type {
    PluginAttempt,
    PluginReportSinks,
    SurfacePluginOptions,
} from "@miragon/bpmn-modeler/unpublished-plugins";
import { LogWarningCommand, ShowInfoCommand } from "@miragon/bpmn-modeler-shared";
import {
    type ElementIdConventionOptions,
    elementIdSettingsOf,
    isBlankDocument,
} from "@miragon/bpmn-modeler-types";

import { elementTemplateRejectionReport } from "../../domain/elementTemplateRejectionReport";
import type { HostModelerState } from "../../domain/hostModelerState";
import type { SurfaceHandle } from "../../port/surface";
import { loadElementIdConvention } from "./elementIdConvention";
import { loadDesignerModule, loadModelerModule, loadViewerModule } from "./surfaceModules";
import type { HostChannel } from "../../port/hostChannel";
import type { LintBridge } from "./lintBridge";
import { openSurfaceContent } from "./surfaceDocument";
import { NO_PLUGINS, type SurfacePlugins } from "./surfacePlugins";

interface SurfaceFactoryPorts {
    propertiesPanelParent: HTMLElement;
    capabilities: ModelerCapabilities;
    extraModules: unknown[];
    /**
     * Design and Implement only: View is a NavigatedViewer, without the modeling
     * services plugins build on. A promise, so the plugins load while the
     * surface modules do.
     */
    plugins?: Promise<SurfacePlugins>;
    /**
     * The document a new editable surface is about to open, so a plugin that
     * breaks its import is caught before anything binds; `undefined` when there
     * is none yet.
     */
    diagramToOpen?: () => { readonly content: string | undefined } | undefined;
    clipboard: ClipboardOptions | undefined;
    lintBridge: Pick<LintBridge, "surfaceOptions">;
    hostModelerState: Pick<
        HostModelerState,
        | "settings"
        | "applySettingsPushedSince"
        | "applyDesignerSettingsPushedSince"
        | "elementIdConventionOptions"
    >;
    /** Present when the host shows the element ID review in its own panel. */
    openElementIdReview?: () => void;
    onModelerModeChanged(mode: ModelerMode): void;
}

/**
 * View builds the readonly viewer, Design on an untagged model the
 * engine-neutral designer, and Design/Implement on a tagged model one modeler
 * whose mode toggles live.
 */
export function createSurfaceFactories(
    host: HostChannel,
    ports: SurfaceFactoryPorts,
): SurfaceFactories {
    const { capabilities, extraModules, hostModelerState, propertiesPanelParent } = ports;

    function reportElementTemplateRejections(errors: readonly unknown[]): void {
        const report = elementTemplateRejectionReport(errors);
        for (const logLine of report.logLines) {
            host.postMessage(new LogWarningCommand(logLine));
        }
        if (report.notice) {
            host.postMessage(new ShowInfoCommand(report.notice));
        }
    }

    const pluginsLoaded = ports.plugins ?? Promise.resolve(NO_PLUGINS);

    const toHost: PluginReportSinks = {
        onWarning: (warning) => host.postMessage(new LogWarningCommand(warning)),
        onEditLost: ({ warning, ...lostEdit }: LostEditReport) =>
            host.postMessage(new LogWarningCommand(warning, undefined, { lostEdit })),
    };

    function probe(): { open?: (surface: SurfaceHandle) => Promise<unknown> } {
        const diagram = ports.diagramToOpen?.();
        return diagram && !isBlankDocument(diagram.content)
            ? { open: (surface) => openSurfaceContent(surface, diagram.content) }
            : {};
    }

    async function applyConventionPushedSince(
        builtWith: ElementIdConventionOptions | undefined,
        surface: Pick<BpmnModelerHandle, "setElementIdSettings">,
    ): Promise<void> {
        const latest = hostModelerState.elementIdConventionOptions;
        if (latest !== builtWith) {
            surface.setElementIdSettings({ convention: await loadElementIdConvention(latest) });
        }
    }

    return {
        view: async ({ container, theme }) => {
            const { createViewer } = await loadViewerModule();
            return createViewer(container, {
                theme,
                propertiesPanel: { parent: propertiesPanelParent },
                capabilities: { modelNavigation: capabilities.modelNavigation },
                additionalModules: extraModules,
            });
        },
        design: async ({ container, theme }) => {
            const conventionAtCreation = hostModelerState.elementIdConventionOptions;
            const [{ createDesigner }, linting, plugins, convention] = await Promise.all([
                loadDesignerModule(),
                ports.lintBridge.surfaceOptions(),
                pluginsLoaded,
                loadElementIdConvention(conventionAtCreation),
            ]);
            const settingsAtCreation = hostModelerState.settings;
            const buildDesigner = ({ plugins: addOns, onWarning, onEditLost }: PluginAttempt) => {
                const options: DesignerOptions & SurfacePluginOptions & SurfaceLossOptions = {
                    theme,
                    favouriteBpmnElements: settingsAtCreation?.favouriteBpmnElements,
                    elementIdSettings: {
                        ...elementIdSettingsOf(settingsAtCreation),
                        convention,
                        openReview: ports.openElementIdReview,
                    },
                    propertiesPanel: { parent: propertiesPanelParent },
                    clipboard: ports.clipboard,
                    capabilities: {
                        modelNavigation: capabilities.modelNavigation,
                        definitionSearch: capabilities.definitionSearch,
                    },
                    additionalModules: extraModules,
                    plugins: addOns,
                    onWarning,
                    onEditLost,
                    ...linting,
                };
                return createDesigner(container, options);
            };
            const designer = await plugins.open<BpmnDesignerHandle>(
                undefined,
                { build: buildDesigner, ...probe() },
                toHost,
            );
            // A push during the async init only reached the previous surface.
            hostModelerState.applyDesignerSettingsPushedSince(settingsAtCreation, designer);
            await applyConventionPushedSince(conventionAtCreation, designer);
            return designer;
        },
        implement: async ({ container, theme, mode, engine }) => {
            if (engine === undefined) {
                // Unreachable: the mode session routes only tagged models here,
                // and createModeler's `engine` must not be faked.
                throw new Error("implement surface requires a tagged model");
            }
            const conventionAtCreation = hostModelerState.elementIdConventionOptions;
            const [{ createModeler }, linting, plugins, convention] = await Promise.all([
                loadModelerModule(),
                ports.lintBridge.surfaceOptions(),
                pluginsLoaded,
                loadElementIdConvention(conventionAtCreation),
            ]);
            const settingsAtCreation = hostModelerState.settings;
            // A tagged model keeps one instance across Design and Implement, so
            // its engine's plugins stay loaded in Design too.
            const buildModeler = ({ plugins: addOns, onWarning, onEditLost }: PluginAttempt) => {
                const options: CreateModelerOptions & SurfacePluginOptions & SurfaceLossOptions = {
                    engine,
                    mode,
                    theme,
                    settings: settingsAtCreation,
                    propertiesPanel: { parent: propertiesPanelParent },
                    additionalModules: extraModules,
                    plugins: addOns,
                    clipboard: ports.clipboard,
                    capabilities,
                    ...linting,
                    onWarning,
                    onEditLost,
                    onElementTemplatesErrors: reportElementTemplateRejections,
                    // Redundant with the mode session's own "toggle" notification, which
                    // cannot reach the modeler's options bag; both write the same values.
                    onModeChanged: ports.onModelerModeChanged,
                    handleGlobalEscape: true,
                };
                return createModeler(container, options);
            };
            const modeler = await plugins.open<BpmnModelerHandle>(
                engine,
                { build: buildModeler, ...probe() },
                toHost,
            );
            modeler.setElementIdSettings({ convention, openReview: ports.openElementIdReview });
            // A push during the async init only reached the previous surface.
            hostModelerState.applySettingsPushedSince(settingsAtCreation, modeler);
            await applyConventionPushedSince(conventionAtCreation, modeler);
            return modeler;
        },
    };
}
