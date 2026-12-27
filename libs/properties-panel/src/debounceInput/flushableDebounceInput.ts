import { holdUneditedPanelBlur } from "@miragon/bpmn-modeler-browser";
import {
    createFlushableDebounceInput,
    type FlushableDebounceInput,
    type InputFieldRestore,
} from "@miragon/bpmn-modeler-types";

import { blurPanelFieldWithoutCommit } from "./panelFieldBlurGuard";
import { PanelFieldRestore } from "./panelFieldRestore";
import { PanelFieldStartTexts } from "./panelFieldStartText";
import { panelEditableOf } from "./panelFieldText";
import { PanelFocusHold } from "./panelFocusHold";
import { type PanelEventBus, PanelInputOrigins, panelInputText } from "./panelInputDescription";

/** The delay of the `@bpmn-io/properties-panel` default this service replaces. */
export const PANEL_INPUT_DEBOUNCE_MS = 600;

function debounceInputFactory(eventBus: PanelEventBus): FlushableDebounceInput & InputFieldRestore {
    const startTexts = new PanelFieldStartTexts();
    const origins = new PanelInputOrigins(eventBus, startTexts);
    const hold = new PanelFocusHold();
    const restore = new PanelFieldRestore(eventBus, origins, hold);
    const stopHoldingBlur = holdUneditedPanelBlur();
    eventBus.on("diagram.destroy", () => {
        startTexts.dispose();
        hold.release();
        stopHoldingBlur();
    });
    const debounceInput = createFlushableDebounceInput(PANEL_INPUT_DEBOUNCE_MS, {
        describeCall: (waiting) => origins.describe(waiting),
        describeValue: panelInputText,
    });
    const cancel = debounceInput.cancel;
    return Object.assign(debounceInput, {
        cancel: () => {
            const dropped = cancel();
            restore.cancelled();
            // Only a text field comes back to take the held keys; a checkbox does not.
            const textField = panelEditableOf(document.activeElement) !== undefined;
            // Also with nothing dropped: an applied value with an edge space differs from
            // its trimmed blur commit.
            if (blurPanelFieldWithoutCommit() && textField) {
                hold.hold();
            }
            return dropped;
        },
        focusedField: () => restore.focusedField(),
        readField: restore.readField.bind(restore),
        openPopup: restore.openPopup.bind(restore),
        writeField: restore.writeField.bind(restore),
    });
}
debounceInputFactory.$inject = ["eventBus"];

/** Registers the service under the library's `debounceInput` name, once per modeler. */
export const FlushableDebounceInputModule = {
    // Built with the modeler, so it hears the panel's first `propertiesPanel.updated`.
    __init__: ["debounceInput"],
    debounceInput: ["factory", debounceInputFactory],
};
