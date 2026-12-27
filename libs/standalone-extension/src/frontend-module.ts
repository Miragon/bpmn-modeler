/**
 * Entry point of the Theia frontend extension that turns a vanilla Theia
 * shell into the branded Miragon BPMN Modeler. Theia's generator discovers
 * this module via `theiaExtensions.frontend` in our `package.json` and loads
 * it during DI container construction.
 *
 * Responsibilities:
 *   - Wire `HideBuiltinViewsContribution` so the generic IDE views (Extensions,
 *     Debug, Test, Outline) disappear — this app is a BPMN modeler, not a
 *     general-purpose IDE.
 *   - Wire `MiragonThemeContribution` which registers the Miragon Light/Dark
 *     color themes and shows the first-run picker.
 *   - Override Theia's default-editor resolution for the modeler's source toggle.
 *   - Flush pending modeler changes before a secondary window is re-docked,
 *     and keep modeler tabs from being dragged between windows.
 *   - Run Edit > Undo and Redo on a BPMN tab on the diagram's own history,
 *     not on the shared document.
 *   - Close open menus when the user clicks into a webview, such as the canvas.
 *   - Rebind `PluginViewRegistry` so a restored plugin view container shows
 *     the title and icon its plugin contributes now, not a stored one.
 *   - Load the brand stylesheet (`./styles/miragon.css`) for small UI
 *     polish that themes alone cannot express (font weights, indicator bars).
 *
 * Adding a contribution? Bind it `toSelf` in singleton scope and then
 * register it as a `FrontendApplicationContribution` service so Theia
 * invokes `initialize` / `onStart` etc. on it. Rebinding a service of another
 * Theia package needs that package in our `dependencies`, so Theia loads its
 * module before this one.
 */

import "./styles/miragon.css";

import { ContainerModule } from "@theia/core/shared/inversify";
import { FrontendApplicationContribution } from "@theia/core/lib/browser";
import { UndoRedoHandler } from "@theia/core/lib/browser/undo-redo-handler";
import { CommandContribution } from "@theia/core/lib/common";
import { SecondaryWindowHandler } from "@theia/core/lib/browser/secondary-window-handler";
import { NativeTabDragService } from "@theia/core/lib/browser/shell/native-tab-drag-service";
import { SecondaryWindowService } from "@theia/core/lib/browser/window/secondary-window-service";
import { WindowService } from "@theia/core/lib/browser/window/window-service";
import { PluginViewRegistry } from "@theia/plugin-ext/lib/main/browser/view/plugin-view-registry";
import { BpmnUndoRedoHandler } from "./adapter/in/bpmn-undo-redo-handler";
import { CurrentTitlePluginViewRegistry } from "./adapter/in/current-title-plugin-view-registry";
import { HideBuiltinViewsContribution } from "./adapter/in/hide-builtin-views-contribution";
import { MiragonThemeContribution } from "./adapter/in/miragon-theme-contribution";
import { ModelerCustomEditorContribution } from "./adapter/in/modeler-custom-editor-contribution";
import { ModelerNativeTabDragService } from "./adapter/in/modeler-native-tab-drag-service";
import { ModelerSecondaryWindowCloseContribution } from "./adapter/in/modeler-secondary-window-close-contribution";
import { ModelerSecondaryWindowHandler } from "./adapter/in/modeler-secondary-window-handler";
import { ModelerSecondaryWindowService } from "./adapter/in/modeler-secondary-window-service";
import { ModelerWindowService } from "./adapter/in/modeler-window-service";
import { StandardTextEditorContribution } from "./adapter/in/standard-text-editor-contribution";
import { WebviewMenuDismissContribution } from "./adapter/in/webview-menu-dismiss-contribution";

export default new ContainerModule((bind, _unbind, _isBound, rebind) => {
    bind(ModelerCustomEditorContribution).toSelf().inSingletonScope();
    bind(FrontendApplicationContribution).toService(ModelerCustomEditorContribution);
    bind(CommandContribution).toService(ModelerCustomEditorContribution);

    bind(BpmnUndoRedoHandler).toSelf().inSingletonScope();
    bind(UndoRedoHandler).toService(BpmnUndoRedoHandler);

    bind(ModelerSecondaryWindowHandler).toSelf().inSingletonScope();
    rebind(SecondaryWindowHandler).toService(ModelerSecondaryWindowHandler);

    bind(ModelerSecondaryWindowService).toSelf().inSingletonScope();
    rebind(SecondaryWindowService).toService(ModelerSecondaryWindowService);

    bind(ModelerNativeTabDragService).toSelf().inSingletonScope();
    rebind(NativeTabDragService).toService(ModelerNativeTabDragService);

    bind(ModelerWindowService).toSelf().inSingletonScope();
    rebind(WindowService).toService(ModelerWindowService);

    bind(CurrentTitlePluginViewRegistry).toSelf().inSingletonScope();
    rebind(PluginViewRegistry).toService(CurrentTitlePluginViewRegistry);

    bind(ModelerSecondaryWindowCloseContribution).toSelf().inSingletonScope();
    bind(FrontendApplicationContribution).toService(ModelerSecondaryWindowCloseContribution);

    bind(HideBuiltinViewsContribution).toSelf().inSingletonScope();
    bind(FrontendApplicationContribution).toService(HideBuiltinViewsContribution);

    bind(MiragonThemeContribution).toSelf().inSingletonScope();
    bind(FrontendApplicationContribution).toService(MiragonThemeContribution);

    bind(StandardTextEditorContribution).toSelf().inSingletonScope();
    bind(FrontendApplicationContribution).toService(StandardTextEditorContribution);

    bind(WebviewMenuDismissContribution).toSelf().inSingletonScope();
    bind(FrontendApplicationContribution).toService(WebviewMenuDismissContribution);
});
