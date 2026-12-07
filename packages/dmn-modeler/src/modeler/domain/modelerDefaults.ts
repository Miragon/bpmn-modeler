export const DEFAULT_EXPRESSION_LANGUAGES = {
    options: [
        { value: "feel", label: "FEEL" },
        { value: "juel", label: "JUEL" },
        { value: "javascript", label: "JavaScript" },
        { value: "groovy", label: "Groovy" },
        { value: "python", label: "Python" },
        { value: "jruby", label: "JRuby" },
    ],
    defaults: { editor: "feel" },
};

export const THEME_ATTRIBUTE = "data-dmn-theme";
export const CONTRAST_ATTRIBUTE = "data-dmn-contrast";

export const DEFAULT_DATA_TYPES = ["string", "boolean", "integer", "long", "double", "date"];

/** The delay of the `@bpmn-io/properties-panel` default the DRD panel's service replaces. */
export const PROPERTIES_PANEL_INPUT_DEBOUNCE_MS = 600;

/** The delay of the `dmn-js-shared` default the other views' service replaces. */
export const VIEW_EDITOR_INPUT_DEBOUNCE_MS = 300;
