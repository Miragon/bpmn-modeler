import type { PropertiesPanelUiState } from "../domain/propertiesPanelUiState";

/**
 * Where a page keeps its panel's UI state: the webview state in an IDE, the
 * frame's local storage in Orca.
 */
export interface PanelStateStore {
    read(): PropertiesPanelUiState | undefined;
    merge(partial: Partial<PropertiesPanelUiState>): void;
}
