// dmn-js's own way back and its definitions box give way to `ViewDrdButton` and the panel's root view.

/** Replaces the views' "View DRD" button; `__init__` then resolves to nothing. */
export const NoViewDrdModule = { viewDrd: ["value", null] };

/**
 * Replaces the DRD's definitions box. `DrdUpdater` calls `definitionPropertiesView.update()` after
 * every property change, the panel's Name and ID edits among them, so the view keeps that method.
 */
export const NoDefinitionsBoxModule = {
    definitionPropertiesView: ["value", { update: () => undefined }],
    definitionPropertiesEdit: ["value", {}],
};
