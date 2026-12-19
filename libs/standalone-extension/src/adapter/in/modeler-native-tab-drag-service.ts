import { extractSecondaryWindow } from "@theia/core/lib/browser/secondary-window-handler";
import { NativeTabDragService } from "@theia/core/lib/browser/shell/native-tab-drag-service";
import type { TabBar, Title, Widget } from "@theia/core/shared/@lumino/widgets";
import { injectable } from "@theia/core/shared/inversify";
import { isModelerWidget } from "../../service/modeler-widget-flush";

/**
 * A dropped tab is re-parented synchronously, so a modeler leaving its secondary
 * window by drag would reload without its pending edits. It moves back through
 * "Move View to Main Window" or by closing the window, which both flush first.
 */
@injectable()
export class ModelerNativeTabDragService extends NativeTabDragService {
    override startDrag(
        event: DragEvent,
        tabBar: TabBar<Widget>,
        title: Title<Widget>,
        source: Widget,
    ): void {
        if (isModelerWidget(title.owner) && extractSecondaryWindow(title.owner)) {
            event.preventDefault();
            return;
        }
        super.startDrag(event, tabBar, title, source);
    }
}
