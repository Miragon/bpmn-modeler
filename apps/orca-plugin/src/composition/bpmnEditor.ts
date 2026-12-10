// The modeler's sheets load with the page: the viewer brings none, and a read-only tab loads only it.
import "../../../../packages/bpmn-modeler/src/styles/default.css";
import "../../../../libs/editor-chrome/src/panel/adapter/in/panelChrome.css";
import "../../../../libs/editor-chrome/src/theme/adapter/in/brand/miragonModelerTheme.css";
import "../../../../packages/bpmn-modeler/src/styles/diff.css";
import "../../../../packages/bpmn-modeler/src/styles/themesWithoutElementTemplates.css";
import "../../../../libs/editor-chrome/src/document/adapter/in/readOnlyBanner.css";
import "./orcaEditor.css";

import { i18n, type SupportedLocale } from "@miragon/bpmn-modeler-i18n";
import { extras } from "@miragon/bpmn-modeler-i18n-extras";
import {
    applyPageThemeScope,
    installZoomKeyGuard,
    mountReadOnlyBanner,
    ReadOnlyCanvas,
} from "@miragon/bpmn-modeler-editor-chrome";
import { editingLockOf } from "@miragon/bpmn-modeler/unpublished-editing";

import { type BpmnCanvas, createBpmnCanvas } from "../adapter/out/bpmnCanvas";
import {
    currentOrcaTheme,
    followOrcaTheme,
    openOrcaSession,
    orcaLanguage,
} from "../adapter/out/orcaFrame";
import { syncDocument, type DocumentSync } from "../service/documentSync";
import { mountEditorLayout } from "./editorLayout";

/** Opens the tab's `.bpmn` file in the BPMN canvas, kept in step with Orca's document. */
export async function startBpmnEditor(root: HTMLElement): Promise<DocumentSync> {
    i18n.extend(extras);
    i18n.setLanguage(orcaLanguage() as SupportedLocale);
    // The frame is the page, so its browser would zoom it as a whole, the reset included.
    installZoomKeyGuard({ resetEverywhere: true });
    const session = await openOrcaSession();
    // The shortcuts can fire before the canvas exists.
    const shortcuts: { target?: BpmnCanvas } = {};
    const layout = mountEditorLayout(root, "bpmn", {
        focusCanvas: () => shortcuts.target?.focusCanvas(),
        isCanvasFocused: () => shortcuts.target?.isCanvasFocused() ?? false,
    });

    const readOnlyCanvas = new ReadOnlyCanvas(
        mountReadOnlyBanner(layout.canvas, (text) => i18n.translate(text)),
    );
    const canvas = createBpmnCanvas({
        container: layout.canvas,
        panelParent: layout.panelMount,
        readOnly: session.readOnly,
        theme: currentOrcaTheme(),
        onSurfaceCreated: (surface) => readOnlyCanvas.applyTo(editingLockOf(surface)),
    });
    followOrcaTheme((theme) => {
        applyPageThemeScope("data-bpmn-theme", theme);
        canvas.setTheme(theme);
    });
    shortcuts.target = canvas;
    const sync = syncDocument(session, canvas, {
        onReadabilityChanged: (change) => readOnlyCanvas.follow(change),
    });
    return {
        ...sync,
        disconnect: () => {
            readOnlyCanvas.dispose();
            sync.disconnect();
        },
    };
}
