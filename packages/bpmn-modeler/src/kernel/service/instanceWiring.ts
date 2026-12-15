import {
    DEFAULT_CONTRAST,
    DEFAULT_THEME_MODE,
    type DisposableStore,
} from "@miragon/bpmn-modeler-types";
import type { EditableSurfaceMode } from "@miragon/bpmn-modeler-types/domain";

import type { ContrastMode, ThemeMode } from "../domain/themeMode";
import { recoverFromFailedCommands } from "./commandStackRecovery";
import type { ImportCarry } from "./importCarry";
import type { LocalEditRecorder, RecordedCommandStack } from "./localEditRecorder";
import type { SurfaceReporter } from "./reporting";
import type { KernelInstance } from "./surfaceBase";
import type { SurfaceCore } from "./surfaceCore";
import { holdModeOnRoots, subscribeModeChanged } from "./surfaceMode";

type WiredCore = Pick<
    SurfaceCore<KernelInstance>,
    "service" | "optionalService" | "roots" | "setTheme" | "setContrast"
>;

type WiredEventBus = Parameters<typeof holdModeOnRoots>[1] &
    Parameters<ImportCarry["listen"]>[1] &
    Parameters<LocalEditRecorder["wrap"]>[2];

type RecoverableCommandStack = Parameters<typeof recoverFromFailedCommands>[0];

export interface InstanceWiringOptions {
    readonly theme?: ThemeMode;
    readonly contrast?: ContrastMode;
    onModeChanged?(mode: EditableSurfaceMode): void;
}

/**
 * What the kernel hooks onto each bpmn-js instance right after it is built.
 * Everything that needs teardown goes into the instance's store, in this order,
 * so it unwinds in reverse.
 */
export class InstanceWiring {
    constructor(
        private readonly core: WiredCore,
        private readonly carry: ImportCarry,
        private readonly localEdits: LocalEditRecorder,
        private readonly reporter: SurfaceReporter,
        private readonly options: InstanceWiringOptions,
    ) {}

    wire(store: DisposableStore, mode: EditableSurfaceMode | undefined): void {
        const eventBus = this.core.service<WiredEventBus>("eventBus");
        this.carry.listen(store, eventBus);
        const commandStack = this.core.optionalService<RecoverableCommandStack>("commandStack");
        if (commandStack) {
            recoverFromFailedCommands(commandStack, this.reporter);
            this.localEdits.wrap(store, commandStack as unknown as RecordedCommandStack, eventBus);
        }
        if (mode !== undefined) {
            this.holdMode(store, eventBus, mode);
        }
        this.core.setTheme(store, this.options.theme ?? DEFAULT_THEME_MODE);
        this.core.setContrast(store, this.options.contrast ?? DEFAULT_CONTRAST);
    }

    private holdMode(
        store: DisposableStore,
        eventBus: WiredEventBus,
        mode: EditableSurfaceMode,
    ): void {
        holdModeOnRoots(store, eventBus, this.core.roots, mode);
        const onModeChanged = this.options.onModeChanged;
        if (onModeChanged) {
            store.add(subscribeModeChanged(eventBus, onModeChanged));
        }
    }
}
