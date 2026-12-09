import {
    createFlushableDebounceInput,
    type FlushableDebounceInput,
} from "@miragon/bpmn-modeler-types";

import { blurPanelFieldWithoutCommit } from "./panelFieldBlurGuard";
import { panelInputText, trackPanelInputOrigin } from "./panelInputDescription";

/** The delay of the `@bpmn-io/properties-panel` default this service replaces. */
export const PANEL_INPUT_DEBOUNCE_MS = 600;

type PanelEventBus = Parameters<typeof trackPanelInputOrigin>[0];

function debounceInputFactory(eventBus: PanelEventBus): FlushableDebounceInput {
    const debounceInput = createFlushableDebounceInput(PANEL_INPUT_DEBOUNCE_MS, {
        describeCall: trackPanelInputOrigin(eventBus),
        describeValue: panelInputText,
    });
    const cancel = debounceInput.cancel;
    return Object.assign(debounceInput, {
        cancel: () => {
            const dropped = cancel();
            // Also with nothing dropped: an applied value with an edge space differs from
            // its trimmed blur commit.
            blurPanelFieldWithoutCommit();
            return dropped;
        },
    });
}
debounceInputFactory.$inject = ["eventBus"];

/** Registers the service under the library's `debounceInput` name, once per modeler. */
export const FlushableDebounceInputModule = {
    // Built with the modeler, so it hears the panel's first `propertiesPanel.updated`.
    __init__: ["debounceInput"],
    debounceInput: ["factory", debounceInputFactory],
};
