import {
    createKeyboardFocusModule,
    type KeyboardFocusOptions,
} from "../kernel/adapter/in/keyboardFocusModule";
import { BottomLeftCornerModule } from "../kernel/adapter/in/bottomLeftCornerModule";
import { FitViewportButtonModule } from "../kernel/adapter/in/fitViewportButtonModule";

/** The modules every surface registers right after the kernel's own: focus and Escape, the fit button, the bottom-left corner. */
export function kernelDefaultModules(options: KeyboardFocusOptions = {}): unknown[] {
    return [createKeyboardFocusModule(options), FitViewportButtonModule, BottomLeftCornerModule];
}
