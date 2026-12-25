import { type Engine, isEngine, UnsupportedEngineError } from "@miragon/bpmn-modeler-types";

import { alignToOrigin } from "../../alignToOrigin/adapter/in/alignToOriginFeature";
import { appendMenu } from "../../appendMenu/adapter/in/appendMenuFeature";
import { createAppendAnything } from "../../appendMenu/adapter/in/createAppendAnythingFeature";
import { clipboard } from "../../clipboard/adapter/in/clipboardFeature";
import { nativeCopyPaste } from "../../clipboard/adapter/in/nativeCopyPasteFeature";
import { drilldownFit } from "../../drilldownFit/adapter/in/drilldownFitFeature";
import { elementIds } from "../../elementIds/adapter/in/elementIdsFeature";
import { camunda7 } from "../../engines/adapter/in/camunda7Feature";
import { camunda8 } from "../../engines/adapter/in/camunda8Feature";
import { executableFix } from "../../executableFix/adapter/in/executableFixFeature";
import { flowNavigation } from "../../flowNavigation/adapter/in/flowNavigationFeature";
import { grid } from "../../grid/adapter/in/gridFeature";
import { i18n } from "../../i18n/adapter/in/i18nFeature";
import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import { normalizeMode } from "../../kernel/domain/surfaceMode";
import type { FeatureEntry } from "../../kernel/port/bpmnSurface";
import { layout } from "../../layout/adapter/in/layoutFeature";
import { minimap } from "../../minimap/adapter/in/minimapFeature";
import type { CreateModelerOptions } from "../../modeler/port/publicApi";
import { outsideChangeMarks } from "../../outsideChangeMarks/adapter/in/outsideChangeMarksFeature";
import { peerPresence } from "../../peerPresence/adapter/in/peerPresenceFeature";
import { popupMenuAnnotations } from "../../popupMenuAnnotations/adapter/in/popupMenuAnnotationsFeature";
import { propertiesPanel } from "../../propertiesPanel/adapter/in/propertiesPanelFeature";
import { tokenSimulation } from "../../tokenSimulation/adapter/in/tokenSimulationFeature";
import { transactionBoundaries } from "../../transactionBoundaries/adapter/in/transactionBoundariesFeature";
import { lint } from "../../bpmnlint/adapter/in/lintFeature";
import { callerFeature } from "./callerFeature";

const ENGINE_FEATURES: Record<Engine, typeof camunda7> = { c7: camunda7, c8: camunda8 };

/** What only one engine lists, after the drill-down fit. */
const ENGINE_ONLY_FEATURES: Record<Engine, () => FeatureEntry[]> = {
    c7: () => [transactionBoundaries()],
    c8: () => [],
};

function lintFeature(options: CreateModelerOptions): BpmnFeature {
    return lint({
        linting: options.linting,
        engine: options.engine,
        mode: normalizeMode(options.mode),
        onLintResults: options.onLintResults,
        onLintingToggled: options.onLintingToggled,
    });
}

/** Throws before any factory loads a chunk, so an unknown engine fails with its own error. */
export function editingEngineOf({ engine }: CreateModelerOptions): Engine {
    if (!isEngine(engine)) {
        throw new UnsupportedEngineError(engine);
    }
    return engine;
}

/*
 * The modeler's features without copy as image and element templates, cut where those two
 * sit: `modelerFeatures` lists copy as image after `canvasBasics` and the templates after
 * `engineBasics`. The segments are named for that cut, not for a theme. In order, the engine
 * feature's panel, behaviours and providers come first, lint right after token simulation and
 * the caller's last; the module pins hold the order the modeler list flattens to.
 */

/** Minimap, the executable fix and native copy-paste: what precedes copy as image. */
export function canvasBasics(): FeatureEntry[] {
    return [minimap(), executableFix(), nativeCopyPaste()];
}

/** The engine feature and create/append anything: what precedes the element templates. */
export function engineBasics(options: CreateModelerOptions): FeatureEntry[] {
    const engine = editingEngineOf(options);
    return [
        ENGINE_FEATURES[engine]({ engineVersion: options.engineVersion }),
        createAppendAnything(),
    ];
}

/**
 * Every editing tool after the templates, from align to origin to the caller's modules, with
 * `capabilities` (the modeler's `hostCapabilities`) where the modeler lists them.
 */
export function editingTools(
    container: HTMLElement,
    options: CreateModelerOptions,
    capabilities: readonly FeatureEntry[],
): FeatureEntry[] {
    const engine = editingEngineOf(options);
    return [
        alignToOrigin(),
        grid(),
        i18n(),
        tokenSimulation(),
        lintFeature(options),
        appendMenu(),
        popupMenuAnnotations(),
        flowNavigation(),
        layout(),
        elementIds(),
        propertiesPanel({
            parent: options.propertiesPanel.parent,
            feelPopupContainer: options.propertiesPanel.feelPopupContainer ?? container,
            mode: normalizeMode(options.mode),
        }),
        drilldownFit(),
        outsideChangeMarks(),
        peerPresence(),
        ...ENGINE_ONLY_FEATURES[engine](),
        ...capabilities,
        ...(options.clipboard ? [clipboard(options.clipboard)] : []),
        callerFeature(options),
    ];
}
