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

export { ScriptEditorButtonsModule } from "./adapter/in/scriptEditorButtons";
export { ScriptEditorKeyboardModule } from "./adapter/in/scriptEditorKeyboard";
export { ScriptLockPropertiesProviderModule } from "./adapter/in/scriptLockPropertiesProvider";
export { ScriptTaskContextPadModule } from "./adapter/in/scriptTaskContextPad";
export { createInlineScriptingModules } from "./composition/createInlineScriptingModules";
export type { ScriptTaskBusinessObject } from "./domain/bpmnTypes";
export { OPEN_SCRIPT_EDITOR_EVENT, SCRIPT_SOURCE_CHANGED_EVENT } from "./domain/scriptEditorEvents";
export type { OpenScriptEditorEvent, ScriptSourceChangedEvent } from "./domain/scriptEditorEvents";
export { OPEN_SCRIPT_EDITORS_STORE } from "./domain/scriptingNames";
export { collectInlineScriptTasks } from "./domain/scriptModel";
export type { InlineScriptingPort } from "./port/InlineScriptingPort";
export { InlineScriptingPortForwarder } from "./service/inlineScriptingPortForwarder";
export {
    OpenScriptEditorsStore,
    OpenScriptEditorsStoreModule,
} from "./service/openScriptEditorsStore";
export { ScriptEditorOpenerModule } from "./service/scriptEditorOpener";
export { ScriptSourceWatcher, ScriptSourceWatcherModule } from "./service/scriptSourceWatcher";
export {
    applyOpenScriptEditors,
    hasSurfaceInlineScripting,
    writeSurfaceScriptField,
} from "./service/surfaceScripts";
export type { ScriptingInjector, ScriptWriteOutcome } from "./service/surfaceScripts";
