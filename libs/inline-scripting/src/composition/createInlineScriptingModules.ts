import { ScriptEditorButtonsModule } from "../adapter/in/scriptEditorButtons";
import { ScriptEditorKeyboardModule } from "../adapter/in/scriptEditorKeyboard";
import { ScriptLockPropertiesProviderModule } from "../adapter/in/scriptLockPropertiesProvider";
import { ScriptTaskContextPadModule } from "../adapter/in/scriptTaskContextPad";
import type { InlineScriptingPort } from "../port/InlineScriptingPort";
import { InlineScriptingPortForwarder } from "../service/inlineScriptingPortForwarder";
import { OpenScriptEditorsStoreModule } from "../service/openScriptEditorsStore";
import { ScriptEditorOpenerModule } from "../service/scriptEditorOpener";
import { ScriptSourceWatcherModule } from "../service/scriptSourceWatcher";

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
