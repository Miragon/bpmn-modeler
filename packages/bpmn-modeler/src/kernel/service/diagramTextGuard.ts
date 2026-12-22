import { DIAGRAM_TEXT_GUARD } from "../domain/diagramTextGuardName";
import { type DiagramTextVerdict, rejectedText } from "../domain/diagramTextVerdict";
import type { DiagramTextGuard, ParsedDiagram, ParsingModdle } from "../port/diagramTextGuard";
import { dryRunImport, type ImportWalk } from "./upstreamInternals/importInternals";

interface ParseResult {
    readonly rootElement?: unknown;
    readonly warnings?: unknown[];
    /** The import's walk of the text, for a patch that draws what the import would. */
    walk?: ImportWalk;
}

function warningsOf(value: unknown): unknown[] {
    const warnings = (value as { warnings?: unknown } | null)?.warnings;
    return Array.isArray(warnings) ? warnings : [];
}

function messageOf(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

/**
 * The import guard: parses a text with the instance's own moddle and runs
 * bpmn-js's structural checks on it, so a text bpmn-js would reject only after
 * it cleared the canvas is rejected before.
 */
export class KernelDiagramTextGuard implements DiagramTextGuard {
    /** @param onUnchecked Hears a dry run that broke; the text is then accepted unchecked. */
    constructor(
        private readonly moddle: ParsingModdle,
        private readonly onUnchecked: (error: unknown) => void,
    ) {}

    async inspect(xml: string): Promise<DiagramTextVerdict<ParsedDiagram>> {
        let parsed: ParseResult;
        try {
            parsed = (await this.moddle.fromXML(xml, "bpmn:Definitions")) as ParseResult;
        } catch (error) {
            return rejectedText("notWellFormed", messageOf(error), warningsOf(error), error);
        }
        const dryRun = await dryRunImport(parsed.rootElement);
        if (dryRun.kind === "nothingToDraw") {
            const warnings = [...warningsOf(parsed), ...dryRun.warnings];
            const cause = Object.assign(dryRun.error, { warnings });
            return rejectedText("nothingToDraw", dryRun.error.message, warnings, cause);
        }
        if (dryRun.kind === "unchecked") {
            this.onUnchecked(dryRun.error);
        } else {
            parsed.walk = dryRun.walk;
        }
        return { kind: "accepted", xml, parsed: parsed as unknown as ParsedDiagram };
    }
}

const ignoreUncheckedStructure = (): void => undefined;

/** The guard hosts ask through `isReadableBy`. */
export function createDiagramTextGuardModule() {
    function diagramTextGuard(moddle: ParsingModdle): DiagramTextGuard {
        return new KernelDiagramTextGuard(moddle, ignoreUncheckedStructure);
    }
    diagramTextGuard.$inject = ["moddle"];
    return { [DIAGRAM_TEXT_GUARD]: ["factory", diagramTextGuard] };
}
