import type { ScriptKind } from "@miragon/bpmn-modeler-types/domain";

/**
 * Payload emitted on the `scriptEditor.open` event bus event.
 *
 * `listenerIndex` and `eventName` are present only for listener kinds and
 * disambiguate which of the multiple scripts on a single element is being
 * edited.
 */
export interface OpenScriptEditorEvent {
    readonly elementId: string;
    readonly kind: ScriptKind;
    readonly listenerIndex: number | undefined;
    readonly eventName: string | undefined;
    readonly scriptFormat: string;
    readonly content: string;
}

export const OPEN_SCRIPT_EDITOR_EVENT = "scriptEditor.open";

/** Fired when an open script's *model* content diverged from its editor tab. */
export const SCRIPT_SOURCE_CHANGED_EVENT = "scriptEditor.sourceChanged";

/**
 * Payload of {@link SCRIPT_SOURCE_CHANGED_EVENT}. `content === undefined`
 * means the script surface no longer exists (element deleted, listener
 * removed) — the host closes the tab; otherwise the host overwrites the open
 * buffer with the new content.
 */
export interface ScriptSourceChangedEvent {
    readonly elementId: string;
    readonly kind: ScriptKind;
    readonly listenerIndex: number | undefined;
    readonly content: string | undefined;
}

/**
 * Fired after the store replaced its open-script set, so listeners that keep
 * per-script state (e.g. the `ScriptSourceWatcher`'s model baselines)
 * re-align at the moment a script opens/closes rather than lazily at the next
 * command — a lazy baseline would silently swallow the first model change.
 */
export const OPEN_SCRIPT_EDITORS_CHANGED_EVENT = "openScriptEditors.changed";
