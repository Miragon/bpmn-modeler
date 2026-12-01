import type { Engine } from "@miragon/bpmn-modeler-types";

import type { BpmnFeature } from "../../kernel/domain/bpmnFeature";
import {
    type AttemptResult,
    firstAttempt,
    nextStep,
    type OpeningAttempt,
} from "../domain/pluginOpening";
import type { LoadedPluginFeatures } from "./loadPlugins";

/** What one build gets: the kernel's `plugins`, empty without them, and its warning sink. */
export interface PluginAttempt {
    readonly plugins: readonly BpmnFeature[];
    /**
     * Held until a surface is kept. The kept build's are passed on, and on a
     * fallback the failed plugin build's come first; a later warning from a
     * discarded build is dropped.
     */
    onWarning(message: string): void;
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

export interface PluginOpeningReport {
    onWarning(message: string): void;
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
 * too is the document's fault, so the plugins stay. Each build's warnings are
 * held until a surface is kept; then the kept build's go out, after the failed
 * plugin build's on a fallback, which may say why the plugins failed.
 */
export async function openWithPluginsOrWithout<Surface extends { destroy(): void }>(
    plugins: Pick<LoadedPluginFeatures, "featuresFor">,
    engine: Engine | undefined,
    opening: PluginOpening<Surface>,
    report: PluginOpeningReport,
): Promise<PluginOpened<Surface>> {
    const features = plugins.featuresFor(engine);
    if (features.length === 0) {
        const surface = await opening.build({ plugins: [], onWarning: report.onWarning });
        return { surface, openedWithPlugins: false };
    }
    let attempt = firstAttempt(opening.open !== undefined);
    let linesWithPlugins: HeldWarnings | undefined;
    for (;;) {
        const lines = new HeldWarnings();
        if (attempt.withPlugins) {
            linesWithPlugins = lines;
        }
        const tried = await tryAttempt(attempt, features, lines, opening);
        const step = nextStep(attempt, tried.result);
        if (step.kind === "keep" && tried.surface !== undefined) {
            if (linesWithPlugins !== lines) {
                linesWithPlugins?.releaseTo(report.onWarning);
            }
            lines.releaseTo(report.onWarning);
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
    lines: HeldWarnings,
    opening: PluginOpening<Surface>,
): Promise<{ result: AttemptResult; surface?: Surface }> {
    let surface: Surface;
    try {
        surface = await opening.build({
            plugins: attempt.withPlugins ? features : [],
            onWarning: (message) => lines.add(message),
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

/** A build's warnings: held, then passed on once its surface is kept, or dropped. */
class HeldWarnings {
    private readonly held: string[] = [];

    private sink: ((message: string) => void) | undefined;

    private closed = false;

    add(message: string): void {
        if (this.sink) {
            this.sink(message);
        } else if (!this.closed) {
            this.held.push(message);
        }
    }

    /** No later warning is held or passed on; what is held stays for the report. */
    close(): void {
        this.closed = true;
    }

    releaseTo(sink: (message: string) => void): void {
        for (const message of this.held.splice(0)) {
            sink(message);
        }
        if (!this.closed) {
            this.sink = sink;
        }
    }
}
