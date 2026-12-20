import type { BpmnlintConfig, LintResults } from "@miragon/bpmn-modeler-types";
import {
    DIAGRAM_PATCHED,
    type EditableSurfaceMode,
    ExecutionPlatformAttributes,
    type ExecutionPlatformDefinitions,
    SURFACE_MODE_CHANGED,
    SURFACE_MODE_SERVICE,
    type SurfaceModeChangedEvent,
    type SurfaceModeService,
} from "@miragon/bpmn-modeler-types/domain";

import {
    type LintTierEffect,
    type LintTierEvent,
    type LintTierInit,
    LintTierMachine,
} from "../domain/lintTierMachine";
import { LINT_CALLBACKS, LINT_CHIP, LINT_RULES, LINT_TIER } from "../domain/lintNames";
import type { LintCallbacks } from "../port/lintCallbacks";
import type { LintChip } from "../port/lintChip";
import type { Linter, LintRules } from "../port/lintRules";
import type { LintAccessor } from "./lintAccessor";

// bpmn-js-bpmnlint ships no types for this service.
interface Linting {
    lint: () => Promise<LintResults>;
    update(): void;
    isActive(): boolean;
    toggle(active: boolean): void;
}

interface Canvas {
    getContainer(): HTMLElement;
}

interface Bpmnjs {
    getDefinitions(): ExecutionPlatformDefinitions | undefined;
}

interface EventBus {
    on(event: "import.done" | typeof DIAGRAM_PATCHED, callback: () => void): void;
    on(
        event: typeof SURFACE_MODE_CHANGED,
        priority: number,
        callback: (event: SurfaceModeChangedEvent) => void,
    ): void;
}

interface OptionalInjector {
    get<T>(name: string, strict: false): T | null;
}

// Below the default 1000, so the panel filter and the mode attribute follow a change first.
const LINT_MODE_PRIORITY = 500;

// Override vendor lint() so every tier reuses its overlay rendering and update lifecycle.
export class LintConfigService implements LintAccessor {
    static $inject = [
        "linting",
        LINT_TIER,
        LINT_CALLBACKS,
        LINT_RULES,
        LINT_CHIP,
        "canvas",
        "bpmnjs",
        "eventBus",
        "injector",
    ];

    private machine: LintTierMachine;

    private linter?: Linter;

    private results: LintResults = {};

    constructor(
        private readonly linting: Linting,
        tierInit: LintTierInit,
        private readonly callbacks: LintCallbacks,
        private readonly rules: LintRules,
        private readonly chip: LintChip,
        private readonly canvas: Canvas,
        private readonly bpmnjs: Bpmnjs,
        eventBus: EventBus,
        injector: OptionalInjector,
    ) {
        const start = LintTierMachine.start(tierInit, this.isDiagramLoaded(), (scope) =>
            rules.defaultConfig(scope),
        );
        this.machine = start.machine;

        this.linting.lint = () => this.runLint();
        chip.onSwitch((enabled) => (enabled ? this.handleEnableClick() : this.handleOffClick()));

        // External instances can later switch to in-page linting, so register this listener in both tiers.
        eventBus.on("import.done", () => {
            this.dispatch({ type: "diagramImported", engineVersion: this.importedEngineVersion() });
        });
        eventBus.on(DIAGRAM_PATCHED, () => {
            this.dispatch({ type: "diagramPatched", engineVersion: this.importedEngineVersion() });
        });
        if (injector.get<SurfaceModeService>(SURFACE_MODE_SERVICE, false)) {
            eventBus.on(SURFACE_MODE_CHANGED, LINT_MODE_PRIORITY, (event) => {
                this.setMode(event.mode);
            });
        }
        this.runEffects(start.effects);
    }

    startInPageLinting(config?: BpmnlintConfig, configToken?: string): void {
        this.dispatch({ type: "inPageLintingRequested", config, configToken });
    }

    setMode(mode: EditableSurfaceMode): void {
        this.dispatch({ type: "modeChanged", mode });
    }

    applyLintResults(results: LintResults | null): void {
        this.dispatch({ type: "hostResultsPushed", results });
    }

    applyLintingDisabled(): void {
        this.dispatch({ type: "hostDisabledLinting" });
    }

    private dispatch(event: LintTierEvent): void {
        const transition = this.machine.reduce(event, this.isDiagramLoaded());
        this.machine = transition.machine;
        this.runEffects(transition.effects);
    }

    private runEffects(effects: readonly LintTierEffect[]): void {
        for (const effect of effects) {
            switch (effect.kind) {
                case "buildLinter":
                    this.linter = this.rules.linterFor(effect.config);
                    break;
                case "activateInPage":
                    this.activateInPage();
                    break;
                case "renderResults":
                    this.render(effect.results);
                    break;
                case "renderDisabled":
                    this.renderDisabled();
                    break;
            }
        }
    }

    private isDiagramLoaded(): boolean {
        return Boolean(this.bpmnjs.getDefinitions());
    }

    private importedEngineVersion(): string | undefined {
        const definitions = this.bpmnjs.getDefinitions();
        return definitions ? new ExecutionPlatformAttributes(definitions).version() : undefined;
    }

    private async runLint(): Promise<LintResults> {
        if (this.machine.lintsInPage() && this.linter) {
            const event = await this.linter.run(this.bpmnjs.getDefinitions());
            this.callbacks.onLintResults?.(event);
            return event.results;
        }
        return this.results;
    }

    private activateInPage(): void {
        this.markContainer("active");
        if (this.linting.isActive()) {
            this.linting.update();
        } else {
            this.linting.toggle(true);
        }
        this.chip.showOn();
    }

    private render(results: LintResults | null): void {
        if (!results) {
            this.results = {};
            if (this.linting.isActive()) {
                // toggle already triggers update to clear overlays.
                this.linting.toggle(false);
            }
            this.markContainer("none");
            this.chip.hide();
            return;
        }

        this.results = results;
        this.markContainer("active");
        if (this.linting.isActive()) {
            this.linting.update();
        } else {
            // Activation triggers update; an explicit second update would duplicate the first run.
            this.linting.toggle(true);
        }
        this.chip.showOn();
    }

    private renderDisabled(): void {
        this.results = {};
        if (this.linting.isActive()) {
            this.linting.toggle(false);
        }
        this.markContainer("disabled");
        this.chip.showOff();
    }

    // Other sheets and specs read the container's lint state from these classes.
    private markContainer(state: "active" | "disabled" | "none"): void {
        const classes = this.canvas.getContainer().classList;
        classes.toggle("bpmnlint-active", state === "active");
        classes.toggle("bpmnlint-disabled", state === "disabled");
    }

    // Report first, so a synchronous host answer lands before the toggle's own transition.
    private handleOffClick(): void {
        this.callbacks.onLintingToggled?.(false);
        this.dispatch({ type: "userTurnedLintingOff" });
    }

    private handleEnableClick(): void {
        this.callbacks.onLintingToggled?.(true);
        this.dispatch({ type: "userTurnedLintingOn" });
    }
}
