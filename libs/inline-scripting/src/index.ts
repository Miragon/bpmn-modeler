/**
 * bpmn-js DI modules that move inline-script editing out of the cramped
 * properties-panel textarea and into a real host editor tab, for Camunda 7
 * script tasks and script-typed execution/task listeners.
 *
 * The modules never import host code; they speak to the host through three
 * event-bus events — `scriptEditor.open` (a surface requested its tab),
 * `scriptEditor.sourceChanged` (an open script diverged in the model), and the
 * internal `openScriptEditors.changed` (the owned-surface set changed, so the
 * lock provider refreshes). {@link InlineScriptingPortForwarder} bridges the
 * first two onto the {@link InlineScriptingPort} the consumer supplies.
 *
 * Register the whole cluster on Camunda-7 modelers only. Because the port is
 * embedded in the returned bundle, registering the cluster without a host is
 * unrepresentable.
 */
import "./inlineScripting.css";

import { OPEN_SCRIPT_EDITOR_EVENT } from "./scriptEditorEvents";
import type { OpenScriptEditorEvent } from "./scriptEditorEvents";
import { ScriptTaskContextPadModule } from "./scriptTaskContextPad";
import { ScriptEditorOpenerModule } from "./scriptEditorOpener";
import { ScriptEditorButtonsModule } from "./scriptEditorButtons";
import { ScriptEditorKeyboardModule } from "./scriptEditorKeyboard";
import { OpenScriptEditorsStore, OpenScriptEditorsStoreModule } from "./openScriptEditorsStore";
import { ScriptLockPropertiesProviderModule } from "./scriptLockPropertiesProvider";
import {
    SCRIPT_SOURCE_CHANGED_EVENT,
    ScriptSourceWatcher,
    ScriptSourceWatcherModule,
} from "./scriptSourceWatcher";
import type { ScriptSourceChangedEvent } from "./scriptSourceWatcher";
import { InlineScriptingPortForwarder } from "./inlineScriptingPortForwarder";
import type { InlineScriptingPort } from "./InlineScriptingPort";
import { collectInlineScriptTasks } from "./scriptModel";

export {
    OPEN_SCRIPT_EDITOR_EVENT,
    ScriptTaskContextPadModule,
    ScriptEditorOpenerModule,
    ScriptEditorButtonsModule,
    ScriptEditorKeyboardModule,
    OpenScriptEditorsStore,
    OpenScriptEditorsStoreModule,
    ScriptLockPropertiesProviderModule,
    SCRIPT_SOURCE_CHANGED_EVENT,
    ScriptSourceWatcher,
    ScriptSourceWatcherModule,
    InlineScriptingPortForwarder,
    collectInlineScriptTasks,
};
export type { OpenScriptEditorEvent, ScriptSourceChangedEvent, InlineScriptingPort };
export type { ScriptTaskBusinessObject } from "./bpmnTypes";
export { OPEN_SCRIPT_EDITORS_STORE } from "./scriptingNames";
export {
    applyOpenScriptEditors,
    hasSurfaceInlineScripting,
    writeSurfaceScriptField,
} from "./surfaceScripts";
export type { ScriptingInjector, ScriptWriteOutcome } from "./surfaceScripts";

/**
 * All C7 inline-scripting DI modules for the given host port, in registration
 * order — spread into `additionalModules`. The eighth bundle carries the
 * {@link InlineScriptingPortForwarder} together with the `inlineScriptingPort`
 * DI value, so the cluster and its host capability are registered as a unit.
 *
 * @internal Package-internal composition wiring: consumers enable this feature
 *   through the modeler's `capabilities.scripting` port (C7 only), not by
 *   calling this factory directly.
 */
export function createInlineScriptingModules(port: InlineScriptingPort): Record<string, unknown>[] {
    return [
        ScriptTaskContextPadModule,
        ScriptEditorOpenerModule,
        ScriptEditorButtonsModule,
        ScriptEditorKeyboardModule,
        OpenScriptEditorsStoreModule,
        ScriptLockPropertiesProviderModule,
        ScriptSourceWatcherModule,
        {
            __init__: ["inlineScriptingPortForwarder"],
            inlineScriptingPortForwarder: ["type", InlineScriptingPortForwarder],
            inlineScriptingPort: ["value", port],
        },
    ];
}
