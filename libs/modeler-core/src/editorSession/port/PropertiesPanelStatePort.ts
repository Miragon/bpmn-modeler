/**
 * Persists the global default visibility of a modeler's properties panel across
 * sessions. {@link getVisibility} is synchronous so the webview HTML can be
 * pre-rendered with the correct collapsed state before the webview boots.
 */
export interface PropertiesPanelStatePort {
    getVisibility(): boolean;
    setVisibility(visible: boolean): Promise<void>;
}
