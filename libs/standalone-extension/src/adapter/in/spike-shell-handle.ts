import { inject, injectable } from "@theia/core/shared/inversify";
import { ApplicationShell, FrontendApplicationContribution } from "@theia/core/lib/browser";

/**
 * SPIKE #3144: hands the application shell to the spike driver as `window.__spikeShell`,
 * so it can read and switch the main dock panel's Lumino `hiddenMode` at runtime.
 */
@injectable()
export class SpikeShellHandle implements FrontendApplicationContribution {
    @inject(ApplicationShell) private readonly shell!: ApplicationShell;

    onStart(): void {
        (window as unknown as { __spikeShell?: ApplicationShell }).__spikeShell = this.shell;
    }
}
