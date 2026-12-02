import type {
    OpenScriptEditorRef,
    ScriptField,
    ScriptIdentity,
    ScriptTaskScript,
} from "@miragon/bpmn-modeler-types";
// The glue files, not the barrel: a client without inline scripting keeps its modules out of its bundle.
import { collectInlineScriptTasks } from "@miragon/bpmn-modeler-inline-scripting/scriptModel";
import {
    applyOpenScriptEditors,
    hasSurfaceInlineScripting,
    type ScriptingInjector,
    type ScriptWriteOutcome,
    writeSurfaceScriptField,
} from "@miragon/bpmn-modeler-inline-scripting/surfaceScripts";

import type { EditingSurface } from "../../kernel/port/bpmnSurface";

/** @experimental What a host calls on a surface's inline-scripting feature (C7 only). */
export interface InlineScriptingAccessor {
    /** The diagram's script tasks that hold their script inline. */
    collectScriptTasks(): ScriptTaskScript[];
    /** Writes one field of an inline script as one undoable step. */
    writeScriptField(script: ScriptIdentity, field: ScriptField, value: string): ScriptWriteOutcome;
    /** Which scripts the host has open in an editor, so the panel locks them. */
    applyOpenScriptEditors(refs: OpenScriptEditorRef[]): void;
}

/** @experimental `undefined` on a surface built without inline scripting. */
export function inlineScriptingOf(
    surface: Pick<EditingSurface, "getService">,
): InlineScriptingAccessor | undefined {
    const injector = surface.getService<ScriptingInjector>("injector");
    if (!hasSurfaceInlineScripting(injector)) {
        return undefined;
    }
    return {
        collectScriptTasks: () =>
            collectInlineScriptTasks(
                injector.get<Parameters<typeof collectInlineScriptTasks>[0]>("elementRegistry"),
            ),
        writeScriptField: (script, field, value) =>
            writeSurfaceScriptField(injector, script, field, value),
        applyOpenScriptEditors: (refs) => applyOpenScriptEditors(injector, refs),
    };
}
