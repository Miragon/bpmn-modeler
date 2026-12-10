import type { Engine } from "@miragon/bpmn-modeler-types";

import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import type { LostEditReport } from "../../kernel/domain/lostEdit";
import {
    type AttemptResult,
    firstAttempt,
    nextStep,
    type OpeningAttempt,
} from "../domain/pluginOpening";
import type { LoadedPluginFeatures } from "./loadPlugins";

/** Where a build's warnings and lost edits go. */
export interface PluginReportSinks {
    onWarning(message: string): void;
    onEditLost(report: LostEditReport): void;
}

/** What one build gets: the kernel's `plugins`, empty without them, and its report sinks. */
export interface PluginAttempt {
    readonly plugins: readonly BpmnFeature[];
    /**
     * Held until a surface is kept. The kept build's are passed on, and on a
     * fallback the failed plugin build's come first; a later warning from a
     * discarded build is dropped.
     */
    onWarning(message: string): void;
    /**
     * Held like `onWarning`. A failed plugin build's go out as their warning
     * line only: its diagram is gone, so the user has nothing to be told of.
     */
    onEditLost(report: LostEditReport): void;
}

export interface PluginOpening<Surface extends { destroy(): void }> {
    build(attempt: PluginAttempt): Promise<Surface>;
    /**
     * Opens the diagram the page is about to show in a new surface, before
     * anything binds to it. Leave it out when there is nothing to open yet or
     * the plugins already opened a diagram on this page: then only the
     * construction is covered.
     */
    open?(surface: Surface): Promise<unknown>;
}

export interface PluginOpeningReport extends PluginReportSinks {
    /** The plugins' error, once a surface without them opened. */
    onFallback(error: unknown): void;
}

export interface PluginOpened<Surface> {
    readonly surface: Surface;
    /** The kept surface has the plugins and opened the diagram with them. */
    readonly openedWithPlugins: boolean;
}

/**
 * Builds a surface with the plugins that apply to `engine` and opens the
 * diagram in it. When either fails, it builds without them, and reports the
 * plugins only once that surface opened: a diagram that fails without them
 * too is the document's fault, so the plugins stay. Each build's warnings and
 * lost edits are held until a surface is kept; then the kept build's go out,
 * after the failed plugin build's on a fallback, which may say why the plugins
 * failed.
 */
export async function openWithPluginsOrWithout<Surface extends { destroy(): void }>(
    plugins: Pick<LoadedPluginFeatures, "featuresFor">,
    engine: Engine | undefined,
    opening: PluginOpening<Surface>,
    report: PluginOpeningReport,
): Promise<PluginOpened<Surface>> {
    const features = plugins.featuresFor(engine);
    const kept: PluginReportSinks = { onWarning: report.onWarning, onEditLost: report.onEditLost };
    if (features.length === 0) {
        const surface = await opening.build({ plugins: [], ...kept });
        return { surface, openedWithPlugins: false };
    }
    const discarded: PluginReportSinks = {
        onWarning: report.onWarning,
        onEditLost: (lost) => report.onWarning(lost.warning),
    };
    let attempt = firstAttempt(opening.open !== undefined);
    let linesWithPlugins: HeldReports | undefined;
    for (;;) {
        const lines = new HeldReports();
        if (attempt.withPlugins) {
            linesWithPlugins = lines;
        }
        const tried = await tryAttempt(attempt, features, lines, opening);
        const step = nextStep(attempt, tried.result);
        if (step.kind === "keep" && tried.surface !== undefined) {
            if (linesWithPlugins !== lines) {
                linesWithPlugins?.releaseTo(discarded);
            }
            lines.releaseTo(kept);
            if (step.blame) {
                report.onFallback(step.blame.error);
            }
            return {
                surface: tried.surface,
                openedWithPlugins: attempt.withPlugins && attempt.probe,
            };
        }
        if (step.kind === "fail") {
            throw step.error;
        }
        if (step.kind === "retry") {
            attempt = step.attempt;
        }
    }
}

async function tryAttempt<Surface extends { destroy(): void }>(
    attempt: OpeningAttempt,
    features: readonly BpmnFeature[],
    lines: HeldReports,
    opening: PluginOpening<Surface>,
): Promise<{ result: AttemptResult; surface?: Surface }> {
    let surface: Surface;
    try {
        surface = await opening.build({
            plugins: attempt.withPlugins ? features : [],
            onWarning: (message) => lines.add((sinks) => sinks.onWarning(message)),
            onEditLost: (lost) => lines.add((sinks) => sinks.onEditLost(lost)),
        });
    } catch (error) {
        lines.close();
        return { result: { kind: "buildFailed", error } };
    }
    if (attempt.probe && opening.open) {
        try {
            await opening.open(surface);
        } catch (error) {
            lines.close();
            destroyDiscarded(surface);
            return { result: { kind: "openFailed", error } };
        }
    }
    return { result: { kind: "opened" }, surface };
}

// The surface is discarded for the import error, which is reported instead of its teardown's.
function destroyDiscarded(surface: { destroy(): void }): void {
    try {
        surface.destroy();
    } catch {
        // A half-imported surface may throw on teardown.
    }
}

type HeldReport = (sinks: PluginReportSinks) => void;

/** A build's warnings and lost edits, in order: held, then passed on once its surface is kept, or dropped. */
class HeldReports {
    private readonly held: HeldReport[] = [];

    private sinks: PluginReportSinks | undefined;

    private closed = false;

    add(report: HeldReport): void {
        if (this.sinks) {
            report(this.sinks);
        } else if (!this.closed) {
            this.held.push(report);
        }
    }

    /** No later warning is held or passed on; what is held stays for the report. */
    close(): void {
        this.closed = true;
    }

    releaseTo(sinks: PluginReportSinks): void {
        for (const report of this.held.splice(0)) {
            report(sinks);
        }
        if (!this.closed) {
            this.sinks = sinks;
        }
    }
}
