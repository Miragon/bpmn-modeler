/**
 * The surface glue a modeler preset calls on any surface, C8 included: no DI
 * module, context pad or stylesheet, so a client without inline scripting
 * keeps those out of its bundle.
 */
export { collectInlineScriptTasks } from "./domain/scriptModel";
export {
    applyOpenScriptEditors,
    hasSurfaceInlineScripting,
    writeSurfaceScriptField,
} from "./service/surfaceScripts";
export type { ScriptingInjector, ScriptWriteOutcome } from "./service/surfaceScripts";
