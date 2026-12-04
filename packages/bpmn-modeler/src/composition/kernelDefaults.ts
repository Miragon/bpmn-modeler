import {
    createKeyboardFocusModule,
    type KeyboardFocusOptions,
} from "../kernel/adapter/in/keyboardFocusModule";
import { BottomLeftCornerModule } from "../kernel/adapter/in/bottomLeftCornerModule";
import { BottomRightCornerModule } from "../kernel/adapter/in/bottomRightCornerModule";

/** The modules every surface registers right after the kernel's own: focus and Escape, the fit button, the bottom-left corner. */
export function kernelDefaultModules(options: KeyboardFocusOptions = {}): unknown[] {
    return [createKeyboardFocusModule(options), BottomLeftCornerModule, BottomRightCornerModule];
}
